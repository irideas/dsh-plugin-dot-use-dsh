import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  return { journal, events, runtime }
}

test('E02 acknowledgements require recorded platform receipt and match revision, event, job, scope and request', async (t) => {
  const { journal, events, runtime } = fixture(t)
  const rt = runtime()
  const { job_id, work_id } = journal.submit(rt.access, input)
  journal.claim(job_id)
  for (const path of ['first', 'second'])
    await events.rpc(rt.access.connectionId)!.handle('events/subscribe', {
      name: 'work.completed',
      arguments: { work_id, job_id, workspace_id: input.workspace_id },
      delivery: {
        mode: 'webhook',
        url: 'https://receiver.example.com/' + path,
        secret: 'whsec_' + Buffer.alloc(32, 2).toString('base64'),
      },
    })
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
