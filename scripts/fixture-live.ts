import { localModelGate } from './fixture-openai.ts'
import { runFixture } from '../test/host/fixture.ts'
import { realpathSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
const [model, output] = process.argv.slice(2)
if (!model || !output || !process.env.OPENAI_API_KEY)
  throw Error('Requires authorized OPENAI_API_KEY, model and private trace directory')
const dir = realpathSync(output)
if (dir !== resolve(output) || statSync(dir).mode & 0o077 || statSync(dir).uid !== process.getuid?.())
  throw Error('Unsafe evidence directory')
const gate = await localModelGate('env:OPENAI_API_KEY', model, 12)
try {
  await runFixture(new URL('../test/host/live.ts', import.meta.url), {
    live: gate.live,
    timeoutMs: 300000,
    evalTrace: dir,
  })
  console.log('isolated DSH Web/MCP real model calculation passed; Dot not involved')
} finally {
  console.log(JSON.stringify({ model, attempts: gate.calls(), statuses: gate.statuses() }))
  gate.close()
}
