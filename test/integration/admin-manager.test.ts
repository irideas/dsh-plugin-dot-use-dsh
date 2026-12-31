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
  assert.equal(process.env.DOT_USE_DSH_TUNNEL_ID, undefined)
  delete process.env.DOT_USE_DSH_CONFIG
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
        namespace: 'dotUseDshAdmin',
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

    const snapshot = await ok('connection.detail')
    const summaries = async () => (await ok('connections.summary')).connections as Data[]
    const fields = (c: Data) => ({ id: c.id, revision: c.revision })
    const detail = async (c: Data) => await ok('connection.detail', fields(c))
    assert.equal(snapshot.connections, undefined)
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
      autoStart: false,
      engineering: false,
      connect: false,
    }
    const secondConnection = {
      ...firstConnection,
      name: '开发连接',
      tunnelId: 'tunnel_admin_second',
      workspaceIds: [second],
    }
    const idsFile = join(dirname(root), 'fixture-ids.json')
    if (stage === 'bare') {
      assert.deepEqual(await summaries(), [])
      const first = { ...firstConnection, key: secrets[0] }
      for (const invalid of [
        { access: 'unknown' },
        { overrides: {} },
        { workspaceIds: [] },
        { workspaceIds: [second, second] },
        { includeFuture: true },
      ]) {
        assert.deepEqual(await call('connection.save', { ...first, ...invalid }), {
          ok: false,
          code: 'CONFIG_INVALID',
        })
      }
      assert.deepEqual(await call('connection.save', { ...first, workspaceIds: ['unknown-workspace'] }), {
        ok: false,
        code: 'BINDING_CHANGED',
      })
      assert.deepEqual(await summaries(), [])
      const saved = await ok('connection.save', first)
      assert.equal((await summaries()).length, 1)
      assert.deepEqual(await call('connection.save', { ...first, name: '重复', key: secrets[1] }), {
        ok: false,
        code: 'TUNNEL_DUPLICATE',
      })
      await ok('connection.save', { ...secondConnection, key: secrets[1] })
      const both = await summaries()
      assert.equal(both.length, 2)
      assert.equal(both[0].id, saved.id)
      assert.equal(saved.snapshot.connections[0].revision, both[0].revision)
      assert.equal(saved.snapshot.connections[0].workspaceCount, 1)
      const switchScope = async (from: Data, workspaceIds: string[]) => {
        const response = await ok('connection.save', { ...firstConnection, ...fields(from), workspaceIds })
        const current = response.snapshot.connections[0]
        assert.equal(current.workspaceCount, workspaceIds.length)
        assert.notEqual(current.revision, from.revision)
        assert.equal((await call('works.page', fields(from))).code, 'REVISION_CHANGED')
        assert.deepEqual((await detail(current)).connection.workspaceIds, workspaceIds)
        assert.deepEqual((await ok('works.page', fields(current))).items, [])
        assert.equal(response.snapshot.connections[1].revision, both[1].revision)
        return current
      }
      const moved = await switchScope(both[0], [second])
      const restored = await switchScope(moved, [workspaceId, second])
      await switchScope(restored, [workspaceId])
      await writeFile(idsFile, JSON.stringify(both.map((c: Data) => c.id)))
    }
    const ids = JSON.parse(await readFile(idsFile, 'utf8'))
    const list = await summaries()
    assert.equal(list.length, 2)
    for (const row of list) {
      for (const key of [
        'pins',
        'tunnelId',
        'workspaceIds',
        'hasKey',
        'activity',
        'recent',
        'key',
        'workspaces',
      ])
        assert(!Object.hasOwn(row, key))
      assert.equal(row.attention, 0)
      for (const action of ['works.page', 'events.page', 'audit.page']) {
        assert.deepEqual((await ok(action, fields(row))).items, [])
        assert.equal((await call(action, { id: row.id, revision: 'wrong' })).code, 'REVISION_CHANGED')
      }
    }
    const current = await detail(list[0])
    assert.equal(current.version, '0.8.2')
    assert.equal(current.clientVersion, '0.0.23')
    assert.equal(current.auditDisabled, false)
    const [a, b] = [current.connection, (await detail(list[1])).connection]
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
    assert.deepEqual(b.workspaceIds, [second])
    assert.equal(a.tools, 24)
    assert.equal(b.tools, a.tools)
    if (stage === 'resume') {
      assert.deepEqual(
        await call('connection.save', {
          ...firstConnection,
          ...fields(a),
          tunnelId: 'tunnel_unplanned_change',
        }),
        { ok: false, code: 'TUNNEL_IMMUTABLE' },
      )
      await ok('connection.save', {
        ...firstConnection,
        ...fields(a),
        connect: true,
        autoStart: true,
        name: 'renamed',
      })
      const changed = (await detail((await summaries())[0])).connection
      assert.equal(changed.enabled, false)
      assert.equal(changed.autoStart, true)
      assert.equal(changed.name, 'renamed')
      await ok('connection.save', { ...firstConnection, ...fields(changed), connect: true, key: secrets[0] })
      const rotated = (await detail((await summaries())[0])).connection
      assert.equal(rotated.enabled, false)
      await ok('connection.delete', fields(rotated))
      assert.deepEqual(
        (await summaries()).map((c) => c.id),
        [b.id],
      )
      assert.deepEqual(await call('connection.delete', fields(a)), { ok: false, code: 'NOT_FOUND' })
      await ok('connection.save', { ...secondConnection, ...fields(b), name: '重命名并保留凭据' })
      assert.equal((await call('connection.delete', fields(b))).code, 'REVISION_CHANGED')
      assert.equal(
        (await call('connection.save', { ...secondConnection, ...fields(b) })).code,
        'REVISION_CHANGED',
      )
      const updated = await summaries()
      assert.equal(updated.length, 1)
      const remaining = (await detail(updated[0])).connection
      assert.equal(remaining.id, b.id)
      assert.equal(remaining.hasKey, true)
      assert.equal(remaining.tools, a.tools)
      await ok('connection.delete', fields(remaining))
      assert.deepEqual(await summaries(), [])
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
