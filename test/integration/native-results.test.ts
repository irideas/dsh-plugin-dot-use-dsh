import assert from 'node:assert/strict'
import test from 'node:test'
import { createNativeHost } from '../../src/dsh/index.ts'
import { ReceiptFold, type Event } from '../../src/dsh/observation.ts'
import { GUARD_PRESET } from '../../src/guard/index.ts'
import { redact, sanitize } from '../../src/redact.ts'
import type { Binding, Data, Job } from '../../src/types.ts'

const id = 'session-test'
const b: Binding = {
  id: 'fixture',
  name: 'fixture',
  root: process.cwd(),
  kind: 'workspace',
  scopes: ['history'],
}
const body =
  '\n' +
  '前'.repeat(3198) +
  '👋' +
  '节'.repeat(3048) +
  '👋' +
  '第30题 机密 token="example-remove-me" ' +
  '🌐'.repeat(1400) +
  '第30题 结束\n'
const words = (text: string) => [{ type: 'text', text }]
function fixture() {
  const header: Data = { id, cwd: b.root, agentPreset: GUARD_PRESET }
  const title = { values: { title: 'fake' } }
  const events: Event[] = []
  function append(type: string, data: Data) {
    events.push({ type, data, time: 0, seq: events.length })
  }
  append('turn/start', { turn: 1 })
  append('user/message', {
    role: 'user',
    id: 'ask',
    source: { kind: 'user', rpcId: 'request' },
    content: words('请介绍第30题'),
  })
  append('assistant/message', { turn: 1, message: { role: 'assistant', content: words('intermediate') } })
  append('assistant/message', {
    turn: 1,
    message: { role: 'assistant', content: [{ type: 'reasoning', text: 'private' }, ...words(body)] },
  })
  append('step/end', { turn: 1 })
  append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const fold = new ReceiptFold('request', { session: id, workspace: b.id })
  fold.ingest(events)
  const job = {
    job_id: 'job',
    work_id: 'work',
    workspace_id: b.id,
    session_id: id,
    rpc_id: 'request',
    ...sanitize(fold.view(false)),
  } as Job
  const ws = { id: b.id, path: b.root, sessionIds: [id] }
  const registry = { get: () => ws, archivedSessionIds: [] as string[] }
  const session = {
    header,
    seq: events.length,
    inheritedEventCount: 0,
    surface: { nodes: [1, 2, 3] },
    deriveEventMessage: (e: Event) => e.data.message ?? e.data,
  }
  const host = createNativeHost({
    workspaceRegistry: registry,
    sessionController: {
      list: async () => ({ items: [{ sessionId: id, cwd: b.root, projections: title, updatedAt: 0 }] }),
    },
    sessionQuery: {
      observeSession: async () => ({ header, events, cursor: events.length - 1, [Symbol.dispose]() {} }),
      inspectSession: async (_id: string, inspect: Function) => inspect(session),
    },
  })
  return { host, job, session, registry, events }
}

test('result reference pins only the visible final answer; precise message reads preserve byte ranges', async () => {
  const { host, job } = fixture()
  const expected = redact(body)
  assert.equal(job.seq, 5)
  assert.equal(job.result.message_seq, 3)
  assert.equal(job.result.preview_truncated, true)
  assert.equal(job.result.text.length, 3199)
  assert.equal(job.result.total_bytes, Buffer.byteLength(expected))
  assert.equal(job.result.text.isWellFormed(), true)
  assert.doesNotMatch(JSON.stringify(job), /private|example-remove-me|结束/)
  const tail = await host.readResult!(b, job, { mode: 'tail' })
  assert.equal(tail.message_seq, 3)
  assert.ok(tail.text.endsWith('第30题 结束\n'))
  assert.ok(tail.has_previous)
  assert.equal(tail.revision, job.result.content_revision)
  let result = await host.readResult!(b, job, { max_bytes: 1024 })
  let text = result.text
  while (result.next_cursor) {
    result = await host.readResult!(b, job, { cursor: result.next_cursor })
    text += result.text
  }
  assert.equal(text, expected)
  const preview = sanitize(await host.readSession(b, id, {})).items.at(-1)
  assert.equal(preview.seq, 3)
  assert.equal(preview.revision, tail.revision)
  assert.ok(preview.text.isWellFormed())
  const more = await host.readSession(b, id, { ...preview.read_more.arguments, max_bytes: 32768 })
  assert.equal(preview.text + more.text, expected)
  assert.equal(preview.end_byte, more.start_byte)
  assert.equal(more.total_bytes, tail.total_bytes)
})

test('search continues inside one message, expands the exact occurrence, then distinguishes the user hit', async () => {
  const { host } = fixture()
  const query = { query: '第30题', limit: 1 }
  const first = await host.searchMessages(b, query)
  const second = await host.searchMessages(b, { ...query, cursor: first.next_cursor })
  const third = await host.searchMessages(b, { ...query, cursor: second.next_cursor })
  assert.equal(third.next_cursor, undefined)
  const hits = [first, second, third].map((v) => v.items[0])
  assert.deepEqual(
    hits.map((v) => v.seq),
    [3, 3, 1],
  )
  assert.deepEqual(
    hits.map((v) => v.role),
    ['assistant', 'assistant', 'user'],
  )
  assert.ok(hits[0].start_byte < hits[1].start_byte)
  assert.equal(hits[0].revision, hits[1].revision)
  assert.notEqual(hits[0].id, hits[1].id)
  assert.equal((await host.readSession(b, id, hits[1].read_more.arguments)).text, '第30题 结束\n')
  assert.equal((await host.searchMessages(b, { ...query, session_ids: ['other'] })).items.length, 0)
  assert.equal((await host.searchMessages(b, { query: 'example-remove-me' })).items.length, 0)
  assert.equal((await host.searchMessages(b, { query: 'private' })).items.length, 0)
})

test('answers fail closed for changed bindings, archived or shadowed messages, incomplete receipts and projected replacements', async () => {
  const { host, job, registry, session, events } = fixture()
  const read = () => host.readResult!(b, job, {})
  for (const overrides of [
    { turns: [] },
    { turns: [2] },
    { seq: 3 },
    { status: 'running' },
    { status: 'failed' },
    { rpc_id: 'other' },
  ])
    await assert.rejects(host.readResult!(b, { ...job, ...overrides } as Job, {}), {
      code: 'RESULT_UNAVAILABLE',
    })
  for (const overrides of [
    { message_seq: 2 },
    { total_bytes: 99 },
    { turn: 2 },
    { role: 'user' },
    { content_revision: 'changed' },
  ])
    await assert.rejects(host.readResult!(b, { ...job, result: { ...job.result, ...overrides } }, {}), {
      code: 'REVISION_CHANGED',
    })
  registry.archivedSessionIds.push(id)
  await assert.rejects(read(), { code: 'NOT_FOUND' })
  registry.archivedSessionIds.length = 0
  session.header.parentSession = 'parent'
  await assert.rejects(read(), { code: 'NOT_FOUND' })
  delete session.header.parentSession
  session.inheritedEventCount = 3
  await assert.rejects(read(), { code: 'BINDING_CHANGED' })
  session.inheritedEventCount = 0
  session.surface.nodes = [1, 2]
  await assert.rejects(read(), { code: 'RESULT_UNAVAILABLE' })
  await assert.rejects(host.readSession(b, id, { message_seq: 3 }), { code: 'NOT_FOUND' })
  session.surface.nodes = [1, 2, 3]
  session.deriveEventMessage = () => ({ role: 'assistant', content: words('replacement') })
  await assert.rejects(read(), { code: 'REVISION_CHANGED' })
  events[3].data.interrupted = true
  await assert.rejects(read(), { code: 'RESULT_UNAVAILABLE' })
})
