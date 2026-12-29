import { constants as fs } from 'node:fs'
import { lstat, mkdir, open, opendir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { filteredText } from '../files/text.ts'
import { walk } from '../files/tree.ts'
import { redact } from '../redact.ts'
import { Fault } from '../types.ts'
import { checkRoot, pinRoot, type Pin } from './files.ts'

const maxFile = 2 * 1024 * 1024
const maxBytes = 32 * 1024 * 1024
const maxCount = 1000
const darwin = process.platform === 'darwin'
// Darwin's O_NOFOLLOW_ANY and Linux directory descriptors protect every destination path component.
const noFollow = darwin ? 0x20000000 : fs.O_NOFOLLOW
type Tree = Map<string, Buffer | Tree>

function add(tree: Tree, path: string, value: Buffer) {
  const parts = path.split('/')
  const name = parts.pop()!
  let dir = tree
  for (const part of parts) {
    const next = dir.get(part) ?? new Map<string, Buffer | Tree>()
    if (Buffer.isBuffer(next)) throw new Fault('REVISION_CHANGED')
    dir.set(part, next)
    dir = next
  }
  if (dir.has(name)) throw new Fault('REVISION_CHANGED')
  dir.set(name, value)
}

function textOnly(data: Buffer) {
  try {
    const { content, redacted } = filteredText(data)
    return !redacted && redact(content) === content
  } catch (error) {
    if (error instanceof Fault && ['BINARY_FILE', 'SCOPE_DENIED'].includes(error.code)) return false
    throw error
  }
}

function within(root: string, path: string) {
  return root === path || path.startsWith(root + sep)
}

async function destination(root: string, target: string) {
  const path = await realpath(target)
  const requested = resolve(target)
  if (
    !isAbsolute(target) ||
    (path !== requested &&
      !(darwin && /^\/(?:var|tmp)\//.test(requested) && path === '/private' + requested)) ||
    within(root, path) ||
    within(path, root)
  )
    throw new Fault('BINDING_CHANGED')
  const pin = await pinRoot(path)
  const dir = await opendir(path)
  try {
    if (await dir.read()) throw new Fault('SCOPE_DENIED')
  } finally {
    await dir.close()
  }
  return pin
}

async function materialize(pin: Pin, tree: Tree, check: () => void, path = pin.root) {
  const parent = await open(path, fs.O_RDONLY | fs.O_DIRECTORY | noFollow)
  try {
    const stat = await parent.stat({ bigint: true })
    const anchor = darwin ? pin.root : '/proc/self/fd/' + parent.fd
    if (
      stat.dev !== pin.device ||
      stat.ino !== pin.inode ||
      stat.birthtimeNs !== pin.birth ||
      (await realpath(anchor)) !== pin.root
    )
      throw new Fault('BINDING_CHANGED')
    for (const [name, value] of tree) {
      check()
      const dst = join(anchor, name)
      const absolute = join(pin.root, name)
      if (!Buffer.isBuffer(value)) {
        await mkdir(dst, { mode: 0o700 })
        const child = await pinRoot(absolute)
        if (child.device !== pin.device) throw new Fault('BINDING_CHANGED')
        await materialize(child, value, check, dst)
        continue
      }
      const out = await open(dst, fs.O_CREAT | fs.O_EXCL | fs.O_WRONLY | noFollow, 0o600)
      try {
        check()
        const info = await out.stat({ bigint: true })
        const actual = await lstat(absolute, { bigint: true })
        if (
          !info.isFile() ||
          info.dev !== pin.device ||
          info.nlink !== 1n ||
          actual.dev !== info.dev ||
          actual.ino !== info.ino ||
          (await realpath(absolute)) !== absolute
        )
          throw new Fault('BINDING_CHANGED')
        await out.writeFile(value)
      } finally {
        await out.close()
      }
    }
    await checkRoot(pin)
  } finally {
    await parent.close()
  }
}

/** Stage only the approved source bytes observed by a complete, pinned workspace walk. */
export async function stageSources(
  pin: Pin,
  cwd: string = '.',
  target: string,
  signal: AbortSignal,
  authorize: () => void,
): Promise<{ count: number; bytes: number }> {
  function check() {
    signal.throwIfAborted()
    authorize()
    signal.throwIfAborted()
  }
  try {
    check()
    await checkRoot(pin)
    const output = await destination(pin.root, target)
    const tree: Tree = new Map()
    let count = 0,
      bytes = 0
    let failure: unknown
    // Keep the workspace root for ancestor ignore rules. Nothing is written until all file
    // and directory identities and ignore files have passed the walk's final checks.
    const scan = await walk(pin.root, cwd, true, async (entry, info, read) => {
      try {
        check()
        if (entry.type !== 'file' || info.size > BigInt(maxFile)) return true
        const data = await read(Number(info.size))
        check()
        if (!textOnly(data)) return true
        if (++count >= maxCount || (bytes += data.length) >= maxBytes) throw new Fault('LIMIT_EXCEEDED')
        const name = relative(cwd, entry.path)
        if (!name || isAbsolute(name) || name === '..' || name.startsWith('..' + sep))
          throw new Fault('BINDING_CHANGED')
        add(tree, name, data)
        return true
      } catch (error) {
        failure = error
        return false
      }
    })
    if (failure) throw failure
    if (scan.partial) throw new Fault('LIMIT_EXCEEDED')
    check()
    await checkRoot(pin)
    await materialize(output, tree, check)
    check()
    await checkRoot(pin)
    return { count, bytes }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof Fault) throw error
    throw new Fault('STAGING_FAILED')
  }
}
