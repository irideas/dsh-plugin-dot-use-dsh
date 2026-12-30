import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createNativeHost, inject, listenNative } from '../../src/dsh/index.ts'
import { installGuard } from '../../src/guard/index.ts'
import type { Data, Job, Binding } from '../../src/types.ts'

export async function fixtureScenario({ ctx, workspaceId, root, requests, stage, dshHome }: Data) {
  for (const name of inject) assert.ok(ctx.get(name), name)
  const uninstall = await installGuard(ctx)
  const notified = new Set<string>()
  const detach = listenNative(ctx, (id) => notified.add(id))
  try {
    const host = createNativeHost(ctx)
    const b: Binding = {
      id: workspaceId,
      root,
      name: 'Demo',
      kind: 'workspace',
      allowedModels: ['fixture-default', 'fixture-alt'],
    }
    const job = {
      session_id: 'session-' + randomUUID(),
      workspace_id: workspaceId,
      rpc_id: randomUUID(),
      model_id: 'fixture-alt',
      effort: 'high',
    } as Job
    async function finished(j: Job) {
      for (let i = 0; i < 150; i++) {
        const o = await host.observe(b, j)
        if (!['starting', 'running', 'cancel_requested'].includes(o.status!)) return o
        await wait(35)
      }
      throw new Error('never completed')
    }
    const before = ctx.agentDefaultModel.currentSelection()
    const state = join(dshHome, 'probe-session.json')
    if (stage === 'resume') {
      const cold = JSON.parse(await readFile(state, 'utf8'))
      assert.equal(ctx.agents.get(cold.session_id), undefined)
      const result = await host.observe(b, cold)
      assert.deepEqual(result.turns, [2])
      assert.equal(result.status, 'completed')
      assert.equal(result.persisted, true)
      const recovered = await host.readResult!(b, { ...cold, ...result }, { mode: 'tail', max_bytes: 12 })
      assert.equal(recovered.turn, 2)
      assert.equal(recovered.message_seq, result.result!.message_seq)
      assert.equal(recovered.text, 'acknowledged')
      const page = await host.readSession(b, cold.session_id, {})
      assert.equal(page.items.length, 4)
      const coldList = await host.listSessions(b, { query: 'Independent title' })
      assert.equal(coldList.items[0]?.session_id, cold.session_id)
      const hits = await host.searchMessages(b, { query: 'lookup' })
      assert.deepEqual(
        hits.items.map((hit: Data) => hit.excerpt),
        ['Trace lookup 74', 'Trace lookup 73'],
      )
      assert.equal(ctx.agents.get(cold.session_id), undefined)
      assert.equal(requests.length, 0)
      const resume = { ...cold, parent_rpc_id: cold.rpc_id, rpc_id: randomUUID() }
      await host.prompt(b, resume, 'Resumed after restart')
      assert.deepEqual((await finished(resume)).turns, [3])
      assert.equal(requests.find((r: Data) => r.tools?.length)?.model, 'fixture-alt')
      assert.deepEqual(ctx.agentDefaultModel.currentSelection(), before)
      return
    }
    await host.verify(b, true)
    const catalog = await host.listModels(b, {})
    assert.deepEqual(catalog.items.map((m: Data) => m.model_id).sort(), ['fixture-alt', 'fixture-default'])
    await assert.rejects(host.create(b, { ...job, effort: 'invalid' }), { code: 'MODEL_UNAVAILABLE' })
    await assert.rejects(host.create({ ...b, allowedModels: ['fixture-default'] }, job), {
      code: 'MODEL_UNAVAILABLE',
    })
    await host.create(b, job)
    assert.equal(ctx.agents.get(job.session_id).model.current().model, 'fixture-alt')
    await assert.rejects(host.prompt(b, job, ' '), { code: 'INVALID_ARGUMENT' })
    await host.prompt(b, job, 'Trace lookup 73')
    const result = await finished(job)
    assert.equal(result.status, 'completed', JSON.stringify(result))
    assert.equal(result.result?.text, 'fixture host acknowledged')
    assert.equal(result.result?.model_id, 'fixture-alt')
    assert.ok(result.result!.message_seq < result.seq!)
    assert.equal(result.result!.total_bytes, Buffer.byteLength(result.result!.text))
    assert.equal(result.result!.preview_truncated, false)
    const first = { ...job, ...result }
    const answer = await host.readResult!(b, first, {})
    assert.equal(answer.revision, result.result!.content_revision)
    assert.equal(answer.text, result.result!.text)
    const exact = await host.readSession(b, job.session_id!, {
      message_seq: answer.message_seq,
      content_mode: 'tail',
      max_bytes: 12,
    })
    assert.equal(exact.revision, answer.revision)
    assert.equal(exact.text, 'acknowledged')
    await assert.rejects(host.readResult!({ ...b, kind: 'context' }, first, {}), {
      code: 'SCOPE_DENIED',
    })
    await assert.rejects(host.readResult!(b, { ...first, workspace_id: 'elsewhere' }, {}), {
      code: 'BINDING_CHANGED',
    })
    assert.deepEqual(result.turns, [1])
    assert.equal(result.persisted, true)
    const infer = requests.find((req: Data) => req.tools?.length)
    assert.ok(infer)
    assert.equal(infer.model, 'fixture-alt')
    assert.equal(infer.reasoning_effort, 'high')
    assert.deepEqual(infer.tools.map((t: Data) => t.function.name).sort(), [
      'ask_user_question',
      'edit',
      'list',
      'read',
      'run_tests',
      'write',
    ])
    await ctx.sessionController.rename({ sessionId: job.session_id, title: 'Independent title' })
    const list = await host.listSessions(b, { query: 'Independent title' })
    assert.ok(list.items.some((m: Data) => m.session_id === job.session_id))
    const search = await host.searchMessages(b, { query: 'lookup 73' })
    assert.equal(search.items[0]?.session_id, job.session_id)
    const history = await host.readSession(b, job.session_id!, { limit: 1 })
    assert.equal(history.items[0].text, result.result?.text)
    assert.equal(history.next_offset, 1)
    await assert.rejects(host.readSession(b, 'wrong', {}), { code: 'NOT_FOUND' })
    await assert.rejects(host.readSession({ ...b, kind: 'context' }, job.session_id!, {}), {
      code: 'SCOPE_DENIED',
    })
    const next = { ...job, parent_job_id: 'first', parent_rpc_id: job.rpc_id, rpc_id: randomUUID() }
    await host.prompt(b, next, 'Trace lookup 74')
    const second = { ...next, ...(await finished(next)) }
    assert.deepEqual(second.turns, [2])
    assert.deepEqual(await host.readResult!(b, first, {}), answer)
    const latest = await host.readResult!(b, second, {})
    assert.equal(latest.turn, 2)
    assert.notEqual(latest.revision, answer.revision)
    assert.notEqual(latest.message_seq, answer.message_seq)
    await assert.rejects(host.readResult!(b, { ...first, rpc_id: second.rpc_id }, {}), {
      code: 'RESULT_UNAVAILABLE',
    })
    await assert.rejects(host.readResult!(b, first, { revision: latest.revision }), {
      code: 'REVISION_CHANGED',
    })
    await assert.rejects(
      host.readResult!(b, first, {
        cursor: (await host.readResult!(b, second, { max_bytes: 10 })).next_cursor,
      }),
      { code: 'REVISION_CHANGED' },
    )
    assert.deepEqual((await host.observe(b, job)).turns, [1])
    const firstPage = await host.searchMessages(b, { query: 'lookup', limit: 1 })
    const secondPage = await host.searchMessages(b, {
      query: 'lookup',
      limit: 1,
      cursor: firstPage.next_cursor,
    })
    assert.deepEqual(
      [firstPage.items[0].excerpt, secondPage.items[0].excerpt],
      ['Trace lookup 74', 'Trace lookup 73'],
    )
    await assert.rejects(host.searchMessages(b, { query: 'unrelated', cursor: firstPage.next_cursor }), {
      code: 'REVISION_CHANGED',
    })
    await assert.rejects(host.readSession({ ...b, root: b.root + '/other' }, job.session_id!, {}), {
      code: 'BINDING_CHANGED',
    })
    await assert.rejects(host.verify({ ...b, kind: 'context' }, true), { code: 'SCOPE_DENIED' })
    await assert.rejects(host.verify({ ...b, permissionPreset: 'danger-full-access' }, true), {
      code: 'SCOPE_DENIED',
    })
    await assert.rejects(host.prompt(b, { ...next, rpc_id: randomUUID() }, 'stale'), { code: 'SHARED_TURN' })
    assert.deepEqual(ctx.agentDefaultModel.currentSelection(), before)
    const development = {
      ...job,
      session_id: 'session-' + randomUUID(),
      rpc_id: randomUUID(),
    }
    await host.create(b, development)
    await host.prompt(b, development, 'DOT_CALC_FIX')
    const devResult = await finished(development)
    assert.equal(devResult.status, 'completed', JSON.stringify(devResult))
    assert.deepEqual(
      devResult.checks?.map((check) => check.exit_code),
      [1, 0],
    )
    assert.deepEqual(
      devResult.checks?.[1].files.map((f) => f.path),
      ['calculator.js', 'test.js'],
    )
    assert.deepEqual(
      devResult.result?.tool_writes.map((f) => f.path),
      ['calculator.js', 'test.js'],
    )
    const delivered = await host.readResult!(b, { ...development, ...devResult }, {})
    assert.equal(delivered.text, 'fixture completed first turn')
    assert.ok(delivered.message_seq > devResult.checks!.at(-1)!.seq)
    const devHistory = await host.readSession(b, development.session_id, {})
    assert.ok(devHistory.items.some((item) => item.tool === 'run_tests'))
    assert.ok(notified.has(job.session_id!))
    const ask = async () => {
      const current = {
        ...job,
        session_id: 'session-' + randomUUID(),
        connection_id: 'fixture',
        job_id: randomUUID(),
        attempt_id: randomUUID(),
        rpc_id: randomUUID(),
      }
      await host.create(b, current)
      await host.prompt(b, current, 'DOT_CALC_ASK')
      const observed = await finished(current)
      assert.equal(observed.status, 'waiting_input', JSON.stringify(observed))
      assert.equal(observed.interactions?.length, 1)
      const question = observed.interactions![0]
      assert.equal(question.channel, 'dot')
      assert.ok(Date.parse(question.expires_at) > Date.now())
      assert.deepEqual(
        question.questions.map((q: Data) => q.id),
        ['format', 'theme', 'note'],
      )
      assert.equal(question.questions[1].multiSelect, true)
      const args = {
        job_id: current.job_id,
        interaction_id: question.interaction_id,
        answers: [
          { id: 'format', selected: ['PDF'] },
          { id: 'theme', selected: ['Blue', 'Red'] },
          { id: 'note', selected: [], custom: 'Include table' },
        ],
      }
      return { current, args }
    }
    const [left, right] = await Promise.all([ask(), ask()])
    const answerQuestion = (j: Job, args: Data, allowed = true) =>
      host.answerQuestion!(b, j, args, () => allowed)
    assert.notEqual(left.args.interaction_id, right.args.interaction_id)
    assert.ok(
      ctx.typertGateway
        .getPendingRemoteEvents()
        .some((e: Data) => e.agentId === left.current.session_id && e.event === 'user-questions/request'),
    )
    await assert.rejects(answerQuestion(left.current, { ...right.args, job_id: left.current.job_id }), {
      code: 'INTERACTION_EXPIRED',
    })
    for (const key of ['attempt_id', 'connection_id'])
      await assert.rejects(answerQuestion({ ...left.current, [key]: randomUUID() }, left.args), {
        code: 'INTERACTION_EXPIRED',
      })
    await assert.rejects(answerQuestion(left.current, left.args, false), { code: 'SCOPE_DENIED' })
    const [format, theme, note] = left.args.answers
    for (const answers of [
      [format, theme],
      [format, theme, format],
      [format, theme, { ...note, custom: ' ' }],
      [{ ...format, selected: ['DOCX'] }, theme, note],
      [{ ...format, selected: ['HTML', 'PDF'] }, theme, note],
      [format, { ...theme, selected: ['Red', 'Red'] }, note],
      [format, theme, { ...note, intent: 'approval' }],
    ])
      await assert.rejects(answerQuestion(left.current, { ...left.args, answers }), {
        code: 'INVALID_ARGUMENT',
      })
    assert.deepEqual(await answerQuestion(left.current, left.args), {
      interaction_id: left.args.interaction_id,
      accepted: true,
      applied: false,
    })
    assert.equal((await host.observe(b, right.current)).status, 'waiting_input')
    const done = await finished(left.current)
    assert.equal(done.status, 'completed', JSON.stringify(done))
    assert.deepEqual(done.turns, [1])
    assert.equal(
      done.result?.question_receipts?.[0]?.interaction_id,
      left.args.interaction_id,
      JSON.stringify(done),
    )
    assert.equal(done.result?.question_receipts?.[0]?.channel, 'dot')
    assert.equal(done.result?.question_receipts?.[0]?.applied, true)
    assert.ok(
      requests.some((r: Data) =>
        r.messages.some(
          (m: Data) =>
            m.role === 'tool' &&
            m.content?.includes('Include table') &&
            !m.content.includes(left.args.interaction_id),
        ),
      ),
    )
    await assert.rejects(answerQuestion(left.current, left.args), { code: 'INTERACTION_EXPIRED' })
    await host.cancel(b, right.current)
    for (let n = 0; n < 100 && ctx.agents.get(right.current.session_id).status !== 'idle'; n++) await wait(10)
    assert.equal((await host.observe(b, right.current)).status, 'cancelled')
    await assert.rejects(answerQuestion(right.current, right.args), { code: 'INTERACTION_EXPIRED' })
    assert.equal(
      ctx.typertGateway
        .getPendingRemoteEvents()
        .some((e: Data) => [left.current.session_id, right.current.session_id].includes(e.agentId)),
      false,
    )
    const webAnswer = Promise.withResolvers<Data>()
    const stopWeb = ctx.on('user-questions/request', () => webAnswer.promise, { prepend: true })
    try {
      const web = await ask()
      webAnswer.resolve({ answers: web.args.answers })
      await ctx.agents.get(web.current.session_id).whenIdle()
      const status = await host.observe(b, web.current)
      assert.equal(status.result?.question_receipts?.[0]?.channel, 'dsh-web', JSON.stringify(status))
      await assert.rejects(answerQuestion(web.current, web.args), { code: 'INTERACTION_EXPIRED' })
    } finally {
      stopWeb()
    }
    const tamper = {
      ...job,
      model_id: undefined,
      effort: undefined,
      session_id: 'session-' + randomUUID(),
      rpc_id: randomUUID(),
    }
    await host.create(b, tamper)
    const original = ctx.agents.get(tamper.session_id).model.current()
    assert.equal(original.model, 'fixture-default')
    assert.equal(original.reasoningEffort, 'medium')
    ctx.agents.get(tamper.session_id).model.select({ ...original, reasoningEffort: 'high' })
    await assert.rejects(host.prompt(b, tamper, 'changed before dispatch'), { code: 'MODEL_UNAVAILABLE' })
    const midTurn = { ...development, session_id: 'session-' + randomUUID(), rpc_id: randomUUID() }
    await host.create(b, midTurn)
    let tripped = false
    const off = ctx.on(
      'agent/pre-step',
      async ({ agent, step, modelSelection }, next) => {
        if (agent.id === midTurn.session_id && step === 2) {
          tripped = true
          agent.model.select({ ...modelSelection, reasoningEffort: 'medium' })
        }
        return next()
      },
      { prepend: true },
    )
    const previousCount = requests.length
    try {
      await host.prompt(b, midTurn, 'DOT_CALC_DENY')
      const refused = await finished(midTurn)
      assert.equal(tripped, true)
      assert.equal(refused.status, 'failed', JSON.stringify(refused))
      assert.deepEqual(
        requests
          .slice(previousCount)
          .filter((r) => r.tools?.length)
          .map((r) => r.reasoning_effort),
        ['high'],
      )
    } finally {
      off()
    }
    const stop = { ...job, session_id: 'session-' + randomUUID(), rpc_id: randomUUID() }
    await host.create(b, stop)
    await writeFile(state, JSON.stringify(next))
    await host.prompt(b, stop, 'DOT_CANCEL_WAIT')
    for (let n = 0; n < 30 && !(await host.observe(b, stop)).turns?.length; n++) await wait(5)
    const foreignId = randomUUID()
    await ctx.sessionController.prompt(
      {
        sessionId: stop.session_id,
        requestId: foreignId,
        mode: 'queue',
        content: [{ type: 'text', text: 'Leave this queued Web input intact' }],
      },
      AbortSignal.timeout(5000),
    )
    const queueTarget = { ...stop, rpc_id: randomUUID() }
    await ctx.sessionController.prompt(
      {
        sessionId: stop.session_id,
        requestId: queueTarget.rpc_id,
        mode: 'queue',
        content: [{ type: 'text', text: 'Cancel only this queued input' }],
      },
      AbortSignal.timeout(5000),
    )
    await assert.rejects(host.cancel(b, { ...stop, rpc_id: randomUUID() }), { code: 'EXECUTION_UNKNOWN' })
    const queueRemoval = await host.cancel(b, queueTarget)
    assert.equal(queueRemoval.status, 'cancelled', JSON.stringify(queueRemoval))
    assert.equal(queueRemoval.stage, 'queue_removed')
    assert.equal((await host.observe(b, stop)).status, 'running')
    await host.cancel(b, stop)
    const cancelled = await finished(stop)
    assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
    const agent = ctx.agents.get(stop.session_id)
    using stopped = await ctx.sessionQuery.observeSession(stop.session_id, { projectionMode: 'none' })
    assert.ok(
      [...agent.inbox.nextTurn, ...agent.inbox.nextStep].some((m) => m.source?.rpcId === foreignId) ||
        stopped.events.some((e) => e.type === 'user/message' && e.data.source?.rpcId === foreignId),
    )
  } finally {
    detach()
    await uninstall()
  }
}
