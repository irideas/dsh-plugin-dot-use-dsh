import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const tag = 'v0.0.23'
const sums = {
  'darwin-arm64': '945de1baef2786169f61ea487e6ba5d97ceaa675fa4d4be6f96908eba70232e7',
  'darwin-amd64': '26de56db159b428c583e29ddeaf5fdce29847c42bf9cd3b2e05c33ff9fdf11ee',
  'linux-amd64': 'efec9415c4a565f569d93cb535782428bf53d0ec9566afbb80a352e8525c192f',
  'linux-arm64': 'eb2613d8d6dbcfdb6ed1babf9e7cedb031a4294e9ebddeead74b59621a06787a',
}
const target = process.platform + '-' + (process.arch === 'x64' ? 'amd64' : process.arch)
if (!Object.hasOwn(sums, target) || process.argv.length !== 3)
  throw new Error('Usage on macOS / Linux arm64 or x64: node scripts/tunnel-download.mjs NEW_DIRECTORY')
const archive = 'tunnel-client-' + tag + '-' + target + '.zip'
const dir = resolve(process.argv[2])
process.umask(0o077)
mkdirSync(dir, { mode: 0o700 })
execFileSync(
  'curl',
  [
    '--disable',
    '--proto',
    '=https',
    '--proto-redir',
    '=https',
    '--max-time',
    '180',
    '-fsSL',
    '-o',
    archive,
    'https://github.com/openai/tunnel-client/releases/download/' + tag + '/' + archive,
  ],
  { cwd: dir },
)
const sha256 = createHash('sha256')
  .update(readFileSync(join(dir, archive)))
  .digest('hex')
if (sums[target] !== sha256) throw new Error('Tunnel client SHA-256 mismatch')
for (const item of ['tunnel-client', 'LICENSE', 'NOTICE']) {
  const content = execFileSync('unzip', ['-p', archive, item], {
    cwd: dir,
    maxBuffer: 64 * 1024 * 1024,
    env: { PATH: '/usr/bin:/bin' },
  })
  writeFileSync(join(dir, item), content, {
    mode: item === 'tunnel-client' ? 0o700 : 0o600,
    flag: 'wx',
  })
}
console.log(
  JSON.stringify({
    target,
    tag,
    sha256,
    executable: join(dir, 'tunnel-client'),
  }),
)
