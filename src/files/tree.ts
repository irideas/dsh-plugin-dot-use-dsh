import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, opendir, realpath, type FileHandle } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import ignore from 'ignore'
import { Fault, type Binding } from '../types.ts'
import { redact } from '../redact.ts'

const darwin = process.platform === 'darwin'
const linux = process.platform === 'linux'
// Darwin O_NOFOLLOW_ANY rejects symlinks in all components and cannot be combined with O_NOFOLLOW.
const flags =
  constants.O_RDONLY |
  constants.O_NONBLOCK |
  constants.O_NOCTTY |
  (darwin ? 0x20000000 : constants.O_NOFOLLOW)
const directoryFlags = flags | constants.O_DIRECTORY
const privateComponent =
  /(?:^|[-_. ])(?:secrets?|credentials?|tokens?|passwords?|passwd|auth|authorized_keys|known_hosts|id_(?:rsa|dsa|ed25519|ecdsa)|private[-_]?keys?|api[-_]?keys?|keystore|keychain|cookies?|node_modules|env)(?:$|[-_. ])|\.(?:pem|der|pfx|p12|p8|key|jks|crt|kdbx|sqlite\d*|db|bak|swp)(?:$|[-.])|~$/iu
const maxDepth = 48

const leases = new Map<string, ReadonlySet<string>>()
const fileKey = (value: string) => (darwin ? value.normalize('NFC').toLowerCase() : value)

/** Bind the first-level deny list to an exclusive workspace root for one Host lifetime. */
export function installExclusions(bindings: Pick<Binding, 'root' | 'excludedNames'>[]) {
  const next = new Map<string, ReadonlySet<string>>()
  for (const { root, excludedNames = [] } of bindings) {
    const key = fileKey(root)
    for (const owner of [...leases.keys(), ...next.keys()]) {
      if (key === owner || key.startsWith(owner + '/') || owner.startsWith(key + '/')) throw new Fault('BUSY')
    }
    next.set(key, new Set(excludedNames.map(fileKey)))
  }
  for (const [root, names] of next) leases.set(root, names)
  return () => {
    for (const [root, names] of next) if (leases.get(root) === names) leases.delete(root)
  }
}

export function digest(input: string | Buffer) {
  return createHash('sha256').update(input).digest('hex')
}

function identity(info: BigIntStats) {
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

export function version(info: BigIntStats) {
  return digest(`${identity(info)}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`)
}

function visible(name: string) {
  return (
    name.length > 0 &&
    !name.startsWith('.') &&
    !/[/\\:\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(name) &&
    !privateComponent.test(name.normalize('NFKC')) &&
    redact(name) === name
  )
}

function components(path: unknown, directory = false): string[] {
  if (directory && (path === '' || path === '.' || path === undefined)) return []
  if (typeof path !== 'string' || Buffer.byteLength(path) > 2048 || !path.isWellFormed())
    throw new Fault('INVALID_ARGUMENT')
  const parts = path.split('/')
  if (!parts.every(visible) || parts.length > maxDepth) throw new Fault('NOT_FOUND')
  return parts
}

type Rules = { base: string; matcher: ignore.Ignore }
type Dir = {
  root: string
  path: string
  device: bigint
  fdPath: string
  rules: Rules[]
  identity: string
}

export async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof Fault) throw e
    throw new Fault('NOT_FOUND')
  }
}

export async function bytes(f: FileHandle, offset: number, length: number) {
  const buf = Buffer.alloc(length)
  let copied = 0
  while (copied < length) {
    const result = await f.read(buf, copied, length - copied, offset + copied)
    if (!result.bytesRead) throw new Fault('REVISION_CHANGED')
    copied += result.bytesRead
  }
  return buf
}

function regular(info: BigIntStats, dir: Dir) {
  return info.dev === dir.device && info.isFile() && info.nlink === 1n && info.size <= Number.MAX_SAFE_INTEGER
}

async function regularHandle<T>(
  dir: Dir,
  name: string,
  fn: (handle: FileHandle, info: BigIntStats) => Promise<T>,
): Promise<T> {
  const path = join(dir.fdPath, name)
  const expected = await lstat(path, { bigint: true })
  if (!regular(expected, dir)) throw new Fault('NOT_FOUND')
  const file = await open(path, flags)
  try {
    const stat = await file.stat({ bigint: true })
    if (!regular(stat, dir) || version(stat) !== version(expected)) throw new Fault('REVISION_CHANGED')
    const result = await fn(file, stat)
    if (
      version(await file.stat({ bigint: true })) !== version(stat) ||
      version(await lstat(path, { bigint: true })) !== version(stat)
    )
      throw new Fault('REVISION_CHANGED')
    return result
  } finally {
    await file.close()
  }
}

async function ruleSet(dir: Dir) {
  const matcher = ignore({ ignorecase: darwin })
  const revisions = new Map<string, string>()
  for (const file of ['.gitignore', '.ignore']) {
    const info = await lstat(join(dir.fdPath, file), { bigint: true }).catch((e) => {
      if (e.code === 'ENOENT') return
      throw e
    })
    if (!info) continue
    const ruleText = await regularHandle(dir, file, async (f, stat) => {
      if (stat.size > 65536n) throw new Fault('SCOPE_DENIED')
      return new TextDecoder('utf-8', { fatal: true }).decode(await bytes(f, 0, Number(stat.size)))
    })
    revisions.set(join(dir.fdPath, file), version(info))
    matcher.add(ruleText)
  }
  return { base: dir.path ? dir.path + '/' : '', matcher, revisions }
}

function ignored(dir: Dir, name: string, isDir: boolean) {
  if (!dir.path && leases.get(fileKey(dir.root))?.has(fileKey(name))) return true
  const path = (dir.path ? dir.path + '/' : '') + name + (isDir ? '/' : '')
  for (const { base, matcher } of dir.rules) {
    const match = matcher.test(path.slice(base.length))
    if (match.ignored || match.unignored) return match.ignored
  }
  return false
}

async function withDir<T>(
  root: string,
  parent: Dir | undefined,
  name: string,
  fn: (dir: Dir) => Promise<T>,
): Promise<T> {
  const childPath = parent ? join(parent.fdPath, name) : root
  if (parent && ignored(parent, name, true)) throw new Fault('NOT_FOUND')
  const handle = await open(childPath, directoryFlags)
  try {
    const info = await handle.stat({ bigint: true })
    const path = parent ? join(parent.path, name) : ''
    const actual = join(root, path)
    const fdPath = linux ? '/proc/self/fd/' + handle.fd : actual
    if (
      (parent && parent.device !== info.dev) ||
      (await realpath(fdPath)) !== actual ||
      identity(await lstat(actual, { bigint: true })) !== identity(info)
    )
      throw new Fault('BINDING_CHANGED')
    const dir: Dir = {
      root,
      path,
      fdPath,
      device: info.dev,
      rules: [],
      identity: identity(info),
    }
    const own = await ruleSet(dir)
    dir.rules = [own, ...(parent?.rules ?? [])]
    const result = await fn(dir)
    for (const [file, rev] of own.revisions) {
      if (version(await lstat(file, { bigint: true })) !== rev) throw new Fault('REVISION_CHANGED')
    }
    if (
      version(await lstat(actual, { bigint: true })) !== version(info) ||
      (await realpath(fdPath)) !== actual
    )
      throw new Fault('REVISION_CHANGED')
    return result
  } finally {
    await handle.close()
  }
}

async function directory<T>(root: string, parts: string[], fn: (dir: Dir) => Promise<T>) {
  if (!linux && !darwin) throw new Fault('HOST_UNAVAILABLE')
  if (!isAbsolute(root) || resolve(root) === '/') throw new Fault('BINDING_CHANGED')
  const absolute = resolve(root)
  const key = fileKey(darwin && /^\/(?:var|tmp)\//.test(absolute) ? '/private' + absolute : absolute)
  for (const [owner, names] of leases) {
    if (key.startsWith(owner + '/') && names.has(key.slice(owner.length + 1).split('/')[0]))
      throw new Fault('NOT_FOUND')
  }
  const lease = leases.get(key)
  const canonical = await realpath(absolute)
  // macOS os.tmpdir() returns /var/folders/... while its physical path starts with /private/var.
  if (
    canonical !== absolute &&
    !(darwin && /^\/(?:var|tmp)\//.test(absolute) && canonical === '/private' + absolute)
  )
    throw new Fault('BINDING_CHANGED')
  function descend(dir: Dir, index: number): Promise<T> {
    if (index === parts.length) return fn(dir)
    return withDir(canonical, dir, parts[index], (nested) => descend(nested, index + 1))
  }
  const result = await withDir(canonical, undefined, '', (dir) => descend(dir, 0))
  if (lease !== leases.get(key)) throw new Fault('BINDING_CHANGED')
  return result
}

async function located<T>(root: string, path: string, fn: (dir: Dir, name: string) => Promise<T>) {
  const parts = components(path)
  const name = parts.pop()!
  return directory(root, parts, (dir) => {
    if (ignored(dir, name, false)) throw new Fault('NOT_FOUND')
    return fn(dir, name)
  })
}

export async function assertWritablePath(root: string, path: string) {
  return guarded(() =>
    located(root, path, async (dir, name) => {
      const info = await lstat(join(dir.fdPath, name), { bigint: true }).catch((e) => {
        if (e.code === 'ENOENT') return
        throw e
      })
      if (info && !regular(info, dir)) throw new Fault('NOT_FOUND')
    }),
  )
}

export async function file<T>(
  root: string,
  path: string,
  fn: (handle: FileHandle, info: BigIntStats) => Promise<T>,
) {
  return guarded(() => located(root, path, (dir, name) => regularHandle(dir, name, fn)))
}

export async function currentVersion(root: string, path: string) {
  return guarded(() =>
    located(root, path, async (dir, name) => {
      const info = await lstat(join(dir.fdPath, name), { bigint: true }).catch((e) => {
        if (e.code === 'ENOENT') return
        throw e
      })
      if (!info) return null
      if (!regular(info, dir)) throw new Fault('NOT_FOUND')
      return version(info)
    }),
  )
}

type Entry = {
  name: string
  path: string
  type: 'file' | 'directory'
  readable: boolean
}
type Visitor = (entry: Entry, info: BigIntStats, read: (size: number) => Promise<Buffer>) => Promise<boolean>

export async function walk(root: string, path: string | undefined, recursive: boolean, visit: Visitor) {
  return guarded(() =>
    directory(root, components(path, true), async (dir) => {
      let remaining = recursive ? 8192 : 20000
      let partial = false
      async function scan(here: Dir, depth: number): Promise<boolean> {
        const names: string[] = []
        const opened = await opendir(here.fdPath)
        for await (const entry of opened) {
          if (--remaining < 0) {
            partial = true
            break
          }
          if (visible(entry.name) && (entry.isFile() || entry.isDirectory())) names.push(entry.name)
        }
        for (const name of names.sort()) {
          const full = join(here.fdPath, name)
          const info = await lstat(full, { bigint: true })
          const isDir = info.isDirectory()
          if (info.dev !== here.device || (!isDir && !regular(info, here)) || ignored(here, name, isDir))
            continue
          const relative = join(here.path, name)
          if (Buffer.byteLength(relative) > 2048 || depth + 1 > maxDepth) {
            partial = true
            continue
          }
          const entry: Entry = {
            name,
            path: relative,
            type: isDir ? 'directory' : 'file',
            readable: Boolean(info.mode & 0o444n),
          }
          if (
            !(await visit(entry, info, (size) =>
              regularHandle(here, name, async (f, stat) => {
                if (version(stat) !== version(info)) throw new Fault('REVISION_CHANGED')
                return bytes(f, 0, Math.min(Number(info.size), size))
              }),
            ))
          )
            return false
          if (recursive && isDir && remaining <= 0) partial = true
          if (recursive && isDir && remaining > 0) {
            const more = await withDir(here.root, here, name, (nested) => scan(nested, depth + 1)).catch(
              (error) => {
                if (error instanceof Fault && error.code === 'REVISION_CHANGED') throw error
                partial = true
                return true
              },
            )
            if (!more) return false
          }
        }
        return true
      }
      const complete = await scan(dir, components(path, true).length)
      return { partial: partial || !complete, identity: dir.identity }
    }),
  )
}
