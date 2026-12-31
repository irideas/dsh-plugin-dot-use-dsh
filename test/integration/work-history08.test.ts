import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { delivery } from '../../src/admin/delivery.ts'
import { History } from '../../src/admin/history.ts'
import type { ArtifactRead } from '../../src/admin/panel-types.ts'
import { Runtime } from '../../src/host/runtime.ts'
import { pin } from '../../src/policy/config.ts'
import { contentMeta, contentPage } from '../../src/results/content.ts'
import { Fault, type Data, type NativeHost } from '../../src/types.ts'
import { workCopyLimit, workEvidence, workFullText } from '../../client/records.ts'

function fixture(t: TestContext, overrides: Partial<NativeHost> = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dot-history-')))
  const root = join(dir, 'demo')
  mkdirSync(root)
  const rt = new Runtime(
    {
      stateDir: join(dir, 'state'),
      enabled: true,
      port: 0,
      admission: true,
      credentialRef: 'DOT_USE_DSH_TOKEN',
      connectionId: 'local',
      workspaceBindings: [{ id: 'demo', name: 'demo', root, kind: 'workspace' }],
    },
    { async verify() {}, ...overrides } as NativeHost,
  )
  t.after(async () => {
    await rt.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { journal: j, access } = rt
  const submit = (request_id: string, extra: Data = {}) =>
    j.submit(access, {
      workspace_id: 'demo',
      binding_key: pin(root),
      task: request_id,
      request_id,
      ...extra,
    })
  const detail = (workId: string, extra: Data = {}) =>
    new History(rt, 'work.detail', { id: access.connectionId, revision: 'one', workId, ...extra }).detail()
  return { rt, j, access, submit, detail }
}

test('missing plan slots, pending roots and multiple queued follow-ups stay distinct', async (t) => {
  const { j, rt, access, submit, detail } = fixture(t)
  const { work_id, job_id } = submit('root', { expected_jobs: 2 })
  const view = () => detail(work_id).work
  assert.deepEqual([view().pending, view().missing, view().queued, view().group], [1, 1, 0, 'pending'])
  j.claim(job_id)
  j.observe(job_id, { status: 'running' })
  const follow = (id: string) =>
    submit(id, { job_id, mode: 'queue', expected_work_revision: view().revision })
  const a = follow('a'),
    b = follow('b')
  assert.deepEqual([view().running, view().queued, view().rootCount, view().missing], [1, 2, 1, 1])
  const tail = detail(work_id).items[0]
  assert.equal(tail.parentJobId, job_id)
  assert.equal(tail.queuedAfter, a.job_id)
  assert.equal(tail.currentJobId, job_id)
  j.cancel(access, { job_id: b.job_id, request_id: 'drop' })
  j.observe(job_id, { status: 'completed' })
  assert.deepEqual([view().pending, view().queued, view().group], [0, 1, 'pending'])
  assert.equal(detail(work_id).items[0].currentJobId, a.job_id)
  j.claim(a.job_id)
  j.observe(a.job_id, { status: 'completed' })
  await rt.call('harness_archive_task', { job_id: a.job_id, archived: true, request_id: 'archive' })
  assert.deepEqual([view().queued, view().group, view().groupFinished], [0, 'missing', false])
  const old = detail(work_id, { query: job_id, limit: 1 }).items[0]
  assert.equal(old.jobId, job_id)
  assert.equal(old.currentJobId, a.job_id)
  assert.equal(old.currentArchived, true)
  const current = detail(work_id, { query: old.currentJobId, limit: 1 }).items[0]
  assert.equal(current.archived, true)
  assert.equal(current.rootJobId, job_id)
  const listed = await rt.call('harness_list_tasks', { work_id })
  assert(!listed.items.some((v: Data) => v.job_id === a.job_id))
  assert.equal(listed.items[0].current_job_id, a.job_id)
  assert.equal(listed.items[0].current_archived, true)
  assert.ok(listed.guidance.some((v: Data) => v.action === 'harness_get_task' && v.args.job_id === a.job_id))
  const task = await rt.call('harness_get_task', { job_id })
  assert.equal(task.current_job_id, a.job_id)
  assert.equal(task.current_archived, true)
  assert.equal(task.guidance[0].args.job_id, a.job_id)
  const head = await rt.call('harness_overview', { work_id })
  assert.equal(head.roots[0].job_id, a.job_id)
  assert.equal(head.roots[0].archived, true)
  assert.equal(head.latest_job.current_job_id, a.job_id)
  assert.equal(head.latest_job.current_archived, true)
  await assert.rejects(
    rt.call('harness_followup_task', {
      job_id,
      task: 'continue',
      request_id: 'obsolete',
      expected_work_revision: head.work_revision,
    }),
    (error: Fault) => {
      assert.equal(error.code, 'REVISION_CHANGED')
      assert.equal(error.details.current_job_id, a.job_id)
      assert.equal(error.details.guidance[0].args.job_id, a.job_id)
      return true
    },
  )
  assert.equal(j.list(access, { request_id: 'obsolete' }).items.length, 0)
  assert.equal(head.missing, 1)
  assert.equal(head.phase, 'pending')
  assert.equal(head.guidance[0].action, 'harness_list_tasks')
})

test('summaries disclose omission and detail reads saved redacted decisions with their sources', (t) => {
  const { j, access, submit, detail } = fixture(t)
  const objective = '完整目标'.repeat(190)
  const rationale = '原因'.repeat(260)
  const saved = submit('first', {
    context_update: { objective, rationale, constraints: ['read only'], source_ref: 'team-note' },
  })
  const head = j.overview(access, { work_id: saved.work_id })
  assert.equal(head.objective_truncated, true)
  assert.equal(head.decisions_truncated, true)
  assert.equal(head.objective_source, 'first')
  assert.equal(head.decisions.find((d: Data) => d.kind === 'rationale').truncated, true)
  const info = detail(saved.work_id)
  assert.equal(info.originalObjective, objective)
  assert.equal(info.originalSource, 'team-note')
  assert.equal(info.decisions.find((d) => d.kind === 'rationale')?.text, rationale)
  assert.ok(
    info.decisions.every((d) => d.revision === 1 && d.source === 'first' && d.suppliedRef === 'team-note'),
  )
  assert.equal(info.decisionsTruncated, false)
  j.claim(saved.job_id)
  j.observe(saved.job_id, { status: 'completed' })
  for (let i = 0; i < 2; i++) {
    const more = submit('more-' + i, {
      work_id: saved.work_id,
      expected_work_revision: detail(saved.work_id).work.revision,
      context_update: {
        constraints: Array.from({ length: 12 }, (_, n) => 'rule-' + i + '-' + n),
        source_ref: 'https://example.invalid/note',
      },
    })
    j.claim(more.job_id)
    j.observe(more.job_id, { status: 'completed' })
  }
  const many = detail(saved.work_id)
  assert.equal(many.decisions.length, 20)
  assert.equal(many.decisionsTruncated, true)
  assert.equal(many.originalObjective, objective)
  assert.equal(many.decisions[0].suppliedRef, '[url]')
  const fallback = submit('fallback', { task: 'a'.repeat(155) })
  j.claim(fallback.job_id)
  j.observe(fallback.job_id, { status: 'completed' })
  assert.equal(detail(fallback.work_id).originalObjective, undefined)
  assert.equal(detail(fallback.work_id).work.objectiveTruncated, true)
  j.db.exec("UPDATE jobs SET data=json_remove(data,'$.objective_truncated')")
  j.rebuild()
  assert.equal(detail(fallback.work_id).work.objectiveTruncated, true)
  assert.equal(detail(fallback.work_id).work.objective.length, 120)
})

test('recorded test status, executed snapshot and delivery match are independent', (t) => {
  const { j, submit, detail } = fixture(t)
  const { work_id, job_id } = submit('run')
  j.claim(job_id)
  const test = { source: 'tool', tool: 'run_tests', exit_code: 0, status: 'passed' }
  j.observe(job_id, {
    status: 'completed',
    result: { revision: 'delivery' },
    checks: [
      { ...test, seq: 1, revision: 'old', source_revision: 'old', matches_delivery: false },
      {
        ...test,
        seq: 2,
        revision: 'delivery',
        source_revision: 'files',
        matches_delivery: true,
        status: 'failed',
      },
      { ...test, seq: 3, revision: 'delivery' },
      { ...test, seq: 4, tool: 'shell', isolated: true, matches_delivery: false },
    ],
  })
  const job = detail(work_id).items[0]
  const [old, matched, unknown, isolated] = job.checks
  assert.equal(old.status, 'passed')
  assert.equal(old.sourceRevision, 'old')
  assert.match(workEvidence(old, job.revision), /未匹配/)
  assert.equal(matched.sourceRevision, 'files')
  assert.equal(matched.status, 'failed')
  assert.equal(matched.exitCode, 0)
  assert.match(workEvidence(matched, job.revision), /一致/)
  assert.match(workEvidence(matched, 'new'), /未核实/)
  assert.match(workEvidence(unknown, job.revision), /未核实/)
  assert.match(workEvidence(isolated, job.revision), /隔离/)
})

test('answer retry checks a pending or resolved receipt without a second host call', async (t) => {
  let calls = 0
  const { j, rt, submit } = fixture(t, {
    async answerQuestion(_b, _j, p) {
      calls++
      if (p.interaction_id === 'pending') throw new Fault('HOST_UNAVAILABLE')
      return { accepted: true, applied: false, interaction_id: p.interaction_id }
    },
  })
  for (const id of ['accepted', 'pending']) {
    const { job_id } = submit(id)
    j.claim(job_id)
    j.observe(job_id, {
      status: 'waiting_input',
      interactions: [
        {
          interaction_id: id,
          channel: 'dot',
          kind: 'question',
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        },
      ],
    })
    const payload = {
      jobId: job_id,
      requestId: 'answer-' + id,
      interactionId: id,
      answers: [{ id: 'q1', selected: ['one'] }],
    }
    const attempt = (p = payload) => delivery(rt, 'question.answer', p)
    if (id === 'accepted') {
      assert.equal((await attempt()).accepted, true)
      j.observe(job_id, { status: 'running' })
    } else await assert.rejects(attempt(), { code: 'HOST_UNAVAILABLE' })
    const replay = await attempt()
    assert.equal(replay.state, id)
    assert.equal(replay.requestId, payload.requestId)
    assert.equal(replay.accepted, id === 'accepted')
    await assert.rejects(attempt({ ...payload, requestId: id + '-new' }), { code: 'INTERACTION_EXPIRED' })
    await assert.rejects(attempt({ ...payload, answers: [{ id: 'q1', selected: ['two'] }] }), {
      code: 'ID_CONFLICT',
    })
  }
  assert.equal(calls, 2)
})

test('full copy reads contiguous UTF-8 bytes, refusing wrong identity, gaps and incomplete pages', async (t) => {
  const text = '正文🙂'.repeat(2700) + 'end'
  const meta = contentMeta(text, 'fixed')
  const { rt, j, submit } = fixture(t, {
    async readResult(_b, _j, args) {
      return contentPage(text, 'fixed', args)
    },
  })
  const { job_id: jobId } = submit('essay')
  j.claim(jobId)
  j.observe(jobId, {
    status: 'completed',
    result: { content_revision: meta.revision, total_bytes: meta.total_bytes },
  })
  const item = (await delivery(rt, 'artifacts.page', { jobId })).items[0]
  const read = (offset: number) =>
    delivery(rt, 'artifact.read', {
      jobId,
      artifactId: item.artifactId,
      artifactRevision: item.revision,
      offset,
    }) as Promise<ArtifactRead>
  assert.equal(await workFullText(item, item.bytes, read), text)
  for (const patch of [
    { artifactId: 'other' },
    { revision: 'later' },
    { total: 12 },
    { availability: 'unavailable' },
    { start: 7 },
    { end: 1 },
    { nextOffset: undefined },
    { nextOffset: 0 },
    { text: 'short' },
  ]) {
    await assert.rejects(
      workFullText(item, item.bytes, async (offset) => ({
        ...(await read(offset)),
        ...(offset > 0 ? patch : {}),
      })),
      /REVISION_CHANGED/,
    )
  }
  await assert.rejects(workFullText(item, workCopyLimit + 1, read), /LIMIT_EXCEEDED/)
  await assert.rejects(workFullText(item, item.bytes - 1, read), /REVISION_CHANGED/)
  const abort = new AbortController()
  let reads = 0
  await assert.rejects(
    workFullText(
      item,
      item.bytes,
      async (offset) => {
        reads++
        abort.abort()
        return read(offset)
      },
      abort.signal,
    ),
    { name: 'AbortError' },
  )
  assert.equal(reads, 1)
})

test('admin answer cannot forward an approval, a Web-only question or an expired interaction', async (t) => {
  let calls = 0
  const { j, rt, submit } = fixture(t, {
    async answerQuestion() {
      calls++
      throw new Error('unexpected dispatch')
    },
  })
  const { job_id: jobId } = submit('restricted')
  j.claim(jobId)
  const valid = new Date(Date.now() + 60_000).toISOString()
  j.observe(jobId, {
    status: 'waiting_input',
    interactions: [
      { kind: 'approval', interaction_id: 'approve', channel: 'dot', expires_at: valid },
      { kind: 'question', interaction_id: 'web', channel: 'dsh-web', expires_at: valid },
      { kind: 'question', interaction_id: 'expired', channel: 'dot', expires_at: new Date(0).toISOString() },
    ],
  })
  for (const interactionId of ['approve', 'web', 'expired']) {
    await assert.rejects(
      delivery(rt, 'question.answer', {
        jobId,
        requestId: 'reply-' + interactionId,
        interactionId,
        answers: [{ id: 'query', selected: ['one'] }],
      }),
      { code: interactionId === 'expired' ? 'INTERACTION_EXPIRED' : 'SCOPE_DENIED' },
    )
  }
  assert.equal(calls, 0)
})
