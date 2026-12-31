import { createHash, randomUUID } from 'node:crypto'
import { Fault } from '../types.ts'
import type { Data, Job, Status } from '../types.ts'
import { redact } from '../redact.ts'

export function id(prefix: string) {
  return prefix + '_' + randomUUID()
}

export function digest(input: unknown): string {
  const serialized = JSON.stringify(input, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
  return createHash('sha256').update(serialized).digest('hex')
}

export function terminal(status: Status) {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

export function excerpt(value: string, chars = 120) {
  return redact(value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, chars)
    .replace(/[\uD800-\uDBFF]$/, '')
}

export function requireRevision(row: Data, expected: unknown) {
  if (row.work_revision !== expected)
    throw new Fault('REVISION_CHANGED', '请先核对工作最新修订', {
      work_id: row.work_id,
      work_revision: row.work_revision,
    })
}

export function brief(job: Job) {
  const { work_id, work_revision, job_id, parent_job_id, root_job_id, session_id, request_id, status } = job
  return {
    work_id,
    work_revision,
    job_id,
    parent_job_id,
    root_job_id,
    session_id,
    request_id,
    status,
    archived: job.archived ?? false,
    ...(job.mode ? { mode: job.mode } : {}),
    ...(job.mode === 'queue' ? { stage: job.stage, queued_after: job.queued_after } : {}),
  }
}

export function taskSummary(job: Job) {
  return {
    ...brief(job),
    current_job_id: job.current_job_id,
    current_archived: job.current_archived,
    workspace_id: job.workspace_id,
    title: job.title,
    stage: job.stage,
    created_at: job.created_at,
    updated_at: job.updated_at,
    reason: job.reason && excerpt(job.reason),
  }
}
