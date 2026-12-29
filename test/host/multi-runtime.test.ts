import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { RuntimePool } from '../../src/host/pool.ts'
import type { Runtime } from '../../src/host/runtime.ts'
import { installExclusions } from '../../src/files/tree.ts'
import { queryAudit } from '../../src/audit/query.ts'
import { observe } from '../../src/mcp/diagnostics.ts'
import type { Send } from '../../src/events/webhook.ts'
import type { Config } from '../../src/policy/config.ts'
import type { Binding, Data, NativeHost } from '../../src/types.ts'

function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dw-pool-')))
  const stateDir = join(dir, 'state')
  const root = join(dir, 'workspace')
  const other = join(dir, 'other')
  for (const path of [root, other]) mkdirSync(path)
  writeFileSync(join(root, 'redacted'), 'hidden')
  writeFileSync(join(root, 'ok'), 'public')
  const config = (connectionId: string, overrides: Partial<Binding> = {}): Config => ({
    connectionId,
    stateDir,
    enabled: true,
    admission: true,
    port: 0,
    credentialRef: 'DOT_WORK_TEST',
    workspaceBindings: [
      {
        id: 'w',
        root,
        name: 'fixture',
        kind: 'workspace',
        scopes: ['files', 'history', 'analysis', 'develop'],
        excludedNames: ['excluded', 'redacted'],
        ...overrides,
      },
    ],
  })
  const finished = new Set<string>()
  const dispatched: string[] = []
  const host: NativeHost = {
    async verify() {},
    async listModels() {
      return { items: [] }
    },
    async listSessions() {
      return { items: [] }
    },
    async readSession() {
      return { items: [] }
    },
    async searchMessages() {
      return { items: [] }
    },
    async create() {},
    async prompt(_, j) {
      dispatched.push(j.connection_id)
    },
    async cancel() {
      return { status: 'cancelled', seq: 3 }
    },
    async observe(_, j) {
      return finished.has(j.connection_id)
        ? { status: 'completed', seq: 2, turns: [1], result: { text: 'done' } }
        : { status: 'running', seq: 1, turns: [1] }
    },
  }
  const sent: string[] = []
  let verified = 0
  const send: Send = async (_url, body, _headers, signal, ready) => {
    assert.ok(!signal.aborted)
    const message = JSON.parse(body)
    if (message.type === 'verification') {
      verified++
      return { status: 200, body }
    }
    assert.equal(ready?.(), true)
    sent.push(message.data.job_id)
    return { status: 204 }
  }
  const probe = { mode: 'probe' as const, callbackHosts: ['receiver.invalid'], key: randomBytes(32) }
  const pools = new Set<RuntimePool>()
  const open = (receive = send) => {
    const pool = new RuntimePool(stateDir, host, probe, { send: receive })
    pools.add(pool)
    return pool
  }
  t.after(async () => {
    for (const pool of pools) await pool.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    root,
    other,
    stateDir,
    config,
    finished,
    dispatched,
    host,
    sent,
    verified: () => verified,
    open,
    pool: open(),
  }
}

const start = (rt: Runtime, mode = 'analysis', request_id = 'same') =>
  rt.call('harness_start_task', { workspace_id: 'w', task: 'sample', mode, request_id })
const params = (job: Data, secret: string) => ({
  name: 'work.completed',
  arguments: { workspace_id: 'w', work_id: job.work_id, job_id: job.job_id },
  delivery: { url: 'https://receiver.invalid/callback', mode: 'webhook', secret },
})

test('one journal, independent requests and dispatch, workspace read and write conflicts span connections', async (t) => {
  const { pool, config, finished, dispatched, root } = fixture(t)
  const a = pool.add(config('a', { engineering: true }))
  const b = pool.add(config('b'))
  assert.equal(a.events, b.events)
  assert.equal(a.journal, b.journal)
  assert.equal(pool.get('a'), a)
  assert.deepEqual([...pool.values()], [a, b])
  const [first, second] = await Promise.all([start(a), start(b)])
  assert.notEqual(first.job_id, second.job_id)
  assert.equal((await start(a)).duplicate, true)
  assert.equal((await start(b)).job_id, second.job_id)
  for (const name of ['harness_get_task', 'harness_read_result'])
    await assert.rejects(b.call(name, { job_id: first.job_id }), { code: 'NOT_FOUND' })
  await assert.rejects(a.call('harness_cancel_task', { job_id: second.job_id, request_id: 'cancel' }), {
    code: 'NOT_FOUND',
  })
  await assert.rejects(b.call('harness_overview', { work_id: first.work_id }), { code: 'NOT_FOUND' })
  await b.tick()
  assert.deepEqual(dispatched, ['b'])
  finished.add('b')
  await b.tick()
  await assert.rejects(start(b, 'develop', 'write'), { code: 'BUSY' })
  finished.add('a')
  await a.tick()
  finished.clear()
  const concurrent = await Promise.allSettled([start(a, 'develop', 'write'), start(b, 'develop', 'write')])
  assert.equal(concurrent.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(concurrent.find((r) => r.status === 'rejected')?.reason.code, 'BUSY')
  const [owner, other] = concurrent[0].status === 'fulfilled' ? [a, b] : [b, a]
  await owner.tick()
  const active = pool.journal.active()[0]
  assert.equal(owner.allows(root, 'develop', active.rpc_id), true)
  assert.equal(other.allows(root, 'develop', active.rpc_id), false)
  assert.equal(owner.canEngineer(root, active.rpc_id), owner === a)
  assert.equal(other.canEngineer(root, active.rpc_id), false)
  await assert.rejects(start(other, 'analysis', 'read'), { code: 'BUSY' })
  finished.add(owner.access.connectionId)
  await owner.tick()
  assert.equal(owner.canEngineer(root, active.rpc_id), false)
  assert.equal((await start(other, 'analysis', 'read')).duplicate, false)
})

test('pool shares one exclusion lease, rejects conflicting policies, rolls back failed additions and frees only its last owner', async (t) => {
  const { pool, config, root, other } = fixture(t)
  const a = pool.add(config('a'))
  const b = pool.add(config('b', { excludedNames: ['redacted', 'excluded'], scopes: ['files'] }))
  assert.equal(b.tools().includes('harness_start_task'), false)
  assert.throws(() => pool.add(config('b')), { code: 'BUSY' })
  assert.throws(() => pool.add(config('bad', { root: other })), { code: 'BINDING_CHANGED' })
  assert.throws(() => pool.add(config('alias', { id: 'alias' })), { code: 'BUSY' })
  const conflict = config('conflict', { excludedNames: [] })
  conflict.workspaceBindings.unshift({
    ...config('other', { id: 'other', root: other }).workspaceBindings[0],
  })
  assert.throws(() => pool.add(conflict), { code: 'BINDING_CHANGED' })
  installExclusions([{ root: other }])()
  const listing = async (rt: Runtime) =>
    (await rt.call('harness_list_directory', { workspace_id: 'w' })).entries.map((r: Data) => r.name)
  assert.deepEqual(await listing(a), ['ok'])
  await pool.remove('a')
  assert.deepEqual(a.tools(), [])
  assert.deepEqual(await listing(b), ['ok'])
  await assert.rejects(b.call('harness_read_file', { workspace_id: 'w', path: 'redacted' }), {
    code: 'NOT_FOUND',
  })
  assert.throws(() => installExclusions([{ root }]), { code: 'BUSY' })
  await pool.remove('b')
  installExclusions([{ root }])()
  await pool.close()
  await pool.close()
  assert.throws(() => pool.add(config('c')), { code: 'BUSY' })
})

test('restart, staged connection loading and revocation isolate event delivery even at the same endpoint', async (t) => {
  const { pool, config, open, finished, sent, verified } = fixture(t)
  const a = pool.add(config('a'))
  const b = pool.add(config('b'))
  const [first, second] = await Promise.all([start(a), start(b)])
  const secret = 'whsec_' + randomBytes(32).toString('base64')
  const rpcA = pool.events.rpc('a')!
  const rpcB = pool.events.rpc('b')!
  assert.equal(pool.events.rpc('unknown'), undefined)
  await assert.rejects(rpcA.handle('events/subscribe', params(second, secret)), { code: -32602 })
  await Promise.all([
    rpcA.handle('events/subscribe', params(first, secret)),
    rpcB.handle('events/subscribe', params(second, secret)),
  ])
  assert.equal(verified(), 2)
  finished.add('b')
  finished.add('a')
  await b.tick()
  await a.tick()
  await pool.close()
  const next = open()
  next.add(config('a'))
  await next.events.drain()
  assert.deepEqual(sent, [first.job_id])
  assert.equal(next.events.status('b').delivery.pending, 1)
  const old = next.events.rpc('a')!
  next.add(config('b'))
  await next.remove('a')
  assert.equal(next.events.rpc('a'), undefined)
  next.add(config('a'))
  await assert.rejects(old.handle('events/list', {}), { code: -32602 })
  await next.events.drain()
  assert.deepEqual(sent, [first.job_id, second.job_id])
  assert.equal(next.events.status('b').delivery.received, 1)
  assert.equal(next.events.status('a').delivery.received, 1)
  await next.events.rpc('a')!.handle('events/subscribe', params(first, secret))
  await next.events.drain()
  assert.equal(sent.length, 2)
})

test('event owner suspension preserves the queue, removal suppresses only the affected owner', async (t) => {
  const { pool, config, finished, sent } = fixture(t)
  for (const id of ['a', 'b']) {
    const rt = pool.add(config(id))
    const job = await start(rt)
    const secret = 'whsec_' + randomBytes(32).toString('base64')
    await pool.events.rpc(id)!.handle('events/subscribe', params(job, secret))
    finished.add(id)
    await rt.tick()
  }
  await pool.remove('a')
  await pool.remove('b', false)
  await pool.events.drain()
  assert.deepEqual(sent, [])
  assert.equal(pool.events.status('a').delivery.suppressed, 1)
  assert.equal(pool.events.status('b').delivery.pending, 1)
  pool.add(config('b'))
  await pool.events.drain()
  assert.equal(sent.length, 1)
  assert.equal(pool.events.status('b').delivery.received, 1)
})

test('concurrent audit writers and event history are selectable by connection in one private state directory', async (t) => {
  const { pool, config, stateDir } = fixture(t)
  const a = pool.add(config('a'))
  const b = pool.add(config('b'))
  const job = await start(a)
  const record = (rt: Runtime) =>
    observe(
      { method: 'tools/call', params: { name: 'harness_status', arguments: {} } },
      performance.now(),
      200,
      '{}',
      rt.audit,
      'bearer',
    )
  record(a)
  record(b)
  await pool.remove('a')
  record(b)
  assert.equal(queryAudit(stateDir).calls.length, 3)
  assert.equal(queryAudit(stateDir, { connection: 'a' }).calls.length, 1)
  assert.equal(queryAudit(stateDir, { connection: 'b' }).calls.length, 2)
  assert.throws(() => queryAudit(stateDir, { connection: "' OR 1=1" }))
  const cli = (id: string) =>
    spawnSync(
      process.execPath,
      ['scripts/audit.mjs', '--state', stateDir, '--connection', id, '--events', '--job', job.job_id],
      { encoding: 'utf8' },
    )
  await pool.close()
  assert.equal(cli('a').status, 0)
  assert.notEqual(cli('b').status, 0)
})

test('a stalled callback and its revocation cannot delay or revoke a second connection', async (t) => {
  const { pool: initial, config, finished, open } = fixture(t)
  await initial.close()
  const blocked = Promise.withResolvers<void>()
  const delivered: string[] = []
  let paused = ''
  const pool = open(async (_url, body, _headers, signal) => {
    const data = JSON.parse(body)
    if (data.type === 'verification') return { status: 200, body }
    if (data.data.job_id === paused) {
      blocked.resolve()
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
      throw Error('aborted')
    }
    delivered.push(data.data.job_id)
    return { status: 204 }
  })
  const jobIds: string[] = []
  for (const owner of ['a', 'b']) {
    const rt = pool.add(config(owner))
    const job = await start(rt)
    jobIds.push(job.job_id)
    await pool.events
      .rpc(owner)!
      .handle('events/subscribe', params(job, 'whsec_' + randomBytes(32).toString('base64')))
    finished.add(owner)
    await rt.tick()
  }
  paused = jobIds[0]
  const drained = pool.events.drain()
  await blocked.promise
  assert.deepEqual(delivered, [jobIds[1]])
  await pool.remove('a')
  await drained
  assert.equal(pool.events.status('a').delivery.suppressed, 1)
  assert.equal(pool.events.status('b').delivery.received, 1)
})

test('failed add with a different site audit policy retains working writers and releases new leases', async (t) => {
  const { pool, config, stateDir, other } = fixture(t)
  const a = pool.add(config('a'))
  assert.throws(
    () => pool.add({ ...config('bad', { id: 'other', root: other }), audit: { maxRows: 1 } }),
    /audit policy/,
  )
  installExclusions([{ root: other }])()
  observe(
    { method: 'tools/call', params: { name: 'harness_status', arguments: {} } },
    performance.now(),
    200,
    '{}',
    a.audit,
    'bearer',
  )
  assert.equal(queryAudit(stateDir, { connection: 'a' }).calls.length, 1)
})
