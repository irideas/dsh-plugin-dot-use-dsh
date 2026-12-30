import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import type { AuditRecorder } from '../audit/store.ts'
import { observe } from './diagnostics.ts'
import { makeHandler, requestLimit, responseLimit, type Dispatcher } from './server.ts'

export { toolNames } from './catalog.ts'
export type { EventRpc } from '../events/index.ts'

export interface McpOptions extends Dispatcher {
  port: number
  audit?: AuditRecorder
  token: string
  web?: (req: IncomingMessage, res: ServerResponse) => void
}

const forwarded = ['content-type', 'accept', 'mcp-protocol-version', 'mcp-method', 'mcp-name']

function authorized(req: IncomingMessage, expected: Buffer) {
  const internal = req.headersDistinct['x-internal-auth']
  const auth = req.headersDistinct.authorization
  if ((internal?.length ?? 0) + (auth?.length ?? 0) !== 1) return false
  const raw = internal?.[0] ?? auth?.[0]?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if (!raw) return false
  const value = Buffer.from(raw)
  return value.length === expected.length && timingSafeEqual(value, expected)
}

function fail(res: ServerResponse, status: number, code = -32600, message = 'Invalid request') {
  if (res.headersSent) {
    res.destroy()
    return
  }
  res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }))
}

async function body(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = []
  let size = 0
  if (Number(req.headers['content-length']) > requestLimit) return fail(res, 413)
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.byteLength
    if (size > requestLimit) return fail(res, 413)
    chunks.push(chunk)
  }
  let data: unknown
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    return fail(res, 400, -32700, 'Parse error')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(res, 400)
  const { id, method, params } = data as Record<string, unknown>
  if (typeof method !== 'string' || method.length > 200) return fail(res, 400)
  if (
    id !== undefined &&
    !Number.isSafeInteger(id) &&
    !(typeof id === 'string' && /^[^\x00-\x1f]{1,128}$/.test(id))
  )
    return fail(res, 400)
  if (id === undefined && ['tools/call', 'events/subscribe', 'events/unsubscribe'].includes(method))
    return fail(res, 400)
  // MCP 2026-07-28 strips legacy task parameters. Never convert a task request into an ordinary write.
  if (
    method === 'tools/call' &&
    params &&
    Object.keys(params).some((k) => !['name', 'arguments', '_meta'].includes(k))
  ) {
    return fail(res, 400, -32602, 'Unsupported tool request parameters')
  }
  const pending = [{ item: data, depth: 0 }]
  while (pending.length) {
    const { item, depth } = pending.pop()!
    if (depth > 16) return fail(res, 400)
    for (const [key, child] of Object.entries(item)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) return fail(res, 400)
      if (child && typeof child === 'object') pending.push({ item: child, depth: depth + 1 })
    }
  }
  return data
}

export async function startMcp(options: McpOptions) {
  const api = await openRouter(options.port)
  try {
    api.attach(options)
  } catch (e) {
    await api.close()
    throw e
  }
  return api
}

export async function openRouter(listenPort: number, health?: () => object) {
  type Route = {
    options: McpOptions
    expected: Buffer
    handler: ReturnType<typeof makeHandler>
    detach: () => Promise<void>
  }
  const routes = new Set<Route>()
  let stopping = false
  const pending = new Set<Promise<unknown>>()
  async function track<T>(run: () => Promise<T>): Promise<T> {
    if (stopping) throw new Error('Server stopping')
    const job = run()
    pending.add(job)
    try {
      return await job
    } finally {
      pending.delete(job)
    }
  }
  function attach(options: McpOptions) {
    if (
      stopping ||
      !/^[!-~]{32,512}$/.test(options.token) ||
      [...routes].some((r) => r.options.token === options.token)
    )
      throw new Error('Private MCP credential required')
    const expected = Buffer.from(options.token)
    let detached = false
    const run = <T>(task: () => Promise<T>) =>
      track(() => {
        if (detached) throw new Error('Connection closed')
        return task()
      })
    const events = options.events
    const handler = makeHandler({
      tools: () => (stopping || detached ? [] : options.tools()),
      call: (name, args, signal) => run(() => options.call(name, args, signal)),
      readArtifact: options.readArtifact ? (args) => run(() => options.readArtifact!(args)) : undefined,
      events: events && {
        capabilities: events.capabilities,
        handle: (m, p) => run(() => events.handle(m, p)),
      },
    })
    async function detach() {
      if (detached) return
      detached = true
      routes.delete(route)
      expected.fill(0)
      await handler.close()
    }
    const route = { options, expected, handler, detach }
    routes.add(route)
    return detach
  }
  const inFlight = new Set<Promise<void>>()
  async function serve(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (stopping) return fail(res, 503)
    const { headers, headersDistinct: all } = req
    const host = headers.host
    const port = req.socket.localPort
    if (all.host?.length !== 1 || !(host === '127.0.0.1:' + port || host === 'localhost:' + port))
      return fail(res, 403)
    if (headers.origin !== undefined && headers.origin !== 'http://' + host) return fail(res, 403)
    if (health && req.url === '/healthz' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(health()))
      return
    }
    const route = [...routes].find((r) => authorized(req, r.expected))
    if (!route) return fail(res, 401, -32001, 'Authentication required')
    const { options, handler } = route
    if (headers['mcp-session-id'] !== undefined) return fail(res, 400, -32600, 'Stateless endpoint')
    if (req.url === '/status' && req.method === 'GET' && options.web) {
      await options.web(req, res)
      return
    }
    if (req.url !== '/mcp') return fail(res, 404)
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return fail(res, 405)
    }
    if (headers['content-encoding'] || all['content-type']?.length !== 1) return fail(res, 415)
    const parsedBody = await body(req, res)
    if (parsedBody === undefined || res.destroyed) return
    if (stopping) return fail(res, 503)
    if (!routes.has(route)) return fail(res, 401)
    const safe = new Headers()
    for (const key of forwarded) {
      const values = all[key]
      if (values) safe.set(key, values.join(', '))
    }
    const abort = new AbortController()
    res.on('close', () => abort.abort())
    const request = new Request('http://' + host + '/mcp', {
      method: 'POST',
      headers: safe,
      signal: abort.signal,
    })
    const started = performance.now()
    const channel = all['x-internal-auth'] ? 'internal' : 'bearer'
    let answer: Response, content: string
    try {
      answer = await handler.fetch(request, { parsedBody })
      content = await answer.text()
    } catch (error) {
      observe(parsedBody, started, res.destroyed ? 499 : 500, '', options.audit, channel)
      throw error
    }
    const withheld =
      Buffer.byteLength(content) > responseLimit ||
      content.includes(options.token) ||
      [...routes].some((r) => content.includes(r.options.token))
    observe(
      parsedBody,
      started,
      withheld ? 500 : res.destroyed ? 499 : answer.status,
      withheld ? '' : content,
      options.audit,
      channel,
    )
    if (res.destroyed) return
    if (!routes.has(route)) return fail(res, 401)
    if (withheld) return fail(res, 500, -32603, 'Response withheld')
    res.writeHead(answer.status, {
      'Content-Type': answer.headers.get('Content-Type') ?? 'application/json',
    })
    res.end(content)
  }
  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 8000, maxHeaderSize: 16384 },
    (req, res) => {
      const task = serve(req, res).catch(() => fail(res, 500, -32603, 'Internal error'))
      inFlight.add(task)
      void task.finally(() => inFlight.delete(task))
    },
  )
  server.maxConnections = 64
  server.setTimeout(60000)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(listenPort, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const port = (server.address() as { port: number }).port
  let closed: Promise<void> | undefined
  async function stop() {
    stopping = true
    const done = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await Promise.allSettled([...routes].map((r) => r.detach()))
    await Promise.allSettled(inFlight)
    await Promise.allSettled(pending)
    await done
  }
  return { port, attach, close: () => (closed ??= stop()) }
}
