import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'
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
      if (!/^[a-z0-9-]+(?:\.en)?\.(?:md|svg)$/.test(file))
        throw new Error('Unexpected documentation asset: ' + file)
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

const documents = new Set([...expected].filter((name) => name.endsWith('.md')))
for (const dir of ['.', 'docs', 'specs', '.github']) {
  for (const path of readdirSync(dir, { recursive: dir !== '.' })) {
    if (!path.endsWith('.md')) continue
    const file = join(dir, path)
    if (dir !== '.github') assert(expected.has(file), 'Missing from package: ' + file)
    documents.add(file)
  }
}
for (const file of documents) {
  const en = file.endsWith('.en.md')
  const other = en ? file.replace(/\.en\.md$/, '.md') : file.replace(/\.md$/, '.en.md')
  const text = readFileSync(file, 'utf8')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/^```[^\n]*\n[\s\S]*?^```/gm, '')
  const toggle = en
    ? '[中文](' + basename(other) + ') · English'
    : '中文 · [English](' + basename(other) + ')'
  assert(
    documents.has(other) &&
      text
        .split('\n')
        .slice(0, 4)
        .some((line) => line.startsWith(toggle)),
    'Missing language switch: ' + file,
  )
  for (const [, link] of text.slice(text.indexOf(toggle) + toggle.length).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:\/\//.test(link)) continue
    const [relative, anchor] = decodeURIComponent(link).split('#')
    const target = relative ? join(file, '..', relative) : file
    assert(expected.has(target) || documents.has(target), file + ' missing ' + target)
    if (/\.(md|svg|png)$/.test(target))
      assert.equal(/\.en\.(md|svg|png)$/.test(target), en, file + ' changes language at ' + target)
    if (!anchor) continue
    const source = readFileSync(target, 'utf8')
    const headings = Array.from(source.matchAll(/^#+ (.+)$/gm), ([, title]) =>
      title
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, '')
        .replaceAll(' ', '-'),
    )
    assert(
      source.includes('id="' + anchor + '"') || headings.includes(anchor),
      file + ' missing anchor ' + link,
    )
  }
}
console.log('Verified language switches and links:', documents.size, 'documents')
