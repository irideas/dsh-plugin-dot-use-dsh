import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Runtime } from '../../src/host/runtime.ts'
import { parseConfig } from '../../src/policy/config.ts'
import {
  assertWritablePath,
  changes,
  checkRevision,
  listDirectory,
  readDiff,
  readFile as inspect,
  searchFiles,
  snapshot,
} from '../../src/files/index.ts'
import { file, installExclusions } from '../../src/files/tree.ts'
import { pinRoot, saveText } from '../../src/guard/files.ts'
import { stageSources } from '../../src/guard/snapshot.ts'
import type { NativeHost } from '../../src/types.ts'

const unexpected = async (): Promise<never> => {
  throw new Error('unexpected native execution')
}
const host: NativeHost = {
  async verify() {},
  listModels: unexpected,
  listSessions: unexpected,
  readSession: unexpected,
  searchMessages: unexpected,
  create: unexpected,
  prompt: unexpected,
  observe: unexpected,
  cancel: unexpected,
}
async function setup(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dot-exclusions-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'root')
  const target = join(base, 'copy')
  for (const path of [
    target,
    join(root, 'web-plugin'),
    join(root, 'src/web-plugin'),
    join(root, 'web-plugin-v2'),
  ])
    await mkdir(path, { recursive: true })
  for (const path of [
    'web-plugin/index.js',
    'src/web-plugin/index.js',
    'web-plugin-v2/index.js',
    'single.txt',
  ])
    await writeFile(join(root, path), path)
  await writeFile(join(root, '.ignore'), '!web-plugin/\n!web-plugin/**\n!single.txt\n')
  const config = (excludedNames: unknown = ['web-plugin', 'single.txt'], state = 'state') =>
    parseConfig({
      enabled: true,
      admission: true,
      stateDir: join(base, state),
      port: 0,
      credentialRef: 'DOT_WORK_TOKEN',
      connectionId: 'fixture',
      workspaceBindings: [
        {
          id: 'proj',
          name: 'proj',
          kind: 'workspace',
          root,
          scopes: ['files', 'history', 'develop'],
          excludedNames,
        },
      ],
    })
  return { root, target, config }
}

test('excludedNames accepts literal single components only', async (t) => {
  const { config } = await setup(t)
  for (const names of [
    'name',
    [null],
    [''],
    ['.'],
    ['..'],
    ['/absolute'],
    ['nested/test'],
    ['..\\test'],
    ['a\u0000b'],
    ['*.js'],
    [' leading'],
    ['尾'.repeat(86)],
  ])
    assert.throws(() => config(names), { code: 'CONFIG_INVALID' })
  assert.deepEqual(config(['中文项目', 'src.v1']).workspaceBindings[0].excludedNames, ['中文项目', 'src.v1'])
})

test('first-level deny list covers MCP, native tools, cwd and snapshots without masking deeper names', async (t) => {
  const { root, target, config } = await setup(t)
  const before = await snapshot(root)
  await writeFile(join(root, 'single.txt'), 'updated')
  const [historical] = changes(before, await snapshot(root))
  const rt = new Runtime(config(), host)
  const pin = await pinRoot(root)
  const authorize = () => {}
  const signal = new AbortController().signal
  try {
    const list = await rt.call('harness_list_directory', { workspace_id: 'proj' })
    assert.deepEqual(
      list.entries.map((row: { name: string }) => row.name),
      ['src', 'web-plugin-v2'],
    )
    assert.deepEqual(
      (await searchFiles(root, { query: 'index.js' })).items.map((row) => row.path),
      ['src/web-plugin/index.js', 'web-plugin-v2/index.js'],
    )
    assert.deepEqual(
      [...(await snapshot(root)).files.keys()],
      ['src/web-plugin/index.js', 'web-plugin-v2/index.js'],
    )
    await assert.rejects(
      rt.call('harness_read_file', { workspace_id: 'proj', path: 'web-plugin/index.js' }),
      { code: 'NOT_FOUND' },
    )
    for (const path of ['single.txt', 'web-plugin/index.js', 'web-plugin/new.js']) {
      await assert.rejects(inspect(root, { path }), { code: 'NOT_FOUND' })
      await assert.rejects(assertWritablePath(root, path), { code: 'NOT_FOUND' })
      await assert.rejects(saveText(pin, path, { content: 'modified' }, authorize), { code: 'NOT_FOUND' })
    }
    assert.equal(await readFile(join(root, 'single.txt'), 'utf8'), 'updated')
    assert.equal(await checkRevision(root, historical), 'unknown')
    await assert.rejects(readDiff(root, historical, historical), { code: 'NOT_FOUND' })
    await assert.rejects(listDirectory(root, { path: 'web-plugin' }), { code: 'NOT_FOUND' })
    await assert.rejects(inspect(join(root, 'web-plugin'), { path: 'index.js' }), { code: 'NOT_FOUND' })
    await assert.rejects(stageSources(pin, 'web-plugin', target, signal, authorize), { code: 'NOT_FOUND' })
    const staged = await stageSources(pin, '.', target, signal, authorize)
    assert.equal(staged.count, 2)
    assert.deepEqual((await readdir(target)).sort(), ['src', 'web-plugin-v2'])
  } finally {
    await rt.close()
  }
  assert.equal((await inspect(root, { path: 'single.txt' })).content, 'updated')
  const reloaded = new Runtime(config(['src']), host)
  try {
    await assert.rejects(listDirectory(root, { path: 'src' }), { code: 'NOT_FOUND' })
    assert.equal((await inspect(root, { path: 'single.txt' })).content, 'updated')
  } finally {
    await reloaded.close()
  }
})

test('overlapping Hosts fail closed, other roots remain isolated and interrupted requests cannot use previous permissions', async (t) => {
  const a = await setup(t)
  const b = await setup(t)
  const rt = new Runtime(a.config(), host)
  const other = new Runtime(b.config(['src']), host)
  try {
    assert.throws(() => new Runtime(a.config([], 'conflict'), host), { code: 'BUSY' })
    assert.equal((await inspect(b.root, { path: 'single.txt' })).content, 'single.txt')
    await assert.rejects(inspect(a.root, { path: 'single.txt' }), { code: 'NOT_FOUND' })
    assert.throws(() => installExclusions([{ root: join(a.root, 'web-plugin') }]), { code: 'BUSY' })
  } finally {
    await rt.close()
    await other.close()
  }
  const release = installExclusions([{ root: a.root, excludedNames: [] }])
  let next = () => {}
  try {
    await assert.rejects(
      file(a.root, 'single.txt', async () => {
        release()
        next = installExclusions([{ root: a.root, excludedNames: ['single.txt'] }])
        release()
        return 'forbidden'
      }),
      { code: 'BINDING_CHANGED' },
    )
    await assert.rejects(inspect(a.root, { path: 'single.txt' }), { code: 'NOT_FOUND' })
  } finally {
    release()
    next()
  }
  assert.equal((await inspect(a.root, { path: 'single.txt' })).content, 'single.txt')
})

test('failed Host initialization releases the root without weakening later policies', async (t) => {
  const { root, config } = await setup(t)
  const rt = new Runtime(config(), host)
  try {
    await rt.call('harness_start_task', {
      mode: 'develop',
      workspace_id: 'proj',
      request_id: 'sample',
      task: 'fixture',
    })
  } finally {
    await rt.close()
  }
  await rename(root, root + '-previous')
  await mkdir(root)
  await writeFile(join(root, 'single.txt'), 'replacement')
  assert.throws(() => new Runtime(config(), host), { code: 'BINDING_CHANGED' })
  assert.equal((await inspect(root, { path: 'single.txt' })).content, 'replacement')
  const next = new Runtime(config(['single.txt'], 'new'), host)
  try {
    await assert.rejects(inspect(root, { path: 'single.txt' }), { code: 'NOT_FOUND' })
  } finally {
    await next.close()
  }
})
