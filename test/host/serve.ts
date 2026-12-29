import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { connect } from './client.ts'
import assert from 'node:assert/strict'
import type { Data } from '../../src/types.ts'

export async function fixtureScenario({ endpoint, token, dshHome }: Data) {
  const client = await connect(endpoint, token)
  try {
    const { tools } = await client.listTools()
    assert.equal(tools.length, 19)
    const health = await client.callTool({ name: 'harness_status', arguments: {} })
    assert(!health.isError)
  } finally {
    await client.close()
  }
  await writeFile(join(dirname(dshHome), 'mcp-token'), token, { mode: 0o600, flag: 'wx' })
  await new Promise<void>((resolve) => {
    process.once('message', (msg) => {
      if (msg === 'stop') resolve()
    })
    process.once('disconnect', resolve)
    process.send?.({ port: Number(new URL(endpoint).port) })
  })
}
