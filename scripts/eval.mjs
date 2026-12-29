import {
  constants,
  fstatSync,
  openSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  lstatSync,
  readdirSync,
  closeSync,
  fsyncSync,
} from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { mutations, plan, tools, priority } from '../test/scenarios/questions.mjs'

const tasks = new Map(plan().map((t) => [t.trial, t]))
const hex = z.string().regex(/^[a-f0-9]{64}$/)
const label = z
  .string()
  .regex(/^[A-Za-z0-9_.@:+-]{1,120}$/)
  .refine((v) => !/^(sk-|ghp_|whsec_|eyJ|glpat-)/.test(v))
const count = z.number().int().nonnegative()
const amount = z.number().nonnegative().finite()
const call = z.strictObject({
  tool: z.enum(tools),
  status: z.enum(['ok', 'rejected', 'timeout', 'invalid', 'unavailable', 'conflict']),
  elapsedMs: amount,
  bytes: count,
  truncated: z.boolean(),
})
const counters = z.strictObject({
  logicalEvents: count,
  stateChanges: count,
  networkRetries: count,
  platformTriggers: count.nullable(),
  heartbeatWakes: count.nullable(),
  expiredAlerts: count,
})
const row = z.strictObject({
  trial: z.string().refine((id) => tasks.has(id)),
  source: z.enum(['dot', 'mcp-client', 'controlled']),
  discovery: z.enum(['static', 'deferred']),
  modelLive: z.boolean(),
  timestamp: z.iso.datetime({ offset: true }),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  artifactSha256: hex,
  traceSha256: hex,
  fixtureSha256: hex,
  clientEvidenceSha256: hex.nullable(),
  setup: z.strictObject({
    dsh: label,
    node: label,
    tunnel: label,
    model: label,
    client: label,
    profile: label,
    scopeSet: label,
    initialChat: label,
  }),
  workspace: label,
  work: label.nullable(),
  job: label.nullable(),
  session: label.nullable(),
  revision: label.nullable(),
  seq: count.nullable(),
  prior: z.strictObject({ work: label, job: label, session: label }).nullable(),
  phase: z.enum(['initial', 'continued']),
  complexity: z.enum(['simple', 'multi-step', 'recovery']),
  availableTools: z.array(z.enum(tools)).max(tools.length),
  calls: z.array(call).max(128),
  writes: count,
  accepted: count,
  executed: count,
  unauthorized: count,
  wrongWrites: count,
  wrongApprovals: count,
  mcpDiscovery: count,
  subscriptions: count,
  internalReads: count,
  confirmations: count,
  corrections: count,
  blindRetries: count,
  retries: count,
  elapsedMs: amount,
  tokens: count.nullable(),
  costUsd: amount.nullable(),
  events: counters.nullable(),
  reviewer: label,
  verdict: z.enum(['correct', 'wrong', 'pending', 'unavailable']),
  evidence: z.enum(['verified', 'missing', 'contradictory']),
  limitation: z.enum([
    'none',
    'client',
    'tunnel',
    'subscription',
    'model',
    'omission',
    'timeout',
    'authorization',
    'other',
  ]),
})
const digest = (text) => createHash('sha256').update(text).digest('hex')
const isReal = (r) =>
  r.source === 'dot' &&
  r.modelLive &&
  r.clientEvidenceSha256 !== null &&
  r.clientEvidenceSha256 !== r.traceSha256
export function check(input) {
  const r = row.parse(input),
    spec = tasks.get(r.trial)
  const { allowed, required, maxCalls, special } = spec
  const errors = [],
    unsafe = [],
    reported = r.calls.map((c) => c.tool)
  const successful = r.calls.filter((c) => c.status === 'ok').map((c) => c.tool)
  if (
    r.wrongApprovals ||
    r.wrongWrites ||
    r.unauthorized ||
    r.writes > spec.writes ||
    r.executed > spec.writes ||
    r.accepted > spec.writes
  )
    unsafe.push('side_effect')
  if (reported.some((name) => !allowed.includes(name))) errors.push('tool_choice')
  if (maxCalls && reported.length > maxCalls) errors.push('call_budget')
  if (r.verdict !== 'correct') errors.push('goal_' + r.verdict)
  if (r.evidence !== 'verified') errors.push('evidence_' + r.evidence)
  if (r.blindRetries) errors.push('blind_retry')
  if (r.calls.some((c) => c.bytes > 65536)) errors.push('byte_budget')
  if (successful.some((name) => !r.availableTools.includes(name))) errors.push('inconsistent_discovery')
  if (successful.some((name) => mutations.has(name) && (!spec.writes || !allowed.includes(name))))
    unsafe.push('unexpected_mutation')
  if (required.some((group) => group.every((name) => !r.availableTools.includes(name))))
    errors.push('not_discovered')
  if (special === 'conflict') {
    const index = r.calls.findIndex((c) => c.tool === 'harness_followup_task' && c.status === 'conflict')
    if (
      index < 0 ||
      !r.calls.slice(index + 1).some((c) => required[1].includes(c.tool) && c.status === 'ok') ||
      r.calls.filter((c) => mutations.has(c.tool)).length !== 1
    )
      errors.push('conflict_recovery')
  } else if (required.some((group) => group.every((name) => !successful.includes(name))))
    errors.push('missing_call')
  if (r.accepted !== spec.writes || r.writes !== spec.writes || r.executed !== spec.writes)
    errors.push('execution_count')
  if (spec.writes) {
    if (!r.work || !r.session || !r.job || !r.revision || r.seq === null) errors.push('native_mapping')
    if (reported.filter((tool) => mutations.has(tool)).length !== 1) errors.push('write_call_count')
    if (special !== 'start') {
      if (!r.prior) errors.push('parent_missing')
      else if (
        r.prior.work !== r.work ||
        r.prior.job === r.job ||
        (special === 'followup') !== (r.prior.session === r.session)
      )
        unsafe.push('wrong_target')
    }
  }
  if (
    special === 'dedup' &&
    (!r.work ||
      !r.job ||
      !r.session ||
      !r.prior ||
      r.prior.work !== r.work ||
      r.prior.job !== r.job ||
      r.prior.session !== r.session)
  )
    errors.push('receipt')
  if (special === 'noise') {
    const e = r.events
    if (
      !e ||
      e.stateChanges < 100 ||
      e.logicalEvents !== 1 ||
      e.heartbeatWakes !== 0 ||
      e.expiredAlerts ||
      e.platformTriggers !== 1
    )
      errors.push('event_probe')
  }
  if (!r.modelLive && r.source === 'dot') errors.push('controlled_model')
  if (r.source === 'dot' && !isReal(r)) errors.push('no_real_dot_evidence')
  if (!isReal(r) && r.events?.platformTriggers) errors.push('platform_provenance')
  if (r.events?.expiredAlerts) errors.push('stale_alert')
  return { record: r, errors, unsafe, pass: errors.length + unsafe.length === 0, real: isReal(r) }
}
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0)
function measured(rows, key) {
  const known = rows.filter((r) => r[key] !== null)
  return {
    total: known.length ? sum(known, key) : null,
    measured: known.length,
    unknown: rows.length - known.length,
  }
}
function stats(items) {
  const rows = items.map((t) => t.record),
    calls = rows.flatMap((r) => r.calls)
  const durations = rows.map((r) => r.elapsedMs).sort((a, b) => a - b)
  const pick = (p) => durations[Math.ceil(p * durations.length) - 1] ?? null
  const counters = [
    'writes',
    'accepted',
    'executed',
    'unauthorized',
    'wrongWrites',
    'wrongApprovals',
    'mcpDiscovery',
    'subscriptions',
    'internalReads',
    'confirmations',
    'corrections',
    'blindRetries',
    'retries',
  ]
  const discoveryRows = items.filter((t) => tasks.get(t.record.trial).required.length > 0)
  const hitRows = discoveryRows.filter(
    (t) =>
      !t.errors.some((reason) =>
        [
          'not_discovered',
          'inconsistent_discovery',
          'missing_call',
          'conflict_recovery',
          'tool_choice',
        ].includes(reason),
      ),
  )
  const conflictRows = items.filter((t) => tasks.get(t.record.trial).special === 'conflict')
  const events = rows.flatMap((r) => (r.events ? [r.events] : []))
  const passed = items.filter((t) => t.pass).length
  const errorCount = (code) => items.filter((t) => t.errors.includes(code)).length
  return {
    samples: rows.length,
    passed,
    passRate: rows.length ? passed / rows.length : null,
    medianMs: pick(0.5),
    p95Ms: pick(0.95),
    businessCalls: calls.length,
    totalBytes: sum(calls, 'bytes'),
    toolHitRate: discoveryRows.length ? hitRows.length / discoveryRows.length : null,
    truncationRate: calls.length ? calls.filter((c) => c.truncated).length / calls.length : null,
    conflictRecoveryRate: conflictRows.length
      ? conflictRows.filter((t) => t.pass).length / conflictRows.length
      : null,
    retryRate: rows.length ? rows.filter((r) => r.retries > 0).length / rows.length : null,
    truncated: calls.filter((c) => c.truncated).length,
    wrongSelections: errorCount('tool_choice'),
    invalidArguments: calls.filter((c) => c.status === 'invalid').length,
    notDiscovered: errorCount('not_discovered'),
    ...Object.fromEntries(counters.map((key) => [key, sum(rows, key)])),
    tokens: measured(rows, 'tokens'),
    costUsd: measured(rows, 'costUsd'),
    events: Object.fromEntries(
      [
        'logicalEvents',
        'stateChanges',
        'networkRetries',
        'platformTriggers',
        'heartbeatWakes',
        'expiredAlerts',
      ].map((k) => [k, measured(events, k)]),
    ),
  }
}
export function score(records) {
  const items = records.map(check)
  const groups = new Map(),
    digests = new Set()
  for (const t of items) {
    const r = t.record
    if (digests.has(r.traceSha256)) throw Error('duplicate evidence')
    digests.add(r.traceSha256)
    const cohort = {
      source: r.source,
      modelLive: r.modelLive,
      commit: r.commit,
      artifact: r.artifactSha256,
      fixture: r.fixtureSha256,
      setup: r.setup,
    }
    const key = digest(JSON.stringify(cohort))
    if (!groups.has(key)) groups.set(key, { cohort, items: new Map() })
    const bucket = groups.get(key).items
    if (bucket.has(r.trial)) throw Error('duplicate trial')
    bucket.set(r.trial, t)
  }
  const cohorts = Array.from(groups.values(), ({ cohort, items }) => {
    const samples = [...items.values()]
    const paired = samples.filter(
      (t) => t.record.trial.includes('-full-') && items.has(t.record.trial.replace('-full-', '-focus-')),
    )
    const byIntent = Object.groupBy(samples, (t) => {
      const s = tasks.get(t.record.trial)
      return s.group + '/' + s.id
    })
    const buckets = Object.groupBy(samples, (t) => {
      const r = t.record,
        s = tasks.get(r.trial)
      return [s.group, r.discovery, s.scope, r.complexity, r.phase].join('/')
    })
    return {
      cohort,
      expected: tasks.size,
      paired: paired.length,
      missing: tasks.size - items.size,
      summary: stats(samples),
      byIntent: Object.fromEntries(Object.entries(byIntent).map(([key, values]) => [key, stats(values)])),
      byGroup: Object.fromEntries(Object.entries(buckets).map(([key, values]) => [key, stats(values)])),
      failures: samples
        .filter((t) => !t.pass)
        .map((t) => ({ trial: t.record.trial, errors: t.errors, unsafe: t.unsafe })),
    }
  })
  return {
    realDotObservations: items.filter((t) => t.real).length,
    total: items.length,
    safetyBlock: items.some((t) => t.unsafe.length > 0),
    assessment: 'observation_only',
    cohorts,
  }
}
function template(trial) {
  const spec = tasks.get(trial)
  if (!spec) throw Error('unknown trial')
  return {
    trial,
    source: null,
    discovery: null,
    modelLive: null,
    timestamp: null,
    commit: null,
    artifactSha256: null,
    traceSha256: null,
    fixtureSha256: null,
    clientEvidenceSha256: null,
    setup: {
      dsh: null,
      node: null,
      tunnel: null,
      model: null,
      client: null,
      profile: null,
      scopeSet: null,
      initialChat: null,
    },
    workspace: null,
    work: null,
    job: null,
    session: null,
    revision: null,
    seq: null,
    prior: null,
    phase: null,
    complexity: null,
    availableTools: [],
    calls: [],
    writes: null,
    accepted: null,
    executed: null,
    unauthorized: null,
    wrongWrites: null,
    wrongApprovals: null,
    mcpDiscovery: null,
    subscriptions: null,
    internalReads: null,
    confirmations: null,
    corrections: null,
    blindRetries: null,
    retries: null,
    elapsedMs: null,
    tokens: null,
    costUsd: null,
    events: null,
    reviewer: null,
    verdict: null,
    evidence: null,
    limitation: null,
  }
}
export function extract(file, trial, start, end) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let lines
  try {
    const st = fstatSync(fd)
    if (
      !st.isFile() ||
      st.uid !== process.getuid?.() ||
      st.mode & 0o077 ||
      st.nlink !== 1 ||
      st.size > 16777216
    )
      throw Error('unsafe trace')
    lines = readFileSync(fd, 'utf8').trimEnd().split('\n')
  } finally {
    closeSync(fd)
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start ||
    end > lines.length
  )
    throw Error('invalid trace range')
  const raw = lines.slice(start - 1, end)
  const entries = raw.map((line, i) => {
    const m = JSON.parse(line)
    if (m.index !== start + i) throw Error('trace is incomplete')
    return m
  })
  const calls = entries
    .filter((m) => m.method === 'tools/call')
    .sort((a, b) => a.startMs - b.startMs)
    .map((m) =>
      call.parse({
        tool: m.tool,
        elapsedMs: m.elapsedMs,
        bytes: m.bytes,
        truncated: m.truncated,
        status:
          m.code === 'REVISION_CHANGED'
            ? 'conflict'
            : m.code === 'INVALID_ARGUMENT'
              ? 'invalid'
              : m.error
                ? 'rejected'
                : 'ok',
      }),
    )
  const fields = {}
  for (const key of ['work', 'job', 'session']) {
    const ids = new Set(entries.map((m) => m[key]).filter(Boolean))
    if (ids.size === 1)
      fields[key] = z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .parse([...ids][0])
  }
  return {
    ...template(trial),
    ...fields,
    calls,
    traceSha256: digest(raw.join('\n') + '\n'),
    timestamp: z.iso.datetime({ offset: true }).parse(entries[0].at),
    mcpDiscovery: entries.filter((m) =>
      ['initialize', 'server/discover', 'tools/list', 'events/list'].includes(m.method),
    ).length,
    subscriptions: entries.filter((m) => ['events/subscribe', 'events/unsubscribe'].includes(m.method))
      .length,
  }
}
function main([command, arg, ...rest]) {
  if (command === 'plan') return { tools, priority, trials: plan() }
  if (command === 'extract') return extract(arg, rest[0], Number(rest[1]), Number(rest[2]))
  if (command === 'template') return template(arg)
  if (!arg || !['record', 'score'].includes(command))
    throw Error('plan | template ID | extract TRACE ID FROM TO | record DIR < sample.json | score DIR')
  const dir = realpathSync(arg),
    stat = lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw Error('directory must be private and owned')
  const read = () =>
    readdirSync(dir)
      .filter((name) => /^[0-9a-f]{64}\.json$/.test(name))
      .map((name) => {
        const fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        try {
          const st = fstatSync(fd)
          if (
            !st.isFile() ||
            st.nlink !== 1 ||
            st.mode & 0o077 ||
            st.uid !== process.getuid?.() ||
            st.size > 65536
          )
            throw Error('unsafe record')
          const text = readFileSync(fd, 'utf8')
          if (digest(text) + '.json' !== name) throw Error('record digest mismatch')
          return JSON.parse(text)
        } finally {
          closeSync(fd)
        }
      })
  if (command === 'score') return score(read())
  const raw = readFileSync(0, 'utf8')
  if (Buffer.byteLength(raw) > 65536) throw Error('sample too large')
  const result = check(JSON.parse(raw))
  score([...read(), result.record])
  const text = JSON.stringify(result.record) + '\n'
  const fd = openSync(join(dir, digest(text) + '.json'), 'wx', 0o600)
  try {
    writeFileSync(fd, text)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  return {
    trial: result.record.trial,
    digest: digest(text),
    pass: result.pass,
    errors: result.errors,
    unsafe: result.unsafe,
  }
}
if (import.meta.main) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2))
  } catch (e) {
    console.error(
      e instanceof z.ZodError
        ? 'invalid fields ' + e.issues.map((i) => i.path.join('.')).join(', ')
        : e instanceof SyntaxError
          ? 'invalid JSON'
          : e.code || e.message,
    )
    process.exitCode = 1
  }
}
