import { createHash } from 'node:crypto'
import { contentMeta, messageIdentity } from '../results/content.ts'
import { redact } from '../redact.ts'
import type { Data, Observation } from '../types.ts'

export type Event = { type: string; seq: number; time: number; data: Data }

export function textOf(message: Data): string {
  return (message.content ?? [])
    .filter((b: Data) => b.type === 'text' && typeof b.text === 'string')
    .map((b: Data) => b.text)
    .join('\n')
}

export function human(message: Data): boolean {
  return message.source?.kind === 'user' || message.source?.kind === 'retry'
}

type Turn = {
  number: number
  claims: Set<string>
  users: Set<string>
  rpcIds: Set<string | undefined>
  reply?: Data
  model?: string
  reason?: string
  errorCode?: string
  calls: Map<string, string>
  questions: Data[]
  writes: Data[]
  checks: Data[]
  toolErrors: number
}

function newTurn(number: number): Turn {
  return {
    number,
    claims: new Set(),
    users: new Set(),
    rpcIds: new Set(),
    calls: new Map(),
    questions: [],
    writes: [],
    checks: [],
    toolErrors: 0,
  }
}

function testFiles(value: Data) {
  if (!Array.isArray(value.files) || value.files.length === 0 || value.files.length > 32) return
  const files: { path: string; sha256: string }[] = []
  for (const file of value.files) {
    const { path, sha256 } = file ?? {}
    if (
      typeof path !== 'string' ||
      path.length > 4096 ||
      !/^([\w-]+\/)*[\w-]+\.js$/.test(path) ||
      typeof sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      files.some((f) => f.path === path)
    )
      return
    files.push({ path, sha256 })
  }
  if (
    !files.some((f) => f.path === 'test.js') ||
    createHash('sha256').update(JSON.stringify(files)).digest('hex') !== value.revision
  )
    return
  return files
}

function toolResult(turn: Turn, event: Event) {
  const msg = event.data.message
  const name = turn.calls.get(msg.toolCallId)
  if (msg.isError) turn.toolErrors++
  if (name === 'ask_user_question') {
    turn.calls.delete(msg.toolCallId)
    const { interaction_id, channel } = event.data.meta ?? {}
    if (
      !msg.isError &&
      typeof interaction_id === 'string' &&
      /^q_[0-9a-f-]{36}$/.test(interaction_id) &&
      (channel === 'dot' || channel === 'dsh-web')
    )
      turn.questions.push({ interaction_id, channel, applied: true, seq: event.seq, turn: turn.number })
    return
  }
  if (name !== 'write' && name !== 'edit' && name !== 'run_tests' && name !== 'shell') return
  let value: Data
  try {
    value = JSON.parse(textOf(msg))
  } catch {
    return
  }
  if (!value || typeof value !== 'object') return
  const evidence = { seq: event.seq, turn: turn.number }
  if (name === 'shell') {
    if (
      value.kind === 'isolated_shell' &&
      !msg.isError &&
      value.persisted === false &&
      Number.isInteger(value.exit_code)
    ) {
      turn.checks.push({
        ...evidence,
        source: 'tool',
        tool: 'shell',
        exit_code: value.exit_code,
        status: value.exit_code === 0 ? 'passed' : 'failed',
        isolated: true,
        matches_delivery: false,
      })
    }
    return
  }
  if (
    name === 'run_tests' &&
    value.kind === 'guard_test' &&
    [0, 1].includes(value.exit_code) &&
    typeof value.revision === 'string'
  ) {
    const files = testFiles(value)
    if (!files) return
    turn.checks.push({
      ...evidence,
      files,
      source: 'tool',
      tool: 'run_tests',
      status: value.exit_code === 0 && !msg.isError ? 'passed' : 'failed',
      exit_code: value.exit_code,
      revision: value.revision,
      output: typeof value.output === 'string' ? redact(value.output).slice(0, 500) : undefined,
    })
  } else if (
    name !== 'run_tests' &&
    !msg.isError &&
    typeof value.path === 'string' &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sha256) &&
    !value.path.split('/').some((part: string) => part === '' || part.startsWith('.'))
  ) {
    turn.writes.push({ ...evidence, path: value.path, sha256: value.sha256 })
  }
}

function uncertain(seq: number, reason: string): Observation {
  return { status: 'needs_check', stage: 'reconcile', seq, reason, interactions: [] }
}

/** Distinguishes a pending inbox receipt from a claimed input, an actual user message, and a closed, attributable turn. */
export class ReceiptFold {
  readonly rpcId: string
  private next = 0
  private gap = false
  private receipt?: string
  private edited = false
  private discarded = false
  private turn?: Turn
  private current?: Turn
  private readonly queues = new Map<string, Data[]>([
    ['next-turn', []],
    ['next-step', []],
  ])
  private readonly source?: { workspace: string; session: string }
  constructor(rpcId: string, source?: { workspace: string; session: string }) {
    this.rpcId = rpcId
    this.source = source
  }
  get cursor() {
    return this.next - 1
  }
  get latestTurn() {
    return this.current?.number
  }
  get targetTurn() {
    return this.turn?.number
  }
  questionOpen(callId: string) {
    return (
      !!this.turn &&
      this.turn === this.current &&
      !this.turn.reason &&
      this.turn.calls.get(callId) === 'ask_user_question'
    )
  }
  get hasPending() {
    return [...this.queues.values()].some((items) => items.length > 0)
  }
  get pendingId() {
    return this.receipt && [...this.queues.values()].some((items) => items.some((m) => m.id === this.receipt))
      ? this.receipt
      : undefined
  }

  private splice(data: Data) {
    const queue = this.queues.get(data.target)
    const n = data.removedCount ?? 0
    if (!queue || data.start < 0 || data.start + n > queue.length) {
      this.gap = true
      return
    }
    const removed = queue.splice(data.start, n, ...data.inserted)
    for (const m of removed) {
      if (!human(m)) continue
      if (data.outcome === 'canceled') {
        if (m.id === this.receipt) this.discarded = true
      } else if (this.current) {
        this.current.claims.add(m.id)
        this.current.rpcIds.add(m.source.rpcId)
        if (m.id === this.receipt) this.turn = this.current
      }
    }
    for (const m of data.inserted) {
      if (!human(m) || m.source.rpcId !== this.rpcId) continue
      if (this.receipt !== undefined) this.edited = true
      this.receipt = m.id
    }
  }

  private reply(event: Event) {
    if (event.data.interrupted) return
    const body = redact(textOf(event.data.message))
    if (!body.trim()) return
    const text = body.slice(0, 3200).replace(/[\uD800-\uDBFF]$/, '')
    const source = this.source
    const metadata = source && contentMeta(body, messageIdentity(source.workspace, source.session, event.seq))
    return {
      text,
      message_seq: event.seq,
      role: 'assistant',
      turn: event.data.turn,
      preview_truncated: text.length < body.length,
      total_bytes: metadata?.total_bytes,
      content_revision: metadata?.revision,
    }
  }

  ingest(events: readonly Event[], inherited = 0) {
    for (const event of events) {
      if (this.gap) return
      if (event.seq !== this.next) {
        this.gap = true
        return
      }
      this.next++
      if (event.seq < inherited) continue
      const d = event.data
      if (event.type === 'turn/start') {
        this.current = newTurn(d.turn)
        continue
      }
      if (event.type === 'agent/inbox/spliced') {
        this.splice(d)
        continue
      }
      const turn = this.current
      if (!turn || turn.reason !== undefined) continue
      if (event.type === 'user/message' && human(d)) {
        turn.users.add(d.id)
        turn.rpcIds.add(d.source.rpcId)
        if (d.source.rpcId === this.rpcId) {
          if (this.receipt !== undefined && this.receipt !== d.id) this.edited = true
          if (this.turn !== undefined && this.turn !== turn) this.edited = true
          this.receipt = d.id
          this.turn = turn
        }
      }
      if (d.turn !== turn.number || !this.turn || turn !== this.turn) continue
      if (event.type === 'assistant/message') {
        turn.reply = this.reply(event)
        turn.model = d.message.source?.model
      }
      if (event.type === 'tool/call') turn.calls.set(d.callId, d.name)
      if (event.type === 'tool/result') toolResult(turn, event)
      if (event.type === 'turn/end') {
        turn.reason = d.reason.kind
        if (typeof d.reason.error?.code === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(d.reason.error.code))
          turn.errorCode = d.reason.error.code
      }
    }
  }

  view(live: boolean, pending: readonly string[] = [], persisted = false): Observation {
    const seq = this.cursor
    if (this.gap) return { ...uncertain(seq, 'EVENT_GAP'), gap: true }
    if (this.edited) return uncertain(seq, 'INPUT_REPLACED')
    if (!this.receipt) return uncertain(seq, 'RECEIPT_MISSING')
    const base = { seq, persisted, interactions: [] }
    if (this.discarded)
      return { ...base, status: 'cancelled', stage: 'queue_removed', reason: 'INPUT_REMOVED' }
    if (this.pendingId)
      return live ? { ...base, status: 'starting', stage: 'inbox' } : uncertain(seq, 'COLD_INBOX')
    const t = this.turn
    if (!t) return uncertain(seq, 'INPUT_UNACCOUNTED')
    if (t.rpcIds.size !== 1 || t.users.size > 1 || t.claims.size > 1) return uncertain(seq, 'SHARED_TURN')
    const observed = {
      ...base,
      turns: [t.number],
      checks: structuredClone(t.checks),
      result: {
        text: t.reply?.text,
        message_seq: t.reply?.message_seq,
        role: t.reply?.role,
        turn: t.reply?.turn,
        preview_truncated: t.reply?.preview_truncated,
        total_bytes: t.reply?.total_bytes,
        content_revision: t.reply?.content_revision,
        model_id: t.model,
        tool_writes: structuredClone(t.writes),
        tool_errors: t.toolErrors,
        ...(t.questions.length ? { question_receipts: structuredClone(t.questions) } : {}),
      },
    }
    switch (t.reason) {
      case 'completed':
        if (t.users.size === 1 && t.reply)
          return { ...observed, status: 'completed', stage: 'turn_end', reason: 'completed' }
        return { ...observed, ...uncertain(seq, 'RESULT_UNVERIFIED') }
      case 'aborted':
        return { ...observed, status: 'cancelled', stage: 'turn_end', reason: 'aborted' }
      case 'blocked':
      case 'max-tokens':
      case 'error':
        return { ...observed, status: 'failed', stage: 'turn_end', reason: t.errorCode ?? t.reason }
      case undefined:
        if (t !== this.current || !live) return { ...observed, ...uncertain(seq, 'TURN_UNRESOLVED') }
        if (t.users.size === 0) return { ...base, status: 'starting', stage: 'claimed' }
        if (pending.length)
          return {
            ...observed,
            status: 'waiting_input',
            stage: 'web',
            interactions: pending.map((kind) => ({ kind, channel: 'dsh-web' })),
          }
        return { ...observed, status: 'running', stage: 'turn' }
      default:
        return { ...observed, ...uncertain(seq, t.reason) }
    }
  }
}
