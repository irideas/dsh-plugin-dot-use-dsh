import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempDisposable, realpath, mkdir, stat, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readConfig } from '../../src/policy/config.ts'

test('bootstrap generates an isolated profile with dispatch paused without leaking or replacing credentials', async () => {
  await using tmp = await mkdtempDisposable(join(await realpath(tmpdir()), 'dot-setup-'))
  const root = join(tmp.path, 'project')
  const dir = join(tmp.path, 'private')
  await mkdir(root)
  const run = (path: string, port = '19661') =>
    spawnSync(
      process.execPath,
      ['scripts/setup.mjs', '--dir', path, '--workspace', root, '--id', 'example', '--port', port],
      { encoding: 'utf8' },
    )
  assert.notEqual(run(join(root, 'settings')).status, 0)
  assert.notEqual(run(dir, '65536').status, 0)
  const result = run(dir)
  assert.equal(result.status, 0, result.stderr)
  const config = readConfig(join(dir, 'config.json'))!
  assert.equal(config.workspaceBindings[0].kind, 'workspace')
  assert.equal(config.admission, false)
  assert.equal(config.events?.mode, 'internal')
  const token = join(dir, 'mcp-token')
  const value = (await readFile(token, 'utf8')).trim()
  assert.match(value, /^[a-f0-9]{64}$/)
  assert.equal((await stat(token)).mode & 0o777, 0o600)
  assert.equal((await stat(dir)).mode & 0o777, 0o700)
  assert(!JSON.stringify([result.stdout, result.stderr, config]).includes(value))
  assert.notEqual(run(dir).status, 0)
  assert.equal((await readFile(token, 'utf8')).trim(), value)
})
