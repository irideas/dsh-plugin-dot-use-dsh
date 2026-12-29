import assert from 'node:assert/strict'
import test from 'node:test'
import { contentMeta, contentPage, matches, messageIdentity } from '../../src/results/content.ts'
import { redact, sanitize } from '../../src/redact.ts'
import type { Data } from '../../src/types.ts'

const id = messageIdentity('workspace-default', 'session-1', 19)
const invalid = { code: 'INVALID_ARGUMENT' }
const changed = { code: 'REVISION_CHANGED' }

function collect(text: string, reverse: boolean, size: number) {
  const bytes = Buffer.from(text)
  const revision = contentMeta(text, id).revision
  let args: Data = { mode: reverse ? 'tail' : 'head' }
  let expected = reverse ? bytes.length : 0
  const chunks: string[] = []
  for (;;) {
    const part = contentPage(text, id, { ...args, max_bytes: size })
    const { start_byte: start, end_byte: end } = part
    assert.equal(reverse ? end : start, expected)
    assert.equal(part.total_bytes, bytes.length)
    assert.equal(part.revision, revision)
    assert.equal(part.text, bytes.toString('utf8', start, end))
    assert.equal(Buffer.byteLength(part.text), end - start)
    assert.ok(end > start && end - start <= size)
    assert.ok(Buffer.byteLength(JSON.stringify(part.text)) <= 40 * 1024)
    assert.equal(part.has_more, end < bytes.length)
    assert.equal(part.has_previous, start > 0)
    assert.equal(part.truncated, part.has_previous || part.has_more)
    assert.equal(part.has_more, !!part.next_cursor)
    assert.equal(part.has_previous, !!part.previous_cursor)
    chunks.push(part.text)
    expected = reverse ? start : end
    const cursor = reverse ? part.previous_cursor : part.next_cursor
    if (!cursor) break
    args = { cursor, revision }
  }
  assert.equal(expected, reverse ? 0 : bytes.length)
  assert.equal((reverse ? chunks.reverse() : chunks).join(''), text)
}

test('UTF-8 pages reconstruct the visible result byte for byte in either direction', () => {
  const sample = 'a𠀋中🙂a\n\r\te\u0301🧑🏼‍💻'
  for (const reverse of [false, true]) {
    for (let size = 4; size <= 13; size++) collect(sample.repeat(3), reverse, size)
    collect(sample.repeat(Math.ceil((1024 * 1024) / Buffer.byteLength(sample))), reverse, 32768)
    collect('\\\n"\t'.repeat(30000), reverse, 32768)
    collect('\0'.repeat(32768), reverse, 32768)
  }
  assert.equal(contentPage('a'.repeat(9000), id, {}).end_byte, 8192)
})

test('tail and range retain exact byte positions when page size changes', () => {
  const text = '开🙂本题，结束'
  const start = Buffer.byteLength('开🙂')
  const tail = contentPage(text, id, { mode: 'tail', max_bytes: 8 })
  assert.equal(tail.text, '结束')
  assert.equal(tail.has_more, false)
  assert.equal(tail.truncated, true)
  const middle = contentPage(text, id, { mode: 'range', start_byte: start, max_bytes: 9 })
  assert.equal(middle.text, '本题，')
  assert.equal(contentPage(text, id, { cursor: middle.next_cursor }).text, tail.text)
  assert.equal(contentPage(text, id, { cursor: middle.previous_cursor, max_bytes: 10 }).text, '开🙂')
  const empty = contentPage('', id, {})
  assert.equal(empty.text, '')
  assert.equal(empty.has_more, false)
  assert.equal(empty.has_previous, false)
  assert.equal(empty.truncated, false)
})

test('around uses non-overlapping literal hits with Unicode case folding and source byte positions', () => {
  const text = '😎K.[*] 第30题，第二个K.[*] 结尾k.[*]'
  const query = 'k.[*]'
  const all = matches(text, query, 0, 10)
  assert.equal(all.length, 3)
  assert.deepEqual(matches(text, query, 0, 2), all.slice(0, 2))
  assert.deepEqual(matches(text, query, all[1].end_byte, 1), all.slice(-1))
  const bytes = Buffer.from(text)
  for (const [i, occurrence] of ['first', 2, 'last'].entries()) {
    const hit = all[i]
    const body = contentPage(text, id, { mode: 'around', query, occurrence, max_bytes: 13 })
    assert.equal(body.match_start_byte, hit.start_byte)
    assert.equal(body.match_end_byte, hit.end_byte)
    assert.equal(hit.excerpt, text)
    assert.ok(body.start_byte <= hit.start_byte && body.end_byte >= hit.end_byte)
    assert.equal(bytes.toString('utf8', hit.start_byte, hit.end_byte), ['K.[*]', 'K.[*]', query][i])
    assert.equal(body.text, bytes.toString('utf8', body.start_byte, body.end_byte))
  }
  const repeated = 'aa'.repeat(200000)
  assert.equal(
    contentPage(repeated, id, { mode: 'around', query: 'aa', occurrence: 'last' }).match_start_byte,
    repeated.length - 2,
  )
  assert.deepEqual(
    matches('aaaaa', 'aa', 0, 3).map((hit) => hit.start_byte),
    [0, 2],
  )
  assert.throws(() => contentPage(text, id, { mode: 'around', query, occurrence: 4 }), { code: 'NOT_FOUND' })
  const emoji = '🙂'.repeat(199)
  const [hit] = matches(emoji + '中' + emoji, '中', 0, 1)
  assert.equal(hit.excerpt, '🙂'.repeat(65) + '中' + '🙂'.repeat(95))
})

test('revision and cursors bind to content, workspace, session and exact message', () => {
  const text = '内容🙂'.repeat(20)
  const { revision, next_cursor } = contentPage(text, id, { max_bytes: 10 })
  assert.deepEqual(contentMeta(text, id), { revision, total_bytes: Buffer.byteLength(text) })
  for (const other of [
    messageIdentity('workspace-default', 'session-1', 20),
    messageIdentity('workspace-default', 'session-2', 19),
    messageIdentity('other', 'session-1', 19),
  ]) {
    assert.throws(() => contentPage(text, other, { cursor: next_cursor }), changed)
    assert.throws(() => contentPage(text, other, { revision }), changed)
  }
  assert.throws(() => contentPage(text + 'x', id, { cursor: next_cursor }), changed)
  assert.throws(() => contentPage(text + 'x', id, { revision }), changed)
  assert.throws(() => contentPage(text, id, { cursor: next_cursor.replace('next.', 'prev.') }), changed)
  assert.throws(() => contentPage(text, id, { cursor: next_cursor.replace('.10.', '.20.') }), changed)
})

test('bad offsets, impossible sizes, conflicting modes and malformed cursors fail closed', () => {
  const text = '🙂中文🙂'
  const { next_cursor: cursor } = contentPage(text, id, { max_bytes: 4 })
  for (const args of [
    { mode: 'unknown' },
    { mode: 'range' },
    { mode: 'range', start_byte: 1 },
    { mode: 'range', start_byte: -1 },
    { mode: 'range', start_byte: 20 },
    { mode: 'tail', max_bytes: 3 },
    { max_bytes: 1 },
    { max_bytes: 0 },
    { max_bytes: 32769 },
    { mode: 'around', query: '中文', max_bytes: 5 },
    { mode: 'around', query: '中文', occurrence: 0 },
    { mode: 'around', query: '' },
    { mode: 'around' },
    { mode: 'around', query: '🙂', start_byte: 0 },
    { mode: 'head', query: '中' },
    { mode: 'tail', start_byte: 0 },
    { occurrence: 1 },
    { cursor: cursor + '.bad' },
    { cursor, mode: 'head' },
    { cursor, start_byte: 0 },
    { cursor, query: '🙂' },
    { cursor, occurrence: 2 },
    { cursor: 3 },
  ])
    assert.throws(() => contentPage(text, id, args), invalid)
  assert.throws(() => matches(text, '', 0, 1), invalid)
  assert.throws(() => matches(text, '中', 1, 1), invalid)
  assert.throws(() => matches(text, '中', 0, 0), invalid)
})

test('only the complete redacted surface determines byte ranges and search excerpts', () => {
  const source = '🙂'.repeat(2047) + ' token=fake-secret-value\n第30题 回复'
  const text = redact(source)
  assert.ok(!text.includes('fake-secret'))
  assert.equal(matches(text, 'fake-secret', 0, 1).length, 0)
  assert.equal(matches(text, '第30题', 0, 1)[0].start_byte, Buffer.byteLength(text.split('第30题')[0]))
  collect(text, false, 8192)
  collect(text, true, 7)
})

test('redaction preserves verified page bytes only, including words cut by a page boundary', () => {
  const visible = redact('prefixbasic scripts')
  const page = contentPage(visible, id, { mode: 'range', start_byte: 6 })
  assert.equal(page.text, 'basic scripts')
  assert.notEqual(sanitize({ text: page.text }).text, page.text)
  const frame: Data = sanitize(sanitize({ ...page, extra: 'token=masked', nested: { text: page.text } }))
  assert.equal(frame.text, 'basic scripts')
  assert.equal(frame.extra, '[redacted]')
  assert.equal(frame.nested.text, '[redacted]')
  assert.ok(!JSON.stringify(frame).includes('redactedSlice'))
  assert.notEqual(sanitize(JSON.parse(JSON.stringify(frame))).text, frame.text)
  assert.throws(() => contentPage('abcdef', id, { max_bytes: 3 }), invalid)
})

test('around uses the requested occurrence even if JSON escaping shrinks the page', () => {
  const text = '第30题' + '\n'.repeat(45000) + '第30题：答案' + '\t'.repeat(45000)
  const around = contentPage(text, id, {
    mode: 'around',
    query: '第30题',
    occurrence: 'last',
    max_bytes: 32768,
  })
  assert.match(around.text, /第30题：答案/)
  assert.equal(around.match_start_byte, Buffer.byteLength('第30题') + 45000)
  assert.ok(Buffer.byteLength(JSON.stringify(around.text)) <= 40 * 1024)
  const before = contentPage(text, id, { cursor: around.previous_cursor })
  const after = contentPage(text, id, { cursor: around.next_cursor })
  assert.equal(before.end_byte, around.start_byte)
  assert.equal(after.start_byte, around.end_byte)
})
