import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  begin,
  callOutcome,
  chosen,
  connectionLabel,
  credentialLabel,
  diagnosticSummary,
  errorMessage,
  prepare,
  networkText,
  recoveryHint,
  retryDownload,
  scopeWarning,
  toolTitle,
} from '../../client/model.ts'
import { routes } from '../../src/admin/proxy.ts'
import { en } from '../../client/en.ts'
import type { Audit, Connection, ConnectionDetail } from '../../src/admin/panel-types.ts'
import { toolNames } from '../../src/mcp/catalog.ts'

const at = '2026-03-07T04:05:06.000Z'
const connection: Connection = {
  id: 'private-id',
  name: 'private-name',
  order: 1,
  disambiguator: 'private-tag',
  revision: 'private-revision',
  status: { state: 'ready' },
  workspaceCount: 1,
  includeFuture: false,
  attention: null,
  workRevision: null,
  tunnelId: 'tunnel_private_123',
  source: 'dsh',
  scope: 'selected',
  workspaceIds: ['private-space'],
  engineering: false,
  autoStart: false,
  enabled: true,
  attached: true,
  proxy: 'http://127.0.0.1:6789',
  existing: '/private/client',
  hasKey: true,
  active: 0,
  subscriptions: 2,
  tools: 24,
  dispatchPaused: false,
}
const snap: ConnectionDetail = {
  connection,
  key: { configured: true, source: 'project-env' },
  workspaces: [{ id: 'private-space', path: '/private/path', name: 'private-space' }],
  version: '0.8.1',
  clientVersion: '0.0.23',
  platform: 'linux-x64',
  auditDisabled: false,
  observedAt: at,
  diagnostics: {},
}
const failure: Audit = {
  at,
  id: 42,
  status: 200,
  tool: 'harness_read_result',
  duration: 32,
  failed: true,
  code: 'SCOPE_DENIED',
  channel: 'internal',
  workId: 'private-work',
  sessionId: 'private-session',
}

test('all advertised tools have localized labels and distinguish HTTP, RPC and tool failures', () => {
  assert.equal(toolNames.length, 24)
  for (const name of toolNames) {
    assert.match(toolTitle(name)!, /\p{Script=Han}/u)
    assert.ok(en[('diag8.tool.' + name) as keyof typeof en])
  }
  assert.equal(toolTitle('events/subscribe'), undefined)
  assert.equal(callOutcome(failure), '工具失败')
  assert.equal(callOutcome({ ...failure, rpcCode: -32602 }), 'RPC 失败')
  assert.equal(callOutcome({ ...failure, status: 403 }), 'HTTP 失败')
  assert.equal(callOutcome({ ...failure, failed: false, code: undefined }), '成功')
})

test('the visible diagnostic summary excludes arbitrary text, IDs, paths, proxy and untrusted codes', () => {
  const result = diagnosticSummary(
    {
      ...snap,
      diagnostics: {
        clientVerifiedAt: at,
        lastFailure: failure,
        lastSuccess: { ...failure, tool: 'private-tool', code: 'PRIVATE_CODE', failed: false },
      },
    },
    {
      ...connection,
      check: { at, ok: false, doctor: true, readable: false, code: 'TUNNEL_ACCESS_DENIED' },
    },
  )
  assert.doesNotMatch(result, /private|127\.0|6789|ChatGPT|X-Internal-Auth/i)
  assert.ok(!result.includes(connection.tunnelId))
  const capabilities = diagnosticSummary(snap, {
    ...connection,
    tools: 2,
    capabilities: [
      { name: 'harness_list_workspaces', readOnly: true },
      { name: 'harness_start_task', readOnly: false },
    ],
    targetDshVersion: '0.2.2-rc.5',
  })
  assert.match(capabilities, /适配的 DSH 版本 · 0\.2\.2-rc\.5/)
  assert.match(capabilities, /2 个 · 只读 1 个 · 可更改状态 1 个/)
  for (const term of [
    at,
    'linux-x64',
    '0.8.1',
    '0.0.23',
    '启动目录',
    '检查通过',
    '隧道信息读取 · 检查失败',
    '有效订阅数 · 2',
    'HTTP 200 · 工具失败 · SCOPE_DENIED',
    'TUNNEL_ACCESS_DENIED',
    '24',
  ])
    assert.ok(result.includes(term), term)
  const unknown = diagnosticSummary(
    { ...snap, diagnostics: undefined },
    {
      ...connection,
      check: { at, ok: false, doctor: false, readable: false, code: 'TUNNEL_KEY_UNAVAILABLE' },
    },
  )
  assert.match(unknown, /客户端自检 · 未确认/)
  assert.match(unknown, /隧道信息读取 · 未确认/)
  assert.match(unknown, /有效订阅数 · 未知/)
  assert.match(unknown, /最近成功调用 · 未知/)
  assert.match(credentialLabel(connection, { ...snap, key: { configured: true } }), /未知/)
  assert.doesNotMatch(credentialLabel({ ...connection, source: 'dedicated' }, snap), /启动目录|DSH/)
  assert.match(
    credentialLabel(
      { ...connection, hasKey: false },
      { ...snap, key: { configured: false, unavailable: true } },
    ),
    /状态未知/,
  )
})

test('a refreshed list preserves the draft and a fixed all-current selection, and caps future scopes', () => {
  const draft = { ...begin(connection), scope: 'all' as const, name: 'edited' }
  const copy = structuredClone(draft)
  const workspaces = [
    ...snap.workspaces,
    ...Array.from({ length: 32 }, (_, i) => ({ id: 'new-' + i, path: '/' + i, name: String(i) })),
  ]
  const fresh = { ...snap, workspaces }
  assert.deepEqual(chosen(draft, workspaces), snap.workspaces)
  const toSave = prepare(draft, fresh, false, true)
  assert.deepEqual(toSave.workspaceIds, draft.workspaceIds)
  assert.ok(!Object.hasOwn(toSave, 'key'))
  assert.deepEqual(draft, copy)
  assert.throws(() => prepare({ ...draft, includeFuture: true }, fresh, false, true), /LIMIT_EXCEEDED/)
  assert.equal(
    prepare({ ...draft, includeFuture: true }, { ...snap, workspaces: workspaces.slice(0, 32) }, false, true)
      .workspaceIds.length,
    32,
  )
  assert.match(scopeWarning({ ...connection, scopeError: 'LIMIT_EXCEEDED' }), /32/)
})

test('duplicate labels use distinct connection references and failed downloads can be retried after detach', () => {
  assert.notEqual(connectionLabel(connection), connectionLabel({ ...connection, disambiguator: 'other-id' }))
  const failed = {
    ...connection,
    attached: false,
    status: { state: 'error', code: 'TUNNEL_CLIENT_DOWNLOAD_FAILED' },
  }
  assert.equal(retryDownload(failed), true)
  assert.equal(retryDownload({ ...failed, attached: true }), false)
  assert.match(errorMessage(failed.status.code), /GitHub.*重试/)
})

test('callback failures retain only known reasons with actionable recovery hints', () => {
  for (const code of [
    'dns_failed',
    'proxy_failed',
    'timeout',
    'challenge_failed',
    'invalid_target',
    'invalid_address',
    'busy',
    'capacity',
  ]) {
    const row = { ...failure, tool: 'events/subscribe', rpcCode: -32015, code }
    const summary = diagnosticSummary({ ...snap, diagnostics: { lastFailure: row } }, connection)
    assert.match(summary, /events\/subscribe · HTTP 200 · RPC -32015 · RPC 失败/)
    assert.ok(summary.includes(code))
    assert.match(recoveryHint(row), /通知/)
  }
  const row = { ...failure, tool: 'events/subscribe', rpcCode: -32015, code: 'injected-callback-url' }
  assert.doesNotMatch(
    diagnosticSummary({ ...snap, diagnostics: { lastFailure: row } }, connection),
    /injected/,
  )
})

test('connection overrides are independent from site and native callback routing', () => {
  const base = 'http://127.0.0.1:8181'
  const custom = 'http://127.0.0.1:8282'
  const none = routes(undefined)
  assert.equal(none.tunnel(), undefined)
  assert.equal(none.events?.proxy, undefined)
  assert.deepEqual(none.view, { tunnelDefault: 'direct', callback: 'direct', site: false })
  const native = routes(undefined, base)
  assert.equal(native.tunnel(), base)
  assert.equal(native.tunnel(custom), custom)
  assert.equal(native.events?.proxy, base)
  const site = routes({ events: { mode: 'probe', proxy: 'http://127.0.0.1:8383' } }, base)
  const sample = { ...snap, network: site.view }
  assert.equal(site.tunnel(), base)
  assert.equal(site.tunnel(custom), custom)
  assert.equal(site.events?.proxy, 'http://127.0.0.1:8383')
  assert.equal(networkText(sample, 'tunnel', undefined, true), base + ' · DOT_USE_DSH_TUNNEL_PROXY')
  assert.equal(networkText(sample, 'tunnel', custom, true), custom + ' · 本连接设置')
  assert.equal(networkText(sample, 'callback', custom, true), 'http://127.0.0.1:8383 · events.proxy')
  const redacted = diagnosticSummary(sample, connection)
  assert.match(redacted, /events\.proxy/)
  assert.doesNotMatch(redacted, /127\.0\.0\.1|6789|8181|8383/)
  assert.equal(routes({ events: { mode: 'probe' } }, base).view.callback, 'direct')
  assert.equal(routes({}, base).view.callback, 'internal')
  assert.equal(routes({ events: { mode: 'internal' } }, base).view.callback, 'internal')
  const invalid = routes(undefined, 'http://user:private@example.test')
  assert.equal(invalid.view.tunnelDefault, 'invalid')
  assert.doesNotMatch(JSON.stringify(invalid.view), /private|example/)
})
