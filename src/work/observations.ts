import type { Data, Job, Observation } from '../types.ts'
import { digest, terminal } from './helpers.ts'

function mergeToolRuns(job: Job, observed: Data[]) {
  const evidence: Data[] = [...(job.checks ?? [])]
  const known = new Map(evidence.map((check, i) => [check.id, i]))
  for (const check of observed) {
    const ref = check.source_ref ?? (check.seq !== undefined ? job.session_id + '#' + check.seq : undefined)
    const id =
      'ev_' +
      digest([
        job.attempt_id,
        check.source,
        ref,
        check.source_revision ?? check.revision,
        check.tool,
        ref ? null : check,
      ]).slice(0, 32)
    const item = { ...check, type: 'evidence', id, source_ref: ref }
    const prior = known.get(id)
    if (prior !== undefined) {
      if (check.matches_delivery !== undefined && evidence[prior].matches_delivery === undefined)
        evidence[prior] = item
      continue
    }
    known.set(id, evidence.length)
    evidence.push(item)
  }
  job.checks = evidence
}

export function applied(job: Job, obs: Observation): Job {
  const next = { ...job }
  const status = obs.gap ? 'needs_check' : obs.status
  if (status && status !== 'accepted') {
    next.status =
      job.cancel_requested && !terminal(status) && status !== 'needs_check' ? 'cancel_requested' : status
  }
  if (obs.stage !== undefined) next.stage = obs.stage
  if (obs.stage === 'cancelling') next.cancel_attempted = true
  if (status || obs.reason !== undefined) next.reason = obs.reason
  if (obs.turns) next.turns = [...new Set([...(job.turns ?? []), ...obs.turns])]
  if (obs.result) next.result = { ...job.result, ...obs.result }
  if (obs.checks?.length) mergeToolRuns(next, obs.checks)
  if (obs.progress !== undefined) next.progress = obs.progress
  if (obs.persisted || terminal(next.status)) next.task = ''
  if (job.status === 'waiting_input' && next.status === 'running') {
    next.resolved_at = obs.seq ?? job.seq
    next.resolved_interaction = digest(job.interactions)
  }
  next.interactions = next.status === 'waiting_input' ? (obs.interactions ?? job.interactions) : []
  if (!job.started && next.turns?.length) next.started = true
  return next
}

export function eventNames(previous: Job | undefined, job: Job): string[] {
  if (!previous) return ['work.accepted']
  const events: string[] = []
  if (job.started && !previous.started) events.push('work.started')
  if (job.status === 'needs_check') events.push('work.blocked')
  else if (job.status === 'waiting_input')
    events.push(
      job.interactions?.some((i: Data) => i.kind === 'approval')
        ? 'work.approval_required'
        : 'work.input_required',
    )
  else if (terminal(job.status)) events.push('work.' + job.status)
  if (!events.length || (previous.status === 'waiting_input' && job.status === 'running'))
    events.push('work.progress')
  return events
}
