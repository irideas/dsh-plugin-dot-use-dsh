export type Access = 'read' | 'analysis' | 'develop'
export type Draft = {
  id?: string
  name: string
  tunnelId: string
  source: 'dedicated' | 'dsh'
  scope: 'selected' | 'all'
  workspaceIds: string[]
  includeFuture: boolean
  access: Access
  engineering: boolean
  overrides: Record<string, Access>
  autoStart: boolean
  proxy: string
  existing: string
}
export type Workspace = { id: string; name: string; path: string }
export type Activity = {
  id: number
  tool: string
  at: string
  status: number
  failed: boolean
  duration: number
  code?: string
  rpcCode?: number
  job?: string
  session?: string
  seq?: number
  start?: number
  end?: number
  total?: number
  more?: boolean
  truncated?: boolean
}
export type Delivery = {
  event: string
  status: string
  subscription: string
  activated?: string
  queued?: string
  sent?: string
  received?: string
  attempts: number
  catchUp?: boolean
  error?: string
}
export type Job = {
  workspace: string
  mode: string
  created: string
  title: string
  job_id: string
  work_id?: string
  session_id?: string
  status: string
  updated_at: string
  acceptance?: string
  notifications: { occurred?: string; truncated: boolean; deliveries: Delivery[] }
}
export type Connection = Draft & {
  attached: boolean
  hasKey: boolean
  status: { state: string; code?: string; retry_in_ms?: number }
  check?: { ok: boolean; doctor: boolean; readable: boolean; code?: string }
  tools: number
  recent: Job[]
  activity: Activity[]
  recordsUnavailable?: boolean
  auditUnavailable?: boolean
  active: number
}
export type Snapshot = {
  connections: Connection[]
  workspaces: Workspace[]
  key: { configured: boolean; source?: string }
  clientVersion: string
  auditDisabled: boolean
  version: string
  platform: string
}
export const levels = { read: '查阅', analysis: '分析', develop: '开发' }
export const descriptions = {
  read: '可以读取会话、文件和工作记录，不启动 Agent。',
  analysis: '允许 Agent 阅读与分析资料，不能修改文件。',
  develop: '允许 Agent 修改工作区文件并运行受限测试。',
}
const states: Record<string, string> = {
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
  delivered: '已送达',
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
  CREDENTIAL_UNAVAILABLE: '无法读取密钥。请检查所选来源或更换密钥。',
  WORKSPACE_REQUIRED: '请至少选择一个可用工作区。',
  BINDING_CHANGED: '工作区已变化，请重新选择后再保存。',
  NOT_FOUND: '连接或工作区已不存在，请刷新后重试。',
  BUSY: '仍有操作进行中，请稍后重试。',
  TUNNEL_DUPLICATE: '该 Tunnel ID 已用于其他连接，请检查已有连接。',
  TUNNEL_KEY_UNAVAILABLE: '未能读取通道密钥，请核对密钥来源。',
  TUNNEL_KEY_INVALID: '密钥未通过验证，请检查有效期和所属项目。',
  TUNNEL_ACCESS_DENIED: '无权访问隧道，请核对所属项目及 Tunnels 的 Read 和 Use 权限。',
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
  LIMIT_EXCEEDED: '超出数量限制。最多可添加 32 个连接，每个连接最多选择 32 个工作区。',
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
    access: c?.access ?? 'read',
    engineering: c?.engineering ?? false,
    overrides: { ...c?.overrides },
    autoStart: c?.autoStart ?? false,
    proxy: c?.proxy ?? '',
    existing: c?.existing ?? '',
  }
}
export function chosen(draft: Draft, spaces: Workspace[]) {
  const ids = new Set(draft.workspaceIds)
  return spaces.filter((w) => (draft.scope === 'all' && draft.includeFuture) || ids.has(w.id))
}
export function levelFor(d: Draft, id: string) {
  return Object.hasOwn(d.overrides ?? {}, id) ? d.overrides[id] : d.access
}
export function engineeringAvailable(d: Draft, host: Snapshot) {
  return (
    host.platform === 'linux-x64' &&
    ((d.access === 'develop' && d.includeFuture) ||
      chosen(d, host.workspaces).some((w) => levelFor(d, w.id) === 'develop'))
  )
}
export function prepare(draft: Draft, snap: Snapshot, connect: boolean, hasInput: boolean) {
  const id = draft.id
  const previous = snap.connections.find((c) => c.id === id)
  if (id && !previous) throw Error('NOT_FOUND')
  const name = draft.name.trim(),
    tunnelId = draft.tunnelId.trim()
  if (!name) throw Error('EMPTY_NAME')
  if (name.length > 120) throw Error('CONFIG_INVALID')
  if (!id && snap.connections.length >= 32) throw Error('LIMIT_EXCEEDED')
  if (!/^tunnel_[a-zA-Z0-9_-]{8,128}$/.test(tunnelId)) throw Error('INVALID_TUNNEL')
  if (snap.connections.some((c) => c.id !== id && c.tunnelId === tunnelId)) throw Error('TUNNEL_DUPLICATE')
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
    ...(id ? { id } : {}),
    name,
    tunnelId,
    source: draft.source,
    scope: draft.scope,
    workspaceIds,
    includeFuture: draft.scope === 'all' && draft.includeFuture,
    access: draft.access,
    overrides: Object.fromEntries(
      Object.entries(draft.overrides).filter(([wid]) => workspaceIds.includes(wid)),
    ),
    autoStart: draft.autoStart,
    engineering: draft.engineering && engineeringAvailable(draft, snap),
    ...(proxy ? { proxy } : {}),
    ...(existing ? { existing } : {}),
    connect,
  }
}
