import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const { pluginVersion } = await import('../dist/version.js')
assert.equal(pluginVersion, manifest.version, 'Server and package versions must match')
const expected = new Set(['package.json', 'dist/client.js'])
for (const name of manifest.files) {
  if (name === 'dist') continue
  if (!statSync(name).isDirectory()) expected.add(name)
  else
    for (const file of readdirSync(name, { recursive: true })) {
      if (!/^[a-z0-9-]+\.(?:md|svg)$/.test(file)) throw new Error('Unexpected documentation asset: ' + file)
      expected.add(join(name, file))
    }
}
for (const name of readdirSync('src', { recursive: true })) {
  if (!name.endsWith('.ts')) continue
  const base = join('dist', name.slice(0, -3))
  expected.add(base + '.js')
  expected.add(base + '.d.ts')
}
const [pack] = JSON.parse(
  execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], {
    encoding: 'utf8',
  }),
)
assert.deepEqual(new Set(pack.files.map((file) => file.path)), expected, 'Unexpected package contents')
console.log('Checked package contents:', expected.size, 'files')
