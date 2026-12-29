import { channel } from 'node:diagnostics_channel'
import { lstatSync, realpathSync, openSync, closeSync, writeFileSync, fsyncSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import { tools } from '../test/scenarios/questions.mjs'

const names = new Set([
  'initialize',
  'notifications/initialized',
  'server/discover',
  'tools/list',
  'tools/call',
  'events/list',
  'events/subscribe',
  'events/unsubscribe',
  'ping',
])
const safeCodes = new Set([
  'NOT_FOUND',
  'BUSY',
  'PAUSED',
  'HOST_UNAVAILABLE',
  'STORE_UNAVAILABLE',
  'SCOPE_DENIED',
  'BINDING_CHANGED',
  'INTERACTION_STALE',
  'REVISION_CHANGED',
  'EXECUTION_UNKNOWN',
  'SHARED_TURN',
  'ID_CONFLICT',
  'INVALID_ARGUMENT',
  'MODEL_UNAVAILABLE',
  'RESPONSE_TOO_LARGE',
])
const states = [
  'accepted',
  'starting',
  'running',
  'waiting_input',
  'cancel_requested',
  'completed',
  'failed',
  'cancelled',
  'needs_check',
]
const positive = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : undefined)
const events = channel('dot-work-with-dsh.mcp.observation')

export function capture(dir) {
  const path = realpathSync(dir)
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw Error('trace directory must be owned by current user and private')
  const file = join(path, 'trace-' + randomBytes(12).toString('hex') + '.ndjson')
  const fd = openSync(file, 'wx', 0o600)
  const key = randomBytes(32)
  const tag = (v) =>
    typeof v === 'string' ? createHmac('sha256', key).update(v).digest('hex').slice(0, 32) : undefined
  let index = 0,
    closed = false
  const close = () => {
    if (closed) return
    closed = true
    events.unsubscribe(observe)
    closeSync(fd)
    key.fill(0)
  }
  function observe(m) {
    try {
      if (closed || !m || !names.has(m.method)) return
      const tool = tools.includes(m.tool) ? m.tool : undefined
      if (m.method === 'tools/call' && !tool) return
      const started = Math.max(0, Math.min(performance.now(), Number(m.started) || 0))
      const code = safeCodes.has(m.code) ? m.code : undefined
      const record = {
        index: ++index,
        at: new Date().toISOString(),
        startMs: Math.round(performance.timeOrigin + started),
        elapsedMs: Math.ceil(performance.now() - started),
        method: m.method,
        tool,
        http: positive(m.status),
        bytes: positive(m.bytes),
        error: m.isError === true || Boolean(m.code) || m.status >= 400,
        code,
        work: tag(m.ids?.work_id),
        job: tag(m.ids?.job_id),
        session: tag(m.ids?.session_id),
        request: tag(m.ids?.request_id),
        execution: states.includes(m.run_status) ? m.run_status : undefined,
        revision: positive(m.work_revision),
        seq: positive(m.seq),
        tools: positive(m.tool_count),
        truncated: m.truncated === true,
      }
      if (index > 20000) throw Error('trace limit')
      writeFileSync(fd, JSON.stringify(record) + '\n')
      fsyncSync(fd)
    } catch {
      try {
        close()
      } finally {
        console.error('[eval] trace interrupted; evidence is incomplete')
      }
    }
  }
  events.subscribe(observe)
  return { file, close }
}
if (process.env.DOT_EVAL_DIR) {
  const active = capture(process.env.DOT_EVAL_DIR)
  process.once('exit', active.close)
}
