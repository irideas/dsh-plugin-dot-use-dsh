import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, chmodSync, lstatSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Journal } from '../../src/work/index.ts'
import { Events } from '../../src/events/index.ts'
import type { Data } from '../../src/types.ts'

const owner = { connectionId: 'private', workspaceIds: ['calc', 'test'] }
const foreign = { connectionId: 'other', workspaceIds: ['calc'] }
const readless = { connectionId: 'private', workspaceIds: ['test'] }
const input = {
  workspace_id: 'calc',
  binding_key: 'binding-1',
  task: '修复回车重复计算',
  request_id: 'fix-enter',
  context_update: { objective: '计算器', constraints: ['暂不发布'], rationale: '需要复核' },
}
const done = {
  status: 'completed',
  seq: 26,
  turns: [1],
  stage: 'turn_end',
  result: { revision: 'r1', text: '模型声称全部通过' },
  checks: [{ source: 'tool', status: 'passed', revision: 'r1', exit_code: 0, seq: 23 }],
  changes: [{ change_id: 'chg1', revision: 'file1', path: 'src/input.js', patch: 'hidden diff' }],
} as const
function temp(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'dot-work-ledger-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
function create(t: TestContext, root = temp(t)) {
  const journal = new Journal(root)
  t.after(() => journal.close())
  const events = new Events(journal.db)
  journal.emit = (e) => events.record(e)
  return journal
}
const code = (code: string) => ({ code })
const count = (j: Journal, table: string) => j.db.prepare('SELECT count(*) AS n FROM ' + table).get()!.n

test('private file, exclusive writer and schema guards', (t) => {
  const root = temp(t)
  const journal = create(t, root)
  const file = join(root, 'journal.sqlite')
  assert.equal(lstatSync(root).mode & 0o777, 0o700)
  assert.equal(lstatSync(file).mode & 0o777, 0o600)
  assert.throws(() => new Journal(root), code('STORE_UNAVAILABLE'))
  const contender = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `
    import { DatabaseSync } from "node:sqlite"
    const db = new DatabaseSync(process.argv[1])
    try {
      db.exec('BEGIN EXCLUSIVE')
      process.exitCode = 1
    } catch(e) {
      if(e.errcode!==5) throw e
    } finally { db.close() }
  `,
    file,
  ])
  assert.equal(contender.status, 0, contender.stderr.toString())
  journal.close()
  chmodSync(file, 0o640)
  assert.throws(() => new Journal(root), code('STORE_UNAVAILABLE'))
  chmodSync(file, 0o600)
  const db = new DatabaseSync(file)
  db.exec('PRAGMA user_version=2')
  db.close()
  assert.throws(() => new Journal(root), code('STORE_UNAVAILABLE'))
  const alias = temp(t)
  symlinkSync(file, join(alias, 'journal.sqlite'))
  assert.throws(() => new Journal(alias), code('STORE_UNAVAILABLE'))
})

test('A07 canonical request fingerprint and exactly one durable claim across retries', async (t) => {
  const root = temp(t),
    j = create(t, root)
  const replies = await Promise.all(
    Array.from({ length: 20 }, async (_, i) =>
      j.submit(owner, i % 2 ? input : Object.fromEntries(Object.entries(input).reverse())),
    ),
  )
  assert.equal(new Set(replies.map((r) => r.job_id)).size, 1)
  assert.equal(replies.filter((r) => r.duplicate).length, 19)
  const id = replies[0].job_id
  assert.equal(count(j, 'revisions'), 1)
  const claimed = j.claim(id)
  assert.throws(() => j.claim(id), code('BUSY'))
  assert.throws(() => j.submit(owner, { ...input, task: 'different' }), code('ID_CONFLICT'))
  assert.throws(() => j.cancel(owner, { job_id: id, request_id: input.request_id }), code('ID_CONFLICT'))
  assert.deepEqual(
    j.list(owner, { request_id: input.request_id }).items.map((i: Data) => i.job_id),
    [id],
  )
  j.close()
  const again = create(t, root)
  assert.equal(again.active()[0].rpc_id, claimed.rpc_id)
  assert.equal(again.submit(owner, input).status, 'accepted')
  assert.throws(() => again.claim(id), code('BUSY'))
})

test('A05/A14 three jobs, two sessions, immutable receipts and inherited decisions', (t) => {
  const j = create(t),
    first = j.submit(owner, input)
  const j1 = j.claim(first.job_id)
  j.observe(j1.job_id, { status: 'running', seq: 1, persisted: true, turns: [1] })
  assert.equal(j.get(owner, j1.job_id).task, '')
  const completed = j.observe(j1.job_id, {
    ...done,
    turns: [1],
    checks: [...done.checks],
    changes: [...done.changes],
  })
  const follow = {
    job_id: j1.job_id,
    expected_work_revision: completed.work_revision,
    request_id: 'follow',
    task: '补长按用例',
    binding_key: 'binding-1',
  }
  const j2 = j.claim(j.submit(owner, follow).job_id)
  assert.equal(j2.session_id, j1.session_id)
  assert.equal(j2.parent_rpc_id, j1.rpc_id)
  assert.notEqual(j2.rpc_id, j1.rpc_id)
  assert.ok(!('mode' in j2))
  assert.deepEqual(j2.constraints, ['暂不发布'])
  const done2 = j.observe(j2.job_id, {
    status: 'completed',
    seq: 50,
    stage: 'turn_end',
    turns: [2],
    result: { text: '完成' },
  })
  assert.deepEqual(done2.checks, [])
  assert.equal(j.submit(owner, follow).duplicate, true)
  assert.throws(() => j.submit(owner, { ...follow, request_id: 'again' }), code('REVISION_CHANGED'))
  const j3 = j.claim(
    j.submit(owner, {
      ...input,
      request_id: 'investigate',
      work_id: j1.work_id,
      expected_work_revision: done2.work_revision,
      context_update: { constraints: ['仅分析'] },
    }).job_id,
  )
  assert.notEqual(j3.session_id, j1.session_id)
  assert.deepEqual(j3.constraints, ['暂不发布', '仅分析'])
  assert.equal(j.sessionsFor(owner, j1.work_id).length, 1)
  const j3sent = j.observe(j3.job_id, { stage: 'sent' })
  assert.equal(j.sessionsFor(owner, j1.work_id).length, 2)
  assert.equal(j.list(owner, { work_id: j1.work_id }).items.length, 3)
  assert.deepEqual(j.get(owner, j1.job_id).result, done.result)
  assert.equal(j.get(owner, j1.job_id).work_revision, j3sent.work_revision)
  assert.equal(j.submit(owner, input).work_revision, 1)
  assert.equal(j.search(owner, { query: '长按', kinds: ['job'] })[0].id, j2.job_id)
  assert.equal(j.search(owner, { query: 'input.js', kinds: ['artifact'] })[0].source_ref, j1.job_id)
  assert.equal(j.search(owner, { query: '暂不', kinds: ['decision'] })[0].source_ref, input.request_id)
  assert.equal(j.search(owner, { query: 'hidden diff' }).length, 0)
})

test('A06 exact cancellation, no implicit success after admission, no stale cancellation', (t) => {
  const j = create(t),
    id = j.submit(owner, input).job_id
  assert.throws(() => j.cancel(owner, { job_id: id }), code('REVISION_CHANGED'))
  const c = { job_id: id, request_id: 'cancel-1' }
  assert.equal(j.cancel(owner, c).status, 'cancelled')
  assert.equal(j.cancel(owner, c).duplicate, true)
  assert.throws(() => j.claim(id), code('BUSY'))
  assert.equal(j.active().length, 0)
  const second = j.submit(owner, { ...input, request_id: 'fix-2' })
  j.claim(second.job_id)
  j.observe(second.job_id, { stage: 'sending' })
  const cancel = { request_id: 'cancel-2', job_id: second.job_id }
  assert.equal(j.cancel(owner, cancel).status, 'cancel_requested')
  assert.equal(
    j.observe(second.job_id, { status: 'running', seq: 13, turns: [2] }).status,
    'cancel_requested',
  )
  assert.equal(
    j.observe(second.job_id, { status: 'completed', seq: 18, turns: [2], result: { text: '自然结束' } })
      .status,
    'completed',
  )
  assert.equal(j.cancel(owner, cancel).status, 'cancel_requested')
  assert.equal(j.get(owner, second.job_id).status, 'completed')
  assert.equal(j.list(owner, { request_id: 'cancel-2' }).items[0].job_id, second.job_id)
})

test('A08/A15 reconstruct heads; stale event, gap, busy guard and monotonic terminal state', (t) => {
  const root = temp(t),
    j = create(t, root)
  const row = j.claim(j.submit(owner, input).job_id)
  const read = (db: Journal) => db.overview(owner, { work_id: row.work_id })
  const a = j.observe(row.job_id, { status: 'running', seq: 2, turns: [1], progress: 2 })
  const b = j.observe(row.job_id, { status: 'running', seq: 3, turns: [1], progress: 25 })
  assert.equal(a.work_revision, b.work_revision)
  j.observe(row.job_id, { status: 'completed', seq: 2 })
  assert.equal(read(j).phase, 'running')
  j.claimWriter(owner, row.rpc_id)
  j.observe(row.job_id, { gap: true, status: 'completed', seq: 3 })
  assert.equal(read(j).stale, true)
  const concurrent = j.claim(j.submit(owner, { ...input, request_id: 'different' }).job_id)
  assert.throws(() => j.claimWriter(owner, concurrent.rpc_id), code('BUSY'))
  const final = j.observe(row.job_id, {
    ...done,
    turns: [1],
    checks: [...done.checks],
    changes: [...done.changes],
  })
  assert.deepEqual(
    final.checks.map((c: Data) => c.exit_code),
    [0],
  )
  const head = read(j)
  assert.equal(head.phase, 'completed')
  assert.equal(head.group_finished, true)
  assert.equal(head.requires_attention, false)
  assert.equal(head.stale, false)
  assert.deepEqual(head.gaps, [])
  assert.equal(JSON.stringify(head).includes('hidden diff'), false)
  j.observe(row.job_id, { status: 'running', seq: 99 })
  assert.equal(read(j).work_revision, final.work_revision)
  j.db.exec('DELETE FROM work_heads')
  j.close()
  const reopened = create(t, root)
  const { next_cursor: cursor, ...expected } = head
  const { next_cursor, ...rebuilt } = read(reopened)
  assert.deepEqual(rebuilt, expected)
  assert.ok(reopened.overview(owner, { work_id: row.work_id, since: cursor }).unchanged)
  assert.equal(reopened.get(owner, row.job_id).changes[0].patch, 'hidden diff')
})

test('A16 authorization applies before history, search, replays and overview cursor pagination', (t) => {
  const j = create(t)
  const jobs = []
  for (let i = 0; i < 5; i++) jobs.push(j.submit(owner, { ...input, request_id: 'id' + i }))
  const first = jobs[0]
  for (const who of [readless, foreign]) {
    assert.throws(() => j.get(who, first.job_id), code('NOT_FOUND'))
    assert.throws(() => j.sessionsFor(who, first.work_id), code('NOT_FOUND'))
    assert.equal(j.overview(who, {}).items.length, 0)
    assert.equal(j.list(who, {}).items.length, 0)
    assert.equal(j.search(who, { query: '暂不' }).length, 0)
  }
  assert.throws(() => j.submit(readless, { ...input, request_id: 'id0' }), code('NOT_FOUND'))
  assert.throws(() => j.assertBinding(owner, 'calc', 'other'), code('BINDING_CHANGED'))
  const a = j.overview(owner, { limit: 2 })
  assert.equal(a.items.length, 2)
  assert.throws(() => j.overview(foreign, { since: a.next_cursor }), code('CURSOR_EXPIRED'))
  assert.throws(() => j.overview(owner, { since: 'fake' }), code('CURSOR_EXPIRED'))
  const b = j.overview(owner, { since: a.next_cursor, limit: 2 })
  const c = j.overview(owner, { since: b.next_cursor, limit: 2 })
  assert.equal(new Set([...a.items, ...b.items, ...c.items].map((r) => r.work_id)).size, 5)
  assert.equal(c.truncated, false)
  const updated = j.claim(first.job_id)
  const delta = j.overview(owner, { since: c.next_cursor })
  assert.deepEqual(
    delta.items.map((r: Data) => r.work_id),
    [updated.work_id],
  )
})

test('A18 one hundred routine positions do not inflate the revision and repeated approvals collapse', (t) => {
  const j = create(t)
  const id = j.claim(j.submit(owner, input).job_id).job_id
  j.observe(id, { status: 'running', stage: 'turn', turns: [1], seq: 0 })
  const revision = j.get(owner, id).work_revision
  for (let n = 1; n <= 100; n++)
    j.observe(id, { status: 'running', stage: 'turn', turns: [1], seq: n, progress: n })
  assert.equal(j.get(owner, id).work_revision, revision)
  const blocked = {
    status: 'waiting_input' as const,
    interactions: [{ kind: 'approval', id: 'check-a' }],
    seq: 102,
  }
  j.observe(id, blocked)
  j.observe(id, blocked)
  assert.equal(
    j.db.prepare("SELECT count(*) AS n FROM dw_events WHERE kind='work.approval_required'").get()!.n,
    1,
  )
  assert.equal(j.overview(owner).items[0].phase, 'waiting_input')
  j.observe(id, { status: 'running', seq: 102 })
  j.observe(id, { ...blocked, seq: 101 })
  j.observe(id, blocked)
  assert.equal(j.overview(owner).items[0].phase, 'running')
  assert.equal(count(j, 'dw_outbox'), 0)
})

test('A19 transactional rollback keeps facts, receipts, heads, observations and events consistent', (t) => {
  const j = create(t)
  const emit = j.emit
  j.emit = (e) => {
    emit(e)
    throw new Error('interrupted')
  }
  assert.throws(() => j.submit(owner, input), /interrupted/)
  for (const table of ['works', 'jobs', 'revisions', 'receipts', 'decisions', 'work_heads', 'dw_events'])
    assert.equal(count(j, table), 0)
  j.emit = emit
  const job = j.claim(j.submit(owner, input).job_id)
  const before = count(j, 'dw_events')
  j.emit = (e) => {
    emit(e)
    throw new Error('after event')
  }
  assert.throws(
    () =>
      j.observe(job.job_id, { ...done, changes: [...done.changes], turns: [1], checks: [...done.checks] }),
    /after event/,
  )
  assert.equal(j.get(owner, job.job_id).work_revision, job.work_revision)
  assert.equal(count(j, 'observations'), 0)
  assert.equal(count(j, 'artifacts'), 0)
  assert.equal(count(j, 'dw_events'), before)
  j.emit = emit
  j.db.exec('PRAGMA query_only=ON')
  assert.throws(
    () => j.submit(owner, { ...input, request_id: 'new-work', workspace_id: 'test' }),
    code('STORE_UNAVAILABLE'),
  )
})

test('A15 dropped projections can be rebuilt after an offline backup without a new prompt', (t) => {
  const root = temp(t),
    backup = temp(t)
  const j = create(t, root)
  const first = j.claim(j.submit(owner, input).job_id)
  const status = j.observe(first.job_id, {
    status: 'running',
    stage: 'turn',
    turns: [1],
    seq: 5,
    persisted: true,
  })
  const events = count(j, 'dw_events')
  j.close()
  cpSync(root, backup, { recursive: true, preserveTimestamps: true })
  const db = new DatabaseSync(join(backup, 'journal.sqlite'))
  db.exec('DROP VIEW search_index; DROP TABLE work_heads')
  db.close()
  const copy = create(t, backup)
  assert.equal(copy.overview(owner).items[0].work_revision, status.work_revision)
  assert.equal(copy.search(owner, { query: '复核' })[0].kind, 'decision')
  assert.equal(copy.active()[0].rpc_id, first.rpc_id)
  copy.db.exec('DROP VIEW search_index; DROP TABLE work_heads')
  copy.rebuild()
  assert.equal(copy.search(owner, { query: '回车' })[0].id, first.job_id)
  assert.equal(copy.submit(owner, input).duplicate, true)
  assert.throws(() => copy.claim(first.job_id), code('BUSY'))
  assert.equal(count(copy, 'dw_events'), events)
})

test('A08 evidence survives incomplete final snapshot, repeated progress and restart', (t) => {
  const root = temp(t),
    j = create(t, root)
  const id = j.claim(j.submit(owner, input).job_id).job_id
  const checks = [
    { source: 'tool', tool: 'run_tests', exit_code: 1, seq: 6, revision: 'before', status: 'failed' },
    {
      source: 'tool',
      tool: 'run_tests',
      exit_code: 0,
      seq: 12,
      revision: 'after',
      status: 'passed',
    },
  ]
  const observed = { status: 'running' as const, turns: [1], stage: 'turn', seq: 17, checks }
  const progress = j.observe(id, observed)
  assert.equal(j.observe(id, observed).work_revision, progress.work_revision)
  j.close()
  const reloaded = create(t, root)
  const final = reloaded.observe(id, {
    status: 'completed',
    seq: 22,
    stage: 'turn_end',
    result: { revision: 'after' },
    checks: [],
  })
  assert.equal(final.checks.length, 2)
  assert.deepEqual(
    final.checks.map((entry: Data) => entry.status),
    ['failed', 'passed'],
  )
  assert.equal(reloaded.overview(owner).items[0].phase, 'completed')
  assert.deepEqual(
    reloaded.db
      .prepare("SELECT kind FROM dw_events WHERE kind LIKE 'verification.%' OR kind LIKE '%milestone%'")
      .all(),
    [],
  )
})

test('A09 records a blocked cause, accepts only native evidence for recovery', (t) => {
  const j = create(t)
  const job = j.claim(j.submit(owner, input).job_id)
  j.observe(job.job_id, { status: 'needs_check', stage: 'reconcile', reason: 'HOST_UNAVAILABLE' })
  assert.equal(j.get(owner, job.job_id).reason, 'HOST_UNAVAILABLE')
  assert.throws(() => j.claim(job.job_id), code('BUSY'))
  j.observe(job.job_id, { status: 'running', stage: 'turn', seq: 23, persisted: true })
  const reason = j.db
    .prepare('SELECT reason FROM revisions WHERE work_id=? AND work_revision=3')
    .get(job.work_id)!.reason
  assert.equal(reason, 'needs_check/HOST_UNAVAILABLE')
  assert.equal(j.get(owner, job.job_id).task, '')
})

test('A06 resumed cancellation cannot target another turn, and retains a durable sent marker', (t) => {
  const root = temp(t),
    j = create(t, root)
  const first = j.claim(j.submit(owner, input).job_id)
  let rev = j.observe(first.job_id, { status: 'completed', stage: 'turn_end', turns: [1] }).work_revision
  const args = {
    job_id: first.job_id,
    task: '补测试',
    request_id: 'not-sent',
    binding_key: 'binding-1',
    expected_work_revision: rev,
  }
  const blocked = j.submit(owner, args)
  rev = j.cancel(owner, { job_id: blocked.job_id, request_id: 'stop-before-send' }).work_revision
  const next = j.claim(j.submit(owner, { ...args, request_id: 'next', expected_work_revision: rev }).job_id)
  assert.equal(next.session_id, first.session_id)
  assert.equal(next.parent_rpc_id, first.rpc_id)
  j.observe(next.job_id, { stage: 'sending' })
  j.cancel(owner, { job_id: next.job_id, request_id: 'stop-now' })
  j.observe(next.job_id, { stage: 'cancelling' })
  j.observe(next.job_id, { status: 'cancel_requested', stage: 'awaiting_turn_end' })
  j.close()
  const job = create(t, root).active()[0]
  assert.equal(job.cancel_attempted, true)
  assert.equal(job.status, 'cancel_requested')
  assert.equal(job.job_id, next.job_id)
})

test('A07/A17 replay is read-only, scoped and matched before stale revision or model checks', (t) => {
  const j = create(t)
  assert.equal(j.replay(owner, input), undefined)
  const first = j.claim(j.submit(owner, input).job_id)
  const finished = j.observe(first.job_id, { status: 'completed', stage: 'turn_end', turns: [1] })
  const more = {
    job_id: first.job_id,
    binding_key: 'binding-1',
    task: '补测试',
    request_id: 'more',
    expected_work_revision: finished.work_revision,
  }
  const receipt = j.submit(owner, more)
  j.claim(receipt.job_id)
  j.db.exec('PRAGMA query_only=ON')
  assert.deepEqual(j.replay(owner, more), { ...receipt, duplicate: true })
  assert.equal(j.replay(owner, input)!.status, 'accepted')
  assert.equal(j.replay(foreign, input), undefined)
  assert.throws(() => j.replay(readless, more), code('NOT_FOUND'))
  assert.throws(() => j.replay(owner, { ...input, binding_key: 'other' }), code('BINDING_CHANGED'))
  assert.throws(() => j.replay(owner, { ...more, task: 'another' }), code('ID_CONFLICT'))
})

test('A14 independent investigations extend the work and cap root summaries', (t) => {
  const j = create(t)
  const first = j.claim(j.submit(owner, input).job_id)
  let job = j.observe(first.job_id, { status: 'completed', stage: 'turn_end', turns: [1] })
  for (let n = 1; n <= 5; n++) {
    const receipt = j.submit(owner, {
      ...input,
      request_id: 'probe-' + n,
      work_id: first.work_id,
      expected_work_revision: job.work_revision,
      context_update: {},
    })
    const investigation = j.claim(receipt.job_id)
    job = j.observe(investigation.job_id, {
      status: 'completed',
      stage: 'turn_end',
      result: { revision: 'A' },
      turns: [1],
    })
    const head = j.overview(owner, { work_id: first.work_id })
    assert.equal(head.phase, 'completed')
    assert.equal(head.group_finished, true)
    assert.equal(head.root_count, n + 1)
    assert.equal(head.roots.length, Math.min(n + 1, 5))
    assert.equal(head.truncated, n === 5)
  }
})

test('A03 a test observed in flight and matched to the delivered snapshot is one native run', (t) => {
  const j = create(t),
    row = j.claim(j.submit(owner, input).job_id)
  const evidence = {
    tool: 'run_tests',
    source: 'tool',
    seq: 13,
    turn: 1,
    revision: 'test-files',
    status: 'passed',
    exit_code: 0,
  }
  const before = j.observe(row.job_id, { status: 'running', seq: 15, checks: [evidence] })
  const after = j.observe(row.job_id, {
    status: 'completed',
    seq: 22,
    result: { revision: 'tree' },
    checks: [{ ...evidence, source_revision: 'test-files', revision: 'tree', matches_delivery: true }],
  })
  assert.equal(after.checks.filter((c: Data) => c.tool === 'run_tests').length, 1)
  assert.equal(after.checks[0].id, before.checks[0].id)
  assert.equal(after.checks[0].source_revision, 'test-files')
  assert.equal(after.checks[0].revision, 'tree')
  assert.equal(after.checks[0].matches_delivery, true)
})

test('opening an old work projection replaces the label without repeating work or changing receipts', (t) => {
  const root = temp(t)
  const j = create(t, root)
  const first = j.claim(j.submit(owner, input).job_id)
  j.observe(first.job_id, { status: 'completed', result: { text: 'retained' }, turns: [1], seq: 8 })
  const history = () => ['jobs', 'revisions', 'receipts', 'dw_events'].map((table) => count(j, table))
  const before = history()
  j.db.exec(`UPDATE work_heads SET payload=json_set(json_remove(payload,'$.cancelled','$.failed'),
    '$.phase','review','$.acceptance','pending','$.group_finished',json('false'),'$.gaps',json('["old"]'));
    UPDATE jobs SET data=json_set(data,'$.acceptance','pending','$.checks',json('[{"type":"criterion","status":"unverified"}]'))`)
  j.close()
  const next = create(t, root)
  const item = next.overview(owner).items[0]
  assert.equal(item.phase, 'completed')
  assert.equal(item.group_finished, true)
  assert.equal(item.requires_attention, false)
  assert.deepEqual(item.gaps, [])
  assert.ok(!JSON.stringify(item).includes('acceptance'))
  const saved = next.get(owner, first.job_id)
  assert.equal(saved.result.text, 'retained')
  assert.deepEqual(saved.checks, [])
  assert.equal(saved.session_id, first.session_id)
  assert.deepEqual(
    ['jobs', 'revisions', 'receipts', 'dw_events'].map((table) => count(next, table)),
    before,
  )
  assert.equal(next.active().length, 0)
  assert.equal(next.replay(owner, input)?.job_id, first.job_id)
})

test('mixed groups preserve outcomes through cancellation, extension, archive and restore', (t) => {
  const j = create(t)
  const group = j.submit(owner, { ...input, parallel_tasks: ['one', 'two'] })
  const head = () => j.overview(owner, { work_id: group.work_id })
  const [one, two] = group.items
  assert.equal(head().phase, 'pending')
  j.claim(one.job_id)
  j.cancel(owner, { job_id: two.job_id, request_id: 'cancel-two' })
  assert.equal(head().phase, 'running')
  j.observe(one.job_id, { status: 'completed' })
  assert.deepEqual(
    [head().phase, head().completed, head().cancelled, head().group_finished],
    ['cancelled', 1, 1, true],
  )
  const third = j.submit(owner, {
    ...input,
    work_id: group.work_id,
    expected_work_revision: head().work_revision,
    request_id: 'third',
  })
  j.claim(third.job_id)
  assert.equal(head().group_finished, false)
  j.observe(third.job_id, { status: 'failed', reason: 'HOST_ERROR' })
  assert.deepEqual(
    [head().phase, head().failed, head().finished, head().group_finished],
    ['failed', 1, 3, true],
  )
  const archive = (job_id: string, archived = true) =>
    j.archive(owner, { job_id, binding_key: input.binding_key, archived, request_id: job_id + archived })
  archive(third.job_id)
  archive(one.job_id)
  assert.equal(head().archived, false)
  archive(two.job_id)
  assert.equal(head().archived, true)
  assert.equal(head().phase, 'failed')
  archive(one.job_id, false)
  assert.equal(head().archived, false)
  assert.equal(head().phase, 'failed')
  assert.equal(head().latest_job.job_id, third.job_id)
})
