import assert from 'node:assert/strict'
import { mkdtempDisposable, realpath, writeFile, readFile, copyFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { userInfo, tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { projectRoot } from '../test/host/fixture.ts'

if (process.argv.length > 3) throw new Error('Usage: node scripts/fixture-package.ts [package.tgz]')
await using tmp = await mkdtempDisposable(join(await realpath(tmpdir()), 'dot-web-package-'))
const cwd = tmp.path
const fixture = {
  pid: process.pid,
  user: userInfo().username,
  created: new Date(),
  purpose: 'DSH private artifact test',
}
const env = { ...process.env, npm_config_cache: join(cwd, 'empty-npm-cache') }
const tgz = join(cwd, 'fixture.tgz')
if (process.argv[2]) {
  const path = await realpath(process.argv[2])
  if (!path.endsWith('.tgz')) throw Error('Provide the built .tgz')
  await copyFile(path, tgz)
} else {
  const name = execFileSync(
    'npm',
    ['pack', '--offline', '--ignore-scripts', '--pack-destination', cwd, '--silent'],
    {
      cwd: projectRoot,
      encoding: 'utf8',
      env,
    },
  ).trim()
  await copyFile(join(cwd, name), tgz)
}
const bytes = await readFile(tgz)
console.log('SHA-256', createHash('sha256').update(bytes).digest('hex'))
const pkg = JSON.parse(execFileSync('tar', ['-xOzf', tgz, 'package/package.json'], { encoding: 'utf8' }))
const lock = JSON.parse(await readFile(join(projectRoot, 'package-lock.json'), 'utf8'))
assert.equal(lock.lockfileVersion, 3)
assert.equal(pkg.name, 'dot-work-with-dsh')
assert.equal(pkg.version, lock.packages[''].version)
assert.deepEqual(pkg.dependencies, lock.packages[''].dependencies)
const manifest = { private: true, fixture, dependencies: { [pkg.name]: 'file:fixture.tgz' } }
const packages: Record<string, unknown> = {
  '': { dependencies: manifest.dependencies },
  ['node_modules/' + pkg.name]: {
    version: pkg.version,
    resolved: 'file:fixture.tgz',
    integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64'),
    dependencies: pkg.dependencies,
  },
}

// npm install --offline still consults registry metadata for a lone tarball. Repack the npm ci
// production tree into local tarballs and pin their actual bytes in a disposable consumer lock.
const paths = Object.keys(lock.packages).filter((path) => {
  const dep = lock.packages[path]
  if (!path || dep.dev) return false
  if (dep.optional && !existsSync(join(projectRoot, path, 'package.json'))) {
    packages[path] = dep
    return false
  }
  return true
})
const deps = JSON.parse(
  execFileSync(
    'npm',
    ['pack', '--offline', '--ignore-scripts', '--json', ...paths.map((p) => join(projectRoot, p))],
    {
      cwd,
      encoding: 'utf8',
      env,
      maxBuffer: 16 * 1024 * 1024,
    },
  ),
)
assert.equal(deps.length, paths.length)
for (const [i, path] of paths.entries()) {
  const p = lock.packages[path]
  const local = deps[i]
  assert.equal(local.name, path.split('node_modules/').at(-1))
  assert.equal(local.version, p.version, 'Dependency tree disagrees with lockfile. Run npm ci first.')
  packages[path] = { ...p, resolved: 'file:' + local.filename, integrity: local.integrity }
}
await writeFile(join(cwd, 'package.json'), JSON.stringify(manifest))
await writeFile(
  join(cwd, 'package-lock.json'),
  JSON.stringify({ lockfileVersion: 3, requires: true, packages }),
)
execFileSync('npm', ['ci', '--offline', '--no-audit', '--no-fund', '--omit=dev', '--ignore-scripts'], {
  cwd,
  env,
  stdio: 'inherit',
})
if (existsSync(join(cwd, 'node_modules/@deepseek-ai/dsh'))) throw Error('DSH was bundled')
execFileSync(process.execPath, ['--test', 'test/host/web.test.ts', 'test/integration/long-result.test.ts'], {
  cwd: projectRoot,
  env: { ...process.env, DOT_TEST_PACKAGE_DIR: join(cwd, 'node_modules/dot-work-with-dsh') },
  stdio: 'inherit',
})
