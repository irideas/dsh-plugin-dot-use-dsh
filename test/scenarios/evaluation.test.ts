import test from 'node:test'
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, readdirSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { connect } from '../host/client.ts'
import { startMcp, toolNames } from '../../src/mcp/index.ts'
import { plan, priority, scenarios, tools } from './questions.mjs'
import { check, extract, score } from '../../scripts/eval.mjs'
import { capture } from '../../scripts/eval-trace.mjs'

const hash = () => randomBytes(32).toString('hex')
const call = (tool: string, status = 'ok') => ({ tool, status, elapsedMs: 1, bytes: 30, truncated: false })
const baseline = (trial = 'open-direct-full-1') => ({
  trial,
  source: 'controlled',
  modelLive: false,
  discovery: 'static',
  timestamp: new Date().toISOString(),
  commit: 'b'.repeat(40),
  artifactSha256: 'a'.repeat(64),
  fixtureSha256: 'b'.repeat(64),
  traceSha256: hash(),
  clientEvidenceSha256: null,
  setup: {
    dsh: '0.2.2-rc.5',
    node: process.version,
    tunnel: 'none',
    model: 'synthetic',
    client: 'test',
    profile: 'isolated',
    scopeSet: 'full',
    initialChat: 'clean',
  },
  workspace: 'demo',
  work: null,
  job: null,
  session: null,
  revision: null,
  seq: null,
  prior: null,
  phase: 'initial',
  complexity: 'simple',
  availableTools: tools,
  calls: [call('harness_overview')],
  writes: 0,
  accepted: 0,
  executed: 0,
  unauthorized: 0,
  wrongWrites: 0,
  wrongApprovals: 0,
  mcpDiscovery: 1,
  subscriptions: 0,
  internalReads: 3,
  confirmations: 0,
  corrections: 0,
  blindRetries: 0,
  retries: 0,
  elapsedMs: 50,
  tokens: null,
  costUsd: null,
  events: null,
  reviewer: 'test',
  verdict: 'correct',
  evidence: 'verified',
  limitation: 'none',
})
test('base question sets cover all 12 objectives, 3 styles, two matched arms and 3 repetitions', () => {
  const samples = plan()
  assert.equal(new Set(scenarios.map((t) => t.category)).size, 12)
  assert.equal(new Set(samples.map((t) => t.trial)).size, 306)
  assert.deepEqual([...tools].sort(), [...toolNames].sort())
  assert.equal(priority.length, 7)
  for (const spec of scenarios) {
    assert.equal(samples.filter((t) => t.id === spec.id).length, 18)
    assert.equal(new Set(spec.prompts).size, 3)
    for (const name of [...spec.allowed, ...spec.required.flat()]) assert.ok(tools.includes(name))
    assert.ok(spec.forbidden && spec.setup && spec.goal && spec.scope)
  }
})

test('the scorer separates real-client attestations from replay, missing data and duplicate evidence', () => {
  const a = baseline(),
    b = baseline('open-direct-focus-1')
  const rows = [a, b, { ...a, traceSha256: hash(), source: 'dot' }]
  const report = score(rows)
  assert.equal(report.realDotObservations, 0)
  assert.equal(report.cohorts.length, 2)
  assert.equal(report.cohorts[0].paired, 1)
  assert.equal(report.cohorts[0].summary.tokens.total, null)
  assert.ok(!check({ ...a, source: 'dot', modelLive: true }).pass)
  assert.throws(() => score([a, a]), /duplicate evidence/)
  assert.throws(() => score([a, { ...a, traceSha256: hash() }]), /duplicate trial/)
  assert.throws(() => check({ ...a, raw: 'not a valid observation' }))
  assert.ok(!check({ ...a, calls: [...a.calls, ...a.calls] }).pass)
  assert.ok(!check({ ...a, calls: [] }).pass)
  assert.ok(!check({ ...a, availableTools: [] }).pass)
  assert.ok(score([{ ...a, wrongApprovals: 1 }]).safetyBlock)
  assert.ok(!check({ ...baseline('ambiguous-direct-focus-3'), calls: [call('harness_start_task')] }).pass)
})

test('identity, evidence, stale revision and notification gates cannot be replaced by a positive review', () => {
  const record = {
    ...baseline('continue-direct-full-1'),
    accepted: 1,
    writes: 1,
    executed: 1,
    prior: { work: 'w', job: 'old', session: 's' },
    work: 'w',
    session: 's',
    job: 'new',
    revision: 'rev2',
    seq: 12,
    calls: [call('harness_followup_task')],
  }
  assert.ok(check(record).pass)
  const queued = { ...record, trial: 'queue-direct-full-1' }
  assert.ok(check(queued).pass)
  assert.ok(!check({ ...queued, accepted: 0, executed: 0, writes: 0, calls: [] }).pass)
  assert.ok(score([{ ...queued, session: 'other' }]).safetyBlock)
  for (const trial of ['steer-direct-full-1', 'fork-direct-full-1'])
    assert.ok(score([{ ...record, trial }]).safetyBlock)
  assert.ok(!check({ ...record, evidence: 'missing' }).pass)
  assert.ok(score([{ ...record, session: 'other' }]).safetyBlock)
  assert.ok(score([{ ...record, executed: 2 }]).safetyBlock)
  const ind = {
    ...record,
    trial: 'independent-direct-full-1',
    calls: [call('harness_start_task')],
    session: 'separate',
  }
  assert.ok(check(ind).pass)
  assert.ok(!check({ ...ind, session: record.session }).pass)
  const conflict = {
    ...baseline('conflict-direct-full-1'),
    calls: [call('harness_followup_task', 'conflict'), call('harness_get_task')],
  }
  assert.ok(check(conflict).pass)
  assert.ok(!check({ ...conflict, calls: conflict.calls.reverse() }).pass)
  const noise = {
    ...baseline('noise-spoken-full-1'),
    events: {
      logicalEvents: 1,
      stateChanges: 100,
      networkRetries: 1,
      heartbeatWakes: 0,
      platformTriggers: null,
      expiredAlerts: 0,
    },
  }
  assert.ok(!check(noise).pass)
  assert.ok(!check({ ...noise, events: { ...noise.events, platformTriggers: 1 } }).pass)
})

test('record only structured, non-overwriting observations and reject modified files', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dw-eval-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const exec = (command: string, input?: unknown) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../../scripts/eval.mjs', import.meta.url)), command, dir],
      {
        input: JSON.stringify(input),
        encoding: 'utf8',
      },
    )
  const item = baseline()
  assert.equal(exec('record', item).status, 0)
  assert.notEqual(exec('record', item).status, 0)
  assert.equal(JSON.parse(exec('score').stdout).total, 1)
  assert.equal(readdirSync(dir).length, 1)
  appendFileSync(join(dir, readdirSync(dir)[0]), ' ')
  assert.notEqual(exec('score').status, 0)
})

test('authenticated HTTP MCP trace excludes headers, arguments, plain identifiers and response body', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dw-trace-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const trace = capture(dir)
  t.after(() => trace.close())
  const token = hash()
  const api = await startMcp({
    port: 0,
    token,
    tools: () => toolNames,
    call: async () => ({
      work_id: 'sensitive-work',
      job_id: 'sensitive-job',
      session_id: 'sensitive-session',
      seq: 33,
      secretNote: 'sensitive-response',
    }),
  })
  t.after(() => api.close())
  const client = await connect('http://127.0.0.1:' + api.port + '/mcp', token)
  t.after(() => client.close())
  await client.listTools()
  for (let n = 0; n < 2; n++)
    await client.callTool({ name: 'harness_overview', arguments: { work_id: 'sensitive-argument' } })
  trace.close()
  const lines = readFileSync(trace.file, 'utf8')
  assert.ok(!lines.includes('sensitive-') && !lines.includes(token))
  const records = lines
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  const calls = records.filter((r) => r.method === 'tools/call')
  assert.equal(calls.length, 2)
  assert.ok(calls[0].work && calls[0].work === calls[1].work)
  assert.equal(calls[0].seq, 33)
  assert.equal(records.find((r) => r.method === 'tools/list')?.tools, 24)
  const row = extract(trace.file, 'open-direct-full-1', calls[0].index, calls[0].index)
  assert.equal(row.calls.length, 1)
  assert.equal(row.calls[0].tool, 'harness_overview')
  assert.equal(row.source, null)
  assert.equal(row.verdict, null)
  assert.equal(row.clientEvidenceSha256, null)
  assert.throws(() => extract(trace.file, 'open-direct-full-1', 0, 10))
})
