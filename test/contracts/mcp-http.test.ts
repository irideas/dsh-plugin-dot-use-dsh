import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { request, type OutgoingHttpHeaders } from 'node:http'
import { randomBytes } from 'node:crypto'
import { ProtocolError } from '@modelcontextprotocol/server'
import { startMcp, toolNames, type McpOptions } from '../../src/mcp/index.ts'
import type { Data } from '../../src/types.ts'

const version = '2026-07-28'
const meta = {
  'io.modelcontextprotocol/protocolVersion': version,
  'io.modelcontextprotocol/clientInfo': { name: 'dot-offline-test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

async function prepare(t: TestContext, options: Partial<McpOptions> = {}) {
  const calls: Data[] = []
  const token = randomBytes(32).toString('hex')
  const service = await startMcp({
    port: 0,
    token,
    tools: () => toolNames,
    call: async (name, args) => {
      calls.push({ name, args })
      return { name }
    },
    ...options,
  })
  t.after(service.close)
  const port = service.port
  const url = 'http://127.0.0.1:' + port
  const headers = {
    'X-Internal-Auth': token,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  async function rpc(method: string, params: Data = {}, patch: Record<string, string> = {}) {
    const response = await fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        ...headers,
        'Mcp-Method': method,
        'Mcp-Protocol-Version': version,
        ...(params.name ? { 'Mcp-Name': params.name } : {}),
        ...patch,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'm1', method, params: { ...params, _meta: meta } }),
    })
    const body = await response.text()
    assert.equal(body.includes(token), false)
    return { status: response.status, body: JSON.parse(body) }
  }
  function raw(extra: OutgoingHttpHeaders = {}, data = '{}') {
    return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const r = request(
        { hostname: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { ...headers, ...extra } },
        (response) => {
          let body = ''
          response.on('data', (c) => (body += c))
          response.on('end', () => resolve({ status: response.statusCode, body }))
        },
      )
      r.on('error', reject)
      r.end(data)
    })
  }
  return { calls, token, service, url, headers, rpc, raw }
}

test('A01 local HTTP boundary, lifecycle and protected overview', async (t) => {
  await assert.rejects(
    startMcp({ port: 0, token: 'short', tools: () => [], call: async () => ({}) }),
    /credential/,
  )
  let views = 0
  const { token, service, url, headers, raw, calls } = await prepare(t, {
    web: (_req, res) => {
      views++
      res.end('ok')
    },
  })
  assert.equal((await fetch(url + '/mcp')).status, 401)
  assert.equal((await fetch(url + '/mcp', { headers })).status, 405)
  assert.equal((await fetch(url + '/mcp?token=invalid', { headers })).status, 404)
  assert.equal((await fetch(url + '/status')).status, 401)
  assert.equal(
    (await fetch(url + '/status', { headers: { ...headers, Origin: 'https://external.invalid' } })).status,
    403,
  )
  assert.equal((await fetch(url + '/status', { headers: { 'X-Internal-Auth': 'wrong' } })).status, 401)
  assert.equal(views, 0)
  const page = await fetch(url + '/status', { headers: { ...headers, Origin: url } })
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.equal(await page.text(), 'ok')
  assert.equal(views, 1)
  assert.equal((await raw({ Host: 'other.invalid' })).status, 403)
  assert.equal((await raw({ Host: '127.0.0.1:3' })).status, 403)
  assert.equal((await raw({ Authorization: 'Bearer ' + token })).status, 401)
  assert.equal((await raw({ 'X-Internal-Auth': [token, token] })).status, 401)
  assert.equal((await raw({ 'X-Internal-Auth': token.slice(0, -1) + '!' })).status, 401)
  assert.equal((await raw({ 'Mcp-Session-Id': 'other' })).status, 400)
  assert.deepEqual(calls, [])
  await Promise.all([service.close(), service.close()])
  const next = await startMcp({ port: service.port, token, tools: () => [], call: async () => ({}) })
  await next.close()
})

test('A10 rejects malformed, excessive and ambiguous requests prior to dispatch', async (t) => {
  const { raw, rpc, calls } = await prepare(t)
  const cmd = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'harness_status', arguments: {} },
  }
  const data = JSON.stringify(cmd)
  for (const bad of [
    '{',
    '[]',
    '[{},{}]',
    'null',
    '{"method":"tools/call","__proto__":{}}',
    JSON.stringify([cmd, cmd]),
    JSON.stringify({ ...cmd, id: 'x'.repeat(129) }),
    JSON.stringify({ ...cmd, params: { values: JSON.parse('['.repeat(30) + '1' + ']'.repeat(30)) } }),
  ]) {
    assert.equal((await raw({}, bad)).status, 400)
  }
  assert.equal((await raw({}, 'x'.repeat(131073))).status, 413)
  assert.equal((await raw({ 'Transfer-Encoding': 'chunked' }, 'x'.repeat(131073))).status, 413)
  assert.equal((await raw({ 'Content-Type': 'text/plain' }, data)).status, 415)
  assert.equal((await raw({ 'Content-Encoding': 'gzip' }, data)).status, 415)
  assert.equal((await raw({ Accept: 'application/json' }, data)).status, 406)
  assert.equal((await rpc('tools/call', cmd.params, { 'Mcp-Name': 'harness_get_task' })).status, 400)
  assert.equal((await rpc('tools/call', cmd.params, { 'Mcp-Method': 'tools/list' })).status, 400)
  assert.equal((await rpc('tools/call', cmd.params, { 'Mcp-Protocol-Version': '2025-11-25' })).status, 400)
  assert.equal((await rpc('events/list')).body.error.code, -32601)
  assert.equal((await rpc('tools/call', { ...cmd.params, task: { ttl: 123 } })).body.error.code, -32602)
  assert.equal((await raw({}, JSON.stringify({ ...cmd, id: undefined }))).status, 400)
  assert.equal(
    (await raw({}, JSON.stringify({ ...cmd, params: { ...cmd.params, connectionId: 'not-allowed' } })))
      .status,
    400,
  )
  assert.deepEqual(calls, [])
  assert.equal((await rpc('tools/call', cmd.params)).body.result.structuredContent.name, 'harness_status')
  assert.equal(calls.length, 1)
})

test('A20 MCP 2026 extension is negotiated separately and contains no extra tools', async (t) => {
  const seen: string[] = []
  const { rpc, calls } = await prepare(t, {
    events: {
      capabilities: { events: {} },
      handle: async (method, params) => {
        seen.push(method)
        if (method === 'events/list') return { events: [{ name: 'work.completed' }] }
        if (params.name === 'denied') throw new ProtocolError(-32602, 'Private backend error')
        if (params.name === 'offline')
          throw new ProtocolError(-32015, 'Private backend error', {
            reason: 'timeout',
            secret: 'discard',
          })
        if (params.name === 'unknown') throw new Error('Private backend error')
        return { accepted: true }
      },
    },
  })
  const discover = await rpc('server/discover')
  assert.deepEqual(discover.body.result.capabilities, { tools: {}, resources: {}, prompts: {}, events: {} })
  assert.equal((await rpc('tools/list')).body.result.tools.length, 24)
  assert.equal((await rpc('events/list')).body.result.events[0].name, 'work.completed')
  for (const m of ['events/subscribe', 'events/unsubscribe']) {
    assert.ok((await rpc(m, { name: 'work.completed' })).body.result.accepted)
  }
  assert.deepEqual(seen, ['events/list', 'events/subscribe', 'events/unsubscribe'])
  for (const [name, expected] of [
    ['denied', -32602],
    ['offline', -32015],
    ['unknown', -32603],
  ]) {
    const err = (await rpc('events/subscribe', { name })).body.error
    assert.equal(err.code, expected)
    assert.doesNotMatch(JSON.stringify(err), /Private|discard/)
    if (name === 'offline') assert.deepEqual(err.data, { reason: 'timeout' })
  }
  assert.equal(calls.length, 0)
})

test('A11 teardown waits for admitted calls even when the transport disconnects', async (t) => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const { service, rpc } = await prepare(t, {
    call: async () => {
      started.resolve()
      await finish.promise
      return { status: 'accepted' }
    },
  })
  const pending = rpc('tools/call', {
    name: 'harness_start_task',
    arguments: { workspace_id: 'ws', request_id: 'r1', task: 'review' },
  }).catch(() => undefined)
  await started.promise
  let stopped = false
  const stop = service.close().then(() => {
    stopped = true
  })
  await pending
  try {
    assert.equal(stopped, false)
  } finally {
    finish.resolve()
  }
  await stop
  assert.ok(stopped)
})

test('A01 statistics are opt-in and omit requests, body content, credentials and raw errors', async (t) => {
  const { channel } = await import('node:diagnostics_channel')
  const trace = channel('dot-use-dsh.mcp.observation')
  const messages: Data[] = []
  const onMessage = (data: unknown) => messages.push(data as Data)
  trace.subscribe(onMessage)
  t.after(() => trace.unsubscribe(onMessage))
  const { rpc, token } = await prepare(t, {
    call: async () => ({
      work_id: 'work_1',
      job_id: 'job_2',
      session_id: 'session-4',
      seq: 15,
      status: 'running',
      code: 'PRIVATE_DIAGNOSTIC',
      connection_id: 'private-identity',
      details: 'private-response',
    }),
  })
  await rpc('tools/list')
  await rpc('tools/call', { name: 'harness_search', arguments: { query: 'private-input' } })
  assert.equal(messages.length, 2)
  assert.equal(messages[0].tool_count, 24)
  assert.equal(messages[1].seq, 15)
  assert.equal(messages[1].tool, 'harness_search')
  assert.equal(messages[1].run_status, 'running')
  assert.deepEqual(messages[1].ids, { work_id: 'work_1', job_id: 'job_2', session_id: 'session-4' })
  assert.equal(JSON.stringify(messages).includes(token), false)
  assert.doesNotMatch(JSON.stringify(messages), /private/i)
})
