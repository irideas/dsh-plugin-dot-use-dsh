import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'

export type WireRequest = {
  model: string
  reasoning_effort?: string
  messages: { role: string; content?: string; tool_calls?: { function: { name: string } }[] }[]
  tools?: { function: { name: string } }[]
}
type Action = string | { name: string; args: Record<string, unknown> }
export function quiz(subject: string) {
  const example = '📘 情境与参考答案："并发协作"时，对照工作编号、会话和原始记录。\n'
  return [
    subject + ' 第30题见末尾，token=fixture-obscured',
    ...Array.from({ length: 29 }, (_, i) => subject + ' 第' + (i + 1) + '题\n' + example.repeat(40)),
    '第30题：' + subject + ' 的末题答案为 ' + subject + '-终点🎯',
  ].join('\n')
}

export function plan(req: WireRequest): Action {
  const from = req.messages.findLastIndex(
    (message) =>
      message.role === 'user' && typeof message.content === 'string' && message.content.includes('DOT_CALC_'),
  )
  const last = req.messages.at(from)?.content
  if (typeof last !== 'string') return 'no fixture command'
  const subject = /DOT_CALC_QUIZ_(GIT|API|SQL)/.exec(last)?.[1]
  if (subject) return quiz(subject)
  const calls = req.messages
    .slice(from + 1)
    .flatMap((message) => message.tool_calls?.map((call) => call.function.name) ?? [])
  if (from >= 0 && last.includes('DOT_CALC_ASK')) {
    if (calls.length) return 'answer received'
    return {
      name: 'ask_user_question',
      args: {
        questions: [
          { id: 'format', question: 'Choose a format', options: [{ label: 'HTML' }, { label: 'PDF' }] },
          {
            id: 'theme',
            question: 'Pick a theme',
            multi_select: true,
            options: [{ label: 'Red' }, { label: 'Blue' }],
          },
          { id: 'note', question: 'Any more details?' },
        ],
      },
    }
  }
  if (from >= 0 && last.includes('DOT_CALC_DENY'))
    return (
      [
        { name: 'read', args: { path: '.hidden' } },
        { name: 'read', args: { path: '../outside.js' } },
        { name: 'write', args: { path: '../outside.js', content: 'blocked' } },
        { name: 'write', args: { path: 'link.js', content: 'blocked' } },
        { name: 'run_tests', args: { command: 'ignored' } },
      ][calls.length] ?? 'refused'
    )
  const add = 'function add(a,b){return a+b}\nmodule.exports={add}\n'
  const firstTest = "const {add}=require('./calculator.js')\nif(add(4,2)!==6) throw Error('sum failure')\n"
  const furtherTest = "if(add(-7,0)!==-7) throw Error('negative failure')\n"
  if (from >= 0 && last.includes('DOT_CALC_FIX') && !last.includes('DOT_CALC_MORE'))
    return (
      [
        { name: 'read', args: { path: 'calculator.js' } },
        { name: 'run_tests', args: {} },
        { name: 'write', args: { path: 'calculator.js', content: add } },
        {
          name: 'write',
          args: { path: 'test.js', content: firstTest + "if(add(3,0)!==3) throw Error('zero failure')\n" },
        },
        { name: 'run_tests', args: {} },
      ][calls.length] ?? 'fixture completed first turn'
    )
  if (last.includes('DOT_CALC_MORE'))
    return (
      [
        {
          name: 'write',
          args: {
            path: 'test.js',
            content: firstTest + "if(add(3,0)!==3) throw Error('zero failure')\n" + furtherTest,
          },
        },
        { name: 'run_tests', args: {} },
      ][calls.length] ?? 'fixture completed follow-up'
    )
  return 'fixture host acknowledged'
}
export async function startModel() {
  const requests: WireRequest[] = []
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return res.writeHead(404).end()
      let buf = ''
      for await (const chunk of req) {
        buf += chunk
        if (buf.length > 2e6) return res.writeHead(413).end()
      }
      const body: WireRequest = JSON.parse(buf)
      requests.push(body)
      if (
        body.messages.some(
          (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('DOT_CANCEL_WAIT'),
        )
      )
        await new Promise((r) => setTimeout(r, 550))
      if (
        process.env.DOT_TEST_LONG === '1' &&
        body.messages.some(
          (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('DOT_SLOW_TASK'),
        )
      )
        await new Promise((r) => setTimeout(r, 122000))
      const action = plan(body)
      const id = 'chatcmpl-' + randomUUID()
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      const chunk = (delta: unknown, reason: string | null = null) =>
        res.write(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: reason }],
          })}\n\n`,
        )
      chunk({ role: 'assistant' })
      if (typeof action === 'string') chunk({ content: action })
      else
        chunk({
          tool_calls: [
            {
              index: 0,
              type: 'function',
              id: 'call_' + randomUUID(),
              function: { name: action.name, arguments: JSON.stringify(action.args) },
            },
          ],
        })
      chunk({}, typeof action === 'string' ? 'stop' : 'tool_calls')
      res.end('data: [DONE]\n\n')
    } catch {
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, requests, baseURL: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1' }
}
