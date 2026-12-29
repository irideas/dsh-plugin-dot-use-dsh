import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Data } from '../../src/types.ts'
import { runFixture } from '../host/fixture.ts'

const secrets = ['offline-owner-fixture-a', 'offline-owner-fixture-b']

export async function fixtureScenario({ ctx, workspaceId, root, stage, requests }: Data) {
  assert(['bare', 'resume'].includes(stage))
  assert.equal(dirname(root), process.env.HOME)
  assert.equal(process.env.DOT_WORK_TUNNEL_ID, undefined)
  delete process.env.DOT_WORK_CONFIG
  const other = join(dirname(root), 'second')
  if (stage === 'bare') {
    await mkdir(other)
    await ctx.get('workspaceRegistry').create(other, 'Second')
  }
  const service = ctx.plugin(await import('../../src/index.ts'))
  await service
  try {
    async function call(action: string, payload: Data = {}) {
      const response = await ctx.get('typertGateway').invoke({
        namespace: 'dotWorkAdmin',
        method: 'call',
        args: { request: { action, payload } },
        peer: { principal: { kind: 'owner' }, signal: new AbortController().signal },
      })
      for (const secret of secrets) assert(!JSON.stringify(response).includes(secret))
      return response
    }
    async function ok(action: string, payload: Data = {}) {
      const result = await call(action, payload)
      assert.equal(result.ok, true, action + ': ' + result.code)
      return result.data
    }

    const snapshot = await ok('get')
    assert(snapshot.workspaces.some((w: Data) => w.id === workspaceId && w.path === root))
    const second = snapshot.workspaces.find((w: Data) => w.path === other)?.id
    assert(second && second !== workspaceId)
    const firstConnection = {
      name: '只读连接',
      tunnelId: 'tunnel_admin_first',
      source: 'dedicated',
      scope: 'selected',
      workspaceIds: [workspaceId],
      includeFuture: false,
      access: 'read',
      overrides: {},
      autoStart: false,
      engineering: false,
      connect: false,
    }
    const secondConnection = {
      ...firstConnection,
      name: '开发连接',
      tunnelId: 'tunnel_admin_second',
      workspaceIds: [second],
      overrides: { [second]: 'develop' },
    }
    const idsFile = join(dirname(root), 'fixture-ids.json')
    if (stage === 'bare') {
      assert.deepEqual(snapshot.connections, [])
      const first = { ...firstConnection, key: secrets[0] }
      for (const invalid of [
        { workspaceIds: [] },
        { overrides: { [second]: 'develop' } },
        { includeFuture: true },
      ]) {
        assert.deepEqual(await call('save', { ...first, ...invalid }), { ok: false, code: 'CONFIG_INVALID' })
      }
      assert.deepEqual(await call('save', { ...first, workspaceIds: ['unknown-workspace'] }), {
        ok: false,
        code: 'BINDING_CHANGED',
      })
      assert.deepEqual((await ok('get')).connections, [])
      const saved = await ok('save', first)
      assert.equal(saved.connections.length, 1)
      assert.deepEqual(await call('save', { ...first, name: '重复', key: secrets[1] }), {
        ok: false,
        code: 'TUNNEL_DUPLICATE',
      })
      const both = await ok('save', { ...secondConnection, key: secrets[1] })
      assert.equal(both.connections.length, 2)
      assert.equal(both.connections[0].id, saved.connections[0].id)
      await writeFile(idsFile, JSON.stringify(both.connections.map((c: Data) => c.id)))
    }
    const ids = JSON.parse(await readFile(idsFile, 'utf8'))
    const current = await ok('get')
    assert.equal(current.version, '0.3.0')
    assert.equal(current.clientVersion, '0.0.23')
    assert.equal(current.auditDisabled, false)
    assert.equal(current.connections.length, 2)
    const [a, b] = current.connections
    assert.notEqual(a.id, b.id)
    assert.deepEqual([a.id, b.id], ids)
    for (const c of [a, b]) {
      assert.equal(c.enabled, false)
      assert.equal(c.attached, false)
      assert.equal(c.hasKey, true)
      assert.equal(c.status.state, 'stopped')
      assert.equal(c.scope, 'selected')
      assert(!Object.hasOwn(c, 'key'))
      assert(!Object.hasOwn(c, 'pins'))
    }
    assert.deepEqual(a.workspaceIds, [workspaceId])
    assert.equal(a.access, 'read')
    assert.deepEqual(b.workspaceIds, [second])
    assert.deepEqual(b.overrides, { [second]: 'develop' })
    assert(a.tools > 0 && b.tools > a.tools)
    if (stage === 'resume') {
      assert.deepEqual(
        await call('save', { ...firstConnection, id: a.id, tunnelId: 'tunnel_unplanned_change' }),
        { ok: false, code: 'TUNNEL_IMMUTABLE' },
      )
      const removed = await ok('delete', { id: a.id })
      assert.deepEqual(removed.connections, [b])
      assert.deepEqual(await call('delete', { id: a.id }), { ok: false, code: 'NOT_FOUND' })
      const updated = await ok('save', {
        ...secondConnection,
        id: b.id,
        name: '保留凭据，改为只读',
        overrides: {},
      })
      assert.equal(updated.connections.length, 1)
      const [remaining] = updated.connections
      assert.equal(remaining.id, b.id)
      assert.equal(remaining.hasKey, true)
      assert.equal(remaining.tools, a.tools)
      assert.deepEqual((await ok('delete', { id: b.id })).connections, [])
    }
    assert.deepEqual(requests, [])
  } finally {
    await service.dispose()
  }
}

if (!new URL(import.meta.url).searchParams.has('host')) {
  test(
    'DSH Web admin persists two isolated connections across restarts and deletes independently',
    { timeout: 185000 },
    async () => {
      await runFixture(new URL('?host=1', import.meta.url), { plugin: false, relaunch: true })
    },
  )
}
