import { channel } from 'node:diagnostics_channel'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Events, type WorkEvent, type EventOptions } from '../../src/events/index.ts'
import { eventHistory } from '../../src/events/history.ts'
import { validSecret, isPublic, type Send } from '../../src/events/webhook.ts'

const sender = 'conn',
  workspace = 'demo',
  work = 'work_1',
  job = 'job_1'
const host = 'receiver.example.com',
  url = 'https://' + host + '/callback_private'
const secret = () => 'whsec_' + randomBytes(32).toString('base64')
const key = secret()
function params(name: string, job_id?: string) {
  return {
    name,
    arguments: { workspace_id: workspace, work_id: work, job_id },
    delivery: { mode: 'webhook', url, secret: key },
  }
}
function stop(name: string, job_id?: string) {
  return { ...params(name, job_id), delivery: { mode: 'webhook', url } }
}
const scope = { connectionId: sender, workspaceId: workspace, workId: work, jobId: job }
function event(name: string, revision: number, add: Partial<WorkEvent> = {}): WorkEvent {
  return { ...scope, name, revision, ...add }
}
const signed = (id: string, stamp: string, body: string, secret: string) =>
  'v1,' +
  createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
    .update([id, stamp, body].join('.'))
    .digest('base64')
const policy: EventOptions = {
  mode: 'probe',
  callbackHosts: [host],
  key: randomBytes(32),
  authorize: (c, ws, w, j) => c === sender && ws === workspace && w === work && (!j || j === job),
}
function fixture(options: EventOptions = {}) {
  const db = new DatabaseSync(':memory:')
  const sent: { body: string; headers: Record<string, string> }[] = []
  const receiver = { now: Date.now(), challenges: 0, code: 204 }
  const send: Send = async (_url, body, headers) => {
    const data = JSON.parse(body)
    if (data.type === 'verification') {
      receiver.challenges++
      return { status: 200, body: JSON.stringify({ challenge: data.challenge }) }
    }
    sent.push({ body, headers })
    return { status: receiver.code }
  }
  const create = () => new Events(db, { ...policy, ...options }, { send, clock: () => receiver.now })
  const events = create()
  return { db, events, create, sent, receiver, rpc: events.rpc(sender)! }
}

test('internal events persist without a webhook or outbound capabilities', async () => {
  const db = new DatabaseSync(':memory:')
  const events = new Events(db)
  assert.equal(events.rpc(sender), undefined)
  for (const [n, name] of [
    'work.accepted',
    'work.started',
    'work.progress',
    'work.input_required',
    'work.approval_required',
    'work.blocked',
    'connection.recovered',
    'work.completed',
    'work.failed',
    'work.cancelled',
  ].entries()) {
    const jobId = 'job_' + n
    events.record(event(name, n + 1, { jobId }))
    if (name === 'work.completed') events.record(event('artifact.ready', n + 1, { jobId }))
  }
  await events.drain()
  assert.equal(db.prepare('SELECT COUNT(*) n FROM dw_events').get()!.n, 11)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM dw_outbox').get()!.n, 0)
  events.recovered(sender)
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM dw_events WHERE kind='connection.recovered' AND work='' AND job=''")
      .get()!.n,
    1,
  )
  assert.equal(events.status(sender).state, 'unavailable')
  assert.throws(() => new Events(db, { mode: 'probe' }))
  db.close()
})

test('A18 100 ordinary updates, duplicate blocks, Web takeover and stale events', async () => {
  const { db, rpc, events, sent } = fixture()
  assert.deepEqual(rpc.capabilities, { events: {} })
  const list = await rpc.handle('events/list', {})
  const definitions = list.events as { name: string; payloadSchema: { properties: object } }[]
  assert.deepEqual(definitions.map((d) => d.name).sort(), [
    'artifact.ready',
    'work.approval_required',
    'work.blocked',
    'work.cancelled',
    'work.completed',
    'work.failed',
    'work.input_required',
  ])
  for (const definition of definitions)
    assert.deepEqual(Object.keys(definition.payloadSchema.properties).sort(), [
      'job_id',
      'reason',
      'requires_user_decision',
      'work_id',
      'work_revision',
    ])
  for (const name of ['work.blocked', 'work.approval_required', 'work.completed']) {
    await rpc.handle('events/subscribe', params(name))
  }
  await assert.rejects(rpc.handle('events/subscribe', params('work.progress')), { code: -32602 })
  for (let i = 0; i < 100; i++)
    events.record(event('work.progress', 1, { sourceId: String(i), to: 'running' }))
  await events.drain()
  assert.equal(sent.length, 0)
  events.record(event('work.blocked', 2, { reason: 'sensitive reason' }))
  events.record(event('work.blocked', 3, { reason: 'sensitive reason' }))
  events.record(event('work.blocked', 2, { reason: 'stale block' }))
  await events.drain()
  assert.equal(sent.length, 1)
  assert.ok(!sent[0].body.includes('sensitive'))
  events.record(event('work.approval_required', 4, { interactionId: 'prompt_1' }))
  events.record(event('work.progress', 5, { to: 'running' }))
  events.record(event('work.approval_required', 4, { interactionId: 'prompt_1' }))
  events.record(event('work.completed', 6))
  events.record(event('work.approval_required', 7))
  await events.drain()
  assert.deepEqual(
    sent.map((e) => JSON.parse(e.body).name),
    ['work.blocked', 'work.completed'],
  )
  assert.deepEqual(events.status(sender).delivery, { received: 2, suppressed: 1 })
  assert.equal(db.prepare("SELECT COUNT(*) n FROM dw_events WHERE kind='work.progress'").get()!.n, 101)
  db.close()
})

test('A18 a completed job ends its subscriptions without replaying the same notification', async () => {
  const { db, rpc, events, sent } = fixture()
  await rpc.handle('events/subscribe', params('work.completed', job))
  events.record(event('work.completed', 2))
  events.record(event('work.completed', 3, { jobId: 'job_2' }))
  await events.drain()
  assert.equal(sent.length, 1)
  assert.equal(JSON.parse(sent[0].body).name, 'work.completed')
  assert.equal(events.status(sender).state, 'not_subscribed')
  for (const name of ['work.completed', 'work.blocked']) {
    await rpc.handle('events/subscribe', params(name, job))
    assert.equal(events.status(sender).state, 'not_subscribed')
  }
  await events.drain()
  assert.equal(sent.length, 1)
  db.close()
})

test('reopening an older queue retires obsolete subscriptions and keeps real pending completions', async () => {
  const { db, rpc, events, sent, create, receiver } = fixture()
  await rpc.handle('events/subscribe', params('work.completed'))
  events.record(event('work.completed', 2))
  const original = events.notifications(sender, workspace, work, job).event_id
  const retired = ['verification.passed', 'verification.failed', 'work.milestone_reached']
  for (const kind of retired) {
    await assert.rejects(rpc.handle('events/subscribe', params(kind)), { code: -32602 })
    assert.throws(() => events.record(event(kind, 2)), /Invalid work event/)
  }
  events.close()
  db.exec(
    'ALTER TABLE dw_outbox ADD COLUMN failedCheck INTEGER NOT NULL DEFAULT 0; UPDATE dw_outbox SET failedCheck=1',
  )
  for (const [i, kind] of retired.entries()) {
    const id = 'old_' + i
    db.prepare(
      `INSERT INTO dw_subscriptions(id,owner,workspace,work,job,kind,destination,expires,target,state)
      SELECT ?,owner,workspace,work,job,?,destination,expires,target,? FROM dw_subscriptions WHERE kind='work.completed'`,
    ).run(id, kind, i === 0 ? 'finishing' : 'active')
    db.prepare(
      `INSERT INTO dw_events SELECT ?,owner,workspace,work,job,revision,?,fingerprint,cause,occurred
      FROM dw_events WHERE id=?`,
    ).run(id, kind, original)
    db.prepare("INSERT INTO dw_outbox(subscription,event,status,nextAttempt) VALUES(?,?,'pending',0)").run(
      id,
      id,
    )
    db.prepare("INSERT INTO dw_receipts VALUES(?,?,?,2,?,'processed',?)").run(
      sender,
      id,
      job,
      id,
      receiver.now,
    )
    db.prepare(
      "INSERT INTO dw_subscription_history(subscription,action,changed_at,expires_at) VALUES(?,'activated',?,?)",
    ).run(id, receiver.now, receiver.now + 1000)
  }
  const next = create()
  assert.deepEqual(next.status(sender).delivery, { pending: 1 })
  assert.equal(next.status(sender).state, 'active')
  await next.drain()
  assert.equal(sent.length, 1)
  const message = JSON.parse(sent[0].body)
  assert.equal(message.eventId, original)
  assert.deepEqual(message.data, {
    job_id: job,
    work_id: work,
    work_revision: 2,
    requires_user_decision: false,
    reason: '本次委派已正常完成',
  })
  assert.equal(
    db.prepare("SELECT count(*) n FROM dw_subscriptions WHERE state='ended' AND target IS NULL").get()!.n,
    3,
  )
  assert.equal(db.prepare("SELECT count(*) n FROM dw_outbox WHERE status='suppressed'").get()!.n, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM dw_events').get()!.n, 4)
  assert.deepEqual(next.notifications(sender, workspace, work, job).receipts, [])
  const history = eventHistory(db, job, receiver.now)
  assert.deepEqual(
    history.subscriptions.map((s) => s.event),
    ['work.completed'],
  )
  assert.deepEqual(
    history.deliveries.map((s) => s.event),
    ['work.completed'],
  )
  next.close()
  const restart = create()
  await restart.drain()
  assert.equal(sent.length, 1)
  restart.close()
  db.close()
})

test('A19 a late multi-event subscription batch keeps both completed jobs without inventing failures', async () => {
  const { events, db, rpc, sent } = fixture({
    authorize: (c, w, k, j) => c === sender && w === workspace && k === work && (j === job || j === 'job_2'),
  })
  events.record(event('work.completed', 2))
  events.record(event('work.failed', 3, { jobId: 'job_2' }))
  for (const j of [job, 'job_2']) {
    for (const kind of ['work.completed', 'work.failed', 'work.cancelled', 'work.input_required']) {
      const reply = await rpc.handle('events/subscribe', params(kind, j))
      assert.ok(reply.id)
    }
  }
  await assert.rejects(rpc.handle('events/subscribe', params('work.failed', 'other')), { code: -32602 })
  assert.equal(
    db.prepare("SELECT count(*) n FROM dw_subscriptions WHERE state='ended' AND target IS NULL").get()!.n,
    6,
  )
  await events.drain()
  assert.deepEqual(
    sent
      .map((s) => {
        const msg = JSON.parse(s.body)
        return [msg.data.job_id, msg.name]
      })
      .sort(),
    [
      [job, 'work.completed'],
      ['job_2', 'work.failed'],
    ],
  )
  await events.drain()
  assert.equal(sent.length, 2)
  events.close()
  db.close()
})

test('A19 quick terminal before subscription is delivered once for both work and job', async () => {
  for (const kind of ['work.completed', 'work.failed', 'work.cancelled']) {
    for (const target of [undefined, job]) {
      const { events, db, rpc, sent, receiver } = fixture()
      events.record(event('work.accepted', 1))
      receiver.now = Date.parse('2026-12-29T13:15:52.267Z')
      events.record(event(kind, 8))
      await events.drain()
      assert.equal(sent.length, 0)
      receiver.now += 2700
      const req = params(kind, target)
      await rpc.handle('events/subscribe', req)
      receiver.now += 50
      await rpc.handle('events/subscribe', req)
      const view = () => events.notifications(sender, workspace, work, job)
      const d = view().deliveries[0]
      assert.equal(d.activated_at, '2026-12-29T13:15:54.967Z')
      assert.equal(d.renewed_at, '2026-12-29T13:15:55.017Z')
      assert.equal(d.delivery_reason, 'catch_up')
      assert.equal(d.queued_at, d.activated_at)
      assert.equal(d.status, 'pending')
      assert.equal(d.sent_at, null)
      await events.drain()
      await rpc.handle('events/subscribe', req)
      await events.drain()
      assert.equal(sent.length, 1)
      const msg = JSON.parse(sent[0].body)
      assert.equal(msg.name, kind)
      assert.equal(msg.timestamp, '2026-12-29T13:15:52.267Z')
      assert.equal(msg.eventId, db.prepare('SELECT id FROM dw_events WHERE kind=?').get(kind)!.id)
      const detail = view().deliveries[0]
      assert.equal(detail.status, 'received')
      assert.equal(detail.attempts, 1)
      assert.ok(detail.acknowledged_at && detail.sent_at)
      assert.ok(!JSON.stringify(view()).includes(url) && !JSON.stringify(view()).includes(key))
      assert.equal(view().dot_trigger, 'unverified')
      events.close()
      db.close()
    }
  }
})

test('A19 completion during callback verification is caught, denied access remains denied', async () => {
  for (const deny of [false, true]) {
    const db = new DatabaseSync(':memory:')
    let allowed = true
    let received = 0
    const events = new Events(
      db,
      { ...policy, authorize: () => allowed },
      {
        send: async (_, body) => {
          const data = JSON.parse(body)
          if (data.type === 'verification') {
            events.record(event('work.completed', 2))
            allowed = !deny
            return { status: 200, body }
          }
          received++
          return { status: 204 }
        },
      },
    )
    const subscribe = events.rpc(sender)!.handle('events/subscribe', params('work.completed', job))
    if (deny) await assert.rejects(subscribe)
    else await subscribe
    await events.drain()
    assert.equal(received, deny ? 0 : 1)
    assert.equal(events.notifications(sender, workspace, work, job).deliveries.length, deny ? 0 : 1)
    events.close()
    db.close()
  }
})

test('A19 work subscription ignores prior rounds even when an older job finishes last', async () => {
  const { events, db, rpc, sent } = fixture({
    authorize: (c, w, k, j) =>
      c === sender && w === workspace && k === work && (!j || [job, 'job_2'].includes(j)),
  })
  events.record(event('work.accepted', 1))
  events.record(event('work.accepted', 2, { jobId: 'job_2' }))
  events.record(event('work.completed', 3))
  await rpc.handle('events/subscribe', params('work.completed'))
  await events.drain()
  assert.equal(sent.length, 0)
  events.record(event('work.completed', 4, { jobId: 'job_2' }))
  await events.drain()
  assert.equal(sent.length, 1)
  assert.equal(JSON.parse(sent[0].body).data.job_id, 'job_2')
  assert.equal(events.notifications(sender, workspace, work, 'job_2').deliveries[0].delivery_reason, 'live')
  await rpc.handle('events/subscribe', params('work.completed', job))
  await events.drain()
  assert.equal(sent.length, 2)
  assert.equal(JSON.parse(sent[1].body).data.job_id, job)
  events.close()
  db.close()
})

test('A19 same receiver across scopes deduplicates while separate receivers receive independently', async () => {
  for (const late of [true, false]) {
    const { events, db, rpc, sent } = fixture()
    if (late) events.record(event('work.completed', 1))
    await rpc.handle('events/subscribe', params('work.completed'))
    await rpc.handle('events/subscribe', params('work.completed', job))
    const other = params('work.completed')
    other.delivery.url += '/other'
    await rpc.handle('events/subscribe', other)
    if (!late) events.record(event('work.completed', 1))
    await events.drain()
    assert.equal(sent.length, 2)
    assert.equal(new Set(sent.map((s) => JSON.parse(s.body).eventId)).size, 1)
    events.close()
    db.close()
  }
})

test('A19 catch-up and activation commit together, unsubscribe suppresses pending delivery', async () => {
  const { events, db, rpc, sent } = fixture()
  events.record(event('work.completed', 1))
  db.exec("CREATE TRIGGER simulate_error BEFORE INSERT ON dw_outbox BEGIN SELECT RAISE(ABORT,'offline'); END")
  await assert.rejects(rpc.handle('events/subscribe', params('work.completed')))
  assert.equal(db.prepare('SELECT count(*) n FROM dw_subscriptions').get()!.n, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM dw_subscription_history').get()!.n, 0)
  db.exec('DROP TRIGGER simulate_error')
  await rpc.handle('events/subscribe', params('work.completed'))
  await rpc.handle('events/unsubscribe', stop('work.completed'))
  await events.drain()
  assert.equal(sent.length, 0)
  assert.equal(events.status(sender).delivery.suppressed, 1)
  events.close()
  db.close()
})

test('A19 restart, catch-up retry, re-subscription and delivery use one original event', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-late-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'db.sqlite')
  let now = Date.now()
  const ids: string[] = []
  const connect = () => {
    const db = new DatabaseSync(file)
    const events = new Events(db, policy, {
      clock: () => now,
      send: async (_, body) => {
        const msg = JSON.parse(body)
        if (msg.type === 'verification') return { status: 200, body }
        ids.push(msg.eventId)
        return { status: ids.length === 1 ? 503 : 200 }
      },
    })
    return {
      events,
      close: () => {
        events.close()
        db.close()
      },
    }
  }
  let c = connect()
  c.events.record(event('work.completed', 3))
  await c.events.rpc(sender)!.handle('events/subscribe', params('work.completed'))
  c.close()
  c = connect()
  await c.events.drain()
  assert.equal(c.events.notifications(sender, workspace, work, job).deliveries[0].last_error, 'http_503')
  c.close()
  now += 2000
  c = connect()
  await c.events.rpc(sender)!.handle('events/subscribe', params('work.completed'))
  await c.events.drain()
  assert.equal(ids.length, 2)
  assert.equal(ids[0], ids[1])
  assert.equal(c.events.notifications(sender, workspace, work, job).deliveries[0].last_error, null)
  c.close()
})

test('A19 absent timestamps stay unknown and only renewed subscriptions trigger recovery', async () => {
  const { db, events, rpc, create, sent } = fixture()
  events.record(event('work.completed', 1))
  await rpc.handle('events/subscribe', params('work.completed'))
  events.close()
  db.exec('DELETE FROM dw_outbox; DROP TABLE dw_subscription_history')
  db.exec('UPDATE dw_subscriptions SET activated_at=NULL')
  const next = create()
  await next.drain()
  assert.equal(sent.length, 0)
  assert.equal(next.status(sender).uncovered_on_startup, 1)
  assert.equal(next.status('other').uncovered_on_startup, 0)
  const historical = eventHistory(db, job)
  assert.deepEqual(historical.subscriptions, [])
  assert.equal(historical.outcomes[0].has_outbox_record, false)
  assert.equal(historical.outcomes[0].matching_subscription_rows, 1)
  const view = () => next.notifications(sender, workspace, work, job).deliveries[0]
  assert.equal(view().activated_at, null)
  assert.equal(view().status, 'not_queued')
  await next.rpc(sender)!.handle('events/subscribe', params('work.completed'))
  await next.drain()
  assert.equal(sent.length, 1)
  assert.ok(view().renewed_at)
  assert.equal(view().activated_at, null)
  const renewed = eventHistory(db, job)
  assert.deepEqual(
    renewed.subscriptions.map((s) => s.action),
    ['renewed'],
  )
  assert.equal(renewed.deliveries[0].reason, 'catch_up')
  assert.equal(renewed.outcomes[0].has_outbox_record, true)
  next.close()
  const restarted = create()
  assert.equal(restarted.status(sender).uncovered_on_startup, 0)
  restarted.close()
  db.close()
})

test('A19 catch-up cannot outlive expiry or authorization or select an unrelated terminal state', async () => {
  for (const mode of ['expiry', 'access', 'mismatch']) {
    let active = true
    const { events, db, sent, rpc, receiver } = fixture({ authorize: () => active })
    events.record(event('work.failed', 2))
    await rpc.handle('events/subscribe', params('work.completed', job))
    assert.equal(db.prepare('SELECT state FROM dw_subscriptions').get()!.state, 'ended')
    await rpc.handle('events/subscribe', {
      ...params(mode === 'mismatch' ? 'work.completed' : 'work.failed'),
      ttlMs: 3000,
    })
    if (mode === 'expiry') receiver.now += 3000
    if (mode === 'access') active = false
    await events.drain()
    assert.equal(sent.length, 0)
    assert.equal(events.status(sender).delivery.suppressed, mode === 'mismatch' ? undefined : 1)
    events.close()
    db.close()
  }
})

test('A19 shared rollback, restart, lost acknowledgement and signed replay', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'dw-recovery-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const file = join(base, 'test.sqlite')
  let db = new DatabaseSync(file)
  let now = Date.now()
  const seen: { body: string; headers: Record<string, string> }[] = []
  let events: Events
  const send: Send = async (_url, body, headers) => {
    const data = JSON.parse(body)
    if (data.type) return { status: 200, body: JSON.stringify({ challenge: data.challenge }) }
    seen.push({ body, headers })
    if (seen.length === 1) events.close()
    return { status: 204 }
  }
  const create = () => new Events(db, policy, { send, clock: () => now })
  events = create()
  await events.rpc(sender)!.handle('events/subscribe', params('work.completed', job))
  db.exec('CREATE TABLE cursor_store(seq INTEGER); BEGIN; INSERT INTO cursor_store VALUES(1)')
  events.record(event('work.completed', 2))
  db.exec('ROLLBACK')
  for (const table of ['cursor_store', 'dw_outbox', 'dw_events', 'dw_signals'])
    assert.equal(db.prepare('SELECT COUNT(*) n FROM ' + table).get()!.n, 0)
  db.exec('BEGIN; INSERT INTO cursor_store VALUES(1)')
  events.record(event('work.completed', 2))
  db.exec('COMMIT')
  db.close()
  const bytes = readFileSync(file)
  assert.ok(!bytes.includes(key) && !bytes.includes('callback_private'))
  for (let i = 0; i < 2; i++) {
    db = new DatabaseSync(file)
    events = create()
    now += 5000
    await events.drain()
    assert.equal(events.status(sender).delivery[i === 0 ? 'pending' : 'received'], 1)
    events.close()
    db.close()
  }
  assert.equal(seen.length, 2)
  assert.equal(seen[0].body, seen[1].body)
  assert.equal(seen[0].headers['webhook-id'], seen[1].headers['webhook-id'])
  assert.notEqual(seen[0].headers['webhook-signature'], seen[1].headers['webhook-signature'])
  for (const { body, headers } of seen) {
    assert.equal(
      headers['webhook-signature'],
      signed(JSON.parse(body).eventId, headers['webhook-timestamp'], body, key),
    )
  }
})

test('A19 revoked or expired scopes suppress pending notifications, unsubscribing twice is safe', async () => {
  for (const mode of ['expired', 'revoked', 'access', 'unsubscribe', 'paused']) {
    let authorized = true
    const { db, events, rpc, receiver, sent, create } = fixture({ authorize: () => authorized })
    await rpc.handle('events/subscribe', { ...params('work.input_required'), ttlMs: 3000 })
    events.record(event('work.input_required', 1))
    if (mode === 'expired') receiver.now += 3001
    else if (mode === 'revoked') events.revoke(sender)
    else if (mode === 'access') authorized = false
    else if (mode === 'paused') new Events(db).close()
    else
      for (let i = 0; i < 2; i++)
        assert.deepEqual(await rpc.handle('events/unsubscribe', stop('work.input_required')), {})
    await events.drain()
    assert.equal(events.status(sender).state, mode === 'expired' ? 'expired' : 'revoked')
    assert.equal(events.status(sender).delivery.suppressed, 1)
    events.close()
    authorized = true
    await create().drain()
    assert.equal(sent.length, 0)
    db.close()
  }
})

test('A19 transient retry, permanent failures, redirect, endpoint revocation and queue limit', async () => {
  for (const code of [503, 429, 410, 413, 302]) {
    const { events, rpc, receiver, sent, db } = fixture({ maxAttempts: 2, queueLimit: 1 })
    receiver.code = code
    await rpc.handle('events/subscribe', params('work.completed'))
    events.record(event('work.completed', 1))
    events.record(event('work.completed', 2, { jobId: 'job_2' }))
    await Promise.all([events.drain(), events.drain()])
    assert.equal(sent.length, 1)
    receiver.now += 1500
    await events.drain()
    receiver.now += 10000
    await events.drain()
    assert.equal(sent.length, [503, 429].includes(code) ? 2 : 1)
    assert.equal(events.status(sender).delivery.failed, 2)
    if (code === 410) assert.equal(events.status(sender).state, 'revoked')
    db.close()
  }
})

test('A20 endpoint identity, safe address policy and unauthorized subscriptions fail closed', async () => {
  const { events, rpc, receiver, db } = fixture()
  for (const ip of [
    '127.0.0.1',
    '169.254.169.254',
    '10.1.2.3',
    '172.16.1.2',
    '192.168.1.1',
    '198.18.1.2',
    '100.64.0.2',
    '::1',
    '2::1',
    '::ffff:7f00:1',
    '2001:db8::1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '3fff::1',
    '2002::1',
    '64:ff9b::7f00:1',
    '0.0.0.0',
    'invalid',
  ])
    assert.equal(isPublic(ip), false, ip)
  for (const ip of ['1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublic(ip), true)
  const req = params('work.blocked')
  for (const url of [
    'http://' + host,
    'https://blocked.example',
    'https://' + host + '@another.example',
    'https://a@' + host,
    'https://' + host + ':8080',
    'https://127.0.0.1',
    'https://' + host + '/#x',
  ]) {
    await assert.rejects(rpc.handle('events/subscribe', { ...req, delivery: { ...req.delivery, url } }), {
      code: -32015,
    })
  }
  for (const secret of [
    'bad',
    'whsec_' + randomBytes(23).toString('base64'),
    'whsec_' + randomBytes(65).toString('base64'),
    key + '!',
  ]) {
    assert.equal(validSecret(secret), false)
    await assert.rejects(rpc.handle('events/subscribe', { ...req, delivery: { ...req.delivery, secret } }), {
      code: -32602,
    })
  }
  await assert.rejects(events.rpc('other')!.handle('events/subscribe', req))
  await assert.rejects(rpc.handle('events/subscribe', params('work.blocked', 'job_2')))
  await assert.rejects(
    rpc.handle('events/subscribe', { ...req, arguments: { ...req.arguments, unexpected: true } }),
  )
  await assert.rejects(rpc.handle('events/subscribe', { ...req, cursor: 'replay' }))
  assert.equal(receiver.challenges, 0)
  db.close()
})

test('A20 subscription refresh after restart, canonical identity, rotation overlap and bounded expiry', async () => {
  const { events, rpc, receiver, create, db, sent } = fixture()
  const req = params('work.blocked')
  const a = await rpc.handle('events/subscribe', req)
  const b = await rpc.handle('events/subscribe', {
    ...req,
    arguments: { work_id: work, workspace_id: workspace },
  })
  assert.equal(a.id, b.id)
  assert.equal(receiver.challenges, 1)
  events.close()
  const renewed = create()
  const replacement = secret()
  const c = await renewed
    .rpc(sender)!
    .handle('events/subscribe', { ...req, ttlMs: 70000, delivery: { ...req.delivery, secret: replacement } })
  assert.equal(a.id, c.id)
  assert.equal(c.refreshBefore, new Date(receiver.now + 70000).toISOString())
  for (let i = 1; i <= 2; i++) {
    renewed.record(event('work.blocked', i, { reason: 'cause' + i }))
    await renewed.drain()
    receiver.now += 61000
  }
  assert.equal(sent.length, 2)
  for (const [i, { body, headers }] of sent.entries()) {
    const signatures = [replacement, key]
      .slice(0, i === 0 ? 2 : 1)
      .map((k) => signed(headers['webhook-id'], headers['webhook-timestamp'], body, k))
    assert.equal(headers['webhook-signature'], signatures.join(' '))
  }
  db.close()
})

test('A20 isolated HTTP receiver validates challenge and signature, rejects tampered bodies', async (t) => {
  const received = new Set<string>()
  const receiver = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      const id = String(req.headers['webhook-id'])
      const expected = signed(id, String(req.headers['webhook-timestamp']), body, key)
      if (req.headers['webhook-signature'] !== expected) {
        res.writeHead(401).end()
        return
      }
      const payload = JSON.parse(body)
      if (payload.type === 'verification') res.end(JSON.stringify({ challenge: payload.challenge }))
      else {
        assert.equal(payload.eventId, id)
        assert.match(String(req.headers['x-mcp-subscription-id']), /^sub_/)
        received.add(id)
        res.writeHead(202).end()
      }
    })
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  t.after(() => receiver.close())
  const address = receiver.address()
  assert.ok(address && typeof address !== 'string')
  const send: Send = async (_url, body, headers, signal) => {
    const dest = 'http://127.0.0.1:' + address.port
    const bad = await fetch(dest, { method: 'POST', body: body + ' ', headers, signal })
    assert.equal(bad.status, 401)
    const res = await fetch(dest, { method: 'POST', body, headers, signal })
    return { status: res.status, body: await res.text() }
  }
  const db = new DatabaseSync(':memory:')
  const events = new Events(db, policy, { send })
  const rpc = events.rpc(sender)!
  await rpc.handle('events/subscribe', params('work.completed', job))
  events.record(event('work.completed', 1, { workId: 'other' }))
  events.record(event('work.completed', 2))
  await events.drain()
  assert.equal(received.size, 1)
  assert.equal(events.status(sender).delivery.received, 1)
  assert.equal(events.status(sender).dot_trigger, 'unverified')
  db.close()
})

test('A20 failed challenge, unsubscribe while verifying, no subscription activated', async () => {
  const db = new DatabaseSync(':memory:')
  for (const cancel of [false, true]) {
    const events = new Events(db, policy, {
      send: async (_url, body) => {
        if (cancel) await events.rpc(sender)!.handle('events/unsubscribe', stop('work.completed'))
        return {
          status: 200,
          body: JSON.stringify({ challenge: cancel ? JSON.parse(body).challenge : 'invalid' }),
        }
      },
    })
    await assert.rejects(events.rpc(sender)!.handle('events/subscribe', params('work.completed')), {
      code: -32015,
    })
    assert.equal(events.status(sender).state, 'not_subscribed')
    assert.equal(db.prepare('SELECT count(*) n FROM dw_subscription_history').get()!.n, 0)
    events.close()
  }
  db.close()
})
test('A20 Streamable HTTP advertises discovery and authenticates event RPC on the tool endpoint', async (t) => {
  const { startMcp } = await import('../../src/mcp/index.ts')
  const { db, events, sent, rpc } = fixture()
  const token = randomBytes(32).toString('hex')
  const server = await startMcp({ events: rpc, tools: () => [], call: async () => ({}), port: 0, token })
  t.after(async () => {
    await server.close()
    events.close()
    db.close()
  })
  const call = async (method: string, params: object) => {
    const response = await fetch('http://127.0.0.1:' + server.port + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    assert.equal(response.status, 200)
    const body = await response.text()
    assert.ok(!body.includes(key) && !body.includes(url) && !body.includes(token))
    return JSON.parse(body.match(/^data: (.*)$/m)?.[1] ?? body)
  }
  const init = await call('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'fixture', version: '1' },
  })
  assert.deepEqual(init.result.capabilities.events, {})
  assert.equal((await call('events/list', {})).result.events.length, 7)
  assert.equal((await call('events/subscribe', params('work.progress'))).error.code, -32602)
  const response = await call('events/subscribe', params('work.completed'))
  assert.match(response.result.id, /^sub_/)
  events.record(event('work.completed', 1))
  await events.drain()
  assert.equal(sent[0].headers['X-MCP-Subscription-Id'], response.result.id)
  assert.deepEqual(events.status(sender).probe, {
    list: 1,
    subscribe: 2,
    unsubscribe: 0,
    verified: 1,
    last_error: undefined,
  })
  assert.deepEqual((await call('events/unsubscribe', stop('work.completed'))).result, {})
  events.record(event('work.completed', 2, { jobId: 'job_2' }))
  await events.drain()
  assert.equal(sent.length, 1)
})
test('A18 specific decision takes precedence over a generic block in the same revision', async () => {
  for (const kinds of [
    ['work.blocked', 'work.approval_required'],
    ['work.approval_required', 'work.blocked'],
  ]) {
    const { events, rpc, sent, db } = fixture()
    for (const name of kinds) await rpc.handle('events/subscribe', params(name))
    for (const name of kinds) events.record(event(name, 2))
    await events.drain()
    assert.equal(sent.length, 1)
    assert.equal(JSON.parse(sent[0].body).name, 'work.approval_required')
    db.close()
  }
})
test('A19 HTTP 410 retires all subscriptions at the same failed destination', async () => {
  const { events, rpc, receiver, sent, db } = fixture()
  for (const name of ['work.blocked', 'work.completed']) await rpc.handle('events/subscribe', params(name))
  receiver.code = 410
  events.record(event('work.blocked', 1))
  await events.drain()
  receiver.code = 200
  events.record(event('work.completed', 2))
  await events.drain()
  assert.equal(events.status(sender).state, 'revoked')
  assert.equal(sent.length, 1)
  await rpc.handle('events/subscribe', params('work.completed'))
  assert.equal(receiver.challenges, 2)
  db.close()
})

test('A19 a refresh completing after expiry cannot revive the previous pending queue', async () => {
  let now = Date.now(),
    sent = 0
  const db = new DatabaseSync(':memory:')
  const events = new Events(db, policy, {
    clock: () => now,
    send: async (_url, body) => {
      const value = JSON.parse(body)
      if (value.type === 'verification') now += 100
      else sent++
      return { status: 200, body }
    },
  })
  const rpc = events.rpc(sender)!
  const req = params('work.blocked')
  await rpc.handle('events/subscribe', { ...req, ttlMs: 50 })
  events.record(event('work.blocked', 1))
  await rpc.handle('events/subscribe', { ...req, delivery: { ...req.delivery, secret: secret() } })
  await events.drain()
  assert.equal(sent, 0)
  assert.equal(events.status(sender).delivery.suppressed, 1)
  assert.equal(events.status(sender).state, 'active')
  db.close()
})

test('A20 operator diagnostic reports only a rejected public provider hostname without granting access', async (t) => {
  const bus = channel('dot-use-dsh.events.rejected-host')
  const hosts: unknown[] = []
  const report = (value: unknown) => hosts.push(value)
  bus.subscribe(report)
  t.after(() => {
    bus.unsubscribe(report)
  })
  const { db, rpc, receiver, events } = fixture()
  for (const address of [
    'https://events.chatgpt.com/private?token=hidden',
    'https://events.chatgpt.com.evil.example/private',
    'https://owner:pass@api.openai.com/',
    'https://example.org/',
  ]) {
    const request = params('work.completed')
    request.delivery.url = address
    await assert.rejects(rpc.handle('events/subscribe', request), { code: -32015 })
  }
  assert.deepEqual(hosts, ['events.chatgpt.com'])
  assert.equal(receiver.challenges, 0)
  assert.equal(events.status(sender).state, 'not_subscribed')
  events.close()
  db.close()
})

test('event history keeps verified transitions without the callback or secret across renewals and revocations', async () => {
  const { db, events, rpc, receiver } = fixture()
  const report = () => eventHistory(db, job, receiver.now)
  events.record(event('work.accepted', 1))
  const sub = params('work.completed')
  const first = new Date(receiver.now).toISOString()
  await rpc.handle('events/subscribe', sub)
  receiver.now += 1500
  await rpc.handle('events/subscribe', sub)
  receiver.now += 100
  events.record(event('work.completed', 2))
  await events.drain()
  for (let i = 0; i < 2; i++) await rpc.handle('events/unsubscribe', stop('work.completed'))
  const trace = report()
  assert.deepEqual(
    trace.subscriptions.map((row) => row.action),
    ['activated', 'renewed', 'revoked'],
  )
  assert.equal(trace.subscriptions[0].scope, 'work')
  assert.equal(trace.subscriptions[0].requested_at, first)
  assert.equal(trace.subscriptions[1].verified_at, first)
  assert.notEqual(trace.subscriptions[1].requested_at, first)
  assert.equal(trace.subscriptions[2].requested_at, null)
  assert.equal(trace.deliveries.length, 1)
  assert.equal(trace.deliveries[0].ref, trace.subscriptions[0].ref)
  assert.equal(trace.deliveries[0].reason, 'live')
  assert.equal(trace.deliveries[0].http_status, 204)
  assert.equal(trace.deliveries[0].status, 'received')
  db.prepare('UPDATE dw_outbox SET last_error=?').run(key)
  assert.equal(report().deliveries[0].last_error, null)
  assert.equal(trace.deliveries[0].acknowledged_at, new Date(receiver.now).toISOString())
  assert.equal(trace.truncated, false)
  receiver.now += 200
  await rpc.handle('events/subscribe', { ...sub, ttlMs: 1 })
  receiver.now += 50
  await events.drain()
  assert.deepEqual(
    report()
      .subscriptions.slice(-2)
      .map((s) => s.action),
    ['activated', 'expired'],
  )
  assert.equal(report().deliveries.length, 1)
  const stored = db.prepare('SELECT * FROM dw_subscription_history').all()
  assert.ok(!JSON.stringify([stored, report()]).includes(key))
  assert.ok(!JSON.stringify([stored, report()]).includes('callback_private'))
  assert.ok(!JSON.stringify(report()).includes('sub_'))
  assert.throws(() => eventHistory(db, 'absent'))
  events.record(event('work.completed', 3, { workId: 'other' }))
  assert.throws(report, /unique event scope/)
  events.close()
  db.close()
})

test('job-only history terminates on delivery and excludes sibling subscriptions', async () => {
  const { db, events, rpc, receiver } = fixture()
  events.record(event('work.completed', 1))
  await rpc.handle('events/subscribe', params('work.completed', job))
  await events.drain()
  const trace = eventHistory(db, job, receiver.now)
  assert.deepEqual(
    trace.subscriptions.map((s) => s.action),
    ['activated', 'ended'],
  )
  assert.ok(trace.subscriptions.every((s) => s.scope === 'job'))
  events.record(event('work.accepted', 2, { jobId: 'other' }))
  const sibling = eventHistory(db, 'other', receiver.now)
  assert.deepEqual(sibling.subscriptions, [])
  assert.deepEqual(sibling.deliveries, [])
  assert.deepEqual(sibling.outcomes, [])
  events.close()
  db.close()
})

test('Reopening without subscription history does not synthesize initial activation, replay matching delivery or leak unauthorized gaps', async () => {
  let authorized = true
  const { events, rpc, db, sent, create } = fixture({ authorize: () => authorized })
  events.record(event('work.completed', 1))
  await rpc.handle('events/subscribe', params('work.completed'))
  await rpc.handle('events/subscribe', params('work.completed', job))
  await events.drain()
  events.close()
  db.exec('DROP TABLE dw_subscription_history')
  const next = create()
  assert.equal(next.status(sender).uncovered_on_startup, 0)
  await next.drain()
  assert.equal(sent.length, 1)
  assert.deepEqual(eventHistory(db, job).subscriptions, [])
  next.close()
  db.exec('DELETE FROM dw_outbox')
  const gap = create()
  assert.equal(gap.status(sender).uncovered_on_startup, 1)
  authorized = false
  assert.equal(gap.status(sender).uncovered_on_startup, 0)
  await gap.drain()
  assert.equal(sent.length, 1)
  gap.close()
  db.close()
})

test('bounded subscription history prunes old changes and keeps existing receipts', async () => {
  const { db, events, rpc, receiver } = fixture()
  events.record(event('work.completed', 1))
  await rpc.handle('events/subscribe', params('work.completed'))
  await events.drain()
  db.exec(`WITH RECURSIVE series(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM series WHERE n<9999)
      INSERT INTO dw_subscription_history(subscription,action,changed_at,expires_at)
      SELECT subscription,'renewed',changed_at,expires_at FROM dw_subscription_history,series WHERE seq=1`)
  await rpc.handle('events/subscribe', params('work.completed'))
  assert.equal(db.prepare('SELECT COUNT(*) n FROM dw_subscription_history').get()!.n, 10000)
  const trace = eventHistory(db, job, receiver.now)
  assert.equal(trace.subscriptions.length, 100)
  assert.equal(trace.truncated, true)
  receiver.now += 2 * 3600000
  await events.drain()
  receiver.now += 31 * 86400000
  await events.drain()
  assert.equal(db.prepare('SELECT COUNT(*) n FROM dw_subscription_history').get()!.n, 0)
  assert.equal(eventHistory(db, job, receiver.now).deliveries[0].status, 'received')
  events.close()
  db.close()
})

test('E01 artifact events follow completion once per job and never reopen it', async () => {
  const { db, events, rpc, sent } = fixture()
  for (const name of ['artifact.ready', 'work.completed'])
    await rpc.handle('events/subscribe', params(name, job))
  db.exec('BEGIN')
  events.record(event('artifact.ready', 1))
  events.record(event('work.completed', 2))
  for (const sourceId of ['v1', 'v1', 'v2']) events.record(event('artifact.ready', 2, { sourceId }))
  db.exec('COMMIT')
  events.record(event('work.blocked', 3))
  events.record(event('artifact.ready', 4, { sourceId: 'v3' }))
  await events.drain()
  assert.deepEqual(
    sent.map((e) => JSON.parse(e.body).name),
    ['work.completed', 'artifact.ready'],
  )
  assert.equal(db.prepare('SELECT count(*) n FROM dw_events').get()!.n, 2)
  assert.equal(events.status(sender).state, 'not_subscribed')
  db.close()
})
