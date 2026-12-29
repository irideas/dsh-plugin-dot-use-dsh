import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { connect, structured } from './client.ts'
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
    let job: Data = {}
    for (let attempt = 0; attempt < 140; attempt++) {
      await wait(100)
      const page = await client.callTool({ name: 'harness_get_task', arguments: { job_id } })
      job = page.structuredContent ?? {}
      if (!['accepted', 'running', 'starting'].includes(job.status)) break
    }
    assert.equal(job.status, 'completed', JSON.stringify(job))
    assert.equal(job.result.text, 'offline response')
  } finally {
    await client.close()
  }
}
