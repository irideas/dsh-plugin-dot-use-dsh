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

export function workLabel(w: Pick<Work, 'phase' | 'cancelled' | 'failed' | 'rootCount'>) {
  switch (w.phase) {
    case 'running':
    case 'pending':
      return t('work.running')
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
  w: Pick<Work, 'rootCount' | 'expected' | 'finished' | 'completed' | 'failed' | 'cancelled'>,
) {
  const total = Math.max(w.rootCount, w.expected ?? 0)
  return [
    t('work.registered', { count: w.rootCount }),
    total > w.rootCount && t('work.outstanding', { count: total - w.rootCount }),
    t('work.ended', { count: w.finished, total }),
    t('work.done', { count: w.completed }),
    t('work.failures', { count: w.failed }),
    t('work.cancelled', { count: w.cancelled }),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function deliveryLabel(d: Delivery) {
  if (d.status === 'pending') return d.attempts ? t('delivery.retry') : t('delivery.pending')
  if (d.status === 'waiting' && d.subscription !== 'active')
    return t('delivery.subscription', { status: stateName(d.subscription) })
  return stateName(d.status)
}

export function deliveryIssue(d: Delivery) {
  return (
    ['failed', 'suppressed', 'not_queued'].includes(d.status) ||
    (d.status === 'waiting' && ['expired', 'revoked', 'rejected'].includes(d.subscription))
  )
}
export function toolIssue(code?: string) {
  const issue = 'issue.' + code
  const hint = 'hint.' + code
  return isKey(issue) && isKey(hint) ? [t(issue), t(hint)] : undefined
}
