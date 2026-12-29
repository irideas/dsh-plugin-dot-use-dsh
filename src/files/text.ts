import { isUtf8 } from 'node:buffer'
import type { FileHandle } from 'node:fs/promises'
import { redact } from '../redact.ts'
import { Fault, type Data } from '../types.ts'
import { bytes, file, version } from './tree.ts'

const MAX_BYTES = 32768
const contextBytes = 8192
const control = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u
const continuation = (b: number) => (b & 0xc0) === 0x80

export function filteredText(buf: Buffer) {
  if (!isUtf8(buf)) throw new Fault('BINARY_FILE')
  const text = buf.toString('utf8')
  if (control.test(text)) throw new Fault('BINARY_FILE')
  if (/-----BEGIN [^-]*PRIVATE KEY-----/i.test(text)) throw new Fault('SCOPE_DENIED')
  let redacted = false
  // Redact entire lines before slicing so byte-range requests cannot recover a key in pieces.
  const content = text.replace(/[^\n]+/g, (line) => {
    if (redact(line) === line) return line
    redacted = true
    return '*'.repeat(Buffer.byteLength(line))
  })
  return { content, redacted }
}

async function window(f: FileHandle, size: number, offset: number, length: number) {
  let from = Math.max(0, offset - contextBytes)
  const to = Math.min(size, offset + length + contextBytes)
  let buf = await bytes(f, from, to - from)
  let start = offset
  while (start < size && continuation(buf[start - from])) start++
  let end = Math.min(size, offset + length)
  while (end > start && end < size && continuation(buf[end - from])) end--
  if (offset < size && end <= start) throw new Fault('INVALID_ARGUMENT', '字节范围内没有完整的 UTF-8 字符。')
  if (from > 0)
    while (from < start && continuation(buf[0])) {
      buf = buf.subarray(1)
      from++
    }
  if (to < size) {
    const boundary = await bytes(f, to, 1)
    if (continuation(boundary[0])) {
      let valid = buf.length - 1
      while (valid > 0 && continuation(buf[valid])) valid--
      buf = buf.subarray(0, valid)
    }
  }
  const safe = filteredText(buf)
  const out = Buffer.from(safe.content).subarray(start - from, end - from)
  return {
    offset: start,
    end_offset: end,
    content: out.toString('utf8'),
    redacted: safe.redacted,
  }
}

const heading =
  /^\s*(?:#{1,6}\s+\S|(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:class|interface|function|type|enum|def|fn|func|struct|trait|module)\s+\S|(?:export\s+)?(?:const|let|var)\s+\S+\s*=\s*(?:async\s*)?\()/u
const failure = /\b(?:error|failed|failure|exception|fatal|panic|traceback)\b|失败|错误|异常/iu

async function outline(f: FileHandle, size: number, path: string) {
  const head = await window(f, size, 0, Math.min(size, 65536))
  const tail = await window(f, size, size - 8192, 8192)
  const sections: { line: number; offset: number; title: string }[] = []
  const highlights: { line?: number; offset: number; content: string }[] = []
  let offset = 0
  const lines = head.content.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (sections.length < 40 && heading.test(line))
      sections.push({
        line: i + 1,
        offset,
        title: [...line.trim()].slice(0, 120).join(''),
      })
    if (highlights.length < 4 && failure.test(line)) {
      const chunk = lines.slice(Math.max(0, i - 1), i + 2).join('\n')
      highlights.push({
        line: i + 1,
        offset,
        content: [...chunk].slice(0, 400).join(''),
      })
    }
    offset += Buffer.byteLength(line) + 1
  }
  const start = await window(f, size, 0, 2048)
  const last = await window(f, size, size - 2048, 2048)
  if (highlights.length === 0 && failure.test(tail.content)) {
    const index = tail.content.search(failure)
    const where = tail.offset + Buffer.byteLength(tail.content.slice(0, index))
    highlights.push(await window(f, size, Math.max(0, where - 256), 768))
  }
  return {
    path,
    outline: sections,
    scanned_until: head.end_offset,
    highlights,
    snippets: [start, last],
    next_offset: start.end_offset,
    truncated: true,
    redacted: head.redacted || tail.redacted,
  }
}

export async function readFile(root: string, args: Data): Promise<Data> {
  const { path, offset = 0, max_bytes = MAX_BYTES, revision } = args
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(max_bytes) ||
    max_bytes < 1 ||
    max_bytes > MAX_BYTES
  )
    throw new Fault('INVALID_ARGUMENT')
  return file(root, path, async (handle, stat) => {
    const rev = version(stat)
    if (revision !== undefined && revision !== rev) throw new Fault('REVISION_CHANGED')
    const size = Number(stat.size)
    if (offset > size) throw new Fault('INVALID_ARGUMENT')
    if (size > MAX_BYTES && args.offset === undefined && args.max_bytes === undefined) {
      return { ...(await outline(handle, size, path)), size, revision: rev }
    }
    if (offset > contextBytes) await window(handle, size, 0, 512)
    let page = await window(handle, size, offset, max_bytes)
    if (Buffer.byteLength(JSON.stringify(page.content)) > 49152)
      page = await window(handle, size, offset, 22528)
    const truncated = page.end_offset < size
    return {
      path,
      revision: rev,
      size,
      ...page,
      truncated,
      ...(truncated ? { next_offset: page.end_offset } : {}),
    }
  })
}
