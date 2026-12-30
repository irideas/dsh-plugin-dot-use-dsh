import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { type AddressInfo } from 'node:net'
import {
  chmod,
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { ensureClient } from '../../src/tunnel/installer.ts'

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'dot-client-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'program')
  const platform = process.platform + '-' + (process.arch === 'x64' ? 'amd64' : process.arch)
  const version = join(root, 'v0.0.23-' + platform)
  return { base, root, version, executable: join(version, 'tunnel-client') }
}
const supported = ['linux', 'darwin'].includes(process.platform) && ['arm64', 'x64'].includes(process.arch)
const opt = { skip: !supported }
test('installer fails closed on unsafe paths, redirects and non-local proxy settings', opt, async (t) => {
  const { base, root, version } = await fixture(t)
  const unsafe = { code: 'TUNNEL_CLIENT_UNSAFE_PATH' }
  for (const bad of ['./relative', '/', base + '/../program'])
    await assert.rejects(ensureClient({ root: bad }), unsafe)
  for (const proxy of [
    'ftp://127.0.0.1:8080',
    'http://127.0.0.1:0',
    'http://127.0.0.1:65536',
    'http://127.0.0.1:80@another',
    'http://proxy.invalid:3128',
    'http://127.0.0.1:80/path',
  ]) {
    await assert.rejects(ensureClient({ root, proxy }), { code: 'TUNNEL_CLIENT_INVALID_PROXY' })
  }
  assert.deepEqual(await readdir(base), [])
  const other = join(base, 'other')
  await mkdir(other, { mode: 0o700 })
  await symlink(other, root)
  await assert.rejects(ensureClient({ root }), unsafe)
  await assert.rejects(ensureClient({ root: join(root, 'nested') }), unsafe)
  await rm(root)
  await mkdir(root)
  await chmod(root, 0o755)
  await assert.rejects(ensureClient({ root }), unsafe)
  await chmod(root, 0o700)
  await symlink(other, version)
  await assert.rejects(ensureClient({ root }), unsafe)
  assert.deepEqual(await readdir(other), [])
})
test(
  'existing or cached client must be single-linked, executable and match the release digest',
  opt,
  async (t) => {
    const { root, version, executable } = await fixture(t)
    await mkdir(version, { recursive: true, mode: 0o700 })
    await writeFile(executable, 'tamper', { mode: 0o700 })
    const error = { code: 'TUNNEL_CLIENT_CHECKSUM' }
    await assert.rejects(ensureClient({ root }), error)
    await assert.rejects(ensureClient({ root, existing: executable }), error)
    await assert.rejects(ensureClient({ root, existing: 'tunnel-client' }), {
      code: 'TUNNEL_CLIENT_UNSAFE_PATH',
    })
    const untrusted = { code: 'TUNNEL_CLIENT_UNTRUSTED' }
    for (const mode of [0o600, 0o770, 0o4777]) {
      await chmod(executable, mode)
      await assert.rejects(ensureClient({ root, existing: executable }), untrusted)
    }
    await chmod(executable, 0o700)
    const alias = join(version, 'alias')
    await link(executable, alias)
    await assert.rejects(ensureClient({ root }), untrusted)
    await rm(executable)
    await symlink(alias, executable)
    await assert.rejects(ensureClient({ root }), untrusted)
  },
)
test(
  'concurrent connections share one download, mask proxy errors, clean staging and allow retry',
  opt,
  async (t) => {
    const { root } = await fixture(t)
    const server = createServer()
    let connections = 0
    server.on('connect', (_req, socket) => {
      connections++
      socket.end('HTTP/1.1 502 fixture-secret-should-never-appear\r\nConnection: close\r\n\r\n')
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const proxy = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const states: string[] = []
    const call = () =>
      assert.rejects(ensureClient({ root, proxy, onProgress: (state) => states.push(state) }), {
        code: 'TUNNEL_CLIENT_DOWNLOAD_FAILED',
        message: 'TUNNEL_CLIENT_DOWNLOAD_FAILED',
      })
    await Promise.all([call(), call(), call()])
    assert.equal(connections, 1)
    assert.equal(states.filter((v) => v === 'failed').length, 3)
    assert.deepEqual(new Set(states), new Set(['checking', 'downloading', 'failed']))
    assert.deepEqual(await readdir(root), [])
    await call()
    assert.equal(connections, 2)
    assert.deepEqual(await readdir(root), [])
  },
)
const existing = process.env.DOT_USE_DSH_TEST_TUNNEL_CLIENT
test(
  'reuse of a release-pinned client and private cache works offline',
  { skip: !supported || !existing },
  async (t) => {
    const { root, version, executable } = await fixture(t)
    const path = await realpath(existing!)
    assert.equal(await ensureClient({ root, existing: path }), path)
    await mkdir(version, { recursive: true, mode: 0o700 })
    await copyFile(path, executable)
    await chmod(executable, 0o700)
    const states: string[] = []
    assert.equal(
      await ensureClient({ root, proxy: 'http://127.0.0.1:1', onProgress: (state) => states.push(state) }),
      executable,
    )
    assert.deepEqual(states, ['checking', 'ready'])
  },
)
test(
  'official release download verifies ZIP and installed program before atomic cache reuse',
  { skip: !supported || process.env.DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD !== '1', timeout: 285000 },
  async (t) => {
    const { root, executable } = await fixture(t)
    const states: string[] = []
    const result = await ensureClient({ root, onProgress: (state) => states.push(state) })
    assert.deepEqual(states, ['checking', 'downloading', 'verifying', 'extracting', 'ready'])
    assert.equal(result, executable)
    assert.deepEqual((await readdir(dirname(result))).sort(), ['LICENSE', 'NOTICE', 'tunnel-client'])
    assert.equal((await stat(result)).mode & 0o777, 0o700)
    assert.equal(await ensureClient({ root }), result)
  },
)
