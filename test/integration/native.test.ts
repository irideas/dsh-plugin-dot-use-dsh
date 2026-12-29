import test from 'node:test'
import { runFixture } from '../host/fixture.ts'

test(
  'DSH Web rc.5: private preset, model selection, native RPC, history, follow-up and cancellation',
  { timeout: 185000 },
  async () => {
    await runFixture(new URL('./native-probe.ts', import.meta.url), { plugin: false, relaunch: true })
  },
)
