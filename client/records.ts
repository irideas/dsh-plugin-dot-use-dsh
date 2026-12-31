import { t, isKey } from './locale.ts'
import type { Work } from '../src/admin/panel-types.ts'
import { text, stateName, type Delivery } from './model.ts'
export type Sessions = {
  status: (id: string, workspace: string) => string
  open: (id: string, workspace: string) => void
}

export function sessionAccess(host: any): Sessions {
  function status(id: string, workspace: string) {
    const sessions = host.sessions.list.getSnapshot()
    const spaces = host.workspaces.list.getSnapshot()
    if (spaces.state === 'error' || sessions.state === 'error') return t('session.missing')
    if (sessions.phase === 'pending' || spaces.phase === 'pending') return t('session.checking')
    if (spaces.archivedSessionIds.includes(id)) return t('session.archived')
    if (!sessions.ids.includes(id)) return t('session.missing')
    const space = spaces.items.find((item: { workspaceId: string }) => item.workspaceId === workspace)
    return space?.sessionIds.includes(id) ? '' : t('session.mismatch')
  }
  return {
    status,
    open(id, workspace) {
      if (!status(id, workspace)) host.uiWorkspace.openSession(id)
    },
  }
}

export function workLabel(
  w: Pick<Work, 'phase' | 'cancelled' | 'failed' | 'rootCount'> &
    Partial<Pick<Work, 'queued' | 'pending' | 'missing'>>,
) {
  switch (w.phase) {
    case 'running':
      return t('work.running')
    case 'pending':
      return w.queued ? t('w8.queue') : w.pending || !w.missing ? t('w8.pending') : t('w8.missing')
    case 'failed':
      return w.failed < w.rootCount ? t('work.partFailed', { count: w.failed }) : t('work.failed')
    case 'cancelled':
      return w.cancelled < w.rootCount
        ? t('work.partCancelled', { count: w.cancelled })
        : t('state.cancelled')
    case 'completed':
      return t('work.completed')
    default:
      return stateName(w.phase)
  }
}

export function workGap(w: Pick<Work, 'rootCount' | 'expected' | 'gaps'>, index: number, limit: number) {
  if (index === 0 && w.expected !== undefined && w.rootCount < w.expected) {
    return t('work.plan', { count: w.rootCount, total: w.expected })
  }
  return text(w.gaps[index], limit)
}

export function workCounts(
  w: Pick<Work, 'rootCount' | 'expected' | 'finished' | 'completed' | 'failed' | 'cancelled'> &
    Partial<Pick<Work, 'queued' | 'pending'>>,
) {
  const total = Math.max(w.rootCount, w.expected ?? 0)
  return [
    t('work.registered', { count: w.rootCount }),
    total > w.rootCount && t('work.outstanding', { count: total - w.rootCount }),
    w.pending && t('w8.pendingCount', { count: w.pending }),
    w.queued && t('w8.queuedCount', { count: w.queued }),
    t('work.ended', { count: w.finished, total }),
    t('work.done', { count: w.completed }),
    t('work.failures', { count: w.failed }),
    t('work.cancelled', { count: w.cancelled }),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function workEvidence(
  check: { isolated: boolean; matchesDelivery?: boolean; revision?: string },
  delivery?: string,
) {
  if (check.isolated) return t('w8.isolated')
  if (check.matchesDelivery === false) return t('w8.unmatched')
  if (check.matchesDelivery === true && delivery && check.revision === delivery) return t('w8.matched')
  return t('w8.unverified')
}

export const workCopyLimit = 1024 * 1024

export async function workFullText(
  item: { artifactId: string; revision: string; bytes?: number },
  total: number,
  read: (offset: number) => Promise<import('../src/admin/panel-types.ts').ArtifactRead>,
  signal?: AbortSignal,
) {
  if (!Number.isSafeInteger(total) || total <= 0 || total > workCopyLimit) throw Error('LIMIT_EXCEEDED')
  if (item.bytes !== undefined && item.bytes !== total) throw Error('REVISION_CHANGED')
  const chunks: string[] = []
  const encoder = new TextEncoder()
  let offset = 0
  while (offset < total) {
    if (chunks.length >= 160) throw Error('LIMIT_EXCEEDED')
    signal?.throwIfAborted()
    const page = await read(offset)
    signal?.throwIfAborted()
    if (
      page.artifactId !== item.artifactId ||
      page.revision !== item.revision ||
      page.availability !== 'available' ||
      page.total !== total ||
      page.start !== offset ||
      page.end === undefined ||
      page.end <= offset ||
      page.end > total ||
      typeof page.text !== 'string' ||
      !page.text.isWellFormed() ||
      encoder.encode(page.text).length !== page.end - offset ||
      (page.end === total ? page.nextOffset != null : page.nextOffset !== page.end)
    )
      throw Error('REVISION_CHANGED')
    chunks.push(page.text)
    offset = page.end
  }
  return chunks.join('')
}

export function deliveryLabel(d: Delivery & { catchUp?: boolean }) {
  let status = stateName(d.status)
  if (d.status === 'pending') status = d.attempts ? t('delivery.retry') : t('delivery.pending')
  if (d.status === 'not_queued' && d.subscription === 'active') status = t('evt8.notQueued')
  if (['waiting', 'not_queued'].includes(d.status) && ['expired', 'revoked', 'ended'].includes(d.subscription))
    status = t('delivery.subscription', { status: stateName(d.subscription) })
  if (d.status === 'unknown' || (d.status === 'not_queued' && d.subscription === 'unknown'))
    status = t('evt8.unknown')
  return d.catchUp ? t('evt8.catchUp', { status }) : status
}

export function deliveryIssue(d: Delivery) {
  return (
    ['failed', 'suppressed', 'not_queued', 'unknown'].includes(d.status) ||
    (d.status === 'waiting' && ['expired', 'revoked', 'rejected'].includes(d.subscription))
  )
}
export function toolIssue(code?: string) {
  const issue = 'issue.' + code
  const hint = 'hint.' + code
  return isKey(issue) && isKey(hint) ? [t(issue), t(hint)] : undefined
}
