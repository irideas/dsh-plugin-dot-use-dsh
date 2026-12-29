import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

export const clientVersion = '0.0.23'
const tag = 'v' + clientVersion
const maxSize = 64 * 1024 * 1024
const run = promisify(execFile)

// Release ZIP hashes from SHA256SUMS.txt; the second pin is for the extracted executable.
const pins: Record<string, { archive: string; binary: string }> = {
  'darwin-arm64': {
    archive: '945de1baef2786169f61ea487e6ba5d97ceaa675fa4d4be6f96908eba70232e7',
    binary: '3f155c955bc34a52bcb4bca567396d82838c69b68ecf6e89c4657008b6900eb7',
  },
  'darwin-amd64': {
    archive: '26de56db159b428c583e29ddeaf5fdce29847c42bf9cd3b2e05c33ff9fdf11ee',
    binary: '370460371b4b6cc9581dce4a6e077741762f63ea3d9bfbb5c256fb48204d9876',
  },
  'linux-amd64': {
    archive: 'efec9415c4a565f569d93cb535782428bf53d0ec9566afbb80a352e8525c192f',
    binary: '6e70d8b256390aa4b7382a5a621eb48450e96606700c43e1afa438539c8dd906',
  },
  'linux-arm64': {
    archive: 'eb2613d8d6dbcfdb6ed1babf9e7cedb031a4294e9ebddeead74b59621a06787a',
    binary: 'e1377314e2488f8a51a5a27243f380164c2b92a40e1ae34e1f1a9b4908c4ff49',
  },
}
const target = process.platform + '-' + (process.arch === 'x64' ? 'amd64' : process.arch)
const trusted = pins[target]

type Options = { root: string; existing?: string; proxy?: string; onProgress?: (state: string) => void }
class InstallError extends Error {
  readonly code: string
  constructor(reason: string) {
    super('TUNNEL_CLIENT_' + reason)
    this.code = this.message
  }
}
const reject = (reason: string): never => {
  throw new InstallError(reason)
}
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const flight = new Map<string, Promise<string>>()

function absolute(path: string) {
  if (
    typeof path !== 'string' ||
    !isAbsolute(path) ||
    resolve(path) !== path ||
    path === '/' ||
    /[\x00-\x1f\x7f]/.test(path)
  )
    reject('UNSAFE_PATH')
}

async function directory(path: string, privateOnly = true) {
  const stat = await lstat(path)
  if (
    !stat.isDirectory() ||
    (await realpath(path)) !== path ||
    (privateOnly
      ? stat.uid !== process.getuid!() || (stat.mode & 0o777) !== 0o700
      : (stat.uid !== 0 && stat.uid !== process.getuid!()) || stat.mode & 0o022)
  )
    reject('UNSAFE_PATH')
  return [stat.dev, stat.ino].join(':')
}

export async function verified(file: string, cached: boolean) {
  if (!trusted) reject('UNSUPPORTED_PLATFORM')
  absolute(file)
  const root = dirname(file)
  const identity = await directory(root, cached)
  await using handle = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => reject('UNTRUSTED'))
  const st = await handle.stat({ bigint: true })
  if (
    !st.isFile() ||
    st.nlink !== 1n ||
    (Number(st.uid) !== process.getuid!() && (cached || st.uid !== 0n)) ||
    st.size < 1n ||
    st.size > BigInt(maxSize) ||
    st.mode & 0o6022n ||
    (cached && (st.mode & 0o777n) !== 0o700n)
  )
    reject('UNTRUSTED')
  await access(file, constants.X_OK).catch(() => reject('UNTRUSTED'))
  if (hash(await handle.readFile()) !== trusted.binary) reject('CHECKSUM')
  const current = await lstat(file, { bigint: true })
  if (
    current.dev !== st.dev ||
    current.ino !== st.ino ||
    current.ctimeNs !== st.ctimeNs ||
    (await directory(root, cached)) !== identity
  )
    reject('UNTRUSTED')
  return file
}

function network(proxy?: string) {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C' }
  if (proxy !== undefined) {
    const match = typeof proxy === 'string' && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(proxy)
    if (!match || Number(match[1]) > 65535) reject('INVALID_PROXY')
    env.https_proxy = proxy
  } else {
    for (const name of ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']) {
      const value = process.env[name] ?? process.env[name.toUpperCase()]
      if (value !== undefined) env[name] = value
    }
  }
  return env
}

async function download(
  dir: string,
  env: NodeJS.ProcessEnv,
  progress: (state: string) => void,
  guard: () => Promise<void>,
) {
  const name = 'tunnel-client-' + tag + '-' + target + '.zip'
  progress('downloading')
  const archive = await run(
    '/usr/bin/curl',
    [
      '--disable',
      '--proto',
      '=https',
      '--proto-redir',
      '=https',
      '--max-redirs',
      '5',
      '--connect-timeout',
      '15',
      '--max-time',
      '180',
      '--max-filesize',
      String(maxSize),
      '-fsSL',
      'https://github.com/openai/tunnel-client/releases/download/' + tag + '/' + name,
    ],
    { env, cwd: dir, encoding: 'buffer', maxBuffer: maxSize, timeout: 185000 },
  ).catch(() => reject('DOWNLOAD_FAILED'))
  progress('verifying')
  if (hash(archive.stdout) !== trusted.archive) reject('CHECKSUM')
  await guard()
  const zip = join(dir, name)
  await writeFile(zip, archive.stdout, { mode: 0o600, flag: 'wx' })
  progress('extracting')
  for (const member of ['tunnel-client', 'LICENSE', 'NOTICE']) {
    await guard()
    const { stdout } = await run('/usr/bin/unzip', ['-p', name, member], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C' },
      cwd: dir,
      encoding: 'buffer',
      maxBuffer: maxSize,
      timeout: 30000,
    }).catch(() => reject('EXTRACT_FAILED'))
    const program = member === 'tunnel-client'
    if (program && hash(stdout) !== trusted.binary) reject('CHECKSUM')
    await guard()
    await writeFile(join(dir, member), stdout, { mode: program ? 0o700 : 0o600, flag: 'wx' })
  }
  await guard()
  await unlink(zip)
}

async function install(root: string, env: NodeJS.ProcessEnv, progress: (state: string) => void) {
  if ((await realpath(dirname(root))) !== dirname(root)) reject('UNSAFE_PATH')
  await mkdir(root, { mode: 0o700 }).catch((e) => {
    if (e.code !== 'EEXIST') throw e
  })
  const identity = await directory(root)
  const version = join(root, tag + '-' + target)
  const executable = join(version, 'tunnel-client')
  const cached = await lstat(version).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (cached) return verified(executable, true)
  const temp = await mkdtemp(join(root, '.install-'))
  const staging = await directory(temp)
  const unchanged = async () => (await directory(root)) === identity && (await directory(temp)) === staging
  let installed = false
  try {
    await download(temp, env, progress, async () => {
      if (!(await unchanged())) reject('UNSAFE_PATH')
    })
    if (!(await unchanged())) reject('UNSAFE_PATH')
    try {
      await rename(temp, version)
      installed = true
    } catch (e) {
      // A second DSH process can win the same atomic directory publication.
      if (!['EEXIST', 'ENOTEMPTY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    }
    return await verified(executable, true)
  } finally {
    if (!installed && (await unchanged())) await rm(temp, { recursive: true, force: true })
  }
}

export async function ensureClient(opts: Options): Promise<string> {
  const report = (state: string) => {
    try {
      opts.onProgress?.(state)
    } catch {}
  }
  report('checking')
  try {
    if (!trusted) reject('UNSUPPORTED_PLATFORM')
    const env = network(opts.proxy)
    absolute(opts.root)
    let executable: string
    if (opts.existing !== undefined) executable = await verified(opts.existing, false)
    else {
      const key = JSON.stringify([opts.root, opts.proxy])
      let pending = flight.get(key)
      if (!pending) {
        pending = install(opts.root, env, report).finally(() => flight.delete(key))
        flight.set(key, pending)
      }
      executable = await pending
    }
    report('ready')
    return executable
  } catch (error) {
    report('failed')
    if (error instanceof InstallError) throw error
    return reject('STORAGE')
  }
}
