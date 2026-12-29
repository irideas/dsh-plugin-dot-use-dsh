import type { Data, Job, Observation } from '../types.ts'
import { digest, terminal } from './helpers.ts'

function verification(job: Job, observed: Data[]) {
  const evidence: Data[] = (job.checks ?? []).filter((item: Data) => item.type === 'evidence')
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
        check.criterion_id,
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
  const requirements = job.criteria.map((criterion, i) => {
    const id = 'c' + (i + 1)
    const match = evidence.findLast(
      (check) =>
        check.criterion_id === id &&
        check.revision &&
        check.revision === job.result?.revision &&
        ['tool', 'independent', 'human'].includes(check.source) &&
        check.source_ref,
    )
    if (match)
      return {
        type: 'criterion',
        status: match.status,
        source: match.source,
        revision: match.revision,
        id,
        criterion,
        evidence: match.id,
      }
    return { type: 'criterion', id, criterion, status: 'unverified', reason: '缺少与当前版本对应的证据' }
  })
  // An exit code proves an actual test run. It cannot establish an unrelated user criterion.
  job.checks = [...evidence, ...requirements]
  job.acceptance = requirements.some((c) => c.status === 'failed')
    ? 'failed'
    : job.status === 'completed' && requirements.length && requirements.every((c) => c.status === 'passed')
      ? 'passed'
      : 'pending'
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
  if (obs.checks || obs.result || terminal(next.status)) verification(next, obs.checks ?? [])
  if (obs.progress !== undefined) next.progress = obs.progress
  if (obs.milestone !== undefined) next.milestone = obs.milestone
  if (
    !next.milestone &&
    next.checks?.some(
      (check: Data) =>
        check.type === 'evidence' &&
        check.source === 'tool' &&
        check.tool === 'run_tests' &&
        check.status === 'passed' &&
        check.revision,
    )
  )
    next.milestone = 'first_test_pass'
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
  if (job.milestone && job.milestone !== previous.milestone) events.push('work.milestone_reached')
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
  if (job.acceptance === 'passed' && job.acceptance !== previous.acceptance)
    events.push('verification.passed')
  const failed = (j: Job) =>
    (j.checks ?? []).filter(
      (c: Data) => c.status === 'failed' && c.revision && c.revision === j.result?.revision,
    )
  const failures = failed(job)
  if (failures.length && digest(failures) !== digest(failed(previous))) events.push('verification.failed')
  return events
}
