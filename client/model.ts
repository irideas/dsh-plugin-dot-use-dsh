import { t, isKey, language } from './locale.ts'
import type {
  Summary,
  Connection,
  ConnectionDetail,
  Workspace,
  Audit,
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
function countLabel(n: number) {
  return Number.isSafeInteger(n) && n >= 0 ? n : t('unknown')
}
export function networkText(
  snap: ConnectionDetail,
  path: 'tunnel' | 'callback',
  override?: string,
  includeAddress = false,
) {
  const routes = snap.network
  if (!routes) return t('unknown')
  const custom = path === 'tunnel' && !!override
  const route = custom
    ? Number(override.split(':').at(-1))
    : path === 'tunnel'
      ? routes.tunnelDefault
      : routes.callback
  if (route === 'internal') return t('net.internal')
  const site = path === 'callback' && routes.site
  const source = custom ? t('net.connection') : site ? 'events.proxy' : 'DOT_USE_DSH_TUNNEL_PROXY'
  if (route === 'direct') return site ? t('net.siteDirect') : t('net.direct')
  if (typeof route !== 'number' || !Number.isInteger(route) || route < 1 || route > 65535)
    return t('net.invalid') + ' · ' + source
  return (includeAddress ? 'http://127.0.0.1:' + route : t('net.proxy')) + ' · ' + source
}
export function scopeLabel(c: Summary) {
  const count = countLabel(c.workspaceCount)
  if (c.scopeError) return t('diag8.scopeFailed', { count })
  return t(c.includeFuture ? 'scope.future' : 'scope.count', { count })
}
export function connectionLabel(c: Summary) {
  return (c.disambiguator ? text(c.disambiguator) + ' · ' : '') + text(c.name)
}
export function scopeWarning(c: Summary) {
  if (!c.scopeError) return ''
  return c.scopeError === 'LIMIT_EXCEEDED'
    ? t('diag8.scopeLimit')
    : t('diag8.scopeProblem') + ' ' + errorMessage(c.scopeError)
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
  const clientKey = 'diag8.error.' + code
  if (isKey(clientKey)) return t(clientKey)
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
      return t('unknown')
  }
}
export function credentialLabel(c: Connection, snap: ConnectionDetail) {
  const source =
    c.source === 'dedicated'
      ? t('settings.key')
      : t('settings.reference') + (snap.key.configured ? ' · ' + sourceName(snap.key.source) : '')
  const unavailable = c.keyUnavailable || (c.source === 'dsh' && snap.key.unavailable)
  return (
    source +
    ' · ' +
    t(unavailable ? 'settings.unknownKey' : c.hasKey ? 'settings.configured' : 'settings.missing')
  )
}

export function toolTitle(tool: string) {
  const key = 'diag8.tool.' + tool
  return isKey(key) ? t(key) : undefined
}
export function callOutcome(a: Audit) {
  if (!a.failed) return t('state.success')
  if (a.status < 200 || a.status >= 300) return t('diag8.httpFailure')
  if (a.rpcCode != null) return t('diag8.rpcFailure')
  return t(toolTitle(a.tool) ? 'diag8.toolFailure' : 'diag8.callFailure')
}
export function retryDownload(c: Connection) {
  return !c.attached && c.status.code === 'TUNNEL_CLIENT_DOWNLOAD_FAILED'
}
function knownCode(code?: string) {
  return code &&
    (isKey('error.' + code) ||
      isKey('diag8.error.' + code) ||
      isKey('issue.' + code) ||
      isKey('diag8.hint.' + code))
    ? code
    : ''
}
export function recoveryHint(row: Audit) {
  const hint = 'diag8.hint.' + row.code
  if (isKey(hint)) return t(hint)
  const error = 'error.' + row.code
  if (isKey(error)) return t(error)
  return t(row.rpcCode != null ? 'diag8.rpcHint' : 'calls.check')
}
function instant(at?: string) {
  return at && Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : t('noRecord')
}
function auditSample(row: Audit) {
  return [
    toolTitle(row.tool) || ['events/subscribe', 'events/unsubscribe'].includes(row.tool) ? row.tool : 'MCP',
    Number.isInteger(row.status) && 'HTTP ' + row.status,
    Number.isSafeInteger(row.rpcCode) && 'RPC ' + row.rpcCode,
    callOutcome(row),
    knownCode(row.code),
    instant(row.at),
  ]
    .filter(Boolean)
    .join(' · ')
}
function checkResult(passed: boolean, failed: boolean) {
  return t(passed ? 'diagnostics.passed' : failed ? 'diagnostics.failed' : 'diag8.unconfirmed')
}
export function diagnosticSummary(snap: ConnectionDetail, c: Connection) {
  const d = snap.diagnostics
  const check = c.check
  const verified = d?.clientVerifiedAt
  const lookupFailed = /^TUNNEL_(KEY_INVALID|ACCESS_DENIED|NOT_FOUND|RATE_LIMITED|LOOKUP_FAILED)$/.test(
    check?.code ?? '',
  )
  const audit = snap.auditDisabled
    ? t('settings.off')
    : !d || d.auditUnavailable
      ? t('diag8.unavailable')
      : t('diag8.enabled')
  const version = (v: string) => (/^\d+\.\d+\.\d+(?:-(?:rc|beta|alpha)\.\d+)?$/.test(v) ? v : t('unknown'))
  const sample = (row?: Audit) =>
    !d || snap.auditDisabled || d.auditUnavailable ? t('unknown') : row ? auditSample(row) : t('noRecord')
  const stage = 'diag8.stage.' + c.status.stage
  const readOnly = c.capabilities?.filter((tool) => tool.readOnly).length
  const rows = [
    [t('diag8.collected'), instant(snap.observedAt)],
    [
      t('diag8.platform'),
      /^(?:linux|darwin|win32|aix|freebsd|openbsd|sunos|android)-(?:arm64|arm|ia32|x64|s390x|ppc64|riscv64)$/.test(
        snap.platform,
      )
        ? snap.platform
        : t('unknown'),
    ],
    [t('diag8.version'), version(snap.version)],
    [t('diag8.dshTarget'), c.targetDshVersion ? version(c.targetDshVersion) : t('unknown')],
    [t('diag8.target'), version(snap.clientVersion)],
    [
      t('diag8.state'),
      [
        isKey('state.' + c.status.state) ? stateName(c.status.state) : t('unknown'),
        isKey(stage) ? t(stage) : '',
        knownCode(c.status.code),
      ]
        .filter(Boolean)
        .join(' · '),
    ],
    [t('editor.credentials'), credentialLabel(c, snap)],
    [t('net.tunnel'), networkText(snap, 'tunnel', c.proxy)],
    [t('net.events'), networkText(snap, 'callback')],
    [t('diag8.clientVerified'), verified ? instant(verified) : t('noRecord')],
    [
      t('diag8.manual'),
      check
        ? [checkResult(check.ok, !check.ok), knownCode(check.code), instant(check.at)]
            .filter(Boolean)
            .join(' · ')
        : t('noRecord'),
    ],
    [
      t('diag8.doctor'),
      check ? checkResult(check.doctor, check.code === 'TUNNEL_DOCTOR_FAILED') : t('noRecord'),
    ],
    [t('diag8.lookup'), check ? checkResult(check.readable, lookupFailed) : t('noRecord')],
    [t('editor.scope'), [scopeLabel(c), knownCode(c.scopeError)].filter(Boolean).join(' · ')],
    [
      t('diag8.toolCount'),
      readOnly != null && c.capabilities?.length === c.tools
        ? t('diag8.toolTotals', { count: c.tools, readOnly, write: c.tools - readOnly })
        : countLabel(c.tools),
    ],
    [
      t('diag8.dispatch'),
      c.dispatchPaused == null ? t('unknown') : t(c.dispatchPaused ? 'diag8.paused' : 'diag8.enabled'),
    ],
    [t('settings.shell'), t(c.engineering ? 'settings.on' : 'settings.off')],
    [t('diag8.subscriptions'), d ? countLabel(c.subscriptions) : t('unknown')],
    [t('diag8.audit'), audit],
    [t('diagnostics.last'), sample(d?.lastSuccess)],
    [t('diag8.lastFailure'), sample(d?.lastFailure)],
  ]
  return rows.map(([name, value]) => name + ' · ' + value).join('\n')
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
