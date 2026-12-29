import { parseArgs } from 'node:util'
import { runFixture } from '../test/host/fixture.ts'
import { eventProxyPort } from '../src/events/google-doh.ts'
import { localModelGate } from './fixture-openai.ts'

const { values: args } = parseArgs({
  options: {
    'live-openai-key-file': { type: 'string' },
    model: { type: 'string' },
    'max-calls': { type: 'string' },
    'event-probe-host': { type: 'string', multiple: true },
    'event-probe-proxy': { type: 'string' },
    'slow-synthetic': { type: 'boolean' },
    'eval-trace': { type: 'string' },
    'package-dir': { type: 'string' },
    help: { type: 'boolean' },
  },
})
if (args.help) {
  console.log(
    'node scripts/fixture.ts [--package-dir DIR] [--eval-trace PRIVATE_DIR] [--event-probe-host APPROVED_HOST]... [--event-probe-proxy http://127.0.0.1:PORT] [--slow-synthetic] [--live-openai-key-file /private/key --model gpt-NAME --max-calls 12]',
  )
  process.exit(0)
}
const liveArgs = [args['live-openai-key-file'], args.model, args['max-calls']]
if (liveArgs.some((v) => v !== undefined) && !liveArgs.every(Boolean))
  throw new Error('Supply all three live settings or omit them all')
const eventProbeHosts = args['event-probe-host'] ?? []
if (
  eventProbeHosts.length > 6 ||
  eventProbeHosts.some(
    (host) => host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host),
  )
)
  throw new Error('Expected up to six individual DNS callback hosts')
if (args['event-probe-proxy'] !== undefined && !eventProxyPort(args['event-probe-proxy']))
  throw Error('Expected an HTTP loopback proxy URL with port')
if (args['event-probe-proxy'] && !eventProbeHosts.length)
  throw Error('Specify an authorized host for event probing')
if (args['slow-synthetic'] && args.model) throw Error('Slow fixture requires the synthetic model')
const stop = new AbortController()
const shutdown = () => stop.abort()
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
const gate = args.model
  ? await localModelGate(args['live-openai-key-file']!, args.model, Number(args['max-calls']))
  : undefined
const timer = setTimeout(shutdown, 60 * 60 * 1000).unref()
try {
  await runFixture(new URL('../test/host/serve.ts', import.meta.url), {
    eventProbeHost: eventProbeHosts.join(','),
    eventProbeProxy: args['event-probe-proxy'],
    long: args['slow-synthetic'],
    packageDir: args['package-dir'],
    evalTrace: args['eval-trace'],
    signal: stop.signal,
    timeoutMs: 62 * 60 * 1000,
    live: gate?.live,
    ready(port, tokenFile) {
      console.log(
        JSON.stringify({
          fixture: 'isolated DSH Web',
          model: args.model ?? 'synthetic',
          maxCalls: gate ? Number(args['max-calls']) : undefined,
          mcp: 'http://127.0.0.1:' + port + '/mcp',
          tokenFile,
          lifetime: 'Ctrl+C or one hour',
        }),
      )
    },
  })
} finally {
  if (gate) console.log('OpenAI requests attempted:', gate.calls())
  gate?.close()
  clearTimeout(timer)
}
