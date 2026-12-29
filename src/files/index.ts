import { Fault, type Data } from '../types.ts'
import { digest, version, walk } from './tree.ts'
export { assertWritablePath } from './tree.ts'
export { readFile } from './text.ts'
export { changes, changeSummary, checkRevision, readDiff, snapshot, type Snapshot } from './changes.ts'

function page(args: Data) {
  const { offset = 0, limit = 20 } = args
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Fault('INVALID_ARGUMENT')
  return { offset, limit }
}

export async function listDirectory(root: string, args: Data = {}) {
  const { offset, limit } = page(args)
  const entries: Data[] = []
  let seen = 0,
    total = 0
  const hashes: string[] = []
  const view = await walk(root, args.path, false, async (entry, info) => {
    hashes.push(digest(entry.path + '\0' + version(info)))
    if (seen++ >= offset && entries.length < limit && total <= 46080) {
      entries.push(entry)
      total += Buffer.byteLength(JSON.stringify(entry))
    }
    return true
  })
  const revision = digest(view.identity + hashes.join(''))
  if (args.revision !== undefined && args.revision !== revision) throw new Fault('REVISION_CHANGED')
  const next = offset + entries.length
  return {
    entries,
    revision,
    offset,
    truncated: next < seen || view.partial,
    partial: view.partial,
    ...(next < seen ? { next_offset: next } : {}),
  }
}

export async function searchFiles(root: string, args: Data) {
  const { limit } = page(args)
  if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 200)
    throw new Fault('INVALID_ARGUMENT')
  const query = args.query.normalize('NFC').toLowerCase()
  const items: Data[] = []
  let size = 0
  const { partial } = await walk(root, undefined, true, async (entry) => {
    if (entry.type !== 'file' || !entry.path.normalize('NFC').toLowerCase().includes(query)) return true
    size += Buffer.byteLength(JSON.stringify(entry))
    if (items.length >= limit || size > 48000) return false
    items.push(entry)
    return true
  })
  return { items, partial, truncated: partial, scope: 'path' }
}
