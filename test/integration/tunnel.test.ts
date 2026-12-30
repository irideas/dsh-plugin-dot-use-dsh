import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { cli, profileFor } from '../../scripts/tunnel.mjs'
import { startMcp, toolNames } from '../../src/mcp/index.ts'

function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dw-key-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const props = {
    tunnelId: 'tunnel_' + '2'.repeat(32),
    runtimeFile: join(dir, 'runtime'),
    tokenFile: join(dir, 'mcp'),
    port: 12000,
  }
  for (const f of [props.runtimeFile, props.tokenFile])
    writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 })
  return props
}

test('only references appear in the profile; control plane and MCP auth are distinct', (t) => {
  const props = fixture(t)
  const p = profileFor({ ...props, proxy: 'http://127.0.0.1:8080' })
  assert.equal(p.mcp.oauth_discovery, 'disabled')
  assert.deepEqual(p.mcp.extra_headers, p.mcp.discovery_extra_headers)
  assert.equal(p.mcp.server_urls[0].url, 'http://127.0.0.1:12000/mcp')
  assert.equal(p.control_plane.http_proxy, 'http://127.0.0.1:8080')
  assert.equal(profileFor(props).control_plane.http_proxy, undefined)
  for (const port of [1, 3128, 65535]) {
    const proxy = 'http://127.0.0.1:' + port
    assert.equal(profileFor({ ...props, proxy }).control_plane.http_proxy, proxy)
  }
  assert.equal(p.health.listen_addr, '127.0.0.1:0')
  assert.equal(p.admin_ui.enabled, false)
  assert.match(p.mcp.extra_headers['X-Internal-Auth'], /^file:.*\/mcp$/)
  assert.match(p.control_plane.api_key, /^file:.*\/runtime$/)
  for (const f of [props.runtimeFile, props.tokenFile])
    assert(!JSON.stringify(p).includes(readFileSync(f, 'utf8')))
})

test('the approved systemd reference stays a reference, arbitrary environment access is rejected', (t) => {
  const args = fixture(t)
  const runtimeFile = 'env:OPENAI_API_KEY'
  const profile = profileFor({ ...args, runtimeFile })
  assert.equal(profile.control_plane.api_key, runtimeFile)
  assert.match(profile.mcp.extra_headers['X-Internal-Auth'], /^file:/)
  assert.throws(() => profileFor({ ...args, runtimeFile: 'env:OTHER_SECRET' }))
})

test('unsafe paths, ambiguous authority, URL injection and public proxies are rejected', (t) => {
  const props = fixture(t)
  const alias = props.tokenFile + '.alias'
  symlinkSync(props.tokenFile, alias)
  for (const bad of [
    { tokenFile: alias },
    { runtimeFile: props.tokenFile },
    { port: '1234@host' },
    { tunnelId: 'other' },
    { proxy: 'http://example.com:443' },
    ...[
      'https://127.0.0.1:8080',
      'http://localhost:3128',
      'http://127.0.0.1:65536',
      'http://127.0.0.1:0',
      'http://127.0.0.1:12000',
      'http://127.0.0.1:8080/path',
      'http://127.0.0.1:8080@host',
    ].map((proxy) => ({ proxy })),
  ]) {
    assert.throws(() => profileFor({ ...props, ...bad }))
  }
  chmodSync(props.runtimeFile, 0o644)
  assert.throws(() => profileFor(props))
})

const client = process.env.DOT_USE_DSH_TEST_TUNNEL_CLIENT
test(
  'A01 local transport only: official doctor and offline tunnel-client proxy reach the MCP service',
  { skip: !client, timeout: 60000 },
  async (t) => {
    const args = fixture(t)
    const calls: string[] = []
    const mcp = await startMcp({
      port: 0,
      token: readFileSync(args.tokenFile, 'utf8'),
      tools: () => toolNames,
      call: async (name) => {
        calls.push(name)
        return { service: 'test' }
      },
    })
    t.after(() => mcp.close())
    const params = [client!, String(mcp.port), args.tokenFile]
    assert.deepEqual(await cli(['doctor', ...params, args.tunnelId, args.runtimeFile]), {
      doctor: 'ok',
      hosted: false,
    })
    assert.deepEqual(await cli(['probe', ...params]), {
      mode: 'offline',
      tools: 24,
      harness_status: 'ok',
      events_advertised: false,
      events_listed: 0,
      hosted: false,
    })
    assert.deepEqual(calls, ['harness_status'])
  },
)

test(
  'A20 local transport only: offline discovery reaches events/list without subscribing',
  { skip: !client, timeout: 60000 },
  async (t) => {
    const args = fixture(t)
    const methods: string[] = []
    const mcp = await startMcp({
      port: 0,
      token: readFileSync(args.tokenFile, 'utf8'),
      tools: () => ['harness_status'],
      call: async () => ({ service: 'test' }),
      events: {
        capabilities: { events: {} },
        async handle(method) {
          methods.push(method)
          return { events: [{ name: 'work.completed' }] }
        },
      },
    })
    t.after(() => mcp.close())
    assert.deepEqual(await cli(['probe', client!, String(mcp.port), args.tokenFile]), {
      mode: 'offline',
      tools: 1,
      harness_status: 'ok',
      events_advertised: true,
      events_listed: 1,
      hosted: false,
    })
    assert.deepEqual(methods, ['events/list'])
  },
)

test(
  'A01 host transport: offline tunnel reaches an isolated DSH Web profile',
  { skip: !client, timeout: 120000 },
  async (t) => {
    const { runFixture } = await import('../host/fixture.ts')
    const stop = new AbortController()
    t.after(() => stop.abort())
    let outcome: PromiseSettledResult<unknown> | undefined
    await runFixture(new URL('../host/serve.ts', import.meta.url), {
      signal: stop.signal,
      timeoutMs: 55000,
      ready(port, tokenFile) {
        void cli(['probe', client!, String(port), tokenFile])
          .then(
            (value) => {
              outcome = { status: 'fulfilled', value }
            },
            (reason) => {
              outcome = { status: 'rejected', reason }
            },
          )
          .finally(() => stop.abort())
      },
    })
    assert.ok(outcome)
    if (outcome.status === 'rejected') throw outcome.reason
    assert.deepEqual(outcome.value, {
      mode: 'offline',
      tools: 24,
      harness_status: 'ok',
      events_advertised: false,
      events_listed: 0,
      hosted: false,
    })
  },
)

test('the service release symlink invokes the CLI and a silent hosted client exit is a failure', async (t) => {
  const args = fixture(t)
  const dir = join(args.tokenFile, '..')
  const current = join(dir, 'current')
  symlinkSync(new URL('../../scripts', import.meta.url), current, 'dir')
  const invalid = spawnSync(process.execPath, [join(current, 'tunnel.mjs')], { encoding: 'utf8' })
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /Usage: node scripts/)
  await assert.rejects(
    cli(['run', '/usr/bin/true', args.port, args.tokenFile, args.tunnelId, args.runtimeFile]),
    /exited before completion/,
  )
})

function launcher(t: TestContext) {
  const args = fixture(t)
  const root = join(args.tokenFile, '..')
  const run = join(root, 'runtime-dir')
  const path = join(run, 'health')
  const entry = join(process.cwd(), 'scripts/tunnel.mjs')
  mkdirSync(run, { mode: 0o700 })
  return {
    args,
    run,
    root,
    path,
    command: (client: string) => [
      entry,
      'run',
      client,
      String(args.port),
      args.tokenFile,
      args.tunnelId,
      args.runtimeFile,
    ],
  }
}

test('portable health location rejects non-private paths and never removes pre-existing files or links', (t) => {
  const { run, root, path, command } = launcher(t)
  function deny(value: string) {
    const r = spawnSync(process.execPath, command('/usr/bin/true'), {
      encoding: 'utf8',
      env: { DOT_USE_DSH_TUNNEL_HEALTH_FILE: value },
    })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /health|runtime directory/)
    assert.doesNotMatch(r.stderr, /exited before completion/)
  }
  deny('relative/health')
  deny(run + '/../runtime-dir/health')
  deny(join(root, 'health'))
  deny(join(run, 'other'))
  chmodSync(run, 0o750)
  deny(path)
  chmodSync(run, 0o700)
  symlinkSync(run, join(root, 'alias'), 'dir')
  deny(join(root, 'alias', 'health'))
  const other = join(root, 'existing')
  writeFileSync(other, 'preserve', { mode: 0o600 })
  for (const create of [
    () => symlinkSync(other, path),
    () => linkSync(other, path),
    () => writeFileSync(path, 'preserve', { mode: 0o600 }),
  ]) {
    create()
    deny(path)
    assert.equal(readFileSync(path, 'utf8'), 'preserve')
    rmSync(path)
  }
  assert.equal(readFileSync(other, 'utf8'), 'preserve')
})

for (const disposition of ['owned', 'changed', 'replaced'])
  test(
    'isolated run publishes a private loopback health URL and respects ownership at shutdown: ' + disposition,
    { timeout: 15000 },
    async (t) => {
      const { run, root, path, command } = launcher(t)
      const server = createServer((req, res) => {
        if (req.url !== '/readyz') res.statusCode = 404
        res.end()
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => server.close())
      const addr = server.address()
      assert.ok(addr && typeof addr === 'object')
      const url = 'http://127.0.0.1:' + addr.port
      const stub = join(root, 'mock-client')
      writeFileSync(
        stub,
        '#!/bin/sh\numask 077\n[ "$4" = "--health.url-file" ] || exit 2\necho "' +
          url +
          '" > "$5"\nexec sleep 10\n',
        { mode: 0o700 },
      )
      const cache = join(run, 'unrelated')
      writeFileSync(cache, 'keep', { mode: 0o600 })
      const proc = spawn(process.execPath, command(stub), { env: { DOT_USE_DSH_TUNNEL_HEALTH_FILE: path } })
      t.after(() => {
        if (proc.exitCode === null) proc.kill()
      })
      const exit = once(proc, 'close')
      const status = await Promise.race([
        once(proc.stdout, 'data'),
        exit.then(() => {
          throw new Error('launcher exited early')
        }),
      ])
      assert.deepEqual(JSON.parse(status[0].toString()), { mode: 'hosted', ready: true })
      assert.equal(readFileSync(path, 'utf8'), url + '\n')
      assert.equal(lstatSync(path).mode & 0o777, 0o600)
      if (disposition === 'changed') writeFileSync(path, 'unrelated')
      if (disposition === 'replaced') {
        rmSync(path)
        symlinkSync(cache, path)
      }
      proc.kill('SIGTERM')
      assert.equal((await exit)[0], 0)
      if (disposition === 'owned') assert.equal(existsSync(path), false)
      else if (disposition === 'changed') assert.equal(readFileSync(path, 'utf8'), 'unrelated')
      else assert.equal(lstatSync(path).isSymbolicLink(), true)
      assert.equal(readFileSync(cache, 'utf8'), 'keep')
    },
  )
