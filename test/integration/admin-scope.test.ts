import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Data } from '../../src/types.ts'
import { runFixture } from '../host/fixture.ts'

export async function fixtureScenario({ ctx, stage, root, requests }: Data) {
  assert.equal(stage, 'bare')
  assert.equal(dirname(root), process.env.HOME)
  delete process.env.DOT_USE_DSH_CONFIG
  const create = async (i: number) => {
    const path = join(dirname(root), 'space-' + i)
    await mkdir(path)
    await ctx.get('workspaceRegistry').create(path, 'Space ' + i)
    return path
  }
  const first = await create(1)
  for (let n = 2; n < 32; n++) await create(n)
  const service = ctx.plugin(await import('../../src/index.ts'))
  await service
  try {
    async function call(action: string, payload: Data = {}) {
      return ctx.get('typertGateway').invoke({
        namespace: 'dotUseDshAdmin',
        method: 'call',
        args: { request: { action, payload } },
        peer: { principal: { kind: 'owner' }, signal: new AbortController().signal },
      })
    }
    async function ok(action: string, payload: Data = {}) {
      const result = await call(action, payload)
      assert.equal(result.ok, true, action + ' ' + result.code)
      return result.data
    }
    const spaces = async () => (await ok('connection.detail')).workspaces.map((w: Data) => w.id)
    const summaries = async () => (await ok('connections.summary')).connections
    const settings = {
      source: 'dedicated',
      name: '同名连接',
      scope: 'all',
      autoStart: false,
      includeFuture: true,
      engineering: false,
      connect: false,
      tunnelId: 'tunnel_scope_first',
      workspaceIds: await spaces(),
      key: 'offline-scope-fixture',
    }
    assert.equal(settings.workspaceIds.length, 32)
    assert.equal(
      (await call('connection.save', { ...settings, workspaceIds: [...settings.workspaceIds, 'extra'] }))
        .code,
      'LIMIT_EXCEEDED',
    )
    await ok('connection.save', settings)
    await rename(first, first + '-offline')
    const remaining = await spaces()
    assert.equal(remaining.length, 31)
    await ok('connection.save', { ...settings, tunnelId: 'tunnel_scope_second', workspaceIds: remaining })
    const [a, b] = await summaries()
    assert.ok(a.disambiguator && b.disambiguator)
    assert.notEqual(a.disambiguator, b.disambiguator)
    await create(32)
    const deadline = Date.now() + 12000
    let [full, other] = await summaries()
    while (Date.now() < deadline && (!full.scopeError || other.workspaceCount !== 32)) {
      await delay(125)
      ;[full, other] = await summaries()
    }
    assert.equal(full.scopeError, 'LIMIT_EXCEEDED')
    assert.equal(full.revision, a.revision)
    assert.equal(full.workspaceCount, 32)
    assert.equal(other.scopeError, undefined)
    assert.equal(other.workspaceCount, 32)
    assert.notEqual(other.revision, b.revision)
    const detail = await ok('connection.detail', { id: other.id, revision: other.revision })
    assert.equal(detail.connection.tools, 24)
    assert.equal(detail.connection.capabilities.length, 24)
    assert.equal(
      detail.connection.capabilities.find((v: Data) => v.name === 'harness_start_task').readOnly,
      false,
    )
    assert.equal(
      detail.connection.capabilities.find((v: Data) => v.name === 'harness_list_workspaces').readOnly,
      true,
    )
    assert.equal(detail.connection.enabled, false)
    assert.equal(detail.connection.status.state, 'stopped')
    assert.equal(detail.connection.check, undefined)
    assert.deepEqual(requests, [])
  } finally {
    await service.dispose()
  }
}
if (!new URL(import.meta.url).searchParams.has('host')) {
  test(
    'a full future scope keeps its bindings and does not block another connection from expanding',
    { timeout: 95000 },
    async () => {
      await runFixture(new URL('?host=1', import.meta.url), { plugin: false })
    },
  )
}
