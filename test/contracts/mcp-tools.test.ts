import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { Client as Old } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport as Legacy } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startMcp, toolNames, type McpOptions } from '../../src/mcp/index.ts'
import { Fault, type Data } from '../../src/types.ts'

const workspace_id = 'ws-1',
  request_id = 'req_42',
  job_id = 'job_5',
  expected_work_revision = 2,
  task = '按边界条件分析计算结果',
  query = '运算',
  path = 'src/input.js'
const cases: Record<string, Data> = {
  overview: {},
  search: { query },
  list_workspaces: {},
  start_task: { workspace_id, request_id, task },
  get_task: { job_id },
  followup_task: { job_id, expected_work_revision, task, request_id },
  cancel_task: { job_id, request_id },
  status: {},
  list_sessions: {},
  read_session: { session_id: 'session-3' },
  list_directory: { workspace_id },
  read_file: { workspace_id, path },
  list_tasks: { request_id },
  search_messages: { workspace_id, query },
  search_files: { workspace_id, query },
  list_changes: { job_id },
  read_diff: { job_id, change_id: 'edit_1', revision: 'r1' },
  list_models: { workspace_id },
  read_result: { job_id, mode: 'tail' },
  review_delivery: { job_id },
  archive_task: { job_id, archived: true, request_id },
  answer_question: {
    job_id,
    interaction_id: 'question',
    request_id,
    answers: [{ id: 'q1', selected: ['yes'] }],
  },
  wait_tasks: { items: [{ job_id }] },
  acknowledge_event: { event_id: 'evt_test', job_id, revision: 1, request_id, outcome: 'processed' },
}

const responseSchema = z.looseObject({
  isError: z.boolean(),
  content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })]),
  structuredContent: z.record(z.string(), z.any()),
})

async function api(t: TestContext, opts: Partial<McpOptions> = {}, legacy = false) {
  const calls: Data[] = []
  const token = randomBytes(32).toString('base64url')
  const service = await startMcp({
    port: 0,
    token,
    tools: () => toolNames,
    call: async (name, args) => {
      calls.push({ name, args })
      return { name, args }
    },
    ...opts,
  })
  t.after(service.close)
  const url = new URL('http://127.0.0.1:' + service.port + '/mcp')
  const metadata = { name: 'dot-offline-test', version: '0.5.0' }
  const client = legacy ? new Old(metadata) : new Client(metadata, { versionNegotiation: { mode: 'auto' } })
  t.after(() => client.close())
  const transport = legacy
    ? new Legacy(url, { requestInit: { headers: { authorization: 'Bearer ' + token } } })
    : new StreamableHTTPClientTransport(url, { requestInit: { headers: { 'X-Internal-Auth': token } } })
  await client.connect(transport)
  if (client instanceof Client) assert.equal(client.getProtocolEra(), 'modern')
  const call = async (tool: string, args: Data = {}) =>
    responseSchema.parse(await client.callTool({ name: 'harness_' + tool, arguments: args }))
  return { calls, client, call }
}

for (const legacy of [false, true]) {
  test(
    'A01 24 tools over ' +
      (legacy ? 'SDK 1.32.3 initialize' : 'SDK 2.6.0 server/discover') +
      ' validate, dispatch and deny after scope changes',
    async (t) => {
      let allowed = [...toolNames]
      const { calls, client, call } = await api(t, { tools: () => allowed }, legacy)
      const { tools } = await client.listTools()
      assert.equal(tools.length, 24)
      assert.deepEqual(
        tools.map((item) => item.name),
        Object.keys(cases).map((n) => 'harness_' + n),
      )
      for (const item of tools) {
        const n = item.name.slice(8)
        const write = [
          'start_task',
          'followup_task',
          'cancel_task',
          'archive_task',
          'answer_question',
          'acknowledge_event',
        ].includes(n)
        assert.equal(item.inputSchema.additionalProperties, false)
        assert.equal(item.annotations?.readOnlyHint, !write)
        assert.equal(item.annotations?.destructiveHint, write)
        assert.ok(item.description)
        const reply = await call(n, cases[n])
        assert.equal(reply.isError, false, n)
        assert.equal(reply.structuredContent?.name, item.name)
        assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent)
        const invalid = await call(n, { ...cases[n], connection_id: 'no-client-identity' })
        assert.equal(invalid.isError, true)
        assert.equal(invalid.structuredContent?.code, 'INVALID_ARGUMENT')
      }
      const invalidMode = await call('start_task', { ...cases.start_task, mode: 'unknown' })
      assert.equal(invalidMode.structuredContent?.code, 'INVALID_ARGUMENT')
      assert.equal(calls.length, 24)
      assert.equal(Object.hasOwn(calls[3].args, 'mode'), false)
      assert.equal(calls[5].args.mode, 'after_complete')
      allowed = ['harness_status']
      assert.deepEqual(
        (await client.listTools()).tools.map((o) => o.name),
        allowed,
      )
      allowed = []
      for (const [name, args] of Object.entries(cases)) {
        const denied = await call(name, args)
        assert.equal(denied.isError, true, name)
        assert.equal(denied.structuredContent?.code, 'SCOPE_DENIED')
      }
      assert.equal(calls.length, 24)
      await assert.rejects(call('unsupported'), (e: any) => e.code === -32602)
    },
  )
}

test('A02 A14 A17 rejects ambiguous, oversized, unsafe and future-version arguments before work execution', async (t) => {
  const { call, calls } = await api(t)
  const invalid: Record<string, Data[]> = {
    start_task: [
      { work_id: 'work_2' },
      { expected_work_revision },
      { mode: 'queue' },
      { task: ' \n\t' },
      { task: 'a'.repeat(8001) },
      { request_id: 'has/slash' },
      { request_id: 'x'.repeat(101) },
      { workspace_id: 'ws\r1' },
      { acceptance: Array(13).fill('abc') },
      { acceptance: ['z'.repeat(501)] },
      { context_update: { approved: true } },
      { context_update: { constraints: ['x'], supersedes: 'server' } },
    ],
    followup_task: [
      { mode: 'steer' },
      { mode: 'unknown' },
      { mode: 'invalid' },
      { expected_work_revision: 0 },
      { expected_work_revision: undefined },
      { effort: 'new' },
    ],
    cancel_task: [{ request_id: undefined }, { job_id: 'not a key' }],
    list_tasks: [{ status: 'unknown' }, { archived: 1 }, { offset: -1 }, { limit: 101 }, { offset: 1.1 }],
    read_session: [
      { session_id: 'new\tname' },
      { content_mode: 'tail' },
      { message_seq: 7, offset: 2 },
      { message_seq: 1, limit: 3 },
      { cursor: 'invalid' },
    ],
    read_result: [
      { max_bytes: 3 },
      { max_bytes: 32769 },
      { mode: 'around' },
      { mode: 'range' },
      { start_byte: 0 },
      { cursor: 'abc', mode: 'head' },
      { mode: 'around', query, occurrence: 0 },
    ],
    read_file: [
      { path: '/anywhere' },
      { path: '../outside' },
      { path: 'lib/../outside' },
      { path: 'C:\\file' },
      { max_bytes: 32769 },
      { offset: 2 ** 53 },
    ],
    list_directory: [{ revision: '../bad' }],
    search: [{ query: ' ' }, { query: 'q'.repeat(201) }, { kinds: ['hidden'] }, { limit: 21 }],
    overview: [{ limit: 11 }, { limit: 0 }],
  }
  for (const [name, rows] of Object.entries(invalid)) {
    for (const row of rows) {
      const r = await call(name, { ...cases[name], ...row })
      assert.equal(r.structuredContent?.code, 'INVALID_ARGUMENT', name + ' ' + Object.keys(row))
    }
  }
  assert.equal(calls.length, 0)
  const start = await call('start_task', {
    ...cases.start_task,
    work_id: 'work_2',
    expected_work_revision,
    task: '  测试回车  ',
    acceptance: ['先复现'],
    context_update: { constraints: ['暂不发布'], source_ref: 'ref_1', rationale: '待验证' },
  })
  assert.equal(start.structuredContent?.args.task, '测试回车')
  assert.equal(start.structuredContent?.args.mode, undefined)
  assert.equal((await call('cancel_task', { job_id, expected_work_revision })).isError, false)
  assert.equal(
    (await call('read_file', { workspace_id, path, offset: 42, max_bytes: 32768, revision: 'sha1' })).isError,
    false,
  )
})

test('Scope revocation in flight suppresses the response and tool discovery', async (t) => {
  let visible = true
  const { call, client } = await api(t, {
    tools: () => (visible ? toolNames : []),
    call: async () => {
      visible = false
      return { evidence: 'no-longer-readable' }
    },
  })
  const result = await call('overview')
  assert.equal(result.structuredContent?.code, 'SCOPE_DENIED')
  assert.equal((await client.listTools()).tools.length, 0)
  assert.doesNotMatch(JSON.stringify(result), /no-longer-readable/)
})

test('A17 bounded result, redaction and stable domain failures', async (t) => {
  const { call } = await api(t, {
    call: async (name) => {
      switch (name) {
        case 'harness_status':
          throw new Error('raw upstream message')
        case 'harness_search':
          throw new Fault('REVISION_CHANGED', 'changed', {
            work_revision: 3,
            token: 'fake-token',
            headers: { authorization: 'fake-header' },
          })
        case 'harness_list_tasks':
          return { content: 'x'.repeat(80000) }
        case 'harness_read_result':
          return { text: '\\'.repeat(11000), has_more: true, next_cursor: 'next' }
        case 'harness_read_file':
          return { text: 'x'.repeat(32768), next_offset: 32768, revision: 'ver' }
        default:
          return { excerpt: 'sk-syntheticCredential /srv/private/file', thinking: 'private reasoning' }
      }
    },
  })
  const apiFault = await call('status')
  assert.equal(apiFault.structuredContent?.code, 'INTERNAL_ERROR')
  assert.doesNotMatch(JSON.stringify(apiFault), /upstream/)
  const domain = await call('search', cases.search)
  assert.equal(domain.isError, true)
  assert.deepEqual(domain.structuredContent, {
    work_revision: 3,
    code: 'REVISION_CHANGED',
    message: 'changed',
  })
  const large = await call('list_tasks')
  assert.equal(large.isError, true)
  assert.equal(large.structuredContent?.code, 'RESPONSE_TOO_LARGE')
  const escaped = await call('read_result', cases.read_result)
  assert.equal(escaped.structuredContent?.text.length, 11000)
  assert.ok(Buffer.byteLength(JSON.stringify(escaped)) < 65536)
  const file = await call('read_file', cases.read_file)
  assert.equal(file.structuredContent?.text.length, 32768)
  assert.match(file.content[0].text, /32768/)
  assert.ok(Buffer.byteLength(JSON.stringify(file)) < 65536)
  const history = await call('read_session', cases.read_session)
  assert.doesNotMatch(JSON.stringify(history), /syntheticCredential|\/srv|private reasoning/)
})

test('A09 a policy error never releases data or a private error message', async (t) => {
  let broken = false
  const { client, call, calls } = await api(t, {
    tools: () => {
      if (broken) throw new Error('policy backend private diagnostic')
      return toolNames
    },
  })
  broken = true
  for (const pending of [() => client.listTools(), () => call('overview')]) {
    await assert.rejects(pending(), (error) => {
      assert.doesNotMatch(String(error), /private diagnostic/)
      return true
    })
  }
  assert.equal(calls.length, 0)
})
for (const legacy of [true, false])
  test('MCP context is scoped, passive and readable over ' + (legacy ? 'legacy' : 'modern'), async (t) => {
    const { workUri, resultUri, changeUri, artifactUri } = await import('../../src/mcp/uri.ts')
    const owner = 'current'
    let on = true
    const hits: string[] = []
    const work = workUri(owner, 'work_1')
    const { client } = await api(
      t,
      {
        tools: () => (on ? toolNames : []),
        call: async (n, a) => {
          hits.push(n)
          if (n === 'harness_status') return { connection_id: owner }
          if (n === 'harness_overview')
            return a.work_id ? { work_id: a.work_id } : { items: [{ uri: work, work_id: 'work_1' }] }
          if (n === 'harness_review_delivery')
            return { uri: work, items: [{ uri: resultUri(owner, 'job_5', 'r1') }] }
          return { received: n }
        },
        readArtifact: async () => ({ text: 'document' }),
      },
      legacy,
    )
    assert.equal((await client.listPrompts()).prompts.length, 2)
    const p = await client.getPrompt({ name: 'review_delivery', arguments: { work_id: 'work_1' } })
    assert.equal(p.messages.length, 1)
    assert.equal(hits.length, 0)
    await assert.rejects(client.getPrompt({ name: 'review_delivery', arguments: { work_id: '../other' } }))
    const resources = await client.listResources()
    assert.equal(resources.resources[1].uri, work)
    const cardUri = 'ui://dot-use-dsh/delivery.html'
    const cardMime = 'text/html;profile=mcp-app'
    const { tools } = await client.listTools()
    assert.deepEqual(
      tools.filter((t) => t._meta?.ui).map((t) => [t.name, t._meta?.ui]),
      [['harness_review_delivery', { resourceUri: cardUri }]],
    )
    assert.equal(resources.resources[0].uri, cardUri)
    assert.equal(resources.resources[0].mimeType, cardMime)
    const card = await client.readResource({ uri: cardUri })
    assert.equal(card.contents.length, 1)
    const [html] = card.contents
    assert.equal(html.uri, cardUri)
    assert.equal(html.mimeType, cardMime)
    assert.ok('text' in html)
    assert.match(html.text, /ui\/initialize/)
    assert.match(html.text, /ui\/notifications\/tool-result/)
    assert.doesNotMatch(html.text, /tools\/call|innerHTML/)
    assert.deepEqual(html._meta?.ui, { csp: { connectDomains: [], resourceDomains: [] } })
    await assert.rejects(client.readResource({ uri: cardUri + '?work_id=work_1' }), { code: -32602 })
    const { resourceTemplates } = await client.listResourceTemplates()
    const expected = {
      work,
      result: resultUri(owner, 'job_5', 'r1'),
      artifact: artifactUri(owner, 'art_1', 'r1'),
      change: changeUri(owner, 'job_5', 'chg_1', 'r1'),
    }
    const ids: Record<string, string> = {
      work_id: 'work_1',
      job_id: 'job_5',
      artifact_id: 'art_1',
      change_id: 'chg_1',
      revision: 'r1',
    }
    assert.deepEqual(resourceTemplates.map((template) => template.name).sort(), Object.keys(expected).sort())
    for (const { name, uriTemplate, mimeType } of resourceTemplates) {
      const uri = uriTemplate.replace(/\{(\w+)\}/g, (_, key: string) => ids[key])
      assert.equal(uri, expected[name as keyof typeof expected])
      assert.equal(mimeType, 'application/json')
      const { contents } = await client.readResource({ uri })
      assert.equal(contents[0].uri, uri)
      assert.equal(contents[0].mimeType, 'application/json')
    }
    for (const uri of [
      workUri('other', 'work_1'),
      work + '/..',
      work.replace('work_1', '%2e%2e'),
      work + '?x',
      work + '#secret',
      'file:///tmp/file',
    ])
      await assert.rejects(client.readResource({ uri }))
    const response = await client.callTool({
      name: 'harness_review_delivery',
      arguments: { work_id: 'work_1' },
    })
    assert.ok(Array.isArray(response.content))
    assert.deepEqual(
      response.content.filter((i) => i.type === 'resource_link').map((i) => i.uri),
      [work, expected.result],
    )
    on = false
    assert.equal((await client.listResources()).resources.length, 0)
    assert.equal((await client.listPrompts()).prompts.length, 0)
    assert.deepEqual((await client.listResourceTemplates()).resourceTemplates, [])
    for (const uri of [cardUri, ...Object.values(expected)])
      await assert.rejects(client.readResource({ uri }), { code: -32602 })
  })
