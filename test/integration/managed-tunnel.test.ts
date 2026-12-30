import { after, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  readFileSync,
  lstatSync,
  existsSync,
  symlinkSync,
  writeFileSync,
  linkSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  mkdirSync,
  chmodSync,
  readdirSync,
  renameSync,
  copyFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import type { SubprocessSpawnSpec, SubprocessHandle } from '@deepseek-ai/dsh-subprocess'
import { ManagedTunnel, prepareRunDirectory, type ManagedTunnelOptions } from '../../src/tunnel/managed.ts'
import { verified } from '../../src/tunnel/installer.ts'
import { startMcp } from '../../src/mcp/index.ts'

const binary = process.env.DOT_USE_DSH_TEST_TUNNEL_CLIENT
const root = mkdtempSync(join(realpathSync(tmpdir()), 'dwt-fixture-'))
const runDirectory = prepareRunDirectory(root)
after(() => rmSync(root, { recursive: true, force: true }))
function opts(overrides: Partial<ManagedTunnelOptions> = {}): ManagedTunnelOptions {
  return {
    runDirectory,
    getExecutable: async () => (binary ? verified(binary, false) : '/fixture-only/client'),
    port: 12345,
    token: randomBytes(32).toString('hex'),
    tunnelId: 'tunnel_' + randomBytes(16).toString('hex'),
    getKey: async () => randomBytes(32).toString('hex'),
    ...overrides,
  }
}

async function until(tunnel: ManagedTunnel, state: string, minAttempt = 1) {
  for (let i = 0; i < 240; i++) {
    const status = tunnel.status()
    if (status.state === state && status.attempt >= minAttempt) return
    await delay(50)
  }
  assert.fail(JSON.stringify(tunnel.status()))
}

test('private run directory rejects linked, writable, or replaced paths before spawning', async () => {
  const parent = mkdtempSync(join(root, 'unsafe-'))
  const path = join(parent, 'run')
  symlinkSync(root, path)
  assert.throws(() => prepareRunDirectory(parent), /TUNNEL_CLIENT_UNSAFE_PATH/)
  rmSync(path)
  mkdirSync(path, { mode: 0o700 })
  chmodSync(path, 0o770)
  assert.throws(() => prepareRunDirectory(parent), /TUNNEL_CLIENT_UNSAFE_PATH/)
  chmodSync(path, 0o700)
  const pinned = prepareRunDirectory(parent)
  renameSync(path, path + '-old')
  mkdirSync(path, { mode: 0o700 })
  const tunnel = new ManagedTunnel({}, opts({ runDirectory: pinned }))
  assert.equal((await tunnel.check()).code, 'TUNNEL_CLIENT_UNSAFE_PATH')
  assert.deepEqual(readdirSync(path), [])
  assert.deepEqual(readdirSync(path + '-old'), [])
})

test('a host restart reclaims only abandoned credential files without touching another live profile', () => {
  const parent = mkdtempSync(join(root, 'restart-'))
  const { path } = prepareRunDirectory(parent)
  const prior = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { env: {} })
  assert.equal(prior.status, 0)
  const live = mkdtempSync(join(path, 'dwt-' + process.pid + '-'))
  const abandoned = mkdtempSync(join(path, 'dwt-' + prior.pid + '-'))
  const other = mkdtempSync(join(path, 'other-'))
  for (const dir of [live, abandoned, other]) {
    for (const file of ['mcp', 'runtime', 'health', 'tunnel.yaml'])
      writeFileSync(join(dir, file), 'synthetic', { mode: 0o600 })
  }
  const unknown = mkdtempSync(join(path, 'dwt-' + prior.pid + '-'))
  writeFileSync(join(unknown, 'not-ours'), 'preserve')
  symlinkSync(join(live, 'runtime'), join(unknown, 'runtime'))
  prepareRunDirectory(parent)
  assert(!existsSync(abandoned))
  assert.equal(readdirSync(live).length, 4)
  assert.equal(readdirSync(other).length, 4)
  assert.equal(readdirSync(unknown).length, 2)
})

test(
  'client trust is checked again before a second diagnostic or a background restart',
  { skip: !binary },
  async () => {
    for (const mode of ['doctor', 'run']) {
      const file = join(mkdtempSync(join(root, 'trusted-')), 'client')
      copyFileSync(binary!, file)
      const modes: string[] = []
      const host = {
        subprocess: {
          spawn(spec: SubprocessSpawnSpec) {
            modes.push(spec.argv[1])
            writeFileSync(file, 'changed')
            return {
              done: Promise.resolve({ exitCode: 0, signal: null }),
              terminate() {},
              waitForExit: async () => true,
              collected: { stdout: { readFrom: () => ({ text: '{"result":"ok"}' }) } },
            }
          },
        },
      }
      const tunnel = new ManagedTunnel(host, opts({ getExecutable: () => verified(file, false) }))
      if (mode === 'doctor') {
        const result = await tunnel.check()
        assert.equal(result.doctor, true)
        assert.equal(result.code, 'TUNNEL_CLIENT_UNTRUSTED')
      } else {
        tunnel.start()
        await until(tunnel, 'error', 2)
        assert.equal(tunnel.status().code, 'TUNNEL_CLIENT_UNTRUSTED')
      }
      await tunnel.stop()
      assert.deepEqual(modes, [mode])
      assert.deepEqual(readdirSync(runDirectory.path), [])
    }
  },
)

async function control(t: TestContext) {
  const known = new Map<string, string>()
  const calls: { id: string; polling: boolean; authenticated: boolean }[] = []
  let http = 200
  const server = createServer((req, res) => {
    const route = /^\/v1\/tunnels\/(tunnel_[a-z0-9]+)(\/poll)?(?:\?.*)?$/.exec(req.url ?? '')
    if (!route || req.method !== 'GET') {
      res.writeHead(404)
      res.end()
      return
    }
    const [, id, poll] = route
    const authenticated = known.has(id) && req.headers.authorization === 'Bearer ' + known.get(id)
    calls.push({ id, polling: !!poll, authenticated })
    res.writeHead(authenticated ? http : 401, { 'Content-Type': 'application/json' })
    if (!authenticated || http !== 200) {
      res.end(JSON.stringify({ error: { code: 'fixture-denied', message: 'private-response' } }))
    } else if (poll) {
      setTimeout(() => res.end('{"commands":[]}'), 80)
    } else {
      res.end(JSON.stringify({ id, object: 'tunnel', name: 'private-name', status: 'active' }))
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return {
    known,
    calls,
    url: 'http://127.0.0.1:' + address.port,
    set: (status: number) => {
      http = status
    },
  }
}

test(
  'managed tunnel uses the official client, DSH process supervision and an isolated control plane for two independent connections',
  { skip: !binary, timeout: 65000 },
  async (t) => {
    const c = await control(t)
    const dsh = new Context()
    const plugin = await dsh.plugin(LocalSubprocessRuntime)
    const provider = dsh.get('subprocess')!
    const children: { mode: string; dir: string; id: string; child: SubprocessHandle }[] = []
    const snapshots: {
      mode: string
      private: boolean
      noLeaks: boolean
      adminOff: boolean
      ambient: boolean
    }[] = []
    const endpoints: Awaited<ReturnType<typeof startMcp>>[] = []
    const instances: ManagedTunnel[] = []
    t.after(async () => {
      await Promise.all(instances.map((m) => m.stop()))
      await Promise.all(endpoints.map((m) => m.close()))
      await plugin.dispose()
    })
    const host = {
      subprocess: {
        spawn(spec: SubprocessSpawnSpec) {
          const [, mode] = spec.argv
          const profile = JSON.parse(readFileSync(join(spec.cwd, 'tunnel.yaml'), 'utf8'))
          const id = profile.control_plane.tunnel_id
          const key = c.known.get(id)!
          const token = readFileSync(join(spec.cwd, 'mcp'), 'utf8')
          const publicState = JSON.stringify([profile, spec.argv])
          snapshots.push({
            mode,
            private:
              dirname(spec.cwd) === runDirectory.path &&
              (lstatSync(spec.cwd).mode & 0o777) === 0o700 &&
              ['mcp', 'runtime', 'tunnel.yaml'].every(
                (file) => (lstatSync(join(spec.cwd, file)).mode & 0o777) === 0o600,
              ),
            noLeaks:
              !publicState.includes(key) &&
              !publicState.includes(token) &&
              readFileSync(join(spec.cwd, 'runtime'), 'utf8') === key &&
              spec.env?.CONTROL_PLANE_API_KEY === (mode === 'admin' ? key : undefined),
            adminOff: profile.admin_ui.enabled === false && profile.admin_ui.open_browser === false,
            ambient:
              !!spec.env?.OPENAI_ADMIN_KEY ||
              !!spec.env?.CONTROL_PLANE_BASE_URL ||
              !!spec.env?.OPENAI_API_KEY,
          })
          const child = provider.spawn({ ...spec, argv: [...spec.argv, '--control-plane.base-url', c.url] })
          children.push({ mode, dir: spec.cwd, id, child })
          return child
        },
      },
    }
    async function connect() {
      const key = randomBytes(32).toString('hex')
      const o = opts({ getKey: async () => key })
      c.known.set(o.tunnelId, key)
      const mcp = await startMcp({
        port: 0,
        token: o.token,
        tools: () => ['harness_status'],
        call: async () => ({ host_available: true }),
      })
      endpoints.push(mcp)
      const tunnel = new ManagedTunnel(host, { ...o, port: mcp.port })
      instances.push(tunnel)
      return { tunnel, id: o.tunnelId, key }
    }
    const a = await connect()
    const b = await connect()
    assert.equal(a.tunnel.status().state, 'stopped')
    const check = a.tunnel.check()
    assert.equal(a.tunnel.check(), check)
    assert.deepEqual(await check, {
      state: 'stopped',
      ok: true,
      doctor: true,
      readable: true,
      code: undefined,
    })
    assert.equal(
      c.calls.some((x) => x.polling),
      false,
    )
    assert.equal(c.calls.length, 1)
    assert.deepEqual(
      children.map((v) => v.mode),
      ['doctor', 'admin'],
    )
    assert.ok(children.every((x) => !existsSync(x.dir)))
    c.set(403)
    const denied = await a.tunnel.check()
    assert.equal(denied.code, 'TUNNEL_ACCESS_DENIED')
    assert.equal(denied.readable, false)
    assert.equal(denied.doctor, true)
    assert.ok(!JSON.stringify(denied).includes(a.key))
    assert.doesNotMatch(JSON.stringify(denied), /private-|tunnel_/)
    c.set(200)
    for (const { tunnel } of [a, b]) {
      tunnel.start()
      tunnel.start()
    }
    await Promise.all(instances.map((v) => until(v, 'ready')))
    const runs = children.filter((v) => v.mode === 'run')
    assert.equal(runs.length, 2)
    assert.notEqual(runs[0].dir, runs[1].dir)
    assert.ok(c.calls.every((x) => x.authenticated))
    for (const { id } of [a, b]) assert.ok(c.calls.some((x) => x.id === id && x.polling))
    const first = runs.find((v) => v.id === a.id)!
    first.child.terminate()
    await until(a.tunnel, 'retrying')
    assert.equal(a.tunnel.status().code, 'TUNNEL_CLIENT_EXITED')
    assert.equal(existsSync(first.dir), false)
    assert.equal(b.tunnel.status().state, 'ready')
    await until(a.tunnel, 'ready', 2)
    assert.equal(b.tunnel.status().attempt, 1)
    await a.tunnel.stop()
    assert.equal(a.tunnel.status().state, 'stopped')
    assert.equal(b.tunnel.status().state, 'ready')
    assert.ok(children.filter((x) => x.id === a.id).every((x) => !existsSync(x.dir)))
    assert.equal((await b.tunnel.check()).ok, true)
    await b.tunnel.stop()
    assert.ok(children.every((x) => !existsSync(x.dir)))
    assert.ok(snapshots.every((x) => x.private && x.noLeaks && x.adminOff && !x.ambient))
  },
)

test('credential cancellation and configuration failures do not spawn or expose key material', async () => {
  let launched = 0
  const host = {
    subprocess: {
      spawn() {
        launched++
        throw new Error('private-failure')
      },
    },
  }
  const pending = new ManagedTunnel(host, opts({ getKey: () => new Promise(() => {}) }))
  pending.start()
  const check = pending.check()
  await pending.stop()
  assert.equal((await check).code, 'TUNNEL_CANCELLED')
  assert.equal(pending.status().state, 'stopped')
  for (const config of [
    {
      getKey: async () => {
        throw new Error('private-failure')
      },
    },
    { getKey: async () => 'sk-admin-not-permitted' },
    { tunnelId: 'invalid' },
    { proxy: 'http://remote.invalid:8888' },
    { getExecutable: async () => 'not-absolute' },
  ]) {
    const tunnel = new ManagedTunnel(host, opts(config))
    tunnel.start()
    await until(tunnel, 'error')
    assert.doesNotMatch(JSON.stringify(tunnel.status()), /private-|not-permitted|remote.invalid/)
    await tunnel.stop()
  }
  assert.equal(launched, 0)
})

test(
  'a failed spawn is retried with fresh credentials; stop interrupts backoff without affecting other instances',
  { timeout: 8000 },
  async () => {
    const dirs: string[] = []
    let refreshed = 0
    const host = {
      subprocess: {
        spawn(spec: SubprocessSpawnSpec) {
          dirs.push(spec.cwd)
          throw new Error('private-diagnostic')
        },
      },
    }
    const tunnel = new ManagedTunnel(
      host,
      opts({
        getKey: async () => {
          refreshed++
          return 'fixture-key'
        },
      }),
    )
    tunnel.start()
    await until(tunnel, 'retrying', 2)
    assert.equal(refreshed, 2)
    assert.notEqual(dirs[0], dirs[1])
    assert.ok(dirs.every((x) => !existsSync(x)))
    assert.ok(tunnel.status().retry_in_ms > 1000)
    assert.doesNotMatch(JSON.stringify(tunnel.status()), /fixture-key|private-diagnostic/)
    await tunnel.stop()
    assert.equal(tunnel.status().state, 'stopped')
  },
)

test('managed health rejects public and linked files and waits for process-group teardown', async () => {
  for (const kind of ['symlink', 'hardlink', 'public', 'owner']) {
    let terminated = false,
      joined = false
    let dir = ''
    const host = {
      subprocess: {
        spawn(spec: SubprocessSpawnSpec) {
          dir = spec.cwd
          const file = join(dir, 'health')
          if (kind === 'symlink') symlinkSync('mcp', file)
          else if (kind === 'hardlink') linkSync(join(dir, 'mcp'), file)
          else writeFileSync(file, 'http://example.com:2222', { mode: kind === 'public' ? 0o644 : 0o600 })
          const { promise, resolve } = Promise.withResolvers<void>()
          return {
            done: promise,
            terminate() {
              terminated = true
              resolve()
            },
            waitForExit: async () => {
              joined = true
              return true
            },
          }
        },
      },
    }
    const tunnel = new ManagedTunnel(host, opts())
    tunnel.start()
    await until(tunnel, 'error')
    assert.equal(tunnel.status().code, 'TUNNEL_HEALTH_INVALID')
    assert.ok(terminated && joined)
    assert.equal(existsSync(dir), false)
    await tunnel.stop()
  }
})

test(
  'MCP stays on loopback; read-only metadata and poller both use the configured proxy without forwarding credentials to it',
  { skip: !binary, timeout: 25000 },
  async (t) => {
    const dsh = new Context()
    const plugin = await dsh.plugin(LocalSubprocessRuntime)
    const provider = dsh.get('subprocess')!
    const o = opts()
    const endpoint = await startMcp({
      port: 0,
      token: o.token,
      tools: () => ['harness_status'],
      call: async () => ({}),
    })
    const proxy = createServer((_req, res) => {
      res.writeHead(400)
      res.end()
    })
    const connects: string[] = []
    let leaked = false
    proxy.on('connect', (req, socket) => {
      connects.push(req.url!)
      if (req.headers.authorization || req.headers['x-internal-auth']) leaked = true
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    })
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const address = proxy.address()
    assert.ok(address && typeof address === 'object')
    const host = {
      subprocess: {
        spawn(spec: SubprocessSpawnSpec) {
          // The isolated listener is both the sole local control-plane target and a denying CONNECT proxy.
          return provider.spawn({
            ...spec,
            argv: [...spec.argv, '--control-plane.base-url', 'https://0.0.0.0:' + address.port],
          })
        },
      },
    }
    const tunnel = new ManagedTunnel(host, {
      ...o,
      port: endpoint.port,
      proxy: 'http://127.0.0.1:' + address.port,
    })
    t.after(async () => {
      await tunnel.stop()
      await endpoint.close()
      proxy.close()
      proxy.closeAllConnections()
      await plugin.dispose()
    })
    const report = await tunnel.check()
    assert.equal(report.doctor, true)
    assert.equal(report.readable, false)
    assert.equal(report.code, 'TUNNEL_LOOKUP_FAILED')
    assert.ok(connects.length > 0)
    const before = connects.length
    tunnel.start()
    for (let i = 0; i < 100 && connects.length === before; i++) await delay(50)
    await tunnel.stop()
    assert.ok(connects.length > before)
    assert.ok(connects.every((value) => value === '0.0.0.0:' + address.port))
    assert.equal(leaked, false)
  },
)

test('an unconfirmed process-range shutdown blocks duplicate clients', async () => {
  let calls = 0
  const host = {
    subprocess: {
      spawn() {
        calls++
        return {
          done: Promise.resolve({ exitCode: 1, signal: null }),
          terminate() {},
          waitForExit: async () => false,
        }
      },
    },
  }
  const tunnel = new ManagedTunnel(host, opts())
  tunnel.start()
  await until(tunnel, 'error')
  assert.equal(tunnel.status().code, 'TUNNEL_STOP_UNCONFIRMED')
  await assert.rejects(tunnel.stop(), /TUNNEL_STOP_UNCONFIRMED/)
  tunnel.start()
  assert.equal(tunnel.status().state, 'error')
  assert.equal(calls, 1)
})
