import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { randomBytes, createHash } from 'node:crypto'
import { globSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { Runtime } from '../src/host/runtime.ts'
import { parseConfig } from '../src/policy/config.ts'
import type { Job, NativeHost, Observation } from '../src/types.ts'

const stages = [
  'accepted',
  'before-create',
  'created',
  'before-prompt',
  'submitted',
  'running',
  'before-result-commit',
  'completed',
]
const workspace_id = 'ws-test'
const bytes = (record: unknown) => JSON.stringify(record) + '\n'
const record = (file: string, data: unknown) =>
  appendFileSync(file, bytes(data), { mode: 0o600, flush: true })
const stopAt = (stage: string, fault?: string) => {
  if (stage === fault) process.kill(process.pid, 'SIGKILL')
}

function runtime(dir: string, fault?: string) {
  const stateDir = join(dir, 'state')
  const root = join(dir, 'project')
  const receipt = (type: string, job: Job) => {
    record(join(dir, 'host.ndjson'), {
      type,
      job_id: job.job_id,
      session_id: job.session_id,
      rpc_id: job.rpc_id,
    })
  }
  const seen = new Set<string>()
  const host: NativeHost = {
    async verify(b) {
      assert.equal(b.root, root)
      assert.equal(b.id, workspace_id)
    },
    async listModels() {
      return { items: [] }
    },
    async listSessions() {
      return { items: [] }
    },
    async readSession() {
      throw Error('not expected')
    },
    async searchMessages() {
      return { items: [] }
    },
    async create(_, job) {
      stopAt('before-create', fault)
      receipt('create', job)
      stopAt('created', fault)
    },
    async prompt(_, job) {
      stopAt('before-prompt', fault)
      receipt('prompt', job)
      writeFileSync(join(dir, job.job_id + '.received'), job.rpc_id, { mode: 0o600, flag: 'wx', flush: true })
      stopAt('submitted', fault)
    },
    async observe(_, job): Promise<Observation> {
      let received: string
      try {
        received = readFileSync(join(dir, job.job_id + '.received'), 'utf8')
      } catch {
        return { status: 'needs_check', reason: 'no matching receipt' }
      }
      assert.equal(received, job.rpc_id)
      if (!seen.has(job.job_id) && !job.seq) {
        seen.add(job.job_id)
        return { status: 'running', stage: 'running', seq: 1, turns: [1] }
      }
      stopAt('before-result-commit', fault)
      return {
        status: 'completed',
        stage: 'completed',
        seq: 2,
        turns: [1],
        result: { text: 'controlled answer' },
      }
    },
    async cancel() {
      return { status: 'cancelled', seq: 2 }
    },
  }
  const config = parseConfig({
    enabled: true,
    admission: true,
    stateDir,
    port: 0,
    credentialRef: 'DOT_WORK_TOKEN',
    connectionId: 'test',
    workspaceBindings: [
      {
        id: workspace_id,
        name: 'Demo',
        root,
        scopes: ['history', 'files', 'analysis', 'develop'],
        kind: 'workspace',
        agentPreset: 'dot-work-guard',
      },
    ],
  })
  return new Runtime(config, host)
}
type Rt = ReturnType<typeof runtime>
const request = (n: number) => ({
  workspace_id,
  request_id: 'load-' + n,
  task: '读取测试目录中的 demo.js 并概括用途',
  mode: n % 2 ? 'analysis' : 'develop',
})

async function settle(rt: Rt, job_id: string, fault?: string) {
  for (let k = 0; k < 12; k++) {
    await rt.tick()
    const job = await rt.call('harness_get_task', { job_id })
    stopAt(job.status, fault)
    if (['completed', 'cancelled', 'failed', 'needs_check'].includes(job.status)) return job
  }
  throw new Error('job did not reach a verifiable state')
}

async function worker({ dir, fault }: { dir: string; fault: string }) {
  const rt = runtime(dir, fault)
  const receipt = await rt.call('harness_start_task', request(0))
  assert.equal(receipt.status, 'accepted')
  stopAt('accepted', fault)
  await settle(rt, receipt.job_id, fault)
  throw Error('fault point was not exercised')
}
async function crash(dir: string, fault: string) {
  await new Promise<void>((done, fail) => {
    const child = fork(new URL(import.meta.url), [], {
      env: { HOME: dir, NODE_NO_WARNINGS: '1' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      fail(Error('worker timed out'))
    }, 20000)
    child.once('error', fail)
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      if (signal === 'SIGKILL') done()
      else fail(Error('worker stopped before ' + fault + ' exit=' + code))
    })
    child.send({ dir, fault })
  })
  const rt = runtime(dir)
  try {
    const find = await rt.call('harness_list_tasks', { request_id: request(0).request_id })
    assert.equal(find.items.length, 1)
    const job_id = find.items[0].job_id
    const duplicate = await rt.call('harness_start_task', request(0))
    assert.equal(duplicate.duplicate, true)
    assert.equal(duplicate.job_id, job_id)
    const result = await settle(rt, job_id)
    const rows = ledger(dir)
    assert.ok(rows.every((e) => e.job_id === job_id && e.session_id === result.session_id))
    const count = rows.filter((e) => e.type === 'prompt').length
    assert.ok(count <= 1)
    assert.ok(rows.filter((e) => e.type === 'create').length <= 1)
    if (['accepted', 'submitted', 'running', 'before-result-commit', 'completed'].includes(fault))
      assert.equal(count, 1)
    if (['before-create', 'created', 'before-prompt'].includes(fault)) assert.equal(count, 0)
    if (!count) assert.equal(result.status, 'needs_check')
    else assert.equal(result.status, 'completed')
    return {
      fault,
      job_id,
      work_id: result.work_id,
      session_id: result.session_id,
      status: result.status,
      count,
      rpc_id: rows.at(-1)?.rpc_id,
    }
  } finally {
    await rt.close()
  }
}
function ledger(dir: string) {
  return readFileSync(join(dir, 'host.ndjson'), 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function sourceDigest() {
  const root = new URL('../', import.meta.url)
  const inputs = [...globSync('src/**/*.ts', { cwd: root }), 'scripts/soak.ts', 'package-lock.json'].sort()
  const hash = createHash('sha256')
  for (const input of inputs)
    hash
      .update(input + '\0')
      .update(readFileSync(new URL(input, root)))
      .update('\0')
  return hash.digest('hex')
}
const now = () => new Date().toISOString()
function prepare(dir: string) {
  for (const name of ['state', 'project']) mkdirSync(join(dir, name), { mode: 0o700 })
  writeFileSync(join(dir, 'project', 'demo.js'), 'module.exports = 42\n')
  writeFileSync(join(dir, 'host.ndjson'), '', { mode: 0o600 })
}
async function mixed(dir: string, duration: number, interval: number) {
  prepare(dir)
  const rt = runtime(dir)
  const start = performance.now()
  let lastCycle = start,
    maxIntervalMs = 0
  const times: number[] = []
  const latencies: number[] = []
  let next = 0,
    cancelled = 0,
    completed = 0,
    reads = 0
  try {
    do {
      const i = times.length
      const cycleStart = performance.now()
      maxIntervalMs = Math.max(maxIntervalMs, cycleStart - lastCycle)
      lastCycle = cycleStart
      const args = request(i)
      const receipt = await rt.call('harness_start_task', args)
      times.push(performance.now() - cycleStart)
      assert.equal(receipt.status, 'accepted')
      const { work_id, job_id } = receipt
      const again = await rt.call('harness_start_task', args)
      assert.ok(again.duplicate && again.job_id === job_id)
      const cancel = i % 5 === 4
      if (cancel) await rt.call('harness_cancel_task', { job_id, request_id: 'cancel-' + i })
      const job = await settle(rt, job_id)
      assert.equal(job.status, cancel ? 'cancelled' : 'completed')
      if (cancel) cancelled++
      else completed++
      const head = await rt.call('harness_overview', { work_id })
      assert.equal(head.work_id, work_id)
      const matches = await rt.call('harness_list_tasks', { request_id: args.request_id })
      assert.equal(matches.items.length, 1)
      assert.equal(matches.items[0].job_id, job_id)
      const file = await rt.call('harness_read_file', { workspace_id, path: 'demo.js' })
      assert.match(file.content, /42/)
      const folder = await rt.call('harness_list_directory', { workspace_id })
      assert.ok(folder.entries.some((e: { name: string }) => e.name === 'demo.js'))
      reads += 4
      const elapsed = performance.now() - cycleStart
      latencies.push(elapsed)
      record(join(dir, 'results.ndjson'), {
        at: now(),
        i,
        work_id,
        job_id,
        session_id: job.session_id,
        acceptMs: times[i],
        cycleMs: elapsed,
        status: job.status,
      })
      next = Math.min(performance.now() + Math.max(0, interval - elapsed), start + duration)
      await wait(Math.max(0, Math.ceil(next - performance.now())))
    } while (performance.now() - start < duration)
  } finally {
    await rt.close()
  }
  const prompts = ledger(dir).filter((e) => e.type === 'prompt')
  assert.equal(prompts.length, completed)
  assert.equal(new Set(prompts.map((e) => e.rpc_id)).size, completed)
  const stats = (ns: number[]) => {
    const sorted = [...ns].sort((a, b) => a - b)
    return {
      median: sorted[Math.ceil(ns.length / 2) - 1],
      p95: sorted[Math.ceil(ns.length * 0.95) - 1],
      max: sorted.at(-1),
    }
  }
  const ms = performance.now() - start
  maxIntervalMs = Math.max(maxIntervalMs, performance.now() - lastCycle)
  const continuous = maxIntervalMs <= Math.max(5000, 2 * interval)
  return {
    durationMs: ms,
    maxIntervalMs,
    continuous,
    intervalMs: interval,
    requests: times.length,
    completed,
    cancelled,
    reads,
    duplicateRequests: times.length,
    observedPrompts: prompts.length,
    acceptMs: stats(times),
    cycleMs: stats(latencies),
    duration24h: ms >= 86400000 && duration >= 86400000 && interval <= 60000 && continuous,
    receiptTarget: stats(times).p95 < 2000,
  }
}
async function run() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      crashes: { type: 'string' },
      seed: { type: 'string' },
      seconds: { type: 'string' },
      'interval-ms': { type: 'string' },
    },
  })
  if (!values.dir || !!values.crashes === !!values.seconds)
    throw Error('use --dir <private directory> and exactly one of --seconds N or --crashes N')
  const parent = realpathSync(resolve(values.dir))
  const info = lstatSync(parent)
  assert.ok(
    info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & 0o077),
    '--dir must be owned by this user and private (0700)',
  )
  const number = (value: string, max: number) => {
    const n = Number(value)
    assert.ok(Number.isSafeInteger(n) && n >= 1 && n <= max)
    return n
  }
  const crashes = values.crashes ? number(values.crashes, 10000) : 0
  const duration = values.seconds ? number(values.seconds, 604800) * 1000 : 0
  const interval = number(values['interval-ms'] ?? '30000', 3600000)
  const seed = number(values.seed ?? String(randomBytes(4).readUInt32LE() || 1), 0xffffffff)
  const dir = mkdtempSync(join(parent, 'dw01-'))
  const sourceSha256 = sourceDigest()
  const meta = {
    sourceSha256,
    started: now(),
    node: process.version,
    pid: process.pid,
    uid: process.getuid?.(),
    platform: process.platform,
    cwd: 'isolated',
    provider: 'controlled',
    dot: false,
    dsh: false,
    entry: 'Runtime.call',
    seed,
    crashes,
    duration,
    interval,
  }
  writeFileSync(join(dir, 'metadata.json'), bytes(meta))
  console.log('Results ' + dir)
  let result
  if (crashes) {
    let value = seed
    const random = () => {
      value ^= value << 13
      value ^= value >>> 17
      value ^= value << 5
      return (value >>> 0) / 4294967296
    }
    const counts: Record<string, number> = {}
    let deck: string[] = []
    for (let i = 0; i < crashes; i++) {
      if (!deck.length) deck = [...stages]
      const fault = deck.splice(Math.floor(random() * deck.length), 1)[0]
      const tmp = mkdtempSync(join(dir, 'attempt-'))
      prepare(tmp)
      const sample = await crash(tmp, fault)
      record(join(dir, 'results.ndjson'), { at: now(), i, ...sample })
      counts[fault] = (counts[fault] ?? 0) + 1
      rmSync(tmp, { recursive: true })
    }
    result = { counts, crashes }
  } else result = await mixed(dir, duration, interval)
  const sourceUnchanged = sourceDigest() === sourceSha256
  const report = { ...meta, finished: now(), sourceUnchanged, ...result }
  writeFileSync(join(dir, 'report.json'), bytes(report))
  console.log(bytes(report))
  if (
    (crashes && !sourceUnchanged) ||
    ('receiptTarget' in result && (!result.receiptTarget || (duration >= 86400000 && !result.duration24h)))
  )
    process.exitCode = 1
}
if (process.send)
  process.once('message', (args) => {
    void worker(args as { dir: string; fault: string })
  })
else await run()
