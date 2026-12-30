import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { History, activity } from '../../src/admin/history.ts'
import { delivery } from '../../src/admin/delivery.ts'
import { RuntimePool } from '../../src/host/pool.ts'
import { parseConfig, pin } from '../../src/policy/config.ts'
import type { NativeHost, Data } from '../../src/types.ts'

test('owner history is scoped, searchable, stable across inserts, and expires on scope change', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-panel-')))
  const root = join(dir, 'example'),
    stateDir = join(dir, 'state')
  mkdirSync(root)
  const pool = new RuntimePool(stateDir, { async verify() {} } as NativeHost)
  t.after(async () => {
    await pool.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function create(connectionId: string) {
    return pool.add(
      parseConfig({
        enabled: true,
        admission: true,
        stateDir,
        port: 0,
        credentialRef: 'DOT_USE_DSH_TOKEN',
        connectionId,
        workspaceBindings: [{ id: 'demo', kind: 'workspace', name: '培训资料', root }],
      }),
    )
  }
  const a = create('a'),
    b = create('b')
  const history = (action: string, args: Data = {}, rt = a) =>
    new History(rt, action, { id: rt.access.connectionId, revision: 'initial', ...args })
  const j = pool.journal
  function add(i: number, rt = a) {
    const task = '交付 ' + i
    const saved = j.submit(rt.access, {
      request_id: 'demo-' + i,
      binding_key: pin(root),
      workspace_id: 'demo',
      task,
    })
    const job = j.claim(saved.job_id)
    j.observe(job.job_id, {
      status: i === 6 ? 'failed' : 'completed',
      stage: 'turn_end',
      seq: 2,
      result: { text: '结果 ' + i },
    })
    rt.audit!.record(
      {
        tool: i === 1 ? 'harness_read_result' : 'harness_get_task',
        status: 200,
        started: performance.now(),
        method: 'tools/call',
        isError: i === 6,
        code: i === 6 ? 'SCOPE_DENIED' : undefined,
      },
      { job_id: job.job_id },
      {},
      'internal',
    )
    return job
  }
  const first = add(1)
  const other = add(1, b)
  for (let i = 2; i <= 19; i++) add(i)
  assert.equal(activity(a).attention, 1)
  const begin = history('works.page').works()
  assert.equal(begin.items.length, 12)
  assert.equal(begin.items[0].group, 'attention')
  assert.ok(begin.nextCursor)
  add(20)
  const tail = history('works.page', { cursor: begin.nextCursor }).works()
  assert.equal(tail.items.length, 7)
  assert.equal(tail.items.at(-1)?.workId, first.work_id)
  assert.equal(tail.nextCursor, undefined)
  for (const param of [
    { revision: 'changed' },
    { query: '交付' },
    { filter: 'attention' },
    { cursor: begin.nextCursor + 'x' },
  ]) {
    assert.throws(() => history('works.page', { cursor: begin.nextCursor, ...param }).works(), {
      code: 'CURSOR_EXPIRED',
    })
  }
  assert.throws(() => history('works.page', { cursor: begin.nextCursor }, b).works(), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => history('events.page', { cursor: begin.nextCursor }).events(), {
    code: 'CURSOR_EXPIRED',
  })
  assert.throws(() => history('work.detail', { workId: other.work_id }).detail(), { code: 'NOT_FOUND' })
  assert.equal(
    history('work.detail', { workId: first.work_id }).detail().items[0].sessionId,
    first.session_id,
  )
  for (const query of [first.job_id, first.session_id, first.work_id]) {
    assert.equal(history('works.page', { query }).works().items[0].workId, first.work_id)
  }
  assert.equal(history('events.page', { jobId: other.job_id }).events().items.length, 0)
  assert.ok(
    history('events.page', { jobId: first.job_id })
      .events()
      .items.some((e) => e.event === 'work.completed'),
  )
  const audit = history('audit.page').audit()
  assert.equal(history('audit.page', { cursor: audit.nextCursor }).audit().items.length, 8)
  assert.equal(history('audit.page', { query: 'harness_read_result' }).audit().items[0].jobId, first.job_id)
  assert.equal(history('audit.page', { filter: 'samples' }).audit().items.length, 2)
  assert.equal(history('audit.page', { filter: 'failed' }).audit().items[0].status, 200)
  assert.equal(history('audit.page', { jobId: other.job_id }).audit().items.length, 0)
  a.audit!.record(
    {
      method: 'events/subscribe',
      event: 'work.failed',
      status: 200,
      started: performance.now(),
      isError: false,
    },
    { job_id: first.job_id },
    {},
    'internal',
  )
  const request = history('audit.page', { query: 'work.failed' }).audit().items
  assert.equal(request.length, 1)
  assert.equal(request[0].tool, 'events/subscribe')
  assert.equal(request[0].event, 'work.failed')
  assert.equal(history('audit.page', { query: 'work.failed' }, b).audit().items.length, 0)
  const jump = { jobId: first.job_id, sessionId: first.session_id, workspaceId: first.workspace_id }
  assert.equal((await delivery(a, 'session.check', jump)).sessionId, first.session_id)
  await assert.rejects(delivery(b, 'session.check', jump), { code: 'NOT_FOUND' })
  await assert.rejects(delivery(a, 'session.check', { ...jump, sessionId: other.session_id }), {
    code: 'NOT_FOUND',
  })
  a.setPolicyCheck(() => false)
  assert.throws(() => history('works.page').works(), { code: 'BINDING_CHANGED' })
})
