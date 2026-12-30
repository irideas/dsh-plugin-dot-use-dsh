import type {
  Connection,
  ConnectionDetail,
  Workspace,
  Delivery as DeliveryRow,
  Job as JobRow,
} from '../src/admin/panel-types.ts'
export type Delivery = Pick<DeliveryRow, 'subscription' | 'status' | 'attempts'> & { event: string }
export type Job = Pick<JobRow, 'status' | 'acceptance'>
export type Draft = {
  id?: string
  name: string
  tunnelId: string
  source: 'dedicated' | 'dsh'
  scope: 'selected' | 'all'
  workspaceIds: string[]
  includeFuture: boolean
  engineering: boolean
  autoStart: boolean
  proxy: string
  existing: string
}
const states: Record<string, string> = {
  passed: '验收通过',
  unverified: '待验证',
  blocked: '受阻',
  review: '待复核',
  closed: '已收尾',
  archived: '已归档',
  attention: '待我处理',
  stopped: '已断开',
  ready: '已连接',
  connecting: '连接中',
  installing: '正在安装客户端',
  retrying: '重连中',
  error: '连接异常',
  accepted: '已受理',
  starting: '准备中',
  running: '执行中',
  completed: '执行完成',
  failed: '失败',
  cancelled: '已取消',
  cancel_requested: '取消中',
  waiting_input: '等待处理',
  needs_check: '待核实',
  active: '生效中',
  revoked: '已撤销',
  finishing: '结束中',
  ended: '已结束',
  waiting: '等待事件',
  not_queued: '未入队',
  received: '平台已接收',
  delivered: '平台已接收',
  pending: '待处理',
  sent: '已发送',
  suppressed: '已抑制',
  expired: '已过期',
  rejected: '已拒绝',
  succeeded: '成功',
  queued: '排队中',
  ok: '成功',
  success: '成功',
}
const knownErrors: Record<string, string> = {
  REVISION_CHANGED: '内容已更新。请重新读取最新版本后再操作。',
  CURSOR_EXPIRED: '历史记录或授权范围已变化。请返回第一页重新读取。',
  RESULT_UNAVAILABLE: '暂时无法读取这个版本的原文。请核对原会话及成果版本。',
  HOST_UNAVAILABLE: '无法联系 DSH，请核对宿主状态后重新读取。',
  STORE_UNAVAILABLE: '工作记录暂时无法读取，请检查 DSH 存储。',
  EXECUTION_UNKNOWN: '执行状态尚未确认。请核对原会话，避免重复提交。',
  INVALID_ARGUMENT: '请求不符合当前条件，请刷新后重新核对。',
  INTERACTION_EXPIRED: '问题已失效，请刷新后核对最新决定。',

  CREDENTIAL_UNAVAILABLE: '无法读取密钥。请检查所选来源或更换密钥。',
  WORKSPACE_REQUIRED: '请至少选择一个可用工作区。',
  BINDING_CHANGED: '工作区已变化，请重新选择后再保存。',
  NOT_FOUND: '连接或工作区已不存在，请刷新后重试。',
  BUSY: '仍有操作进行中，请稍后重试。',
  TUNNEL_DUPLICATE: '该 Tunnel ID 已用于其他连接，请检查已有连接。',
  TUNNEL_KEY_UNAVAILABLE: '未能读取通道密钥，请核对密钥来源。',
  TUNNEL_KEY_INVALID: '密钥未通过验证，请检查有效期和所属项目。',
  TUNNEL_ACCESS_DENIED:
    '无权访问隧道，请核对密钥所属组织、项目、关联的 ChatGPT 工作区及 Tunnels 的 Read 和 Use 权限。',
  TUNNEL_NOT_FOUND: '找不到隧道，请核对 Tunnel ID 和所属项目。',
  TUNNEL_RATE_LIMITED: '隧道请求过于频繁，请稍后重试。',
  TUNNEL_LOOKUP_FAILED: '无法读取隧道信息，请检查网络和代理。',
  TUNNEL_CONFIG_INVALID: '隧道参数无效，请检查 Tunnel ID 和高级选项。',
  TUNNEL_CLIENT_FAILED: '客户端未能运行，请核对安装情况和网络。',
  TUNNEL_CLIENT_EXITED: '客户端进程已退出。',
  TUNNEL_DOCTOR_FAILED: '客户端诊断未通过，请检查运行环境和代理。',
  TUNNEL_HEALTH_INVALID: '客户端健康检查返回异常，请核对客户端版本。',
  TUNNEL_NOT_READY: '正在等待隧道就绪。',
  TUNNEL_READY_TIMEOUT: '隧道长时间未就绪，请检查网络和代理。',
  TUNNEL_TIMEOUT: '操作超时，请检查网络和代理后重试。',
  TUNNEL_CANCELLED: '本次检查已取消。',
  TUNNEL_SUBPROCESS_UNAVAILABLE: 'DSH 无法启动隧道客户端，请检查子进程支持。',
  TUNNEL_STOP_UNCONFIRMED: '无法确认客户端已退出，请联系管理员核对进程。',
  STORAGE_UNAVAILABLE: '无法读写连接配置，请检查 DSH 存储。',
  LIMIT_EXCEEDED: '超出当前操作的数量或读取限制。每次最多配置 32 个连接，每个连接最多选择 32 个工作区。',
  AUDIT_DISABLED: '此站点未启用调用审计。',
  CONFIG_INVALID: '配置无效，请检查连接信息、工作区和高级选项。',
  CLIENT_UNAVAILABLE: '未找到可用的隧道客户端，请检查安装路径或切换为自动安装。',
  SCOPE_DENIED: '当前账号没有此操作权限。',
  TUNNEL_IMMUTABLE: '更换 Tunnel ID 请添加新连接。',
  INVALID_TUNNEL: '请填写以 tunnel_ 开头的有效 Tunnel ID。',
  EMPTY_NAME: '请填写连接名称。',
  INVALID_PROXY: '请输入本机 HTTP 代理地址，例如 http://127.0.0.1:18000。',
  INVALID_PATH: '请填写 DSH 所在主机上的绝对路径。',
  UNAVAILABLE: '暂时无法读取配置，请刷新后重试。',
}
export function errorMessage(error: unknown) {
  const e = error as { code?: unknown; message?: unknown }
  const code = typeof error === 'string' ? error : (e?.code ?? e?.message)
  if (typeof code === 'string' && Object.hasOwn(knownErrors, code)) return knownErrors[code]
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,54}$/.test(code)
    ? '操作失败，请检查配置。错误码 ' + code
    : '操作失败，请检查连接后重试。'
}
export function text(value: unknown, limit = 160) {
  if (typeof value !== 'string') return ''
  const clean = value
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(
      /(?:https?|ssh):\/\/\S+|(?:bearer|basic)\s+\S+|(?:sk-|whsec_|ghp_|glpat-|xox[baprs]-)[\w.-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:token|api[_-]?key|password|authorization|secret)["']?\s*[:=]\s*\S+/gi,
      '[已隐藏]',
    )
  return clean.length > limit ? clean.slice(0, limit) + '…' : clean
}
export function stateName(value: unknown) {
  const key = String(value)
  if (Object.hasOwn(states, key)) return states[key]
  return /^\d{3}$/.test(key) ? 'HTTP ' + key : /^[a-z][a-z_]{1,31}$/.test(key) ? key : '未知'
}
export function sourceName(source?: string) {
  switch (source) {
    case 'env':
      return '进程环境变量'
    case 'file':
      return '服务端凭据文件'
    case 'project-env':
    case 'cwd-dotenv':
      return '启动目录的 .env'
    case 'user-env':
    case 'home-dotenv':
      return 'DSH_HOME 中的 .env'
    default:
      return 'DSH 配置'
  }
}
export function date(value: unknown) {
  const time = typeof value === 'number' && value < 1e11 ? value * 1000 : value
  if (typeof time !== 'number' && typeof time !== 'string') return '暂无记录'
  const t = new Date(time)
  return Number.isNaN(t.getTime())
    ? '暂无记录'
    : t.toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
}
export function begin(c?: Connection): Draft {
  return {
    ...(c?.id ? { id: c.id } : {}),
    name: c?.name ?? '',
    tunnelId: c?.tunnelId ?? '',
    source: c?.source ?? 'dedicated',
    scope: c?.scope ?? 'selected',
    workspaceIds: [...(c?.workspaceIds ?? [])],
    includeFuture: c?.includeFuture ?? false,
    engineering: c?.engineering ?? false,
    autoStart: c?.autoStart ?? false,
    proxy: c?.proxy ?? '',
    existing: c?.existing ?? '',
  }
}
export function chosen(draft: Draft, spaces: Workspace[]) {
  const ids = new Set(draft.workspaceIds)
  return spaces.filter((w) => (draft.scope === 'all' && draft.includeFuture) || ids.has(w.id))
}
export function engineeringAvailable(host: ConnectionDetail) {
  return host.platform === 'linux-x64'
}
export function prepare(draft: Draft, snap: ConnectionDetail, connect: boolean, hasInput: boolean) {
  const id = draft.id
  const previous = snap.connection?.id === id ? snap.connection : undefined
  if (id && !previous) throw Error('NOT_FOUND')
  const name = draft.name.trim(),
    tunnelId = draft.tunnelId.trim()
  if (!name) throw Error('EMPTY_NAME')
  if (name.length > 120) throw Error('CONFIG_INVALID')
  if (!/^tunnel_[a-zA-Z0-9_-]{8,128}$/.test(tunnelId)) throw Error('INVALID_TUNNEL')
  if (
    draft.source === 'dsh'
      ? !snap.key.configured
      : !hasInput && !(previous?.source === 'dedicated' && previous.hasKey)
  )
    throw Error('CREDENTIAL_UNAVAILABLE')
  const workspaceIds = chosen(draft, snap.workspaces).map((w) => w.id)
  if (!workspaceIds.length) throw Error('WORKSPACE_REQUIRED')
  if (workspaceIds.length > 32) throw Error('LIMIT_EXCEEDED')
  if (!draft.includeFuture && draft.workspaceIds.some((v) => !workspaceIds.includes(v)))
    throw Error('BINDING_CHANGED')
  const proxy = draft.proxy.trim(),
    existing = draft.existing.trim()
  if (
    proxy &&
    (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(proxy) || Number(proxy.split(':').at(-1)) > 65535)
  )
    throw Error('INVALID_PROXY')
  if (existing && (!existing.startsWith('/') || /[\r\n\0]/.test(existing))) throw Error('INVALID_PATH')
  return {
    ...(id ? { id, revision: previous!.revision } : {}),
    name,
    tunnelId,
    source: draft.source,
    scope: draft.scope,
    workspaceIds,
    includeFuture: draft.scope === 'all' && draft.includeFuture,
    autoStart: draft.autoStart,
    engineering: draft.engineering && engineeringAvailable(snap),
    ...(proxy ? { proxy } : {}),
    ...(existing ? { existing } : {}),
    connect,
  }
}
