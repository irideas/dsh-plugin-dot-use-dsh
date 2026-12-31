import { t, isKey, language } from './locale.ts'
import type {
  Summary,
  Connection,
  ConnectionDetail,
  Workspace,
  Delivery as DeliveryRow,
} from '../src/admin/panel-types.ts'
export type Delivery = Pick<DeliveryRow, 'subscription' | 'status' | 'attempts'> & { event: string }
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
export function scopeLabel(c: Summary) {
  return t(c.includeFuture ? 'scope.future' : 'scope.count', { count: c.workspaceCount })
}
export function errorCode(error: unknown) {
  const e = error as { code?: unknown; message?: unknown }
  const code = typeof error === 'string' ? error : (e?.code ?? e?.message)
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,54}$/.test(code) ? code : 'UNKNOWN'
}
export function errorMessage(error: unknown) {
  const code = errorCode(error)
  const key = 'error.' + code
  if (isKey(key)) return t(key)
  return code !== 'UNKNOWN' ? t('error.failureCode', { code }) : t('error.failure')
}
export function text(value: unknown, limit = 160) {
  if (typeof value !== 'string') return ''
  const clean = value
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(
      /(?:https?|ssh):\/\/\S+|(?:bearer|basic)\s+\S+|(?:sk-|whsec_|ghp_|glpat-|xox[baprs]-)[\w.-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:token|api[_-]?key|password|authorization|secret)["']?\s*[:=]\s*\S+/gi,
      t('hidden'),
    )
  return clean.length > limit ? clean.slice(0, limit) + '…' : clean
}
export function stateName(value: unknown) {
  const key = String(value)
  const label = 'state.' + key
  if (isKey(label)) return t(label)
  return /^\d{3}$/.test(key) ? 'HTTP ' + key : /^[a-z][a-z_]{1,31}$/.test(key) ? key : t('unknown')
}
export function sourceName(source?: string) {
  switch (source) {
    case 'env':
      return t('source.env')
    case 'file':
      return t('source.file')
    case 'project-env':
    case 'cwd-dotenv':
      return t('source.cwd')
    case 'user-env':
    case 'home-dotenv':
      return t('source.home')
    default:
      return t('source.config')
  }
}
export function date(value: unknown) {
  const time = typeof value === 'number' && value < 1e11 ? value * 1000 : value
  if (typeof time !== 'number' && typeof time !== 'string') return t('noRecord')
  const at = new Date(time)
  return Number.isNaN(at.getTime())
    ? t('noRecord')
    : at.toLocaleString(language(), {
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
    autoStart: c?.autoStart ?? true,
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
