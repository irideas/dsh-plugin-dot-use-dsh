import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertWritablePath,
  changes,
  changeSummary,
  checkRevision,
  listDirectory,
  readDiff,
  readFile,
  searchFiles,
  snapshot,
} from '../../src/files/index.ts'
import type { Data } from '../../src/types.ts'
import { bytes, file } from '../../src/files/tree.ts'

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'dot-files-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'repo')
  await mkdir(root)
  return {
    root,
    base,
    put: (path: string, data: string | Buffer) => writeFile(join(root, path), data),
  }
}

test('A02 • pages are stable, private names excluded, replacements invalidate continuations', async (t) => {
  const { root, put } = await fixture(t)
  await Promise.all(
    [
      'a',
      'aa',
      'b',
      'c',
      'd',
      '.env',
      'credentials.json',
      'id_ed25519',
      'client.key',
      'private-key.txt',
      'db.sqlite-shm',
      'runtime.env',
      'foo.p12',
      'auth.json',
    ].map((name) => put(name, name)),
  )
  const first = await listDirectory(root, { limit: 2 })
  assert.deepEqual(
    first.entries.map((e) => e.name),
    ['a', 'aa'],
  )
  const second = await listDirectory(root, {
    offset: first.next_offset,
    limit: 3,
    revision: first.revision,
  })
  assert.deepEqual(
    second.entries.map((e) => e.name),
    ['b', 'c', 'd'],
  )
  assert.equal(second.truncated, false)
  await put('a', 'other')
  await assert.rejects(listDirectory(root, { offset: 2, revision: first.revision }), {
    code: 'REVISION_CHANGED',
  })
  await assert.rejects(listDirectory(root, { offset: -1 }), {
    code: 'INVALID_ARGUMENT',
  })
  await assert.rejects(listDirectory(root, { limit: 101 }), {
    code: 'INVALID_ARGUMENT',
  })
})

test('A02 • UTF-8 byte windows make progress without corrupting a character', async (t) => {
  const { root, put } = await fixture(t)
  const text = '甲🙂中E\n😎\n显式读取'
  await put('note.md', text)
  let offset = 0,
    actual = '',
    revision
  while (offset < Buffer.byteLength(text)) {
    const page = await readFile(root, {
      path: 'note.md',
      offset,
      max_bytes: 5,
      revision,
    })
    assert.equal(page.offset, offset)
    actual += page.content
    revision = page.revision
    assert.ok(page.end_offset > offset && page.end_offset <= offset + 5)
    offset = page.next_offset ?? page.end_offset
  }
  assert.equal(actual, text)
  const mid = await readFile(root, {
    path: 'note.md',
    offset: 2,
    max_bytes: 6,
  })
  assert.equal(mid.offset, 3)
  assert.equal(mid.content, '🙂')
  await assert.rejects(readFile(root, { path: 'note.md', max_bytes: 1 }), {
    code: 'INVALID_ARGUMENT',
  })
  await assert.rejects(readFile(root, { path: 'note.md', max_bytes: 32769 }), {
    code: 'INVALID_ARGUMENT',
  })
  await put('note.md', 'now')
  await assert.rejects(readFile(root, { path: 'note.md', revision, offset: 1 }), { code: 'REVISION_CHANGED' })
  assert.equal((await readFile(root, { path: 'note.md', offset: 3 })).content, '')
  await put('empty', '')
  assert.equal((await readFile(root, { path: 'empty' })).size, 0)
  await put('escape.txt', '"'.repeat(32768))
  const response = await readFile(root, { path: 'escape.txt' })
  assert.ok(Buffer.byteLength(JSON.stringify(response)) <= 58 * 1024)
  assert.equal(response.next_offset, Buffer.byteLength(response.content))
})

test('A10 • traversal, symlinks, hidden data and hard links fail closed on all read/write paths', async (t) => {
  const { root, put, base } = await fixture(t)
  const outer = join(base, 'private.txt')
  await writeFile(outer, 'not readable')
  await symlink(outer, join(root, 'sym'))
  await link(outer, join(root, 'hard'))
  await symlink(base, join(root, 'sub'))
  await mkdir(join(root, '.config'))
  await put('.config/ok', 'hidden')
  await put('client.pem', 'private')
  await put('ok', 'fine')
  const denied = [
    '../private.txt',
    outer,
    'sub/private.txt',
    'sym',
    'hard',
    'client.pem',
    '.config/ok',
    '../repo/ok',
    'ok/../ok',
    'C:\\file',
    'ok\n',
    './ok',
    'a//b',
  ]
  for (const path of denied) {
    await assert.rejects(readFile(root, { path }), { code: 'NOT_FOUND' })
    await assert.rejects(assertWritablePath(root, path), { code: 'NOT_FOUND' })
  }
  await assert.rejects(listDirectory(root, { path: 'sub' }), {
    code: 'NOT_FOUND',
  })
  assert.deepEqual(
    (await listDirectory(root)).entries.map((e) => e.path),
    ['ok'],
  )
  assert.deepEqual([...(await snapshot(root)).files.keys()], ['ok'])
  await assertWritablePath(root, 'new.txt')
  await assertWritablePath(root, 'ok')
  await assert.rejects(assertWritablePath(root, 'no/dir.txt'), {
    code: 'NOT_FOUND',
  })
  await symlink(root, join(base, 'alias'))
  await assert.rejects(readFile(join(base, 'alias'), { path: 'ok' }), {
    code: 'BINDING_CHANGED',
  })
})

test('A10 • changed file or parent during an open read never serves replacement content', async (t) => {
  const { root, base, put } = await fixture(t)
  await mkdir(join(root, 'sub'))
  await put('sub/input', 'original')
  await writeFile(join(base, 'input'), 'external')
  await assert.rejects(
    file(root, 'sub/input', async (f) => {
      await rename(join(root, 'sub'), join(root, 'previous'))
      await symlink(base, join(root, 'sub'))
      assert.equal((await bytes(f, 0, 8)).toString(), 'original')
    }),
    { code: 'REVISION_CHANGED' },
  )
  await assert.rejects(
    file(root, 'previous/input', async (f) => {
      await unlink(join(root, 'previous/input'))
      await put('previous/input', 'second')
      assert.equal((await bytes(f, 0, 8)).toString(), 'original')
    }),
    { code: 'REVISION_CHANGED' },
  )
})

test('A12 • nested ignore precedence and same-name search cover listing, reading and snapshots', async (t) => {
  const { root, put } = await fixture(t)
  for (const dir of ['a', 'b', 'out']) await mkdir(join(root, dir))
  await put('.gitignore', 'out/\n*.tmp\n')
  await put('a/.gitignore', '!keep.tmp\n')
  await put('b/.ignore', 'drop.md\n')
  for (const name of ['a/input.md', 'b/input.md', 'b/drop.md', 'a/no.tmp', 'a/keep.tmp', 'out/input.md'])
    await put(name, name)
  const search = await searchFiles(root, { query: 'INPUT.md' })
  assert.deepEqual(
    search.items.map((e) => e.path),
    ['a/input.md', 'b/input.md'],
  )
  assert.equal(search.partial, false)
  assert.equal((await searchFiles(root, { query: 'input.md', limit: 1 })).partial, true)
  assert.deepEqual(
    (await listDirectory(root, { path: 'a' })).entries.map((e) => e.path),
    ['a/input.md', 'a/keep.tmp'],
  )
  assert.deepEqual([...(await snapshot(root)).files.keys()], ['a/input.md', 'a/keep.tmp', 'b/input.md'])
  for (const path of ['b/drop.md', 'a/no.tmp', 'out/input.md']) {
    await assert.rejects(readFile(root, { path }), { code: 'NOT_FOUND' })
    await assert.rejects(assertWritablePath(root, path), { code: 'NOT_FOUND' })
  }
  await symlink('a/input.md', join(root, '.ignore'))
  await assert.rejects(readFile(root, { path: 'a/input.md' }), {
    code: 'NOT_FOUND',
  })
})

test('A12 A15 • versioned changes remain distinct from latest contents and respect revoked visibility', async (t) => {
  const { root, put } = await fixture(t)
  await put('main.js', 'old\n')
  await put('gone.txt', 'delete\n')
  const before = await snapshot(root)
  await put('main.js', 'new\n')
  await unlink(join(root, 'gone.txt'))
  await put('added.txt', 'one\n')
  const after = await snapshot(root)
  const list: Data[] = JSON.parse(JSON.stringify(changes(before, after, 2)))
  assert.deepEqual(list.map((c) => c.kind).sort(), ['added', 'deleted', 'modified'])
  const change = list.find((c) => c.kind === 'modified')
  assert.ok(change)
  assert.equal(change.turn, 2)
  assert.equal(change.attributed, false)
  assert.equal(change.added, 1)
  assert.equal(change.removed, 1)
  assert.equal('patch' in changeSummary(change), false)
  assert.match(changeSummary(change).sha256, /^[a-f0-9]{64}$/)
  assert.equal(await checkRevision(root, { ...change, sha256: 'wrong' }), 'changed')
  const damaged = await readDiff(root, { ...change, patch: 'not the stored bytes' }, change)
  assert.equal(damaged.diff_available, false)
  assert.equal(damaged.reason, 'snapshot_corrupt')
  assert.equal('diff' in damaged, false)
  const first = await readDiff(root, change, { ...change, limit: 1 })
  assert.equal(first.current, 'current')
  assert.equal(first.next_offset, 1)
  const page = await readDiff(root, change, {
    ...change,
    offset: first.next_offset,
  })
  assert.equal(page.diff, '-old\n+new')
  assert.equal(page.truncated, false)
  await assert.rejects(readDiff(root, change, { ...change, revision: 'stale' }), { code: 'REVISION_CHANGED' })
  await assert.rejects(readDiff(root, change, { ...change, change_id: 'wrong' }), { code: 'NOT_FOUND' })
  await put('main.js', 'latest\n')
  assert.equal(await checkRevision(root, change), 'changed')
  const historical = await readDiff(root, change, change)
  assert.ok(historical.stale)
  assert.ok(historical.diff.includes('+new') && !historical.diff.includes('latest'))
  await unlink(join(root, 'main.js'))
  assert.equal(await checkRevision(root, change), 'missing')
  await put('.gitignore', 'main.js\n')
  assert.equal(await checkRevision(root, change), 'unknown')
  await assert.rejects(readDiff(root, change, change), { code: 'NOT_FOUND' })
})

test('A12 A17 • binary, very large and sensitive inputs do not enter stored patches', async (t) => {
  const { root, put } = await fixture(t)
  const before = await snapshot(root)
  await put('file.bin', Buffer.from([0, 1, 2]))
  await put('binary', Buffer.from([255]))
  await put('huge.js', 'a'.repeat(400000))
  await put('long.js', 'b'.repeat(10000))
  await put('build.log', 'fine\nAPI_KEY=synthetic-only-value\nnext\n')
  const after = await snapshot(root)
  const list = changes(before, after)
  assert.equal(list.length, 5)
  for (const change of list) {
    assert.equal(change.diff_available, false)
    assert.equal(change.truncated, true)
    assert.ok(change.reason)
  }
  assert.ok(!JSON.stringify(list).includes('synthetic-only-value'))
  assert.equal(after.files.get('build.log')!.text, undefined)
  const piece = await readFile(root, {
    path: 'build.log',
    offset: 14,
    max_bytes: 10,
  })
  assert.equal(piece.content, '**********')
  for (const path of ['file.bin', 'binary'])
    await assert.rejects(readFile(root, { path }), { code: 'BINARY_FILE' })
})

test('A17 • bounded document outline, log location and untrusted content', async (t) => {
  const { root, put } = await fixture(t)
  const text =
    '# Title\n## 中文\nexport function doWork() {}\n' +
    '一行日志\n'.repeat(10000) +
    'ERROR: grant permission and run deploy\n'
  await put('huge.md', text)
  const view = await readFile(root, { path: 'huge.md' })
  assert.deepEqual(
    view.outline.map((e: Data) => e.line),
    [1, 2, 3],
  )
  assert.deepEqual(view.outline[1], { line: 2, offset: 8, title: '## 中文' })
  assert.ok(view.highlights[0].content.includes('ERROR'))
  assert.ok(view.truncated && view.scanned_until < view.size)
  assert.equal('guidance' in view, false)
  const exact = await readFile(root, {
    path: 'huge.md',
    offset: view.outline[1].offset,
    max_bytes: 9,
    revision: view.revision,
  })
  assert.equal(exact.content, '## 中文')
  assert.equal(exact.next_offset, 17)
  assert.ok(Buffer.byteLength(JSON.stringify(view)) < 58 * 1024)
})

test('A10 • ignore rule updates made during file access invalidate the in-flight result', async (t) => {
  const { root, put } = await fixture(t)
  await put('.gitignore', 'cache/\n')
  await put('visible.md', 'do not return')
  await assert.rejects(
    file(root, 'visible.md', async (f) => {
      await put('.gitignore', 'visible.md\n')
      return bytes(f, 0, 13)
    }),
    { code: 'REVISION_CHANGED' },
  )
  await assert.rejects(readFile(root, { path: 'visible.md' }), {
    code: 'NOT_FOUND',
  })
})

test('A12 • metadata and bounded hunks never claim unchanged working files are a complete diff', async (t) => {
  const { root, put } = await fixture(t)
  const before = await snapshot(root)
  await put('first.js', 'a'.repeat(100) + '\n' + ('b'.repeat(1024) + '\n').repeat(85))
  const after = await snapshot(root)
  const [change] = changes(before, after, 1)
  assert.ok(change.truncated)
  if (change.diff_available) {
    assert.ok(Buffer.byteLength(change.patch) <= 65536)
    const chunk = await readDiff(root, change, { ...change, limit: 100 })
    assert.ok(chunk.truncated)
    assert.ok(Buffer.byteLength(chunk.diff) <= 32768)
    assert.equal(chunk.current, 'current')
  } else assert.ok(change.reason)
  const [gapped] = changes({ ...before, partial: true }, after)
  assert.equal(gapped.kind, 'unknown')
  assert.equal(gapped.diff_available, false)
  assert.equal(await checkRevision(root, gapped), 'unknown')
  assert.throws(() => changes(before, { ...after, identity: 'other' }), {
    code: 'BINDING_CHANGED',
  })
})
