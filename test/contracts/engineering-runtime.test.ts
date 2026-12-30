import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bwrapConfig, npmRoot, openBwrap } from '../../src/guard/engineering.ts'

const entry = '/test/install/node_modules/@deepseek-ai/dsh/lib/bin.js'
const pin = 'e558e7f31811376b68a779eed6c64fc7b516823883954345e563263b67fac21e'

test('sandbox defaults are pinned to the launching CLI installation, never PATH or a workspace', () => {
  for (const cli of [entry, '/test/install/node_modules/.bin/dsh']) {
    assert.deepEqual(bwrapConfig({ PATH: '/test/other/bin', HOME: '/test/other' }, cli), {
      executable: '/test/install/node_modules/.bin/bwrap',
      digest: pin,
    })
  }
  for (const cli of [
    undefined,
    './node_modules/.bin/dsh',
    '/test/runner.js',
    '/test/dsh/lib/bin.js',
    '/test/other/node_modules/.bin/node',
  ]) {
    assert.throws(() => bwrapConfig({}, cli), { code: 'HOST_UNAVAILABLE', message: 'BWRAP_PATH_INVALID' })
  }
})

test('operator overrides must select a normalized absolute executable and a pinned SHA-256', () => {
  assert.deepEqual(
    bwrapConfig({ DOT_USE_DSH_BWRAP: '/usr/bin/bwrap', DOT_USE_DSH_BWRAP_SHA256: 'A'.repeat(64) }, entry),
    {
      executable: '/usr/bin/bwrap',
      digest: 'a'.repeat(64),
    },
  )
  assert.equal(bwrapConfig({ DOT_USE_DSH_BWRAP: '/usr/bin/bwrap' }).digest, pin)
  for (const path of ['', 'bwrap', './bwrap', '../bin/bwrap', '/test/../bin/bwrap', '/test/bin/bwrap\n']) {
    assert.throws(() => bwrapConfig({ DOT_USE_DSH_BWRAP: path }, entry), {
      code: 'HOST_UNAVAILABLE',
      message: 'BWRAP_PATH_INVALID',
    })
  }
  for (const value of ['', 'abcd', 'Z'.repeat(64), pin + '0']) {
    assert.throws(() => bwrapConfig({ DOT_USE_DSH_BWRAP_SHA256: value }, entry), {
      code: 'HOST_UNAVAILABLE',
      message: 'BWRAP_DIGEST_INVALID',
    })
  }
})

test('untrusted executable, missing binary, symlink and directory all fail closed', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'dot-sandbox-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const executable = join(root, 'binary')
  const file = 'not an executable'
  const digest = createHash('sha256').update(file).digest('hex')
  await assert.rejects(openBwrap({ executable, digest }), {
    code: 'HOST_UNAVAILABLE',
    message: 'BWRAP_UNAVAILABLE',
  })
  await writeFile(executable, file, { mode: 0o600 })
  await assert.rejects(openBwrap({ executable, digest }), {
    code: 'HOST_UNAVAILABLE',
    message: 'BWRAP_NOT_TRUSTED',
  })
  await assert.rejects(openBwrap({ executable: root, digest }), {
    code: 'HOST_UNAVAILABLE',
    message: 'BWRAP_NOT_TRUSTED',
  })
  const link = join(root, 'symlink')
  await symlink(executable, link)
  await assert.rejects(openBwrap({ executable: link, digest }), {
    code: 'HOST_UNAVAILABLE',
    message: 'BWRAP_UNAVAILABLE',
  })
})

test('only a resolved npm package directory may be mounted', () => {
  const root = '/test/node-version/lib/node_modules/npm'
  assert.equal(npmRoot(root + '/bin/npm-cli.js'), root)
  for (const cli of [
    '/test/bin/npm',
    '/test/not-npm/bin/npm-cli.js',
    'npm/bin/npm-cli.js',
    '/test/npm/bin/other.js',
  ]) {
    assert.throws(() => npmRoot(cli), { code: 'HOST_UNAVAILABLE', message: 'NODE_TOOLS_UNAVAILABLE' })
  }
})
