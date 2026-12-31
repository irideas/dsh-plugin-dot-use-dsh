import assert from 'node:assert/strict'
import test from 'node:test'
import { openSettings } from '../../src/admin/persistence.ts'
import { Fault, type Data } from '../../src/types.ts'

function fixture() {
  const state: Data = { shared: 'synthetic-shared', source: 'file', closed: 0 }
  const records = new Map<string, Data>()
  const references: string[] = []
  const credentials: Data = {
    async describe(ref: string) {
      references.push(ref)
      return { configured: !!state.shared, source: state.source, masked: state.shared, value: state.shared }
    },
    async resolve(ref: string) {
      references.push(ref)
      return state.shared ? { value: state.shared } : undefined
    },
    async readRecord(address: string) {
      return records.get(address)
    },
    async modifyRecord(address: string, edit: (old?: Data) => Promise<Data>) {
      const record = await edit(records.get(address))
      records.set(address, record)
      return record
    },
    async deleteRecord(address: string) {
      records.delete(address)
    },
  }
  const domain: Data = {
    global: {
      get: () => state.saved,
      set: async (value: unknown) => {
        state.saved = value
      },
    },
    async close() {
      state.closed++
    },
  }
  const storageDomain: Data = {
    async open(spec: Data) {
      state.spec = spec
      if (state.saved !== undefined) state.saved = spec.global.schema.parse(state.saved)
      return domain
    },
  }
  const services: Data = { credentials, storageDomain }
  return { ctx: { get: (name: string) => services[name] }, state, records, references, credentials, domain }
}

function sanitized(code: string) {
  return (error: unknown) =>
    error instanceof Fault &&
    error.code === code &&
    error.message === code &&
    !error.cause &&
    Object.keys(error.details).length === 0 &&
    !JSON.stringify(error).includes('synthetic')
}

test('the settings domain opens empty, validates both directions and closes once', async () => {
  const { ctx, state } = fixture()
  const store = await openSettings(ctx)
  assert.equal(state.spec.name, 'dot_use_dsh')
  assert.equal(state.spec.version, 1)
  assert.equal(state.spec.global.initial, undefined)
  assert.equal(state.spec.global.schema.safeParse(null).success, false)
  assert.equal(store.get(), undefined)
  const input: Data = { connections: [] }
  await store.put(input)
  input.connections.push({ key: 'synthetic-copy' })
  const fetched = store.get() as Data
  fetched.connections.push({ key: 'synthetic-read' })
  await assert.rejects(store.put({ connections: [], key: 'synthetic-unknown' }), sanitized('CONFIG_INVALID'))
  await assert.rejects(store.put({ connections: [{ key: 'synthetic' }] }), sanitized('CONFIG_INVALID'))
  assert.deepEqual(state.saved, { connections: [] })
  await Promise.all([store.close(), store.close()])
  assert.equal(state.closed, 1)
  assert.throws(() => store.get(), sanitized('STORAGE_UNAVAILABLE'))
  await assert.rejects(store.put({ connections: [] }), sanitized('STORAGE_UNAVAILABLE'))
  await assert.rejects(store.resolve(), sanitized('CREDENTIAL_UNAVAILABLE'))
  const reopened = await openSettings(ctx)
  assert.deepEqual(reopened.get(), { connections: [] })
  state.saved = { ...state.saved, key: 'synthetic-corruption' }
  assert.throws(() => reopened.get(), sanitized('CONFIG_INVALID'))
  await reopened.close()
  await assert.rejects(openSettings(ctx), sanitized('STORAGE_UNAVAILABLE'))
})

test('only connection settings can pass through the DSH storage domain', async () => {
  const { ctx, state } = fixture()
  const store = await openSettings(ctx)
  const connection = {
    name: 'Local test',
    source: 'dedicated',
    id: 'c1',
    tunnelId: 'tunnel_localtest',
    scope: 'selected',
    workspaceIds: ['ws'],
    includeFuture: false,
    autoStart: false,
    engineering: false,
    pins: { ws: 'f'.repeat(64) },
  }
  await store.put({ connections: [connection] })
  const unsafe = { connections: [{ ...connection, key: 'synthetic' }] }
  await assert.rejects(store.put(unsafe), sanitized('CONFIG_INVALID'))
  assert.deepEqual(store.get(), { connections: [connection] })
  state.saved = { connections: [{ ...connection, enabled: false, autoStart: true }] }
  assert.deepEqual(store.get(), { connections: [connection] })
  state.saved = unsafe
  assert.throws(() => store.get(), sanitized('CONFIG_INVALID'))
  await store.close()
})

test('shared credentials are explicitly resolved each time and previews stay private', async () => {
  const { ctx, state, references, records } = fixture()
  const store = await openSettings(ctx)
  for (const source of ['file', 'env', 'project-env', 'user-env']) {
    state.source = source
    assert.deepEqual(await store.describe(), { configured: true, source })
  }
  state.source = 'synthetic-private-location'
  assert.deepEqual(await store.describe(), { configured: true })
  assert.equal(await store.resolve(), state.shared)
  state.shared = 'synthetic-rotation'
  assert.equal(await store.resolve(), state.shared)
  state.shared = 'sk-admin-synthetic'
  await assert.rejects(store.resolve(), sanitized('CREDENTIAL_UNAVAILABLE'))
  state.shared = undefined
  state.source = 'env'
  assert.deepEqual(await store.describe(), { configured: false })
  await assert.rejects(store.resolve(), sanitized('CREDENTIAL_UNAVAILABLE'))
  assert.deepEqual([...new Set(references)], ['OPENAI_API_KEY'])
  assert.equal(records.size, 0)
  await store.close()
})

test('private records rotate and erase independently, never falling back to the shared key', async () => {
  const { ctx, state, records, references } = fixture()
  const store = await openSettings(ctx)
  assert.equal(await store.has('Work_1'), false)
  await assert.rejects(store.resolve('Work_1'), sanitized('CREDENTIAL_UNAVAILABLE'))
  assert.equal(await store.write('Work_1', 'synthetic-a'), undefined)
  await store.write('work_1', 'synthetic-b')
  await store.write('events-internal', 'synthetic-events')
  await store.write('OPENAI_API_KEY', 'synthetic-name')
  assert.equal(records.size, 4)
  for (const address of records.keys()) assert.match(address, /^dot-use-dsh\/tunnel-[a-f0-9]{64}$/)
  assert.equal(await store.has('Work_1'), true)
  assert.equal(await store.resolve('Work_1'), 'synthetic-a')
  await store.write('Work_1', 'synthetic-rotated')
  await store.close()
  const reopened = await openSettings(ctx)
  assert.equal(await reopened.resolve('Work_1'), 'synthetic-rotated')
  assert.equal(await reopened.erase('Work_1'), undefined)
  await reopened.erase('Work_1')
  assert.equal(await reopened.has('Work_1'), false)
  assert.equal(await reopened.resolve('work_1'), 'synthetic-b')
  assert.equal(await reopened.resolve('events-internal'), 'synthetic-events')
  assert.equal(await reopened.resolve('OPENAI_API_KEY'), 'synthetic-name')
  assert.deepEqual(references, [])
  assert.equal(state.saved, undefined)
  assert.equal(await reopened.resolve(), 'synthetic-shared')
  await reopened.close()
})

test('invalid record addresses, empty keys and malformed records fail closed', async () => {
  const { ctx, records, references } = fixture()
  const store = await openSettings(ctx)
  for (const id of ['', ' ', '..', 'another/scope', 'bad\nid']) {
    await assert.rejects(store.resolve(id), sanitized('CREDENTIAL_UNAVAILABLE'))
    await assert.rejects(store.write(id, 'synthetic'), sanitized('CREDENTIAL_UNAVAILABLE'))
    await assert.rejects(store.erase(id), sanitized('CREDENTIAL_UNAVAILABLE'))
  }
  for (const invalid of ['', ' ', 'synthetic\nkey', 'synthetic\0key', 'sk-admin-synthetic', 'x'.repeat(4097)])
    await assert.rejects(store.write('valid', invalid), sanitized('CREDENTIAL_UNAVAILABLE'))
  assert.equal(records.size, 0)
  await store.write('valid', 'synthetic')
  const [address] = records.keys()
  for (const malformed of [
    { kind: 'grant', key: 'synthetic' },
    { kind: 'api-key', env: {} },
  ]) {
    records.set(address, malformed)
    await assert.rejects(store.has('valid'), sanitized('CREDENTIAL_UNAVAILABLE'))
    await assert.rejects(store.resolve('valid'), sanitized('CREDENTIAL_UNAVAILABLE'))
  }
  assert.deepEqual(references, [])
  await store.close()
})

test('provider errors cannot cross the storage or credential boundary', async () => {
  const { ctx, credentials, domain } = fixture()
  const fail = () => {
    throw new Fault('synthetic-error', 'synthetic-message', { key: 'synthetic' })
  }
  for (const key of Object.keys(credentials)) credentials[key] = fail
  const store = await openSettings(ctx)
  for (const action of [
    () => store.describe(),
    () => store.resolve(),
    () => store.resolve('one'),
    () => store.has('one'),
    () => store.write('one', 'synthetic'),
    () => store.erase('one'),
  ])
    await assert.rejects(action, sanitized('CREDENTIAL_UNAVAILABLE'))
  domain.global.get = domain.global.set = domain.close = fail
  assert.throws(() => store.get(), sanitized('STORAGE_UNAVAILABLE'))
  await assert.rejects(store.put({ connections: [] }), sanitized('STORAGE_UNAVAILABLE'))
  await assert.rejects(store.close(), sanitized('STORAGE_UNAVAILABLE'))
  await assert.rejects(openSettings({ get: fail }), sanitized('STORAGE_UNAVAILABLE'))
})

test('presentation and auto-start preferences do not change a live runtime', async () => {
  const { sameRuntime } = await import('../../src/admin/manager.ts')
  const c = {
    id: 'a',
    name: 'a',
    tunnelId: 'tunnel_12345678',
    source: 'dsh' as const,
    scope: 'selected' as const,
    workspaceIds: ['a', 'b'],
    pins: { a: 'a', b: 'b' },
    includeFuture: false,
    autoStart: false,
    engineering: false,
  }
  assert.ok(sameRuntime(c, { ...c, workspaceIds: ['b', 'a'], name: 'renamed', autoStart: true }))
  for (const change of [
    { pins: { a: 'updated', b: 'b' } },
    { workspaceIds: ['b'] },
    { source: 'dedicated' as const },
    { engineering: true },
    { existing: '/opt/new' },
    { proxy: 'http://127.0.0.1:8080' },
  ])
    assert.ok(!sameRuntime(c, { ...c, ...change }))
})
