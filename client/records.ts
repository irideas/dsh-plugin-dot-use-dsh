import type { Work } from '../src/admin/panel-types.ts'
import { stateName, type Delivery } from './model.ts'
export type Sessions = {
  status: (id: string, workspace: string) => string
  open: (id: string, workspace: string) => void
}

export function sessionAccess(host: any): Sessions {
  function status(id: string, workspace: string) {
    const sessions = host.sessions.list.getSnapshot()
    const spaces = host.workspaces.list.getSnapshot()
    if (spaces.state === 'error' || sessions.state === 'error') return '会话不可用'
    if (sessions.phase === 'pending' || spaces.phase === 'pending') return '正在核对会话'
    if (spaces.archivedSessionIds.includes(id)) return '会话已归档'
    if (!sessions.ids.includes(id)) return '会话不可用'
    const space = spaces.items.find((item: { workspaceId: string }) => item.workspaceId === workspace)
    return space?.sessionIds.includes(id) ? '' : '会话与工作区不匹配'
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
      return '进行中'
    case 'failed':
      return w.failed < w.rootCount ? `部分失败（${w.failed} 项）` : '执行失败'
    case 'cancelled':
      return w.cancelled < w.rootCount ? `部分取消（${w.cancelled} 项）` : '已取消'
    case 'completed':
      return '已完成'
    default:
      return stateName(w.phase)
  }
}

export function workCounts(
  w: Pick<Work, 'rootCount' | 'expected' | 'finished' | 'completed' | 'failed' | 'cancelled'>,
) {
  const total = Math.max(w.rootCount, w.expected ?? 0)
  return [
    `已登记 ${w.rootCount} 项`,
    total > w.rootCount && `待登记 ${total - w.rootCount} 项`,
    `已结束 ${w.finished} / ${total}`,
    `完成 ${w.completed} 项`,
    `失败 ${w.failed} 项`,
    `取消 ${w.cancelled} 项`,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function deliveryLabel(d: Delivery) {
  if (d.status === 'pending') return d.attempts ? '等待重试' : '待投递'
  if (d.status === 'waiting' && d.subscription !== 'active') return '订阅' + stateName(d.subscription)
  return stateName(d.status)
}

export function deliveryIssue(d: Delivery) {
  return (
    ['failed', 'suppressed', 'not_queued'].includes(d.status) ||
    (d.status === 'waiting' && ['expired', 'revoked', 'rejected'].includes(d.subscription))
  )
}
export const toolIssues: Record<string, [string, string]> = {
  NOT_FOUND: ['未找到', '核对对象编号和连接。其他连接的委派即使在同一工作区也可能不可见。'],
  SCOPE_DENIED: ['权限不足', '核对这条连接允许访问的工作区和操作。'],
  INVALID_ARGUMENT: ['参数有误', '核对工具参数及所引用的对象类型。'],
  MODEL_UNAVAILABLE: ['模型不可用', '请在 DSH 中核对模型配置和可用性。'],
  BINDING_CHANGED: ['工作区变化', '重新核对工作区绑定与授权。'],
  EXECUTION_UNKNOWN: ['执行待核对', '请先检查原会话，不要重复派发。'],
  BUSY: ['操作繁忙', '先查工作记录确认上次请求的状态，避免重复派发。'],
}
