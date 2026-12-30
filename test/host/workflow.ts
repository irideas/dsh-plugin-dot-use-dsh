import assert from 'node:assert/strict'
import { completedTask, connect, jsonResource, structured } from './client.ts'
import type { Data } from '../../src/types.ts'
import { runTests } from '../../src/guard/test-runner.ts'
import { pinRoot } from '../../src/guard/files.ts'

export async function fixtureScenario({ stage, ctx, endpoint, token, workspaceId, root, requests }: Data) {
  const client = await connect(endpoint, token)
  const selection = () => ctx.get('agentDefaultModel').currentSelection()
  const before = selection()
  assert.equal(before.model, 'fixture-default')
  assert.equal(before.reasoningEffort, 'medium')
  const tools = await client.listTools()
  assert.equal(tools.tools.length, 24)
  async function call(short: string, params: Data = {}, expectedError?: string): Promise<Data> {
    const name = 'harness_' + short
    const result = await client.callTool({ name, arguments: params })
    const data = structured(result)
    assert.ok(data, name + ' missing structured result')
    assert.equal(Boolean(result.isError), Boolean(expectedError), name + ' ' + JSON.stringify(data))
    if (expectedError) assert.equal(data.code, expectedError, name)
    if (['start_task', 'review_delivery', 'list_changes', 'read_result'].includes(short) && !expectedError) {
      const links = result.content.filter((c) => c.type === 'resource_link')
      assert.deepEqual(
        links.map((c) => c.uri),
        [data, ...(data.items ?? [])].map((v) => v.uri).filter(Boolean),
      )
    }
    return data
  }
  const workspace = { workspace_id: workspaceId }
  const firstTask = {
    ...workspace,
    request_id: 'first-fix',
    task: 'DOT_CALC_FIX 修复计算器加法，补充测试并运行',
    context_update: { objective: '计算器加法修复', constraints: ['暂不发布'] },
    model_id: 'fixture-alt',
    effort: 'high',
  }
  const finish = (job_id: string) => completedTask(client, job_id)
  async function independent(job: Data) {
    const rerun = await runTests(await pinRoot(root), AbortSignal.timeout(5000), () => {})
    assert.equal(rerun.exit_code, 0)
    const last = job.checks.findLast((c: Data) => c.tool === 'run_tests')
    assert.equal(last.exit_code, 0)
    assert.equal(last.matches_delivery, true)
    assert.equal(last.revision, job.result.revision)
    assert.equal(last.source_revision, rerun.revision)
    assert.ok(!('acceptance' in job))
  }
  try {
    const status = await call('status')
    assert.equal(status.tool_count, 24)
    assert.equal(status.host_available, true)
    assert.equal((await call('list_workspaces')).items[0].workspace_id, workspaceId)
    const models = await call('list_models', workspace)
    assert.ok(models.items.some((m: Data) => m.model_id === 'fixture-alt' && m.efforts.includes('high')))
    assert.ok(models.items.some((m: Data) => m.model_id === 'fixture-default' && m.default))
    assert.equal(requests.length, 0)
    if (stage === 'plugin') {
      await call(
        'start_task',
        { ...firstTask, request_id: 'invalid', effort: 'missing' },
        'MODEL_UNAVAILABLE',
      )
      assert.equal((await call('list_directory', workspace)).entries.length, 2)
      assert.match((await call('read_file', { ...workspace, path: 'calculator.js' })).content, /a-b/)
      assert.equal(
        (await call('search_files', { ...workspace, query: 'calculator' })).items[0].path,
        'calculator.js',
      )
      assert.equal(requests.length, 0)
      const batch = await Promise.all(Array.from({ length: 20 }, () => call('start_task', firstTask)))
      assert.equal(new Set(batch.map((x) => x.job_id)).size, 1)
      assert.equal(batch.filter((x) => !x.duplicate).length, 1)
      const { work_id, job_id } = batch[0]
      await call('start_task', { ...firstTask, task: 'another task' }, 'ID_CONFLICT')
      const first = await finish(job_id)
      assert.equal(first.notifications.event, 'work.completed')
      assert.equal(first.notifications.dot_trigger, 'unverified')
      assert.deepEqual(first.notifications.deliveries, [])
      assert.deepEqual((await call('overview', { work_id })).notifications, first.notifications)
      assert.deepEqual(
        (await call('list_tasks', { request_id: firstTask.request_id })).items[0].notifications,
        first.notifications,
      )
      assert.equal(first.result.text, 'fixture completed first turn')
      assert.deepEqual(first.turns, [1])
      assert.deepEqual(
        first.checks.filter((x: Data) => x.tool === 'run_tests').map((x: Data) => x.exit_code),
        [1, 0],
      )
      await independent(first)
      assert.deepEqual(first.result.changed.sort(), ['calculator.js', 'test.js'])
      const review = await call('review_delivery', { job_id })
      assert.deepEqual(
        review.items
          .filter((v: Data) => v.kind === 'file')
          .map((v: Data) => v.path)
          .sort(),
        ['calculator.js', 'test.js'],
      )
      assert.equal(review.items.filter((v: Data) => v.kind === 'result').length, 1)
      const { resources } = await client.listResources()
      const work = resources.find((r) => r.name === work_id)
      assert.ok(work)
      assert.equal(work.uri, batch[0].uri)
      assert.equal(work.uri, review.uri)
      const overview = await jsonResource(client, work.uri)
      assert.equal(overview.work_id, work_id)
      assert.equal(overview.latest_job.job_id, job_id)
      assert.equal(overview.work_revision, first.work_revision)
      await assert.rejects(client.readResource({ uri: work.uri.replace(work_id, 'missing') }), {
        code: -32602,
      })
      for (const row of review.items) {
        const body = await jsonResource(client, row.uri)
        assert.equal(body.job_id, job_id)
        assert.equal(body.revision, row.revision)
        assert.equal(body.has_more, false)
        const expected = await call(row.kind === 'file' ? 'read_file' : 'read_result', row.read.arguments)
        assert.equal(body.text, row.kind === 'file' ? expected.content : first.result.text)
        assert.ok(body.text.length)
        if (row.kind === 'result') assert.equal(expected.uri, row.uri)
        await assert.rejects(client.readResource({ uri: row.uri.replace(row.revision, 'wrong') }), {
          code: -32602,
        })
      }
      const changes = (await call('list_changes', { job_id, turn: 1 })).items
      assert.equal(changes.length, 2)
      const { revision, change_id, uri } = changes.find((v: Data) => v.path === 'calculator.js')
      const { diff } = await call('read_diff', { job_id, change_id, revision })
      assert.match(diff, /a\+b/)
      assert.match(diff, /a-b/)
      const patch = await jsonResource(client, uri)
      assert.equal(patch.change_id, change_id)
      assert.equal(patch.revision, revision)
      assert.equal(patch.diff, diff)
      assert.equal(patch.stale, false)
      await assert.rejects(client.readResource({ uri: uri.replace(revision, 'wrong') }), { code: -32602 })
      assert.equal(
        (await call('search_messages', { ...workspace, query: 'DOT_CALC_FIX' })).items[0].session_id,
        first.session_id,
      )
      assert.equal((await call('list_sessions', workspace)).items.length, 1)
      assert.ok(
        (await call('read_session', { session_id: first.session_id })).items.some((item: Data) =>
          item.text?.includes('DOT_CALC_FIX'),
        ),
      )
      assert.equal(requests.length, 6)
      for (const req of requests) {
        assert.equal(req.model, 'fixture-alt')
        assert.equal(req.reasoning_effort, 'high')
        assert.deepEqual(req.tools.map((tool: Data) => tool.function.name).sort(), [
          'ask_user_question',
          'edit',
          'list',
          'read',
          'run_tests',
          'write',
        ])
      }
    } else {
      const list = await call('list_tasks', { request_id: firstTask.request_id })
      assert.equal(list.items.length, 1)
      const { job_id, work_id, session_id } = list.items[0]
      const head = await call('overview', { work_id })
      assert.ok(head.decisions.some((d: Data) => d.text === '暂不发布'))
      const history = await call('search', { work_id, kinds: ['decision'], query: '暂不发布' })
      assert.ok(history.items[0].source_ref)
      assert.equal(requests.length, 0)
      const duplicate = await call('start_task', firstTask)
      assert.equal(duplicate.job_id, job_id)
      assert.equal(duplicate.duplicate, true)
      await call(
        'followup_task',
        { job_id, task: 'too old', expected_work_revision: 1, request_id: 'old' },
        'REVISION_CHANGED',
      )
      assert.equal(requests.length, 0)
      const original = await call('review_delivery', { job_id })
      const answer = original.items.find((v: Data) => v.kind === 'result')
      const tests = original.items.find((v: Data) => v.path === 'test.js')
      const testChange = (await call('list_changes', { job_id })).items.find(
        (v: Data) => v.path === 'test.js',
      )
      const oldPatch = await jsonResource(client, testChange.uri)
      assert.match((await jsonResource(client, tests.uri)).text, /zero failure/)
      const receipt = await call('followup_task', {
        job_id,
        task: 'DOT_CALC_MORE 再补一个负数用例',
        expected_work_revision: head.work_revision,
        request_id: 'more',
      })
      const hint = receipt.guidance.find((item: Data) => item.action === 'harness_get_task')
      assert.equal(hint.args.job_id, receipt.job_id)
      const second = await finish(receipt.job_id)
      assert.equal(second.session_id, session_id)
      assert.notEqual(second.job_id, job_id)
      assert.deepEqual(second.turns, [2])
      assert.equal(second.result.text, 'fixture completed follow-up')
      assert.deepEqual(second.constraints, ['暂不发布'])
      assert.ok(requests.at(-1).messages.some((msg: Data) => msg.content?.includes('暂不发布')))
      await independent(second)
      assert.equal((await call('get_task', { job_id })).stale, true)
      assert.equal((await jsonResource(client, original.uri)).latest_job.job_id, second.job_id)
      assert.equal((await jsonResource(client, answer.uri)).text, 'fixture completed first turn')
      await assert.rejects(client.readResource({ uri: tests.uri }), { code: -32602 })
      const historical = await jsonResource(client, testChange.uri)
      assert.equal(historical.stale, true)
      assert.equal(historical.diff, oldPatch.diff)
      assert.doesNotMatch(historical.diff, /negative failure/)
      const third = await finish(
        (
          await call('start_task', {
            ...workspace,
            work_id,
            expected_work_revision: second.work_revision,
            task: '核对加法边界条件',
            request_id: 'inspect',
          })
        ).job_id,
      )
      assert.notEqual(third.session_id, session_id)
      assert.equal(third.work_id, work_id)
      assert.equal((await call('list_tasks', { work_id })).items.length, 3)
      assert.deepEqual(
        requests
          .at(-1)
          .tools.map((t: Data) => t.function.name)
          .sort(),
        ['ask_user_question', 'edit', 'list', 'read', 'run_tests', 'write'],
      )
      const web = await ctx.get('sessionController').list({}, AbortSignal.timeout(5000))
      assert.deepEqual(
        new Set(web.items.map((item: Data) => item.sessionId)),
        new Set([session_id, third.session_id]),
      )
    }
    assert.deepEqual(selection(), before)
  } finally {
    await client.close()
  }
}
