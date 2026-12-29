import assert from 'node:assert/strict'
import { renameSync, symlinkSync, writeFileSync } from 'node:fs'
import {
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pinRoot } from '../../src/guard/files.ts'
import { stageSources } from '../../src/guard/snapshot.ts'
import { Fault } from '../../src/types.ts'

async function fixture(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dot-stage-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'source')
  const target = join(base, 'staged')
  await mkdir(root)
  await mkdir(target, { mode: 0o700 })
  const pin = await pinRoot(root)
  const stop = new AbortController()
  const put = async (path: string, data: string | Buffer) => {
    const full = join(root, path)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, data)
  }
  const stage = (cwd?: string, authorize = () => {}) => stageSources(pin, cwd, target, stop.signal, authorize)
  return { base, root, target, pin, stop, put, stage }
}

test('engineering snapshot stages exact visible bytes and project-relative paths only', async (t) => {
  const { root, base, target, put, stage } = await fixture(t)
  const pkg = '{"name":"sample","scripts":{"test":"node --test"}}\n'
  const source = '\uFEFFexport const value = "中文🙂"\r\n'
  const unit = 'import { test } from "node:test"\n'
  await put('package.json', pkg)
  await put('src/code.ts', source)
  await put('tests/code.test.ts', unit)
  await put('empty.txt', '')
  await put('.gitignore', 'generated/\n*.cache\n')
  await put('.git/config', 'private')
  await put('.hidden', 'private')
  await put('src/.ignore', 'draft.txt\n')
  await put('src/draft.txt', 'ignored')
  await put('src/data.cache', 'discard')
  await put('generated/output.txt', 'discard')
  await put('node_modules/something/.ignore', '*.txt')
  await put('node_modules/data.js', 'not a source')
  await put('credential-test.json', '{"password":"synthetic-example"}')
  await put('project.json', '{"url":"https://example.invalid"}')
  await put('build.log', 'Authorization: Bearer pretend-value')
  await put('auth.json', 'excluded by name')
  await put('private.key', 'excluded by name')
  await put('data.bin', Buffer.from([0, 1, 2]))
  await put('malformed', Buffer.from([255]))
  await put('too-big.txt', Buffer.alloc(2 * 1024 * 1024 + 1, 65))
  const external = join(base, 'outside')
  await writeFile(external, 'not authorized')
  await symlink(external, join(root, 'link.txt'))
  await symlink(base, join(root, 'other-dir'))
  await link(external, join(root, 'hard.txt'))
  const result = await stage()
  assert.deepEqual(result, { count: 4, bytes: Buffer.byteLength(pkg + source + unit) })
  assert.deepEqual((await readdir(target, { recursive: true })).sort(), [
    'empty.txt',
    'package.json',
    'src',
    'src/code.ts',
    'tests',
    'tests/code.test.ts',
  ])
  assert.deepEqual(await readFile(join(target, 'src/code.ts')), Buffer.from(source))
  assert.equal((await stat(join(target, 'tests/code.test.ts'))).mode & 0o777, 0o600)
  assert.equal(await readFile(join(target, 'package.json'), 'utf8'), pkg)
})

test('subprojects inherit ancestor excludes, retain child paths and reject hidden or foreign cwd', async (t) => {
  const { root, target, put, stage } = await fixture(t)
  await put('.gitignore', '/apps/blocked/\n/apps/client/private.js\n')
  await put('apps/.ignore', 'client/generated/\n')
  await put('apps/blocked/main.js', 'blocked')
  await put('apps/client/private.js', 'blocked')
  await put('apps/client/generated/output.js', 'generated')
  await put('apps/client/sub/test.js', 'assert(true)')
  await put('apps/client/package.json', '{}')
  await put('apps/.hidden/index.js', 'hidden')
  await put('node_modules/dep/package.json', '{}')
  await symlink(join(root, 'apps/client'), join(root, 'alias'))
  for (const cwd of [
    'apps/blocked',
    'apps/.hidden',
    'apps/client/../client',
    'apps//client',
    'alias',
    root,
    'node_modules/dep',
    '../staged',
    'apps/missing',
  ]) {
    await assert.rejects(stage(cwd), { code: 'NOT_FOUND' })
  }
  assert.deepEqual(await readdir(target), [])
  const result = await stage('apps/client')
  assert.equal(result.count, 2)
  assert.deepEqual((await readdir(target, { recursive: true })).sort(), [
    'package.json',
    'sub',
    'sub/test.js',
  ])
})

test('changing the workspace or an ignore file before the walk commits prevents staging', async (t) => {
  const { base, root, target, put, stage } = await fixture(t)
  await put('src/test.js', 'ok')
  await put('src/.gitignore', 'ignored.js')
  let checks = 0
  await assert.rejects(
    stage('src', () => {
      if (++checks === 3) writeFileSync(join(root, 'src/.gitignore'), 'test.js\n')
    }),
    { code: 'REVISION_CHANGED' },
  )
  assert.deepEqual(await readdir(target), [])
  renameSync(root, join(base, 'original'))
  await mkdir(root)
  await put('src/fake.txt', 'foreign')
  await assert.rejects(stage(), { code: 'BINDING_CHANGED' })
  assert.deepEqual(await readdir(target), [])
})

test('swapping a source directory for an external symlink cannot stage its bytes', async (t) => {
  const { base, root, target, put, stage } = await fixture(t)
  await put('src/code.js', 'local')
  const external = join(base, 'outside')
  await mkdir(external)
  await writeFile(join(external, 'code.js'), 'foreign')
  let checks = 0
  await assert.rejects(
    stage('src', () => {
      if (++checks === 2) {
        renameSync(join(root, 'src'), join(base, 'old-src'))
        symlinkSync(external, join(root, 'src'))
      }
    }),
  )
  assert.deepEqual(await readdir(target), [])
})

test('snapshot target must be empty, pinned and outside the workspace', async (t) => {
  const { base, root, target, pin, put, stage, stop } = await fixture(t)
  await put('source.js', 'local')
  await mkdir(join(root, 'tmp'))
  await assert.rejects(
    stageSources(pin, '.', join(root, 'tmp'), stop.signal, () => {}),
    { code: 'BINDING_CHANGED' },
  )
  await symlink(target, join(base, 'redirect'))
  await assert.rejects(
    stageSources(pin, '.', join(base, 'redirect'), stop.signal, () => {}),
    { code: 'BINDING_CHANGED' },
  )
  await writeFile(join(target, 'existing.txt'), 'preserve')
  await assert.rejects(stage(), { code: 'SCOPE_DENIED' })
  assert.equal(await readFile(join(target, 'existing.txt'), 'utf8'), 'preserve')
})

test('a redirected output directory cannot receive copied project data', async (t) => {
  const { base, target, put, stage } = await fixture(t)
  await put('code.js', 'project')
  const external = join(base, 'outside')
  await mkdir(external)
  let checks = 0
  await assert.rejects(
    stage('.', () => {
      if (++checks === 3) {
        renameSync(target, join(base, 'was-target'))
        symlinkSync(external, target)
      }
    }),
  )
  assert.deepEqual(await readdir(external), [])
})

test('authorization loss and cancellation inside nested walks stop staging', async (t) => {
  const { target, put, stage, stop } = await fixture(t)
  await put('src/sub/file.js', 'fresh')
  let checks = 0
  await assert.rejects(
    stage('.', () => {
      if (++checks === 4) throw new Fault('SCOPE_DENIED')
    }),
    { code: 'SCOPE_DENIED' },
  )
  assert.deepEqual(await readdir(target), [])
  checks = 0
  await assert.rejects(
    stage('.', () => {
      if (++checks === 4) stop.abort()
    }),
    { name: 'AbortError' },
  )
  assert.deepEqual(await readdir(target), [])
})

test('file count threshold rejects the snapshot before any output is visible', async (t) => {
  const { root, target, stage } = await fixture(t)
  await mkdir(join(root, 'src'))
  for (let batch = 0; batch < 20; batch++) {
    await Promise.all(
      Array.from({ length: 50 }, (_, i) => writeFile(join(root, 'src', String(batch * 50 + i) + '.js'), 'x')),
    )
  }
  await assert.rejects(stage(), { code: 'LIMIT_EXCEEDED' })
  assert.deepEqual(await readdir(target), [])
})

test('byte threshold rejects the snapshot with no partially copied files', async (t) => {
  const { target, stage, put } = await fixture(t)
  const twoMiB = Buffer.alloc(2 * 1024 * 1024, 65)
  for (let i = 0; i < 16; i++) await put('src/module' + i + '.js', twoMiB)
  await assert.rejects(stage(), { code: 'LIMIT_EXCEEDED' })
  assert.deepEqual(await readdir(target), [])
})
