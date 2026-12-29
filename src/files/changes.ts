import { structuredPatch } from 'diff'
import { Fault, type Data } from '../types.ts'
import { bytes, currentVersion, digest, file, version, walk } from './tree.ts'
import { filteredText } from './text.ts'

type SourceFile = {
  revision: string
  size: number
  text?: string
  sha256?: string
  reason?: 'binary' | 'sensitive' | 'oversize' | 'budget' | 'unavailable'
}

export type Snapshot = {
  revision: string
  identity: string
  files: Map<string, SourceFile>
  partial: boolean
}

export async function snapshot(root: string): Promise<Snapshot> {
  const files = new Map<string, SourceFile>()
  let remaining = 4 * 1024 * 1024
  const { identity, partial } = await walk(root, undefined, true, async (entry, stat, read) => {
    if (entry.type !== 'file') return true
    const size = Number(stat.size)
    const source: SourceFile = { revision: version(stat), size }
    files.set(entry.path, source)
    if (size > 262144) source.reason = 'oversize'
    else if (size > remaining) source.reason = 'budget'
    else {
      remaining -= size
      try {
        const safe = filteredText(await read(size))
        if (safe.redacted) source.reason = 'sensitive'
        else {
          source.text = safe.content
          source.sha256 = digest(safe.content)
        }
      } catch (e) {
        if (e instanceof Fault && e.code === 'REVISION_CHANGED') throw e
        source.reason =
          e instanceof Fault && e.code === 'BINARY_FILE'
            ? 'binary'
            : e instanceof Fault && e.code === 'SCOPE_DENIED'
              ? 'sensitive'
              : 'unavailable'
      }
    }
    return true
  })
  const revision = digest(
    JSON.stringify([...files].map(([name, source]) => [name, source.revision, source.sha256])),
  )
  return { revision, identity, files, partial }
}

function describe(
  path: string,
  before: SourceFile | undefined,
  after: SourceFile | undefined,
  budget: number,
): Data {
  const reason = before?.reason ?? after?.reason
  if (reason || budget <= 0)
    return {
      reason: reason ?? 'budget',
      diff_available: false,
      truncated: true,
    }
  const patch = structuredPatch(path, path, before?.text ?? '', after?.text ?? '', undefined, undefined, {
    context: 3,
    timeout: 16,
    maxEditLength: 1024,
  })
  if (!patch) return { reason: 'diff_limit', diff_available: false, truncated: true }
  const lines: string[] = []
  let added = 0,
    removed = 0,
    truncated = false
  function append(line: string) {
    if (truncated) return
    const n = Buffer.byteLength(line)
    if (n > 4096 || n + 1 > budget) {
      truncated = true
      return
    }
    lines.push(line)
    budget -= n + 1
  }
  for (const hunk of patch.hunks) {
    append(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`)
    for (const line of hunk.lines) {
      if (line.startsWith('+')) added++
      if (line.startsWith('-')) removed++
      append(line)
    }
  }
  if (!added && !removed)
    return {
      reason: 'metadata_only',
      added,
      removed,
      diff_available: false,
      truncated: false,
    }
  if (truncated && lines.length < 2)
    return {
      reason: 'diff_limit',
      added,
      removed,
      diff_available: false,
      truncated: true,
    }
  return {
    patch: lines.join('\n'),
    added,
    removed,
    diff_available: true,
    truncated,
  }
}

export function changes(before: Snapshot, after: Snapshot, turn?: number): Data[] {
  if (before.identity !== after.identity) throw new Fault('BINDING_CHANGED')
  let budget = 512 * 1024
  const cutoff = performance.now() + 75
  const result: Data[] = []
  const names = new Set([...before.files.keys(), ...after.files.keys()])
  for (const path of names) {
    const a = before.files.get(path),
      b = after.files.get(path)
    if (a?.revision === b?.revision) continue
    const incomplete = (!a && before.partial) || (!b && after.partial)
    const revision = digest(JSON.stringify([path, a?.revision, b?.revision, a?.sha256, b?.sha256]))
    const detail = incomplete
      ? { reason: 'incomplete_scan', diff_available: false, truncated: true }
      : describe(path, a, b, performance.now() >= cutoff ? 0 : Math.min(65536, budget))
    if (detail.patch) budget -= Buffer.byteLength(detail.patch)
    result.push({
      change_id: 'chg_' + revision.slice(0, 24),
      path,
      revision,
      before_revision: a?.revision ?? null,
      after_revision: b?.revision ?? null,
      before_sha256: a?.sha256,
      sha256: b?.sha256,
      patch_sha256: detail.patch ? digest(detail.patch) : undefined,
      kind: incomplete ? 'unknown' : !a ? 'added' : !b ? 'deleted' : 'modified',
      turn: turn ?? null,
      source: 'snapshot',
      attributed: false,
      ...detail,
    })
  }
  return result
}

export function changeSummary(change: Data): Data {
  const {
    change_id,
    path,
    revision,
    before_sha256,
    sha256,
    turn,
    seq,
    source,
    attributed,
    kind,
    added,
    removed,
    diff_available,
    truncated,
    reason,
  } = change
  return {
    change_id,
    path,
    revision,
    before_sha256,
    sha256,
    turn,
    seq,
    source,
    attributed,
    kind,
    added,
    removed,
    diff_available,
    truncated,
    reason,
  }
}

export async function checkRevision(
  root: string,
  change: Data,
): Promise<'current' | 'changed' | 'missing' | 'unknown'> {
  if (change.kind === 'unknown' || change.after_revision === undefined) return 'unknown'
  try {
    const revision = await currentVersion(root, change.path)
    if (change.after_revision === revision) {
      if (!change.sha256) return 'current'
      const matches = await file(
        root,
        change.path,
        async (f, info) =>
          info.size <= 262144n &&
          version(info) === revision &&
          digest(await bytes(f, 0, Number(info.size))) === change.sha256,
      )
      return matches ? 'current' : 'changed'
    }
    return revision === null ? 'missing' : 'changed'
  } catch {
    return 'unknown'
  }
}

export async function readDiff(root: string, change: Data, args: Data): Promise<Data> {
  const { offset = 0, limit = 20, revision, change_id } = args
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Fault('INVALID_ARGUMENT')
  if (change_id !== change.change_id) throw new Fault('NOT_FOUND')
  if (revision !== change.revision) throw new Fault('REVISION_CHANGED')
  const current = await checkRevision(root, change)
  if (current === 'unknown') throw new Fault('NOT_FOUND')
  const header = {
    ...changeSummary(change),
    current,
    stale: current !== 'current',
  }
  if (!change.diff_available || typeof change.patch !== 'string') {
    return {
      ...header,
      diff_available: false,
      reason: change.reason ?? 'snapshot_missing',
    }
  }
  if (digest(change.patch) !== change.patch_sha256) {
    return { ...header, diff_available: false, reason: 'snapshot_corrupt' }
  }
  const lines = change.patch.split('\n')
  let end = offset
  let room = 32768
  while (end < lines.length && end < offset + limit) {
    const size = Buffer.byteLength(JSON.stringify(lines[end])) + 1
    if (size > room) break
    room -= size
    end++
  }
  const diff = lines.slice(offset, end).join('\n')
  return {
    ...header,
    diff,
    offset,
    truncated: change.truncated || end < lines.length,
    ...(end < lines.length ? { next_offset: end } : {}),
  }
}
