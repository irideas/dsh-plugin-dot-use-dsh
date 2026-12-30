import { fork } from 'node:child_process'
import { join, dirname, delimiter, resolve } from 'node:path'
import { mkdtemp, realpath, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'

export type FixtureOptions = {
  plugin?: boolean
  timeoutMs?: number
  packageDir?: string
  relaunch?: boolean
  live?: { baseURL: string; credential: string; model: string }
  ready?: (port: number, file: string) => void
  evalTrace?: string
  eventProbeHost?: string
  eventProbeProxy?: string
  signal?: AbortSignal
  long?: boolean
}
export const projectRoot = fileURLToPath(new URL('../../', import.meta.url))

function diagnostic(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/[\w-_]{44,}/g, '[omitted]')
    .replace(/(^|\s)(bearer|token|api[_-]?key)\S*\s?\S*/gi, '$1[omitted]')
    .slice(-4500)
}

export async function runFixture(scenario: URL, options: FixtureOptions = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dot-dsh-web-')))
  const home = join(dir, 'home')
  const dshHome = join(dir, 'dsh-home')
  const plugin = options.plugin ?? true
  async function launch(stage: string) {
    const child = fork(new URL('./runner.ts', import.meta.url), [stage, scenario.href], {
      cwd: home,
      execArgv:
        stage === 'plugin' && options.evalTrace
          ? ['--import', new URL('../../scripts/eval-trace.mjs', import.meta.url).href]
          : [],
      silent: true,
      env: {
        HOME: home,
        DSH_HOME: dshHome,
        TMPDIR: dir,
        TMP: dir,
        TEMP: dir,
        DSH_TELEMETRY_DISABLED: '1',
        LANG: 'en_US.UTF-8',
        TZ: 'UTC',
        PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
        ...(scenario.searchParams.get('engineering') === '1'
          ? {
              DOT_USE_DSH_BWRAP: process.env.DOT_USE_DSH_BWRAP,
              DOT_USE_DSH_BWRAP_SHA256: process.env.DOT_USE_DSH_BWRAP_SHA256,
            }
          : {}),
        DOT_USE_DSH_CONFIG: join(dir, 'dot.json'),
        DOT_USE_DSH_TOKEN: randomBytes(32).toString('hex'),
        ...(options.eventProbeHost && stage === 'plugin'
          ? {
              DOT_FIXTURE_EVENT_HOST: options.eventProbeHost,
              ...(options.eventProbeProxy ? { DOT_FIXTURE_EVENT_PROXY: options.eventProbeProxy } : {}),
              DOT_USE_DSH_EVENT_KEY: randomBytes(32).toString('hex'),
            }
          : {}),
        DOT_FIXTURE_PACKAGE: resolve(options.packageDir ?? projectRoot),
        ...(options.long ? { DOT_TEST_LONG: '1' } : {}),
        ...(options.evalTrace && stage === 'plugin' ? { DOT_EVAL_DIR: resolve(options.evalTrace) } : {}),
        FIXTURE_API_KEY: options.live?.credential ?? 'localhost-only-fixture',
        ...(options.live
          ? { FIXTURE_BASE_URL: options.live.baseURL, FIXTURE_LIVE_MODEL: options.live.model }
          : {}),
      },
    })
    let transcript = ''
    let passed = false
    child.on('message', (msg) => {
      if (msg === 'passed') passed = true
      if (
        options.eventProbeHost &&
        msg &&
        typeof msg === 'object' &&
        'rejectedHost' in msg &&
        typeof msg.rejectedHost === 'string' &&
        /^(?:[a-z][a-z-]{0,30}\.){0,3}(?:chatgpt|openai)\.com$/.test(msg.rejectedHost)
      )
        console.log('Refused event callback host:', msg.rejectedHost)
      if (
        options.live &&
        msg &&
        typeof msg === 'object' &&
        'evidence' in msg &&
        scenario.pathname.endsWith('/live.ts')
      )
        console.log(JSON.stringify(msg.evidence))
      if (msg && typeof msg === 'object' && 'port' in msg && typeof msg.port === 'number') {
        if (options.signal?.aborted && child.connected) child.send('stop')
        else options.ready?.(msg.port, join(dir, 'mcp-token'))
      }
    })
    for (const stream of [child.stdout, child.stderr])
      stream?.on('data', (chunk) => {
        transcript = (transcript + chunk).slice(-12000)
      })
    const timeout = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 90_000)
    const stop = () => child.kill('SIGTERM')
    const interrupt = () => {
      if (child.connected) child.send('stop')
    }
    process.on('exit', stop)
    options.signal?.addEventListener('abort', interrupt, { once: true })
    try {
      const [exit, signal] = await once(child, 'close')
      if (exit !== 0 || !passed)
        throw new Error(`DSH Web ${stage} failed (${signal ?? exit})\n${diagnostic(transcript)}`)
    } finally {
      clearTimeout(timeout)
      process.off('exit', stop)
      options.signal?.removeEventListener('abort', interrupt)
    }
  }
  try {
    await mkdir(home, { mode: 0o700 })
    await mkdir(dshHome, { mode: 0o700 })
    await writeFile(
      join(dir, 'fixture.json'),
      JSON.stringify({
        user: userInfo().username,
        purpose: 'isolated DSH Web',
        created: new Date(),
        pid: process.pid,
      }),
      { mode: 0o600 },
    )
    if (plugin) await launch('register')
    if (options.signal?.aborted) return
    await launch(plugin ? 'plugin' : 'bare')
    if (options.relaunch && !options.signal?.aborted) await launch(plugin ? 'restart' : 'resume')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
