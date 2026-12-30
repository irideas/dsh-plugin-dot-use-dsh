import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { redact } from '../redact.ts'
import { Fault, type Data, type Job } from '../types.ts'

const id = z.string().regex(/^[\w-]{1,100}$/)
const label = z.string().min(1).max(200)
const text = z.string().min(1).max(2000)
const questions = z
  .array(
    z.strictObject({
      id,
      question: text,
      header: label.optional(),
      detail: text.optional(),
      options: z
        .array(z.strictObject({ label, description: text.optional() }))
        .max(20)
        .optional(),
      multi_select: z.boolean().optional(),
    }),
  )
  .min(1)
  .max(20)

const answers = z
  .array(
    z.strictObject({
      id,
      selected: z.array(label).max(20),
      custom: text.optional(),
    }),
  )
  .min(1)
  .max(20)

const { $schema, ...schema } = z.toJSONSchema(questions, { io: 'input' })
export const questionProperties = { questions: schema }

function ordinary(s: string) {
  return (
    !!s.trim() &&
    s.isWellFormed() &&
    redact(s) === s &&
    !/密码|密钥|令牌|凭证|验证码|私钥|授权|审批|批准|同意执行|允许执行|\b(?:approv(?:e|al|ed)|authori[sz](?:e|ation)|permissions?|password|passcode|credentials?|secrets?|token|api[ _-]?key|private[ _-]?key|otp)\b/i.test(
      s.normalize('NFKC'),
    )
  )
}

function parseQuestions(raw: unknown) {
  const result = questions.safeParse(raw)
  if (!result.success || Buffer.byteLength(JSON.stringify(result.data)) > 12_000)
    throw new Fault('INVALID_ARGUMENT')
  const ids = new Set<string>()
  return result.data.map(({ multi_select, ...q }) => {
    const labels = q.options?.map((o) => o.label) ?? []
    if (ids.has(q.id) || labels.length !== new Set(labels).size) throw new Fault('INVALID_ARGUMENT')
    ids.add(q.id)
    if (
      ![
        q.id,
        q.question,
        q.header,
        q.detail,
        ...labels,
        ...(q.options ?? []).map((o) => o.description),
      ].every((s) => s === undefined || ordinary(s))
    )
      throw new Fault('SCOPE_DENIED')
    return { ...q, multiSelect: multi_select ?? false }
  })
}

function parseAnswers(batch: ReturnType<typeof parseQuestions>, raw: unknown) {
  const result = answers.safeParse(raw)
  if (
    !result.success ||
    batch.length !== result.data.length ||
    Buffer.byteLength(JSON.stringify(result.data)) > 16_000
  )
    throw new Fault('INVALID_ARGUMENT')
  return batch.map((q) => {
    const item = result.data.find((a) => a.id === q.id)
    if (!item) throw new Fault('INVALID_ARGUMENT')
    const count = item.selected.length + Number(item.custom !== undefined)
    if (
      !count ||
      (!q.multiSelect && count > 1) ||
      new Set(item.selected).size !== item.selected.length ||
      !item.selected.every((s) => q.options?.some((o) => o.label === s)) ||
      (item.custom !== undefined && !ordinary(item.custom))
    )
      throw new Fault('INVALID_ARGUMENT')
    return item
  })
}

function identity(j: Job) {
  return JSON.stringify([j.connection_id, j.workspace_id, j.session_id, j.job_id, j.attempt_id, j.rpc_id])
}

type Pending = {
  callId: string
  interaction_id: string
  expires: number
  questions: ReturnType<typeof parseQuestions>
  authorize: () => void
  submit: (raw: unknown) => void
  close: () => void
}

export class QuestionInbox {
  private readonly owner: string
  private pending?: Pending

  constructor(j: Job) {
    this.owner = identity(j)
  }

  close() {
    this.pending?.close()
  }

  interaction(j: Job, owns: (id: string) => boolean) {
    const p = this.pending
    if (!p || identity(j) !== this.owner || Date.now() >= p.expires || !owns(p.callId)) return
    p.authorize()
    return {
      kind: 'question',
      channel: 'dot',
      interaction_id: p.interaction_id,
      expires_at: new Date(p.expires).toISOString(),
      questions: structuredClone(p.questions),
    }
  }

  answer(j: Job, args: Data, usable: () => boolean, owns: (id: string) => boolean) {
    const p = this.pending
    if (
      !p ||
      identity(j) !== this.owner ||
      Date.now() >= p.expires ||
      p.interaction_id !== args.interaction_id ||
      j.job_id !== args.job_id ||
      !owns(p.callId)
    )
      throw new Fault('INTERACTION_EXPIRED')
    if (!usable()) throw new Fault('SCOPE_DENIED')
    p.submit(args.answers)
    return { interaction_id: p.interaction_id, accepted: true, applied: false }
  }

  async ask(
    agent: Data,
    callId: string,
    raw: unknown,
    expires: number,
    signal: AbortSignal,
    authorize: () => void,
  ) {
    if (this.pending || !callId) throw new Fault('BUSY')
    if (!Number.isSafeInteger(expires) || expires <= Date.now()) throw new Fault('INTERACTION_EXPIRED')
    const batch = parseQuestions(raw)
    const native = agent.ctx.get('userQuestions')
    if (!native?.ask) throw new Fault('HOST_UNAVAILABLE')
    const interaction_id = 'q_' + randomUUID()
    const controller = new AbortController()
    const result = Promise.withResolvers<{
      answers: z.infer<typeof answers>
      interaction_id: string
      channel: string
    }>()
    const close = () => {
      if (this.pending !== p) return
      this.pending = undefined
      controller.abort()
      result.reject(new Fault('INTERACTION_EXPIRED'))
    }
    const submit = (channel: string, raw: unknown) => {
      if (this.pending !== p || Date.now() >= expires) throw new Fault('INTERACTION_EXPIRED')
      authorize()
      const value = parseAnswers(batch, raw)
      this.pending = undefined
      result.resolve({ answers: value, interaction_id, channel })
      controller.abort()
    }
    const p: Pending = {
      callId,
      interaction_id,
      expires,
      questions: batch,
      authorize,
      submit: (raw) => submit('dot', raw),
      close,
    }
    signal.throwIfAborted()
    authorize()
    this.pending = p
    const timer = setTimeout(close, Math.max(0, expires - Date.now())).unref()
    signal.addEventListener('abort', close, { once: true })
    try {
      // DSH rc.5 late answers create a new steering message. A blocking ask keeps both channels in this tool call.
      native
        .ask({ agent, questions: structuredClone(batch), signal: controller.signal })
        .then((reply: Data) => submit('dsh-web', reply.answers))
        .catch(close)
      return await result.promise
    } finally {
      signal.removeEventListener('abort', close)
      clearTimeout(timer)
      if (this.pending === p) this.pending = undefined
      controller.abort()
    }
  }
}
