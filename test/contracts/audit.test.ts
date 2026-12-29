import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { createAudit, type AuditRecorder } from '../../src/audit/store.ts'
import { queryAudit } from '../../src/audit/query.ts'
import { startMcp, toolNames } from '../../src/mcp/index.ts'
import { observe } from '../../src/mcp/diagnostics.ts'
import { Journal } from '../../src/work/index.ts'
import { Events } from '../../src/events/index.ts'
import type { Data } from '../../src/types.ts'

const job_id = 'job_' + randomUUID(),
  session_id = 'session-' + randomUUID(),
  work_id = 'work_' + randomUUID()
const revision = randomBytes(32).toString('hex')
const marker = 'private_marker_' + randomUUID()
function state(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'audit-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function cli(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, ['scripts/audit.mjs', '--state', dir, ...args], { encoding: 'utf8' })
}
function record(audit: AuditRecorder, tool: string, args: Data, result: Data) {
  observe(
    { method: 'tools/call', params: { name: tool, arguments: args } },
    performance.now(),
    200,
    'data: ' + JSON.stringify({ result: { structuredContent: result } }) + '\n\n',
    audit,
    'bearer',
  )
}
function noLeak(dir: string) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name)
    assert.equal(lstatSync(file).mode & 0o777, 0o600)
    assert.equal(readFileSync(file).includes(marker), false)
  }
}

test('audit records actual MCP byte ranges and failures, omitting secrets and unauthenticated requests', async (t) => {
  const dir = state(t)
  const audit = createAudit(dir, 'conn')!
  t.after(() => audit.close())
  const token = randomBytes(32).toString('base64')
  const api = await startMcp({
    port: 0,
    token,
    audit,
    tools: () => toolNames,
    call: async () => ({
      job_id,
      work_id,
      session_id,
      revision,
      message_seq: 19,
      role: 'assistant',
      start_byte: 32760,
      end_byte: 32767,
      total_bytes: 32767,
      has_previous: true,
      has_more: false,
      truncated: true,
      text: '答🦊',
      guidance: [marker],
    }),
  })
  t.after(api.close)
  const version = '2026-07-28'
  async function read(args: Data, auth = token) {
    const name = 'harness_read_result'
    return fetch('http://127.0.0.1:' + api.port + '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Method': 'tools/call',
        'Mcp-Protocol-Version': version,
        'Mcp-Name': name,
        'X-Internal-Auth': auth,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: marker,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientInfo': { name: marker, version: '1' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
  }
  assert.equal((await read({}, 'not-authorized')).status, 401)
  const good = await (await read({ job_id, mode: 'tail', max_bytes: 8 })).json()
  assert.equal(good.result.structuredContent.text, '答🦊')
  const bad = await (await read({ job_id, mode: marker })).json()
  assert.equal(bad.result.isError, true)
  const report = cli(dir, '--job', job_id, '--tool', 'harness_read_result')
  assert.equal(report.status, 0, report.stderr)
  const { calls } = JSON.parse(report.stdout)
  assert.equal(calls.length, 2)
  const [error, ok] = calls
  assert.equal(error.code, 'INVALID_ARGUMENT')
  assert.equal(error.is_error, true)
  assert.deepEqual(
    [ok.mode, ok.start_byte, ok.end_byte, ok.content_bytes, ok.total_bytes],
    ['tail', 32760, 32767, 7, 32767],
  )
  assert.deepEqual(
    [ok.connection_id, ok.auth_channel, ok.source, ok.status, ok.truncated, ok.revision],
    ['conn', 'internal', 'unknown', 200, true, revision],
  )
  assert.deepEqual(
    [ok.job_id, ok.work_id, ok.session_id, ok.message_seq, ok.role],
    [job_id, work_id, session_id, 19, 'assistant'],
  )
  assert.equal(Date.parse(ok.finished_at) - Date.parse(ok.started_at), ok.duration_ms)
  assert.equal(report.stdout.includes(token), false)
  assert.equal(report.stdout.includes(marker), false)
  noLeak(dir)
})

test('audit scopes fingerprints to each recorder, captures every hit and never saves text, cursor, client identity or callback', (t) => {
  const left = state(t),
    right = state(t)
  const a = createAudit(left, 'left')!,
    b = createAudit(right, 'right')!
  t.after(() => {
    a.close()
    b.close()
  })
  const args = {
    work_id,
    workspace_id: marker,
    request_id: marker,
    query: marker,
    cursor: marker,
    delivery: { secret: marker, url: marker },
  }
  const data = {
    items: [
      {
        title: marker,
        excerpt: marker,
        session_id,
        role: 'assistant',
        seq: 19,
        revision,
        start_byte: 30000,
        end_byte: 30012,
      },
      { session_id, role: 'user', seq: 1, start_byte: 800, end_byte: 812, excerpt: marker },
      { role: marker, session_id: marker, revision: marker },
    ],
  }
  for (const recorder of [a, a, b]) record(recorder, 'harness_search', args, data)
  record(
    a,
    'harness_get_task',
    { job_id },
    {
      job_id,
      work_id,
      session_id,
      result: {
        preview_truncated: true,
        text: marker,
        content_revision: revision,
        message_seq: 19,
        total_bytes: 102400,
      },
    },
  )
  const [preview, second, first] = queryAudit(left, { session: session_id }).calls
  assert.deepEqual(
    [preview.message_seq, preview.truncated, preview.total_bytes, preview.revision],
    [19, true, 102400, revision],
  )
  assert.equal(first.query_tag, second.query_tag)
  assert.match(first.query_tag, /^[a-f0-9]{32}$/)
  const rows = queryAudit(right).calls
  assert.equal(rows.length, 1)
  assert.notEqual(first.query_tag, rows[0].query_tag)
  assert.notEqual(first.query_tag, first.request_tag)
  assert.equal(first.cursor_used, true)
  assert.deepEqual(
    first.hits.slice(0, 2).map((r: Data) => [r.seq, r.start_byte, r.end_byte, r.role]),
    [
      [19, 30000, 30012, 'assistant'],
      [1, 800, 812, 'user'],
    ],
  )
  assert.equal(queryAudit(left, { work: work_id, limit: 2 }).truncated, true)
  assert.equal(queryAudit(left, { since: '2099-12-01T00:00:00Z' }).calls.length, 0)
  assert.equal(queryAudit(left, { tool: "' OR 1=1 --" }).calls.length, 0)
  const evt = {
    method: 'events/subscribe',
    params: {
      name: 'work.completed',
      arguments: { work_id, job_id },
      delivery: { url: marker, secret: marker },
    },
  }
  observe(evt, performance.now(), 200, JSON.stringify({ error: { code: -32015, message: marker } }), a)
  const failed = queryAudit(left, { job: job_id }).calls[0]
  assert.equal(failed.rpc_code, -32015)
  assert.equal(failed.is_error, true)
  assert.equal(failed.method, 'events/subscribe')
  assert.equal(failed.event, 'work.completed')
  observe(
    { method: 'tools/call', params: { name: marker, arguments: { job_id: marker } } },
    performance.now(),
    500,
    '',
    a,
  )
  noLeak(left)
  noLeak(right)
})

test('bounded retention, restart, opt-out and independent journal compatibility', (t) => {
  const dir = state(t)
  assert.equal(createAudit(dir, 'fixture', { enabled: false }), undefined)
  assert.deepEqual(readdirSync(dir), [])
  const journal = new Journal(dir)
  const events = new Events(journal.db)
  events.record({
    connectionId: 'conn',
    workspaceId: 'ws',
    workId: work_id,
    jobId: job_id,
    name: 'work.completed',
    revision: 1,
  })
  const audit = createAudit(dir, 'fixture', { maxRows: 2 })!
  for (let i = 0; i < 4; i++) record(audit, 'harness_get_task', { job_id }, { job_id })
  assert.deepEqual(
    queryAudit(dir).calls.map((c) => c.id),
    [4, 3],
  )
  assert.notEqual(cli(dir, '--job', job_id, '--events').status, 0)
  journal.close()
  const report = cli(dir, '--events', '--job', job_id)
  assert.equal(report.status, 0, report.stderr)
  assert.equal(JSON.parse(report.stdout).events.outcomes[0].event, 'work.completed')
  audit.close()
  const db = new DatabaseSync(join(dir, 'audit.sqlite'))
  db.exec("UPDATE mcp_calls SET finished_at='2020-01-01T00:00:00Z' WHERE id=3")
  db.close()
  const restarted = createAudit(dir, 'fixture')!
  t.after(() => restarted.close())
  assert.deepEqual(
    queryAudit(dir).calls.map((c) => c.id),
    [4],
  )
  const old = new Journal(dir)
  assert.equal(old.db.prepare('PRAGMA user_version').get()!.user_version, 1)
  old.close()
})

test('audit failure cannot change committed results, and lost records are signalled', (t) => {
  const dir = state(t)
  const audit = createAudit(dir, 'conn')!
  t.after(() => audit.close())
  const lock = new DatabaseSync(join(dir, 'audit.sqlite'))
  lock.exec('BEGIN IMMEDIATE')
  const error = t.mock.method(console, 'error', () => {})
  try {
    record(audit, 'harness_start_task', { request_id: marker }, { job_id, work_id })
  } finally {
    lock.exec('ROLLBACK')
    lock.close()
  }
  assert.equal(error.mock.callCount(), 1)
  record(audit, 'harness_get_task', { job_id }, { job_id })
  assert.equal(queryAudit(dir).calls[0].prior_write_errors, 1)
  noLeak(dir)
})

test('audit refuses unsafe paths, foreign databases, invalid filters and raw CLI arguments', (t) => {
  const dir = state(t)
  chmodSync(dir, 0o755)
  assert.throws(() => createAudit(dir, 'conn'), /Private/)
  chmodSync(dir, 0o700)
  const db = new DatabaseSync(join(dir, 'foreign'))
  db.exec('CREATE TABLE other(name TEXT)')
  db.close()
  chmodSync(join(dir, 'foreign'), 0o600)
  symlinkSync('foreign', join(dir, 'audit.sqlite'))
  assert.throws(() => createAudit(dir, 'conn'), /Private/)
  assert.throws(() => queryAudit(dir), /Private/)
  assert.throws(() => queryAudit(dir, { limit: 501 }), /limit/)
  assert.throws(() => queryAudit(dir, { since: 'yesterday' }), /timestamp/)
  const bad = cli(dir, '--' + marker)
  assert.notEqual(bad.status, 0)
  assert.equal(bad.stderr.includes(marker), false)
  rmSync(join(dir, 'audit.sqlite'))
  const other = new DatabaseSync(join(dir, 'audit.sqlite'))
  other.exec('CREATE TABLE other(name TEXT)')
  other.close()
  chmodSync(join(dir, 'audit.sqlite'), 0o600)
  assert.throws(() => createAudit(dir, 'conn'), /Incompatible/)
})
