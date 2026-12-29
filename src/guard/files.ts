import { constants as fs } from 'node:fs'
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { assertWritablePath, bytes, currentVersion, digest, file, guarded, version } from '../files/tree.ts'
import { redact } from '../redact.ts'
import { Fault } from '../types.ts'

export const maxTextBytes = 32 * 1024

export async function pinRoot(path: string) {
  return guarded(async () => {
    const root = await realpath(path)
    const info = await lstat(root, { bigint: true })
    if (
      !['linux', 'darwin'].includes(process.platform) ||
      !info.isDirectory() ||
      root === '/' ||
      resolve(path) !== root
    )
      throw new Fault('BINDING_CHANGED')
    return { root, device: info.dev, inode: info.ino, birth: info.birthtimeNs }
  })
}

export type Pin = Awaited<ReturnType<typeof pinRoot>>

export async function checkRoot(pin: Pin) {
  const current = await pinRoot(pin.root)
  if (current.device !== pin.device || current.inode !== pin.inode || current.birth !== pin.birth)
    throw new Fault('BINDING_CHANGED')
}

export async function plainSource(root: string, path: string) {
  return file(root, path, async (handle, info) => {
    if (info.size > BigInt(maxTextBytes)) throw new Fault('LIMIT_EXCEEDED')
    const raw = await bytes(handle, 0, Number(info.size))
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(raw)
    if (text.includes('\0') || redact(text) !== text) throw new Fault('SCOPE_DENIED')
    return { text, sha256: digest(raw), version: version(info) }
  })
}

const darwin = process.platform === 'darwin'
// O_NOFOLLOW_ANY on macOS covers the entire path. Linux walks each component through a pinned directory fd.
const noFollow = darwin ? 0x20000000 : fs.O_NOFOLLOW
const baseFlags = noFollow | fs.O_NONBLOCK | fs.O_NOCTTY

async function pinnedParent<T>(pin: Pin, path: string, run: (target: string) => Promise<T>) {
  const parts = path.split('/')
  const leaf = parts.pop()!
  if (darwin) return run(join(pin.root, path))
  const opened: FileHandle[] = []
  try {
    let dir = pin.root
    for (const part of ['', ...parts]) {
      const handle = await open(join(dir, part), fs.O_DIRECTORY | fs.O_RDONLY | baseFlags)
      opened.push(handle)
      const s = await handle.stat({ bigint: true })
      if (s.dev !== pin.device || (part === '' && (s.ino !== pin.inode || s.birthtimeNs !== pin.birth)))
        throw new Fault('BINDING_CHANGED')
      dir = '/proc/self/fd/' + handle.fd
    }
    if ((await realpath(dir)) !== join(pin.root, ...parts)) throw new Fault('BINDING_CHANGED')
    return await run(join(dir, leaf))
  } finally {
    await Promise.all(opened.map((handle) => handle.close()))
  }
}

type Write = { content: string } | { old_string: string; new_string: string }

export async function saveText(pin: Pin, path: string, operation: Write, authorize: () => void) {
  return guarded(async () => {
    await checkRoot(pin)
    await assertWritablePath(pin.root, path)
    if (
      !/\.(?:[cm]?js|jsx|ts|tsx|css|html|md|txt|json)$/i.test(path) ||
      /(?:^|\/)(?:agents\.md|claude\.md|package(?:-lock)?\.json|tsconfig\.json|jsconfig\.json|[^/]+\.config\.[^/]+)$/i.test(
        path,
      )
    )
      throw new Fault('SCOPE_DENIED')
    const current = await currentVersion(pin.root, path)
    const previous = current === null ? undefined : await plainSource(pin.root, path)
    let value: string
    if ('content' in operation) {
      value = operation.content
    } else {
      if (!previous || !operation.old_string || previous.text.split(operation.old_string).length !== 2)
        throw new Fault('EDIT_REQUIRES_ONE_MATCH')
      value = previous.text.replace(operation.old_string, () => operation.new_string)
    }
    if (
      Buffer.byteLength(value) > maxTextBytes ||
      value.includes('\0') ||
      !value.isWellFormed() ||
      redact(value) !== value
    )
      throw new Fault('SCOPE_DENIED')
    const buffer = Buffer.from(value)
    await checkRoot(pin)
    await pinnedParent(pin, path, async (target) => {
      authorize()
      const flags = fs.O_WRONLY | baseFlags | (!previous ? fs.O_CREAT | fs.O_EXCL : 0)
      const handle = await open(target, flags, 0o600)
      try {
        const info = await handle.stat({ bigint: true })
        if (
          !info.isFile() ||
          info.dev !== pin.device ||
          info.nlink !== 1n ||
          info.mode & 0o111n ||
          (previous && version(info) !== previous.version)
        )
          throw new Fault('REVISION_CHANGED')
        await checkRoot(pin)
        const pathInfo = await lstat(join(pin.root, path), { bigint: true })
        if (version(info) !== version(pathInfo)) throw new Fault('REVISION_CHANGED')
        authorize()
        // Write only to the verified descriptor. Never truncate before checking its identity.
        let start = 0
        while (start < buffer.length) {
          const { bytesWritten } = await handle.write(buffer, start, buffer.length - start, start)
          if (!bytesWritten) throw new Fault('WRITE_INCOMPLETE')
          start += bytesWritten
        }
        await handle.truncate(buffer.length)
        await handle.sync()
      } finally {
        await handle.close()
      }
    })
    await checkRoot(pin)
    const sha256 = digest(buffer)
    if ((await plainSource(pin.root, path)).sha256 !== sha256) throw new Fault('REVISION_CHANGED')
    return { path, operation: previous ? 'update' : 'create', sha256 }
  })
}
