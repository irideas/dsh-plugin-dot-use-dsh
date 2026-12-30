import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { mkdirSync, realpathSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatch } from '../../src/host/dispatch.ts'
import { Runtime } from '../../src/host/runtime.ts'
import { Fault, type Job, type NativeHost, type Observation } from '../../src/types.ts'
import { Journal } from '../../src/work/index.ts'
import { openStore } from '../../src/storage/database.ts'
import { schemaSQL } from '../../src/storage/schema.ts'

const owner = { connectionId: 'one', workspaceIds: ['training'] }
const other = { ...owner, connectionId: 'two' }
const binding = { id: 'training', root: '/example', name: '培训', kind: 'workspace' } as const
const input = { task: 'SQL', request_id: 'start', binding_key: 'pin', workspace_id: binding.id }

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'dot-use-dsh-jobs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  openStore(dir, schemaSQL).close()
  const events: string[] = []
  function open() {
    const journal = new Journal(dir)
    t.after(() => journal.close())
    journal.emit = (e) => events.push(e.name)
    return journal
  }
  return { open, events }
}

function follow(j: Journal, parent: Job, request_id: string) {
  return {
    task: '评分规则',
    request_id,
    binding_key: input.binding_key,
    job_id: parent.job_id,
    expected_work_revision: j.get(owner, parent.job_id).work_revision,
  }
}

test('B01 queue survives migration and restart, preserves FIFO and cancels one item without cancelling the active turn', async (t) => {
  const { open } = fixture(t)
  let j = open()
  const start = j.claim(j.submit(owner, input).job_id)
  const root = j.observe(start.job_id, { status: 'running', turns: [1], seq: 2 })
  const queue = (id: string) => j.submit(owner, { ...follow(j, root, id), mode: 'queue' })
  assert.throws(() => j.submit(owner, { ...follow(j, root, 'steer'), mode: 'steer' }), {
    code: 'SCOPE_DENIED',
  })
  const first = queue('first')
  const middle = queue('middle')
  const last = queue('last')
  assert.equal(first.stage, 'queued')
  assert.equal(j.overview(owner).items[0].attention_job, root.job_id)
  const cancel = { job_id: middle.job_id, request_id: 'cancel-one' }
  assert.equal(j.cancel(owner, cancel).status, 'cancelled')
  assert.equal(j.cancel(owner, cancel).duplicate, true)
  assert.throws(() => j.cancel(other, cancel), { code: 'NOT_FOUND' })
  assert.equal(j.get(owner, root.job_id).status, 'running')
  assert.throws(
    () =>
      j.db
        .prepare("UPDATE jobs SET data=json_set(data,'$.status','starting') WHERE job_id=?")
        .run(first.job_id),
    /UNIQUE/,
  )
  j.close()
  j = open()
  const prompts: Job[] = []
  let observation: Observation = { status: 'running', turns: [2] }
  const host = {
    async verify() {},
    async prompt(_b: unknown, job: Job) {
      prompts.push(job)
    },
    async observe() {
      return observation
    },
    async cancel() {
      assert.fail('unexpected native cancellation')
    },
  } as unknown as NativeHost
  const dispatch = new Dispatch(host, j, owner, 30000)
  const step = (id: string) => dispatch.step(binding, j.get(owner, id), () => true)
  await step(first.job_id)
  assert.equal(prompts.length, 0)
  j.observe(root.job_id, { status: 'completed', turns: [1], seq: 5 })
  await step(last.job_id)
  assert.equal(prompts.length, 0)
  await step(first.job_id)
  await step(last.job_id)
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].parent_rpc_id, root.rpc_id)
  assert.equal(prompts[0].session_id, root.session_id)
  observation = { status: 'completed', turns: [2] }
  await step(first.job_id)
  observation = { status: 'completed', turns: [3] }
  await step(last.job_id)
  assert.equal(prompts.length, 2)
  assert.equal(prompts[1].parent_rpc_id, prompts[0].rpc_id)
  assert.deepEqual(j.get(owner, last.job_id).turns, [3])
  assert.equal(j.active().length, 0)
})

test('B01 no queued execution after failure or unknown outcome, no re-resolution on retries', (t) => {
  const j = fixture(t).open()
  const start = j.claim(j.submit(owner, input).job_id)
  const root = j.observe(start.job_id, { status: 'running' })
  const request = {
    ...follow(j, root, 'queued'),
    mode: 'queue',
    inputs: [{ artifact_id: 'answer', revision: '1' }],
  }
  const queued = j.submit(owner, request, 'resolved text')
  assert.equal(j.replay(owner, request)?.job_id, queued.job_id)
  assert.equal(j.submit(owner, request, 'changed').duplicate, true)
  assert.match(j.get(owner, queued.job_id).task, /resolved text/)
  assert.throws(() => j.replay(owner, { ...request, inputs: [] }), { code: 'ID_CONFLICT' })
  j.observe(root.job_id, { status: 'needs_check' })
  assert.equal(j.claim(queued.job_id).stage, 'queued')
  j.observe(root.job_id, { status: 'failed' })
  assert.equal(j.claim(queued.job_id).status, 'cancelled')
  assert.equal(j.get(owner, queued.job_id).task, '')
  assert.equal(j.overview(owner).items[0].attention_job, root.job_id)
})

test('B06 archive is terminal-only, scoped, reversible, and never re-emits completion or drops history', (t) => {
  const { open, events } = fixture(t)
  const j = open()
  const root = j.claim(j.submit(owner, input).job_id)
  const archive = { job_id: root.job_id, binding_key: 'pin', request_id: 'archive' }
  assert.throws(() => j.archive(owner, archive), { code: 'BUSY' })
  j.observe(root.job_id, { status: 'completed', turns: [1], result: { text: 'answer', revision: 'v1' } })
  const before = [...events]
  assert.throws(() => j.archive(other, archive), { code: 'NOT_FOUND' })
  assert.throws(() => j.archive(owner, { ...archive, binding_key: 'wrong' }), { code: 'BINDING_CHANGED' })
  const receipt = j.archive(owner, archive)
  assert.equal(receipt.archived, true)
  assert.equal(j.archive(owner, { ...archive, request_id: 'another' }).work_revision, receipt.work_revision)
  assert.equal(j.list(owner).items.length, 0)
  assert.equal(j.list(owner, { request_id: input.request_id }).items[0].archived, true)
  assert.equal(j.list(owner, { archived: true, query: root.session_id }).items[0].job_id, root.job_id)
  assert.equal(j.overview(owner).items[0].archived, true)
  assert.equal(j.get(owner, root.job_id).result.text, 'answer')
  assert.throws(() => j.archive(owner, { ...archive, archived: false }), { code: 'ID_CONFLICT' })
  assert.equal(j.archive(owner, { ...archive, request_id: 'restore', archived: false }).archived, false)
  assert.equal(j.archive(owner, archive).duplicate, true)
  assert.equal(j.list(owner).items[0].archived, false)
  assert.equal(j.archive(owner, { ...archive, request_id: undefined }).archived, true)
  assert.deepEqual(events, before)
  const next = j.claim(j.submit(owner, follow(j, root, 'next')).job_id)
  assert.equal(next.session_id, root.session_id)
  assert.equal(j.overview(owner).items[0].archived, false)
})

test('D04/D05 reporting counts independent roots in the explicit work only and distinguishes failure from active work', (t) => {
  const { open } = fixture(t)
  const j = open()
  const first = j.claim(j.submit(owner, { ...input, report_policy: 'all', expected_jobs: 2 }).job_id)
  const head = () => j.overview(owner, { work_id: first.work_id })
  j.observe(first.job_id, { status: 'completed' })
  j.submit(owner, { ...input, request_id: 'unrelated' })
  assert.equal(head().group_finished, false)
  assert.equal(head().finished, 1)
  assert.equal(head().expected_jobs, 2)
  const second = j.claim(
    j.submit(owner, {
      ...input,
      request_id: 'start-two',
      work_id: first.work_id,
      expected_work_revision: head().work_revision,
    }).job_id,
  )
  assert.equal(head().report_policy, 'all')
  assert.equal(head().group_finished, false)
  const followup = j.claim(
    j.submit(owner, { ...follow(j, first, 'resume'), report_policy: 'exceptions' }).job_id,
  )
  j.observe(second.job_id, { status: 'failed' })
  assert.equal(head().group_finished, false)
  j.observe(followup.job_id, { status: 'completed' })
  assert.equal(head().report_policy, 'exceptions')
  assert.equal(head().group_finished, true)
  assert.equal(head().root_count, 2)
  assert.equal(head().completed, 1)
  assert.equal(head().finished, 2)
  assert.equal(head().phase, 'failed')
  assert.equal(head().failed, 1)
  assert.equal(head().requires_attention, false)
  j.archive(owner, { job_id: first.job_id, binding_key: 'pin' })
  assert.equal(head().roots.find((r: Job) => r.root_job_id === first.job_id).job_id, followup.job_id)
  j.rebuild()
  assert.equal(head().group_finished, true)
})

test('B02 answer reservations survive restart and distinguish rejection, acceptance and unknown delivery', (t) => {
  const { open } = fixture(t)
  let j = open()
  const root = j.claim(j.submit(owner, input).job_id)
  const question = {
    interaction_id: 'q1',
    kind: 'question',
    channel: 'dot',
    expires_at: new Date(Date.now() + 60000).toISOString(),
  }
  j.observe(root.job_id, {
    status: 'waiting_input',
    interactions: [question, { ...question, kind: 'approval', interaction_id: 'approve' }],
  })
  assert.deepEqual(j.overview(owner).items[0].interactions, [
    question,
    { kind: 'approval', channel: 'dsh-web' },
  ])
  const answer = {
    job_id: root.job_id,
    request_id: 'answer',
    interaction_id: 'q1',
    answers: [{ id: 'db', selected: ['SQL'] }],
  }
  assert.throws(() => j.beginAnswer(other, answer), { code: 'NOT_FOUND' })
  assert.throws(() => j.beginAnswer(owner, { ...answer, interaction_id: 'approve' }), {
    code: 'SCOPE_DENIED',
  })
  assert.throws(() => j.beginAnswer(owner, { ...answer, interaction_id: 'old' }), {
    code: 'INTERACTION_EXPIRED',
  })
  assert.equal(j.beginAnswer(owner, answer).duplicate, false)
  j.failAnswer(owner, answer, new Fault('INVALID_ARGUMENT'))
  assert.throws(() => j.beginAnswer(owner, answer), { code: 'INVALID_ARGUMENT' })
  const corrected = { ...answer, request_id: 'corrected', answers: [{ id: 'db', selected: ['PostgreSQL'] }] }
  assert.equal(j.beginAnswer(owner, corrected).duplicate, false)
  j.failAnswer(owner, corrected, new Fault('HOST_UNAVAILABLE'))
  j.close()
  j = open()
  assert.equal(j.beginAnswer(owner, corrected).answer_state, 'pending')
  assert.throws(() => j.beginAnswer(owner, { ...corrected, request_id: 'retry' }), {
    code: 'INTERACTION_EXPIRED',
  })
  assert.throws(() => j.beginAnswer(owner, { ...corrected, answers: answer.answers }), {
    code: 'ID_CONFLICT',
  })
  const receipt = j.finishAnswer(owner, corrected, { accepted: true, applied: false, interaction_id: 'q1' })
  assert.equal(receipt.applied, false)
  j.observe(root.job_id, { status: 'running' })
  assert.deepEqual(j.beginAnswer(owner, corrected), { ...receipt, duplicate: true })
  assert.throws(() => j.beginAnswer(owner, { ...corrected, request_id: 'late' }), {
    code: 'INTERACTION_EXPIRED',
  })
  assert.equal(JSON.stringify(j.db.prepare('SELECT * FROM receipts').all()).includes('PostgreSQL'), false)
})

test('B01/B02/D05 runtime keeps the queued request behind the live question and reports one root after both turns', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dot-use-dsh-turns-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'training')
  mkdirSync(root)
  const prompts: Job[] = []
  let answers = 0
  const expiry = new Date(Date.now() + 60000).toISOString()
  const host = {
    async verify() {},
    async create() {},
    async prompt(_b: unknown, j: Job) {
      prompts.push(j)
    },
    async answerQuestion() {
      answers++
      return { interaction_id: 'question', accepted: true, applied: false }
    },
    async observe(_b: unknown, j: Job) {
      return answers === 0
        ? {
            status: 'waiting_input',
            seq: 1,
            turns: [1],
            stage: 'question',
            interactions: [
              {
                kind: 'question',
                interaction_id: 'question',
                channel: 'dot',
                expires_at: expiry,
              },
            ],
          }
        : {
            status: 'completed',
            stage: 'turn_end',
            seq: j.parent_job_id ? 3 : 2,
            turns: [j.parent_job_id ? 2 : 1],
          }
    },
  } as unknown as NativeHost
  const rt = new Runtime(
    {
      workspaceBindings: [{ ...binding, root }],
      connectionId: 'test',
      credentialRef: 'DOT_USE_DSH_TOKEN',
      port: 0,
      enabled: true,
      admission: true,
      stateDir: join(dir, 'state'),
    },
    host,
  )
  t.after(() => rt.close())
  const { job_id, work_id } = await rt.call('harness_start_task', {
    task: 'SQL',
    request_id: 'sql',
    workspace_id: binding.id,
    expected_jobs: 1,
    report_policy: 'all',
  })
  await rt.tick()
  const head = await rt.call('harness_overview', { work_id })
  assert.equal(head.interactions[0].interaction_id, 'question')
  const queued = await rt.call('harness_followup_task', {
    job_id,
    request_id: 'next',
    task: '评分',
    mode: 'queue',
    expected_work_revision: head.work_revision,
  })
  await rt.tick()
  assert.equal(prompts.length, 1)
  const answer = {
    job_id,
    request_id: 'reply',
    interaction_id: 'question',
    answers: [{ id: 'db', selected: ['PostgreSQL'] }],
  }
  assert.equal((await rt.call('harness_answer_question', answer)).applied, false)
  assert.equal((await rt.call('harness_answer_question', answer)).duplicate, true)
  assert.equal(answers, 1)
  await rt.tick()
  assert.equal(prompts.length, 2)
  assert.equal(prompts[0].session_id, prompts[1].session_id)
  const done = await rt.call('harness_overview', { work_id, changes_cursor: head.changes_cursor })
  assert.equal(done.group_finished, true)
  assert.equal(done.completed, 1)
  assert.equal(done.report_policy, 'all')
  assert.equal(done.delivery.job_id, queued.job_id)
  assert.deepEqual(
    done.changes.map((e: { job_id: string }) => e.job_id),
    [job_id, queued.job_id],
  )
  assert.deepEqual((await rt.call('harness_get_task', { job_id: queued.job_id })).turns, [2])
  await rt.call('harness_archive_task', { job_id, request_id: 'archive', archived: true })
  assert.equal((await rt.call('harness_list_tasks', { archived: true })).items[0].job_id, job_id)
})
