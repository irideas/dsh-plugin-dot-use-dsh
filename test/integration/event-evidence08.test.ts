import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { deliveryLabel } from '../../client/records.ts'
import { History } from '../../src/admin/history.ts'
import { Events } from '../../src/events/index.ts'
import { acknowledge } from '../../src/events/tracking.ts'
import { endpointError } from '../../src/events/webhook.ts'
import { Journal } from '../../src/work/index.ts'
import { startMcp } from '../../src/mcp/index.ts'
import type { Runtime } from '../../src/host/runtime.ts'
import type { Data } from '../../src/types.ts'

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-event-history-'))
  const journal = new Journal(directory)
  const access = { connectionId: 'a', workspaceIds: ['test'] }
  const endpoint = { now: Date.now(), status: 204, reason: '' }
  const create = () =>
    new Events(
      journal.db,
      {
        mode: 'probe',
        authorize: () => true,
        callbackHosts: ['receiver.invalid'],
        key: Buffer.alloc(32),
      },
      {
        clock: () => endpoint.now,
        send: async (_url, body) => {
          if (endpoint.reason) throw endpointError(endpoint.reason)
          return JSON.parse(body).type === 'verification'
            ? { status: 200, body }
            : { status: endpoint.status }
        },
      },
    )
  const events = create()
  t.after(() => {
    events.close()
    journal.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const rt = { journal, events, access, current: () => true } as Runtime
  journal.emit = (e) => events.record(e)
  const { job_id, work_id } = journal.submit(access, {
    task: 'read',
    workspace_id: 'test',
    request_id: 'start',
    binding_key: 'pin',
  })
  journal.claim(job_id)
  const params = {
    name: 'work.completed',
    arguments: { workspace_id: 'test', work_id },
    delivery: {
      mode: 'webhook',
      url: 'https://receiver.invalid/private',
      secret: 'whsec_' + Buffer.alloc(32, 3).toString('base64'),
    },
  }
  const subscribe = (extra: Data = {}) => events.rpc('a')!.handle('events/subscribe', { ...params, ...extra })
  const complete = () => journal.observe(job_id, { status: 'completed' })
  const notifications = () => events.notifications('a', 'test', work_id, job_id)
  const admin = () =>
    new History(rt, 'events.page', { id: 'a', revision: '1', jobId: job_id })
      .events()
      .items.find((e) => e.event === 'work.completed')!
  return {
    rt,
    job_id,
    work_id,
    db: journal.db,
    events,
    create,
    endpoint,
    params,
    subscribe,
    complete,
    notifications,
    admin,
  }
}

test('delivery and subscription timestamps stay independent across renewal, expiry, reactivation and pruning', async (t) => {
  const { db, events, endpoint, params, subscribe, complete, notifications, admin } = fixture(t)
  await subscribe()
  endpoint.now += 20
  complete()
  const frozen = notifications().deliveries[0].at_match!
  assert.equal(frozen.activated_at, new Date(endpoint.now - 20).toISOString())
  await events.drain()
  endpoint.now += 31000
  await subscribe()
  assert.notEqual(notifications().deliveries[0].verified_at, frozen.verified_at)
  assert.deepEqual(notifications().deliveries[0].at_match, frozen)
  endpoint.now += 3700000
  await events.drain()
  assert.equal(admin().deliveries[0].currentSubscription, 'expired')
  await subscribe()
  db.exec('DELETE FROM dw_subscription_history')
  assert.deepEqual(notifications().deliveries[0].at_match, frozen)
  const [d] = admin().deliveries
  assert.equal(d.activated, frozen.activated_at)
  assert.equal(d.verified, frozen.verified_at)
  assert.equal(d.status, 'received')
  assert.equal(d.httpStatus, 204)
  assert.equal(d.renewed, undefined)
  assert.equal(d.currentSubscription, 'active')
  const views = JSON.stringify([
    admin(),
    notifications(),
    db.prepare('SELECT * FROM dw_delivery_context').all(),
  ])
  assert.ok(!views.includes(params.delivery.secret) && !views.includes(params.delivery.url))
})

test('no match, expired, not queued and missing historical evidence are distinct', async (t) => {
  const none = fixture(t)
  await none.subscribe({ name: 'work.failed' })
  none.complete()
  assert.deepEqual(none.notifications().deliveries, [])
  assert.deepEqual(none.admin().deliveries, [])
  const expired = fixture(t)
  await expired.subscribe({ ttlMs: 1 })
  expired.endpoint.now += 5
  expired.complete()
  const label = (f: ReturnType<typeof fixture>) =>
    deliveryLabel({ ...f.admin().deliveries[0], event: 'work.completed' })
  assert.equal(label(expired), '订阅已过期')
  assert.equal(expired.notifications().deliveries[0].at_match?.subscription, 'expired')
  const gap = fixture(t)
  await gap.subscribe()
  gap.endpoint.now += 10
  gap.complete()
  gap.db.exec('DELETE FROM dw_outbox')
  assert.equal(label(gap), '已订阅，未入队')
  assert.equal(gap.notifications().deliveries[0].status, 'not_queued')
  gap.db.exec('DELETE FROM dw_subscription_history')
  assert.equal(label(gap), '记录不足')
  assert.equal(gap.notifications().deliveries[0].at_match?.subscription, 'unknown')
  assert.equal(gap.admin().deliveries[0].activated, undefined)
})

test('overlapping scopes share a target, independent callbacks and client receipts stay separate', async (t) => {
  const { rt, job_id, events, endpoint, params, subscribe, complete, notifications, admin } = fixture(t)
  complete()
  endpoint.now += 5
  await subscribe()
  await subscribe({ arguments: { ...params.arguments, job_id } })
  await subscribe({ delivery: { ...params.delivery, url: params.delivery.url + '/other' } })
  assert.equal(admin().deliveries.length, 2)
  assert.equal(notifications().deliveries.length, 2)
  endpoint.status = 503
  await events.drain()
  const pending = admin().deliveries[0]
  assert.equal(deliveryLabel({ ...pending, event: params.name }), '补发 · 等待重试')
  assert.equal(pending.nextAttempt, new Date(endpoint.now + 1000).toISOString())
  endpoint.now += 1000
  endpoint.status = 204
  await events.drain()
  const event = admin()
  for (const outcome of ['processed', 'merged', 'skipped_stale']) {
    acknowledge(rt, {
      event_id: event.eventId,
      job_id,
      revision: event.revision,
      request_id: outcome,
      outcome,
    })
  }
  assert.ok(event.deliveries.every((d) => d.status === 'received' && d.attempts === 2 && d.catchUp))
  assert.deepEqual(
    admin().receipts.map((r) => r.outcome),
    ['skipped_stale', 'merged', 'processed'],
  )
  assert.deepEqual(
    admin().receipts.map((r) => r.outcome),
    notifications().receipts.map((r) => r.outcome),
  )
  assert.ok(!JSON.stringify([admin(), notifications()]).includes('user_visible'))
  for (let n = 0; n < 15; n++)
    acknowledge(rt, {
      event_id: event.eventId,
      job_id,
      revision: event.revision,
      request_id: 'more-' + n,
      outcome: 'processed',
    })
  assert.equal(admin().receipts.length, 16)
  assert.equal(admin().moreReceipts, true)
  assert.equal(admin().moreDeliveries, false)
  assert.equal(admin().truncated, true)
  assert.equal(notifications().receipts.length, 10)
  assert.equal(notifications().truncated, true)
})

test('cancellation, incomplete callback evidence and legacy history never imply a platform receipt', async (t) => {
  const { db, events, create, params, job_id, work_id, endpoint, subscribe, complete, admin, notifications } =
    fixture(t)
  await subscribe()
  endpoint.now += 5
  complete()
  await events
    .rpc('a')!
    .handle('events/unsubscribe', { ...params, delivery: { mode: 'webhook', url: params.delivery.url } })
  assert.equal(admin().deliveries[0].status, 'suppressed')
  assert.equal(notifications().deliveries[0].status, 'suppressed')
  events.close()
  db.exec(`DROP TABLE dw_delivery_context;
    DELETE FROM dw_subscription_history;
    UPDATE dw_outbox SET status='received',last_error='untrusted',acknowledged_at=queued_at`)
  const next = create()
  t.after(() => next.close())
  const item = next.notifications('a', 'test', work_id, job_id).deliveries[0]
  assert.equal(item.at_match?.verified_at, null)
  assert.equal(item.last_error, null)
  assert.equal(item.status, 'unknown')
  assert.deepEqual(next.status('a').delivery, { unknown: 1 })
  assert.equal(item.acknowledged_at, null)
  assert.equal(admin().deliveries[0].status, 'unknown')
  assert.equal(admin().deliveries[0].received, undefined)
})

test('subscription failure codes survive MCP and audit without custom error text or endpoint details', async (t) => {
  const { events, endpoint, params } = fixture(t)
  const calls: Data[] = []
  const token = 'fixture'.repeat(6)
  const server = await startMcp({
    port: 0,
    token,
    tools: () => [],
    call: async () => ({}),
    events: events.rpc('a'),
    audit: { record: (info, args, data) => calls.push({ info, args, data }), close() {} },
  })
  t.after(() => server.close())
  for (const reason of ['dns_failed', 'proxy_failed', 'invalid_address', 'timeout', 'untrusted']) {
    endpoint.reason = reason
    const response = await fetch('http://127.0.0.1:' + server.port + '/mcp', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'events/subscribe', params }),
    })
    const body = await response.text()
    const result = JSON.parse(body.match(/^data: (.*)$/m)?.[1] ?? body)
    const code = reason === 'untrusted' ? 'challenge_failed' : reason
    assert.equal(result.error.data.reason, code)
    assert.equal(events.status('a').probe.last_error, code)
    assert.equal(calls.at(-1)!.info.code, code)
    assert.equal(calls.at(-1)!.info.rpcCode, -32015)
    assert.doesNotMatch(JSON.stringify([body, calls]), /whsec_|receiver\.invalid|untrusted/)
  }
})

test('legacy rows only use transitions recorded by queue time, with no fallback to current subscription times', async (t) => {
  const { db, endpoint, events, subscribe, complete, admin, notifications } = fixture(t)
  await subscribe()
  const first = new Date(endpoint.now).toISOString()
  endpoint.now += 30001
  await subscribe()
  const prior = new Date(endpoint.now).toISOString()
  endpoint.now += 10
  complete()
  await events.drain()
  db.exec('DELETE FROM dw_delivery_context')
  endpoint.now += 30001
  await subscribe()
  const [delivery] = admin().deliveries
  assert.equal(delivery.activated, first)
  assert.equal(delivery.renewed, prior)
  assert.equal(delivery.verified, prior)
  assert.equal(delivery.requested, prior)
  assert.equal(notifications().deliveries[0].at_match?.renewed_at, prior)
  assert.equal(notifications().deliveries[0].renewed_at, new Date(endpoint.now).toISOString())
  db.exec('UPDATE dw_outbox SET queued_at=NULL')
  assert.equal(admin().deliveries[0].activated, undefined)
  assert.equal(notifications().deliveries[0].at_match?.subscription, 'unknown')
})
