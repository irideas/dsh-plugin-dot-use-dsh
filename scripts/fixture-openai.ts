import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { isAbsolute } from 'node:path'
import { pipeline } from 'node:stream/promises'

async function readKey(file: string) {
  if (!isAbsolute(file) || (await realpath(file)) !== file)
    throw new Error('Use a canonical absolute path to a private key file')
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = await handle.stat()
    if (
      !st.isFile() ||
      (st.mode & 0o7777) !== 0o600 ||
      st.uid !== process.getuid?.() ||
      st.nlink !== 1 ||
      st.size < 20 ||
      st.size > 1024
    )
      throw new Error('Expected a private 0600 key file owned by the current user')
    const key = (await handle.readFile('utf8')).trim()
    if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) throw new Error('Invalid authorization file')
    return key
  } finally {
    await handle.close()
  }
}

const tools = new Set(['ask_user_question', 'list', 'read', 'edit', 'write', 'run_tests'])
export async function localModelGate(keyFile: string, model: string, maxCalls: number) {
  if (
    !/^gpt-[A-Za-z0-9.-]{1,70}$/.test(model) ||
    !Number.isSafeInteger(maxCalls) ||
    maxCalls < 1 ||
    maxCalls > 30
  )
    throw new Error('Expected one gpt model and 1 to 30 calls')
  const key = keyFile === 'env:OPENAI_API_KEY' ? process.env.OPENAI_API_KEY : await readKey(keyFile)
  if (!key || !/^sk-[A-Za-z0-9_-]{16,}$/.test(key)) throw new Error('Authorized credential unavailable')
  if (keyFile === 'env:OPENAI_API_KEY') delete process.env.OPENAI_API_KEY
  const statuses: number[] = []
  const credential = randomBytes(32).toString('hex')
  let calls = 0
  const server = createServer({ requestTimeout: 15000 }, async (req, res) => {
    const deny = (status: number) => {
      if (!res.headersSent) res.writeHead(status)
      res.end()
    }
    try {
      if (
        req.method !== 'POST' ||
        req.url !== '/v1/responses' ||
        req.headers.authorization !== 'Bearer ' + credential ||
        req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
        req.headers.origin !== undefined
      )
        return deny(403)
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1024 * 1024) return deny(413)
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (
        body.model !== model ||
        body.stream !== true ||
        body.background ||
        body.previous_response_id ||
        body.conversation ||
        body.prompt ||
        body.store ||
        !Array.isArray(body.tools) ||
        !body.tools.length ||
        !body.tools.every(
          (tool: { type: string; name: string }) => tool.type === 'function' && tools.has(tool.name),
        ) ||
        !Array.isArray(body.input) ||
        body.input.some(
          (item: { type?: string }) =>
            !['message', 'function_call', 'function_call_output', 'reasoning'].includes(
              item.type ?? 'message',
            ),
        )
      )
        return deny(400)
      if (calls >= maxCalls) return deny(429)
      calls++
      const stop = new AbortController()
      res.on('close', () => stop.abort())
      const reply = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body,
          store: false,
          max_output_tokens: Math.min(body.max_output_tokens ?? 4096, 4096),
        }),
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]),
        redirect: 'error',
      })
      statuses.push(reply.status)
      if (!reply.ok || !reply.body) {
        await reply.body?.cancel()
        return deny(reply.ok ? 502 : reply.status)
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      const reader = reply.body.getReader()
      await pipeline(async function* () {
        while (true) {
          const { value, done } = await reader.read()
          if (done) return
          yield value
        }
      }, res)
    } catch {
      deny(502)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    live: {
      baseURL: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1',
      credential,
      model,
    },
    calls: () => calls,
    statuses: () => statuses.slice(),
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}
