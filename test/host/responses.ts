import assert from 'node:assert/strict'
import { completedTask, connect, structured } from './client.ts'
import type { Data } from '../../src/types.ts'

export async function fixtureScenario({ endpoint, token, workspaceId }: Data) {
  const client = await connect(endpoint, token)
  try {
    const first = await client.callTool({
      name: 'harness_start_task',
      arguments: { request_id: 'wire-1', task: 'Check the addition contract', workspace_id: workspaceId },
    })
    assert.ok(!first.isError, JSON.stringify(first.structuredContent))
    const job_id = structured(first).job_id
    const job = await completedTask(client, job_id)
    assert.equal(job.result.text, 'offline response')
  } finally {
    await client.close()
  }
}
