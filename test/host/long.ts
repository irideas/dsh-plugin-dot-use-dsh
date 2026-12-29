import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { connect, structured } from './client.ts'
import type { Data } from '../../src/types.ts'

export async function fixtureScenario({ ctx, endpoint, token, workspaceId, requests }: Data) {
  const first = await connect(endpoint, token)
  const request = {
    workspace_id: workspaceId,
    request_id: 'slow-01',
    task: 'DOT_SLOW_TASK find the purpose of this workspace',
  }
  const start = performance.now()
  const job = await first.callTool({ name: 'harness_start_task', arguments: request })
  assert.ok(!job.isError, JSON.stringify(job.structuredContent))
  assert.equal(structured(job).status, 'accepted')
  await first.close()
  for (let i = 0; i < 100 && !requests.length; i++) await wait(100)
  assert.equal(requests.length, 1)
  await wait(121000)
  const second = await connect(endpoint, token)
  try {
    const list = await second.callTool({
      name: 'harness_list_tasks',
      arguments: { request_id: request.request_id },
    })
    const rows = structured(list).items as Data[]
    assert.equal(rows.length, 1)
    assert.equal(rows[0].job_id, structured(job).job_id)
    let state: Data = {}
    for (let i = 0; i < 90; i++) {
      const page = await second.callTool({ name: 'harness_get_task', arguments: { job_id: rows[0].job_id } })
      state = page.structuredContent ?? {}
      if (!['running', 'starting'].includes(state.status)) break
      await wait(200)
    }
    assert.equal(state.status, 'completed', JSON.stringify(state))
    assert.ok(performance.now() - start > 120000)
    assert.equal(requests.length, 1)
    assert.deepEqual(state.turns, [1])
    const { items } = await ctx.get('sessionController').list({}, AbortSignal.timeout(5000))
    assert.ok(items.some((s: Data) => s.sessionId === state.session_id))
  } finally {
    await second.close()
  }
}
