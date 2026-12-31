import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Server } from '@modelcontextprotocol/server'
import { registerContext, cardUri } from '../../src/mcp/context.ts'
import { statusPage } from '../../src/web/status.ts'
import { pluginVersion } from '../../src/version.ts'
import type { Runtime } from '../../src/host/runtime.ts'
import type { Data } from '../../src/types.ts'

async function status(language?: string, accept = 'text/html') {
  const rt = {
    tools: () => ['harness_list_tasks'],
    status: () => ({ event_delivery: { mode: 'live' }, connection_id: 'fixture' }),
    call: (tool: string) => ({
      items:
        tool === 'harness_list_tasks'
          ? [{ title: '<img>工作', archived: true, status: 'completed' }]
          : [{ name: '<script>' }],
    }),
    events: { notifications: () => ({ deliveries: [{ event: 'work.completed', last_error: '<svg>' }] }) },
    access: { connectionId: 'fixture' },
  } as unknown as Runtime
  const request = { headers: { accept, 'accept-language': language } } as IncomingMessage
  let headers: Data = {},
    body = ''
  const response = {
    writeHead(code: number, h: Data) {
      assert.equal(code, 200)
      headers = h
    },
    end(value: string) {
      body = value
    },
  } as unknown as ServerResponse
  await statusPage(rt, request, response)
  return { headers, body }
}

test('status HTML negotiates language, escapes data and leaves JSON unchanged', async () => {
  const en = await status('fr, zh-CN;q=0.4, en-US;q=0.9')
  assert.equal(en.headers['Content-Language'], 'en')
  assert.ok(en.body.includes(pluginVersion))
  assert.match(en.body, /Authorized workspaces/)
  assert.match(en.body, /Archived/)
  for (const value of ['&lt;script&gt;', '&lt;img&gt;工作', '&lt;svg&gt;', 'work.completed'])
    assert.ok(en.body.includes(value))
  assert.doesNotMatch(en.body, /<img>|<script>|<svg>/)
  for (const language of [undefined, 'fr', 'zh-Hans, en;q=0.5', 'en;q=0', 'en"><img>']) {
    const zh = await status(language)
    assert.equal(zh.headers['Content-Language'], 'zh-CN')
    assert.match(zh.body, /授权工作区/)
  }
  const json = await status('en', 'application/json')
  assert.equal(json.headers['Content-Language'], undefined)
  assert.equal(json.body, (await status('zh', 'application/json')).body)
})

test('MCP card uses the parent locale and retains the original result when the host switches language', async () => {
  const handlers: Data = {}
  const server = {
    setRequestHandler(key: string, fn: unknown) {
      handlers[key] = fn
    },
  } as unknown as Server
  registerContext(server, { tools: () => ['harness_review_delivery'], call: async () => assert.fail() })
  const { contents } = await handlers['resources/read']({ params: { uri: cardUri } })
  const html = contents[0].text
  assert.match(html, /<html lang="zh-CN">/)
  assert.doesNotMatch(html, /innerHTML|tools\/call/)
  const rows: string[] = []
  const nodes: Data = {
    h2: {},
    '#meta': {},
    p: {},
    ul: { replaceChildren: () => (rows.length = 0), append: (li: Data) => rows.push(li.textContent) },
  }
  const document = {
    documentElement: { lang: 'zh-CN' },
    title: '',
    querySelector: (selector: string) => nodes[selector],
    createElement: () => ({}),
  }
  const sent: Data[] = []
  const parent = { postMessage: (message: Data) => sent.push(message) }
  let receive: (event: Data) => void
  runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1], {
    document,
    parent,
    window: {
      addEventListener: (_: string, listener: typeof receive) => {
        receive = listener
      },
    },
  })
  const send = (data: Data, source: object = parent) => receive({ source, data: { jsonrpc: '2.0', ...data } })
  assert.equal(sent[0].params.appInfo.version, pluginVersion)
  const init = { id: 1, result: { hostContext: { locale: 'en-GB' } } }
  send(init, {})
  assert.equal(sent.length, 1)
  send(init)
  assert.equal(document.title, 'Delivery checklist')
  assert.equal(nodes['#meta'].textContent, 'Loading…')
  send({
    method: 'ui/notifications/tool-result',
    params: {
      structuredContent: {
        work_id: 'w',
        items: [{ name: '<img>答复', availability: 'available', job_id: 'j' }],
        has_more: true,
        gaps: ['原始说明'],
      },
    },
  })
  assert.deepEqual(rows, ['<img>答复 · Version verified · j'])
  assert.equal(nodes.p.textContent, 'More pages available.\n原始说明')
  const method = 'ui/notifications/host-context-changed'
  send({ method, params: { theme: 'dark' } })
  assert.equal(document.documentElement.lang, 'en')
  send({ method, params: { locale: 'zh-Hans' } })
  assert.equal(document.title, '交付清单')
  assert.deepEqual(rows, ['<img>答复 · 版本已核对 · j'])
  send({ method: 'ui/notifications/tool-result', params: {} })
  assert.equal(nodes['#meta'].textContent, '请在对话中查看结果')
  assert.deepEqual(rows, [])
  assert.equal(nodes.p.textContent, '')
  assert.deepEqual(
    sent.map((v) => v.method),
    ['ui/initialize', 'ui/notifications/initialized'],
  )
})
