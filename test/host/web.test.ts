import test from 'node:test'
import { runFixture } from './fixture.ts'

test(
  'A01 A03 A05 A07 A12 A13 A14: real DSH Web, installed bundle, MCP HTTP, synthetic model and cold continuation',
  { timeout: 280000 },
  async () => {
    await runFixture(new URL('./workflow.ts', import.meta.url), {
      relaunch: true,
      packageDir: process.env.DOT_TEST_PACKAGE_DIR,
    })
  },
)
