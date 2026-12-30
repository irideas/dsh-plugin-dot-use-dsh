import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installBridge } from '../../src/admin/bridge.ts'
import { Fault, type Data } from '../../src/types.ts'
import { runFixture } from '../host/fixture.ts'

export async function fixtureScenario({ ctx }: Data) {
  const secret = 'fixture-should-not-echo'
  const called: string[] = []
  const plugin = ctx.plugin({
    name: 'dot-work-admin-test',
    inject: ['typert'],
    apply(child: Data) {
      installBridge(child, async (action, payload = {}) => {
        called.push(action)
        if (action === 'fail') throw new Fault('CONFIG_INVALID', payload.key)
        if (action === 'unexpected') throw Object.assign(new Error(payload.key), { code: 'SYSTEM_ERROR' })
        if (action === 'echo')
          return {
            key: { configured: true },
            nested: {
              key: payload.key,
              token: payload.key,
              title: 'prefix ' + payload.key,
              other: 'sk-synthetic-test-only',
            },
          }
        return { action, name: payload.name }
      })
    },
  })
  await plugin
  try {
    const invoke = (
      kind: string,
      action: string,
      payload: Data = { key: secret },
      signal = new AbortController().signal,
    ) =>
      ctx.get('typertGateway').invoke({
        namespace: 'dotUseDshAdmin',
        method: 'call',
        args: { request: { action, payload } },
        peer: { principal: { kind }, signal },
      })
    assert.deepEqual(await ctx.get('dotUseDshAdmin').call({ action: 'save', payload: {} }), {
      ok: false,
      code: 'SCOPE_DENIED',
    })
    await assert.rejects(invoke('external', 'save', { principal: { kind: 'owner' } }), /denied/)
    await assert.rejects(invoke('owner', 'save', {}, AbortSignal.abort()))
    await assert.rejects(invoke('owner', '@'), (error) => !String(error).includes(secret))
    assert.deepEqual(await invoke('owner', 'save', { text: '字'.repeat(45000) }), {
      ok: false,
      code: 'CONFIG_INVALID',
    })
    assert.deepEqual(await invoke('owner', 'save', { name: '测试连接' }), {
      ok: true,
      data: { action: 'save', name: '测试连接' },
    })
    assert.deepEqual(await invoke('owner', 'fail'), { ok: false, code: 'CONFIG_INVALID' })
    assert.deepEqual(await invoke('owner', 'unexpected'), { ok: false, code: 'UNAVAILABLE' })
    assert.deepEqual(await invoke('owner', 'echo'), {
      ok: true,
      data: { key: { configured: true }, nested: { title: 'prefix [redacted]', other: '[redacted]' } },
    })
    assert.deepEqual(called, ['save', 'fail', 'unexpected', 'echo'])
  } finally {
    await plugin.dispose()
  }
  assert.equal(ctx.get('dotUseDshAdmin'), undefined)
  assert.equal(ctx.get('typert').local.get('dotUseDshAdmin/call'), undefined)
}

if (!new URL(import.meta.url).searchParams.has('host')) {
  test(
    'DSH Web admin RPC enforces the host owner, scrubs secrets and unloads cleanly',
    { timeout: 95000 },
    async () => {
      await runFixture(new URL('?host=1', import.meta.url), { plugin: false })
    },
  )
}
