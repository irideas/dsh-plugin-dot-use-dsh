import { runFixture } from '../test/host/fixture.ts'
const start = performance.now()
await runFixture(new URL('../test/host/long.ts', import.meta.url), { long: true, timeoutMs: 180000 })
console.log(
  'DSH Web + synthetic model: disconnected and resumed after 120 s, one input, one completed turn.',
  Math.round((performance.now() - start) / 1000),
  's total',
)
