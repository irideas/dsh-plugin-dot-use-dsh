import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Data } from '../../src/types.ts'
import type { Runtime } from '../../src/host/runtime.ts'
import { Journal } from '../../src/work/index.ts'
import { Events } from '../../src/events/index.ts'
import { acknowledge, changesPage } from '../../src/events/tracking.ts'

const input = { task: 'SQL', workspace_id: 'a', binding_key: 'pin', request_id: 'start' }

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'dot-use-dsh-events-'))
  const journal = new Journal(dir)
  const events = new Events(
    journal.db,
    {
      mode: 'probe',
      callbackHosts: ['receiver.example.com'],
      key: Buffer.alloc(32),
      authorize: () => true,
    },
    {
      send: async (_url, body) => {
        const data = JSON.parse(body)
        return data.type === 'verification'
          ? { status: 200, body: JSON.stringify({ challenge: data.challenge }) }
          : { status: 204 }
      },
    },
  )
  t.after(() => {
    events.close()
    journal.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const runtime = (connectionId = 'one', workspaceIds = ['a']) =>
    ({
      journal,
      events,
      access: { connectionId, workspaceIds },
      current: () => true,
    }) as Runtime
  journal.emit = (e) => events.record(e)
  const subscribe = (name: string, { work_id, job_id }: { work_id: string; job_id: string }, path: string) =>
    events.rpc('one')!.handle('events/subscribe', {
      name,
      arguments: { work_id, job_id, workspace_id: input.workspace_id },
      delivery: {
        mode: 'webhook',
        url: 'https://receiver.example.com/' + path,
        secret: 'whsec_' + Buffer.alloc(32, 2).toString('base64'),
      },
    })
  return { journal, events, runtime, subscribe }
}

test('E02 acknowledgements require recorded platform receipt and match revision, event, job, scope and request', async (t) => {
  const { journal, events, runtime, subscribe } = fixture(t)
  const rt = runtime()
  const { job_id, work_id } = journal.submit(rt.access, input)
  journal.claim(job_id)
  for (const path of ['first', 'second']) await subscribe('work.completed', { job_id, work_id }, path)
  const notifications = () =>
    events.notifications(rt.access.connectionId, input.workspace_id, work_id, job_id)
  const { work_revision } = journal.observe(job_id, { status: 'completed' })
  const receipt = {
    event_id: notifications().event_id,
    job_id,
    revision: work_revision,
    request_id: 'handle',
    outcome: 'processed',
  }
  assert.throws(() => acknowledge(rt, receipt), { code: 'NOT_FOUND' })
  await events.drain()
  const platform = notifications()
  assert.equal(platform.deliveries.length, 2)
  assert.ok(platform.deliveries.every((d) => d.status === 'received'))
  assert.deepEqual(platform.receipts, [])
  assert.throws(() => acknowledge(runtime('other'), receipt), { code: 'NOT_FOUND' })
  assert.throws(() => acknowledge(runtime('one', ['b']), receipt), { code: 'NOT_FOUND' })
  assert.throws(() => acknowledge(rt, { ...receipt, event_id: 'forged' }), { code: 'NOT_FOUND' })
  assert.throws(() => acknowledge(rt, { ...receipt, revision: work_revision + 1 }), { code: 'NOT_FOUND' })
  assert.throws(() => acknowledge(rt, { ...receipt, request_id: 'start' }), { code: 'ID_CONFLICT' })
  const accepted = acknowledge(rt, receipt)
  assert.equal(accepted.duplicate, false)
  assert.equal(accepted.user_visible, 'unknown')
  assert.deepEqual(acknowledge(rt, receipt), { ...accepted, duplicate: true })
  assert.throws(() => acknowledge(rt, { ...receipt, outcome: 'merged' }), { code: 'ID_CONFLICT' })
  assert.equal(journal.list(rt.access, { request_id: 'handle' }).items[0].job_id, job_id)
  const view = notifications()
  assert.deepEqual(view.deliveries, platform.deliveries)
  assert.equal(view.user_visible, 'unknown')
  assert.equal(view.dot_trigger, 'unverified')
  assert.equal(view.receipts.length, 1)
  assert.equal(view.receipts[0].outcome, 'processed')
  assert.equal(JSON.stringify(view).includes('receiver.example.com'), false)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * 86400_000 })
  assert.throws(() => acknowledge(rt, { ...receipt, request_id: 'expired' }), { code: 'EVENT_EXPIRED' })
  assert.equal(acknowledge(rt, receipt).duplicate, true)
})

test('E02 E03 replacing a pending question suppresses its callback and keeps its stale history separate from the delivered question', async (t) => {
  const { journal, events, runtime, subscribe } = fixture(t)
  const rt = runtime()
  const task = journal.claim(journal.submit(rt.access, input).job_id)
  const { job_id, work_id } = task
  await subscribe('work.input_required', task, 'questions')
  const { changes_cursor } = changesPage(rt, { work_id })
  const ask = (interaction_id: string, seq: number) =>
    journal.observe(job_id, {
      status: 'waiting_input',
      seq,
      interactions: [{ kind: 'question', interaction_id }],
    })
  ask('q1', 1)
  journal.observe(job_id, { status: 'running', seq: 2 })
  const active = ask('q2', 3)
  await events.drain()
  const { changes } = changesPage(rt, { work_id, changes_cursor })
  assert.deepEqual(
    changes.map((e: Data) => [e.name, e.stale, e.platform_received]),
    [
      ['work.input_required', true, false],
      ['work.input_required', false, true],
    ],
  )
  assert.deepEqual(events.status(rt.access.connectionId).delivery, { suppressed: 1, received: 1 })
  const [first, second] = changes
  const receipt = { job_id, request_id: 'handle-question', outcome: 'processed' }
  assert.throws(() => acknowledge(rt, { ...receipt, event_id: first.event_id, revision: first.revision }), {
    code: 'NOT_FOUND',
  })
  acknowledge(rt, { ...receipt, event_id: second.event_id, revision: active.work_revision })
  const view = events.notifications(rt.access.connectionId, input.workspace_id, work_id, job_id)
  assert.equal(view.event, null)
  assert.deepEqual(
    view.receipts.map((r) => r.event_id),
    [second.event_id],
  )
  assert.equal(journal.get(rt.access, job_id).status, 'waiting_input')
})

test('E03 scoped changes use an independent cursor and page through backlogs without losing terminal or artifact events', (t) => {
  const { journal, runtime } = fixture(t)
  const rt = runtime()
  const other = runtime('two')
  const secondSpace = runtime('one', ['b'])
  const anchor = changesPage(rt, {})
  const task = journal.claim(journal.submit(rt.access, input).job_id)
  const { job_id, work_id } = task
  const scoped = changesPage(rt, { work_id })
  journal.observe(job_id, {
    status: 'waiting_input',
    interactions: [{ kind: 'question', interaction_id: 'q1' }],
  })
  journal.observe(job_id, { status: 'running' })
  const secondTask = journal.claim(journal.submit(other.access, input).job_id)
  journal.observe(secondTask.job_id, { status: 'failed' })
  const hidden = journal.claim(
    journal.submit(secondSpace.access, { ...input, workspace_id: 'b', request_id: 'hidden' }).job_id,
  )
  journal.observe(hidden.job_id, { status: 'failed' })
  journal.observe(job_id, { status: 'completed', result: { content_revision: 'v1' } })
  const first = changesPage(rt, { changes_cursor: anchor.changes_cursor, limit: 1 })
  assert.equal(first.changes_truncated, true)
  assert.equal(first.changes[0].name, 'work.input_required')
  assert.equal(first.changes[0].stale, true)
  const page = changesPage(rt, { changes_cursor: first.changes_cursor, limit: 1 })
  assert.equal(page.changes[0].name, 'work.completed')
  assert.equal(page.changes[0].platform_received, false)
  const tail = changesPage(rt, { changes_cursor: page.changes_cursor, limit: 1 })
  assert.equal(tail.changes[0].name, 'artifact.ready')
  assert.equal(tail.changes_truncated, false)
  assert.deepEqual(changesPage(rt, { changes_cursor: tail.changes_cursor }).changes, [])
  assert.deepEqual(changesPage(rt, {}).changes, [])
  assert.deepEqual(changesPage(rt, { work_id, changes_cursor: scoped.changes_cursor }).changes, [
    ...first.changes,
    ...page.changes,
    ...tail.changes,
  ])
  assert.throws(() => changesPage(other, { changes_cursor: anchor.changes_cursor }), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => changesPage(secondSpace, { changes_cursor: anchor.changes_cursor }), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => changesPage(rt, { work_id, changes_cursor: anchor.changes_cursor }), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => changesPage(rt, { changes_cursor: tail.changes_cursor + 'x' }), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => changesPage(rt, { changes_cursor: journal.overview(rt.access).next_cursor }), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => changesPage(rt, { work_id: hidden.work_id }), { code: 'NOT_FOUND' })
  assert.throws(() => changesPage(rt, { workspace_id: 'b' }), { code: 'NOT_FOUND' })
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * 86400_000 })
  assert.throws(() => changesPage(rt, { changes_cursor: tail.changes_cursor }), { code: 'CURSOR_EXPIRED' })
})

test('an existing cursor skips retired events and cannot replay their acknowledgements', async (t) => {
  const { journal, events, runtime, subscribe } = fixture(t)
  const rt = runtime()
  const task = journal.claim(journal.submit(rt.access, input).job_id)
  const { job_id, work_id } = task
  await subscribe('work.input_required', task, 'questions')
  const before = changesPage(rt, { work_id })
  journal.observe(job_id, {
    status: 'waiting_input',
    interactions: [{ kind: 'question', interaction_id: 'q1' }],
  })
  await events.drain()
  const { changes, changes_cursor } = changesPage(rt, { work_id, changes_cursor: before.changes_cursor })
  const { event_id, revision } = changes[0]
  const receipt = { event_id, job_id, revision, request_id: 'old', outcome: 'processed' }
  acknowledge(rt, receipt)
  journal.db.prepare("UPDATE dw_events SET kind='verification.passed' WHERE id=?").run(event_id)
  journal.db.prepare("UPDATE dw_subscriptions SET kind='verification.passed' WHERE job=?").run(job_id)
  journal.observe(job_id, { status: 'completed' })
  for (const cursor of [before.changes_cursor, changes_cursor]) {
    const page = changesPage(rt, { work_id, changes_cursor: cursor })
    assert.deepEqual(
      page.changes.map((e: Data) => e.name),
      ['work.completed'],
    )
  }
  for (const request_id of ['old', 'new'])
    assert.throws(() => acknowledge(rt, { ...receipt, request_id }), { code: 'NOT_FOUND' })
  assert.deepEqual(
    events.notifications(rt.access.connectionId, input.workspace_id, work_id, job_id).receipts,
    [],
  )
})
