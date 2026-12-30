import { createHash } from 'node:crypto'
import { redact } from '../redact.ts'
import { Fault } from '../types.ts'

export type Target =
  | { kind: 'work'; work_id: string }
  | { kind: 'result'; job_id: string; revision: string }
  | { kind: 'artifact'; artifact_id: string; revision: string }
  | { kind: 'change'; job_id: string; change_id: string; revision: string }

export function connectionRef(connectionId: string): string {
  if (typeof connectionId !== 'string' || !connectionId.length) throw new Fault('NOT_FOUND')
  return 'c-' + createHash('sha256').update(connectionId).digest('hex').slice(0, 32)
}

export function resourceBase(connectionId: string): string {
  return 'dot-use-dsh://' + connectionRef(connectionId) + '/'
}

function key(value: string) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value) || redact(value) !== value)
    throw new Fault('NOT_FOUND')
  return value
}

export function workUri(connectionId: string, workId: string): string {
  return resourceBase(connectionId) + 'works/' + key(workId)
}

export function resultUri(connectionId: string, jobId: string, revision: string): string {
  return resourceBase(connectionId) + 'jobs/' + key(jobId) + '/results/' + key(revision)
}

export function artifactUri(connectionId: string, artifactId: string, revision: string): string {
  return resourceBase(connectionId) + 'artifacts/' + key(artifactId) + '/revisions/' + key(revision)
}

export function changeUri(connectionId: string, jobId: string, changeId: string, revision: string): string {
  return (
    resourceBase(connectionId) +
    'jobs/' +
    key(jobId) +
    '/changes/' +
    key(changeId) +
    '/revisions/' +
    key(revision)
  )
}

export function parseUri(uri: string, connectionId: string): Target {
  const base = resourceBase(connectionId)
  // Authorize the wire URI before any URL normalization could remove dot segments or rewrite the authority.
  if (typeof uri !== 'string' || uri.length > 512 || !uri.startsWith(base)) throw new Fault('NOT_FOUND')
  const parts = uri.slice(base.length).split('/')
  const [collection, id, field, value, versions, revision] = parts
  if (collection === 'works' && parts.length === 2) return { kind: 'work', work_id: key(id) }
  if (collection === 'artifacts' && field === 'revisions' && parts.length === 4)
    return { kind: 'artifact', artifact_id: key(id), revision: key(value) }
  if (collection === 'jobs' && field === 'results' && parts.length === 4)
    return { kind: 'result', job_id: key(id), revision: key(value) }
  if (collection === 'jobs' && field === 'changes' && versions === 'revisions' && parts.length === 6)
    return { kind: 'change', job_id: key(id), change_id: key(value), revision: key(revision) }
  throw new Fault('NOT_FOUND')
}
