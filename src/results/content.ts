import { createHash } from 'node:crypto'
import { redactedSlice } from '../redact.ts'
import { Fault, type Data } from '../types.ts'

const maxJsonBytes = 40 * 1024
const continuation = (byte: number) => (byte & 0xc0) === 0x80

export function messageIdentity(workspaceId: string, sessionId: string, seq: number): string {
  return JSON.stringify([workspaceId, sessionId, seq])
}

export function contentMeta(text: string, identity: string) {
  const revision = createHash('sha256')
    .update(JSON.stringify(['v1', identity]))
    .update(text)
    .digest('hex')
  return { revision, total_bytes: Buffer.byteLength(text) }
}

function boundary(bytes: Buffer, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length || continuation(bytes[offset]))
    throw new Fault('INVALID_ARGUMENT', '偏移必须位于正文 UTF-8 字符边界。')
}

function literal(query: string) {
  if (typeof query !== 'string' || !query.length || query.length > 200 || !query.isWellFormed())
    throw new Fault('INVALID_ARGUMENT')
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
}

type Hit = { start_byte: number; end_byte: number; excerpt: string }

export function matches(text: string, query: string, fromByte: number, limit: number): Hit[] {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Fault('INVALID_ARGUMENT')
  let from = 0
  if (fromByte !== 0) {
    const bytes = Buffer.from(text)
    boundary(bytes, fromByte)
    from = bytes.toString('utf8', 0, fromByte).length
  }
  const found: Hit[] = []
  let offset = fromByte,
    index = from
  const pattern = literal(query)
  pattern.lastIndex = from
  for (const hit of text.matchAll(pattern)) {
    const start_byte = offset + Buffer.byteLength(text.slice(index, hit.index))
    const end_byte = start_byte + Buffer.byteLength(hit[0])
    const end = hit.index + hit[0].length
    const prefix = [...text.slice(Math.max(0, hit.index - 2 * 65), hit.index)].slice(-65).join('')
    const after = [...text.slice(end, end + 2 * 95)].slice(0, 95).join('')
    found.push({ start_byte, end_byte, excerpt: prefix + hit[0] + after })
    if (found.length === limit) break
    index = end
    offset = end_byte
  }
  return found
}

function locate(text: string, query: string, occurrence: unknown = 'first') {
  const target = occurrence === 'first' ? 1 : occurrence
  if (target !== 'last' && (typeof target !== 'number' || !Number.isSafeInteger(target) || target < 1))
    throw new Fault('INVALID_ARGUMENT')
  let index = 0,
    selected: RegExpExecArray | null = null
  const pattern = literal(query)
  for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
    if (target === 'last') selected = hit
    else if (++index === target) {
      selected = hit
      break
    }
  }
  if (!selected) throw new Fault('NOT_FOUND', '正文未找到指定的匹配项。')
  const start = Buffer.byteLength(text.slice(0, selected.index))
  return { start, end: start + Buffer.byteLength(selected[0]) }
}

function cursor(revision: string, direction: 'next' | 'prev', offset: number) {
  const key = [direction, offset].join('.')
  return key + '.' + createHash('sha256').update(revision).update(key).digest('hex')
}

function anchor(bytes: Buffer, revision: string, args: Data) {
  const { cursor: token, start_byte, query, occurrence } = args
  if (token !== undefined) {
    if (
      typeof token !== 'string' ||
      args.mode !== undefined ||
      start_byte !== undefined ||
      query !== undefined ||
      occurrence !== undefined
    )
      throw new Fault('INVALID_ARGUMENT')
    const parts = /^(next|prev)\.(\d{1,16})\.[0-9a-f]{64}$/.exec(token)
    if (!parts) throw new Fault('INVALID_ARGUMENT')
    const offset = Number(parts[2])
    const reverse = parts[1] === 'prev'
    if (token !== cursor(revision, reverse ? 'prev' : 'next', offset)) throw new Fault('REVISION_CHANGED')
    boundary(bytes, offset)
    return { offset, reverse }
  }
  const { mode = 'head' } = args
  if (mode !== 'around' && (query !== undefined || occurrence !== undefined))
    throw new Fault('INVALID_ARGUMENT')
  if (mode !== 'range' && start_byte !== undefined) throw new Fault('INVALID_ARGUMENT')
  switch (mode) {
    case 'range':
      boundary(bytes, start_byte)
      return { offset: start_byte, reverse: false }
    case 'head':
      return { offset: 0, reverse: false }
    case 'tail':
      return { offset: bytes.length, reverse: true }
    case 'around':
      return { match: locate(bytes.toString('utf8'), query, occurrence) }
    default:
      throw new Fault('INVALID_ARGUMENT')
  }
}

/** Reads one page of a complete, already redacted text. Offsets are UTF-8 byte positions, end exclusive. */
export function contentPage(text: string, identity: string, args: Data): Data {
  let { max_bytes: size = 8192 } = args
  if (!Number.isSafeInteger(size) || size < 4 || size > 32768) throw new Fault('INVALID_ARGUMENT')
  const meta = contentMeta(text, identity)
  if (args.revision !== undefined && args.revision !== meta.revision) throw new Fault('REVISION_CHANGED')
  const bytes = Buffer.from(text)
  const point = anchor(bytes, meta.revision, args)
  const match = point.match
  if (match && match.end - match.start > size)
    throw new Fault('INVALID_ARGUMENT', '请增大 max_bytes 以容纳完整匹配项。')
  for (;;) {
    let start: number, end: number
    if (match) {
      const left = Math.floor((size - (match.end - match.start)) / 2)
      start = Math.max(0, Math.min(match.start - left, bytes.length - size))
      end = Math.min(bytes.length, start + size)
    } else if (point.reverse) {
      end = point.offset
      start = Math.max(0, end - size)
    } else {
      start = point.offset
      end = Math.min(bytes.length, start + size)
    }
    while (continuation(bytes[start])) start++
    while (continuation(bytes[end])) end--
    const page = bytes.toString('utf8', start, end)
    if (Buffer.byteLength(JSON.stringify(page)) > maxJsonBytes) {
      size = Math.floor(size / 2)
      continue
    }
    return {
      ...meta,
      [redactedSlice]: true,
      text: page,
      start_byte: start,
      end_byte: end,
      has_more: end < bytes.length,
      has_previous: start > 0,
      truncated: start > 0 || end < bytes.length,
      ...(match ? { match_start_byte: match.start, match_end_byte: match.end } : {}),
      ...(end < bytes.length ? { next_cursor: cursor(meta.revision, 'next', end) } : {}),
      ...(start > 0 ? { previous_cursor: cursor(meta.revision, 'prev', start) } : {}),
    }
  }
}
