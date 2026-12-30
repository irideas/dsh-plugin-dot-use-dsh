import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdtemp, open, realpath, rm, type FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize } from 'node:path'
import { promisify } from 'node:util'
import { Fault, type Data } from '../types.ts'
import { redact } from '../redact.ts'
import { checkRoot, type Pin } from './files.ts'
import { stageSources } from './snapshot.ts'

const pinnedDigest = 'e558e7f31811376b68a779eed6c64fc7b516823883954345e563263b67fac21e'

function unavailable(reason: string): never {
  throw new Fault('HOST_UNAVAILABLE', reason, { sandbox_reason: reason })
}

export function bwrapConfig(env: NodeJS.ProcessEnv, entry?: string) {
  const installed = entry?.match(/^(.*\/node_modules)\/(?:@deepseek-ai\/dsh\/lib\/bin\.js|\.bin\/dsh)$/)
  const executable = env.DOT_USE_DSH_BWRAP ?? (installed && installed[1] + '/.bin/bwrap')
  if (
    !executable ||
    !isAbsolute(executable) ||
    normalize(executable) !== executable ||
    /[\x00-\x1f\x7f]/.test(executable)
  )
    unavailable('BWRAP_PATH_INVALID')
  const digest = env.DOT_USE_DSH_BWRAP_SHA256 ?? pinnedDigest
  if (!/^[a-f0-9]{64}$/i.test(digest)) unavailable('BWRAP_DIGEST_INVALID')
  return { executable, digest: digest.toLowerCase() }
}

export async function openBwrap({ executable, digest }: ReturnType<typeof bwrapConfig>): Promise<FileHandle> {
  const file = await open(executable, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(
    () => unavailable('BWRAP_UNAVAILABLE'),
  )
  try {
    const s = await file.stat()
    if (
      !s.isFile() ||
      s.uid !== 0 ||
      !(s.mode & 0o111) ||
      s.mode & 0o6022 ||
      !s.size ||
      s.size > 1024 * 1024 ||
      createHash('sha256')
        .update(await file.readFile())
        .digest('hex') !== digest
    )
      unavailable('BWRAP_NOT_TRUSTED')
    return file
  } catch (error) {
    await file.close()
    if (error instanceof Fault) throw error
    unavailable('BWRAP_UNAVAILABLE')
  }
}

export function npmRoot(cli: string) {
  const bin = dirname(cli)
  const root = dirname(bin)
  if (
    !isAbsolute(cli) ||
    basename(cli) !== 'npm-cli.js' ||
    basename(bin) !== 'bin' ||
    basename(root) !== 'npm'
  )
    unavailable('NODE_TOOLS_UNAVAILABLE')
  return root
}

const clean = {
  PATH: '/usr/local/bin:/usr/bin:/bin',
  LANG: 'C',
  HOME: '/tmp',
  TMPDIR: '/tmp',
  npm_config_offline: 'true',
  npm_config_audit: 'false',
  npm_config_update_notifier: 'false',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  NODE_OPTIONS: '--max-old-space-size=256',
}
async function limits() {
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.())
    throw new Fault('HOST_UNAVAILABLE')
  // Linux RLIMIT_NPROC accounts for every thread of the real UID across the host.
  const { stdout } = await promisify(execFile)(
    '/usr/bin/ps',
    ['-U', String(process.getuid()), '-L', '-o', 'lwp='],
    { env: clean, timeout: 2000 },
  )
  const threads = stdout.trim().split(/\s+/).length
  if (!threads || threads > 8192) throw new Fault('HOST_UNAVAILABLE')
  return [
    '--cpu=15',
    '--fsize=33554432',
    '--nofile=128',
    '--core=0',
    '--as=3221225472',
    '--nproc=' + (threads + 80),
  ]
}

function args(source: string, command: string, node: string, npm: string) {
  return [
    '--unshare-all',
    '--unshare-user',
    '--unshare-net',
    '--unshare-pid',
    '--die-with-parent',
    '--new-session',
    '--cap-drop',
    'ALL',
    '--ro-bind',
    '/usr/bin',
    '/usr/bin',
    '--ro-bind',
    '/usr/lib64',
    '/usr/lib64',
    '--symlink',
    'usr/lib64',
    '/lib64',
    '--symlink',
    'usr/bin',
    '/bin',
    '--ro-bind',
    '/usr/libexec/git-core',
    '/usr/libexec/git-core',
    '--ro-bind',
    '/usr/share/git-core/templates',
    '/usr/share/git-core/templates',
    '--ro-bind',
    node,
    '/usr/local/bin/node',
    '--ro-bind',
    npm,
    '/usr/local/lib/npm',
    '--symlink',
    '../lib/npm/bin/npm-cli.js',
    '/usr/local/bin/npm',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    '--tmpfs',
    '/work',
    '--ro-bind',
    source,
    '/src',
    '--chdir',
    '/work',
    '--',
    '/bin/sh',
    '-ec',
    'cp -R /src/. /work && exec /bin/sh -c "$1"',
    'dot-work',
    command,
  ]
}

function execute(fd: number, argv: string[], signal: AbortSignal, authorize: () => void): Promise<Data> {
  signal.throwIfAborted()
  authorize()
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/prlimit', argv, {
      env: clean,
      cwd: '/',
      stdio: ['ignore', 'pipe', 'pipe', fd],
    })
    let failure: unknown,
      count = 0
    const out: Buffer[] = [],
      err: Buffer[] = []
    const halt = (error: unknown) => {
      failure ??= error
      child.kill('SIGKILL')
    }
    const abort = () => halt(signal.reason)
    const check = setInterval(() => {
      try {
        authorize()
      } catch (e) {
        halt(e)
      }
    }, 200)
    const deadline = setTimeout(() => halt(new Fault('LIMIT_EXCEEDED')), 30000)
    signal.addEventListener('abort', abort, { once: true })
    function read(dest: Buffer[], chunk: Buffer) {
      count += chunk.length
      if (count > 131072) halt(new Fault('LIMIT_EXCEEDED'))
      else dest.push(chunk)
    }
    child.stdout!.on('data', (b) => read(out, b))
    child.stderr!.on('data', (b) => read(err, b))
    child.on('error', () => {
      failure ??= new Fault('HOST_UNAVAILABLE')
    })
    child.once('close', (exit_code) => {
      clearTimeout(deadline)
      clearInterval(check)
      signal.removeEventListener('abort', abort)
      if (failure) return reject(failure)
      const stderr = Buffer.concat(err).toString()
      if (exit_code === null || /^(?:bwrap|prlimit):/.test(stderr))
        return reject(new Fault('HOST_UNAVAILABLE'))
      const stdout = Buffer.concat(out).toString()
      resolve({
        kind: 'isolated_shell',
        exit_code,
        stdout: redact(stdout).slice(0, 8000),
        stderr: redact(stderr).slice(0, 8000),
        truncated: stdout.length > 8000 || stderr.length > 8000,
        persisted: false,
      })
    })
  })
}
let busy = false
export async function runShell(
  pin: Pin,
  command: string,
  cwd: string,
  signal: AbortSignal,
  authorize: () => void,
): Promise<Data> {
  if (!command.trim() || command.includes('\0') || Buffer.byteLength(command) > 8192)
    throw new Fault('INVALID_ARGUMENT')
  if (busy) throw new Fault('BUSY')
  busy = true
  try {
    signal.throwIfAborted()
    authorize()
    await checkRoot(pin)
    const resourceLimits = await limits()
    await using bwrap = await openBwrap(bwrapConfig(process.env, process.argv[1]))
    const [node, cli] = await Promise.all([
      realpath(process.execPath),
      realpath(join(dirname(process.execPath), 'npm')),
    ]).catch(() => unavailable('NODE_TOOLS_UNAVAILABLE'))
    const npm = npmRoot(cli)
    const dir = await mkdtemp('/tmp/dot-use-dsh-engineering-')
    try {
      const snapshot = await stageSources(pin, cwd, dir, signal, authorize)
      await checkRoot(pin)
      // prlimit must exec the same inode whose ownership and digest were checked above.
      const receipt = await execute(
        bwrap.fd,
        [...resourceLimits, '--', '/proc/self/fd/3', ...args(dir, command, node, npm)],
        signal,
        authorize,
      )
      authorize()
      await checkRoot(pin)
      return { ...receipt, snapshot }
    } finally {
      await rm(dir, { force: true, recursive: true })
    }
  } finally {
    busy = false
  }
}
