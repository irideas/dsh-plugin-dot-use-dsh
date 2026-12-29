import { GUARD_PRESET } from '../guard/index.ts'
import { redact } from '../redact.ts'
import { contentPage, messageIdentity } from '../results/content.ts'
import { Fault, type Binding, type Data, type Job } from '../types.ts'
import { human, ReceiptFold, textOf, type Event } from './observation.ts'

export function messagePage(b: Binding, id: string, seq: number, role: string, text: string, args: Data) {
  return {
    workspace_id: b.id,
    session_id: id,
    scope: 'current_surface',
    role,
    message_seq: seq,
    source_ref: 'session:' + id + '#' + seq,
    ...contentPage(text, messageIdentity(b.id, id, seq), args),
  }
}

export function readMore(id: string, seq: number, revision: string, start_byte: number) {
  return {
    tool: 'harness_read_session',
    arguments: { session_id: id, message_seq: seq, revision, content_mode: 'range', start_byte },
  }
}

export function resultPage(b: Binding, id: string, job: Job, s: Data, log: readonly Event[], args: Data) {
  if (s.inheritedEventCount || s.header.agentPreset !== GUARD_PRESET) throw new Fault('BINDING_CHANGED')
  if (job.workspace_id !== b.id || job.session_id !== id) throw new Fault('BINDING_CHANGED')
  if (job.status !== 'completed' || job.turns?.length !== 1 || !job.rpc_id)
    throw new Fault('RESULT_UNAVAILABLE')
  const fold = new ReceiptFold(job.rpc_id)
  fold.ingest(log)
  const observed = fold.view(false)
  const seq = observed.result?.message_seq
  const turn = fold.targetTurn
  if (
    observed.status !== 'completed' ||
    turn !== job.turns[0] ||
    !Number.isSafeInteger(seq) ||
    !s.surface.nodes.includes(seq) ||
    !Number.isSafeInteger(job.seq) ||
    !log.some(
      (e) =>
        e.type === 'turn/end' &&
        e.data.turn === turn &&
        e.seq > seq &&
        e.seq <= job.seq &&
        e.data.reason?.kind === 'completed',
    )
  )
    throw new Fault('RESULT_UNAVAILABLE')

  const inputs = log.filter(
    (e) => e.type === 'user/message' && human(e.data) && e.data.source.rpcId === job.rpc_id,
  )
  if (inputs.length !== 1 || inputs[0].seq >= seq || !s.surface.nodes.includes(inputs[0].seq))
    throw new Fault('RESULT_UNAVAILABLE')
  const event = log[seq]
  const msg = s.deriveEventMessage(event)
  if (event.type !== 'assistant/message' || event.data.turn !== turn || msg?.role !== 'assistant')
    throw new Fault('RESULT_UNAVAILABLE')
  const text = redact(textOf(msg))
  if (msg !== event.data.message && text !== redact(textOf(event.data.message)))
    throw new Fault('REVISION_CHANGED')
  const page: Data = messagePage(b, id, seq, msg.role, text, args)
  const evidence: Data = {
    message_seq: seq,
    turn,
    role: msg.role,
    total_bytes: page.total_bytes,
    content_revision: page.revision,
  }
  for (const [name, value] of Object.entries(evidence)) {
    if (job.result?.[name] !== undefined && job.result[name] !== value) throw new Fault('REVISION_CHANGED')
  }
  return { work_id: job.work_id, job_id: job.job_id, turn, ...page }
}
