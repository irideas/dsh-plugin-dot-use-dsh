import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import type { Data } from '../../src/types.ts'
import { connect, structured } from '../host/client.ts'
import { runFixture } from '../host/fixture.ts'
import type { WireRequest } from '../host/model.ts'

const actions = [
  { name: 'read', args: { path: 'calculator.js' } },
  { name: 'shell', args: { command: 'node --test test.js' } },
  { name: 'edit', args: { path: 'calculator.js', old_string: 'return a-b', new_string: 'return a+b' } },
  { name: 'shell', args: { command: 'node --test test.js' } },
  { name: 'shell', args: { command: 'npm run build' } },
  {
    name: 'shell',
    args: {
      command: 'git init -q && git add calculator.js && git diff --cached --check && git ls-files --cached',
    },
  },
  { name: 'shell', args: { command: 'node check.js' } },
  { name: 'shell', args: { command: 'node subproject.js', cwd: 'checks' } },
]

export async function startEngineeringModel() {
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
      const task = body.messages.some((m) => m.role === 'user' && m.content?.includes('ENGINEERING_FIX'))
      const count = body.messages.reduce((n, m) => n + (m.tool_calls?.length ?? 0), 0)
      const action = task ? actions[count] : undefined
      const id = 'chatcmpl-' + randomUUID()
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      const chunk = (delta: Data, reason: string | null = null) =>
        res.write(
          'data: ' +
            JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created: Math.floor(Date.now() / 1000),
              model: body.model,
              choices: [{ index: 0, delta, finish_reason: reason }],
            }) +
            '\n\n',
        )
      chunk({ role: 'assistant' })
      if (action)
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
      else chunk({ content: task ? 'engineering sequence finished' : 'inspection finished' })
      chunk({}, action ? 'tool_calls' : 'stop')
      res.end('data: [DONE]\n\n')
    } catch {
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, requests, baseURL: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1' }
}

const sentinel = 'synthetic-fixture-do-not-copy'
const build = [
  "const fs = require('node:fs')",
  "if (require('./calculator.js').add(4, 2) !== 6) throw Error('invalid source')",
  "fs.writeFileSync('build-copy.txt', 'temporary build')",
  "fs.writeFileSync('calculator.js', 'temporary change')",
  "if (fs.readFileSync('calculator.js', 'utf8') !== 'temporary change') throw Error('write failed')",
  "console.log('build-copy-ok')",
  "console.error('build-stderr-ok')",
].join('\n')
const check = [
  "const fs = require('node:fs')",
  "const blocked = ['DOT_USE_DSH_TOKEN', 'FIXTURE_API_KEY', 'DOT_USE_DSH_CONFIG', 'DSH_HOME', 'DOT_USE_DSH_BWRAP', 'DOT_USE_DSH_BWRAP_SHA256']",
  "if (blocked.some(key => Object.hasOwn(process.env, key))) throw Error('inherited host environment')",
  "if (['.hidden', 'credentials.json', 'build-copy.txt', '.git'].some(p=>fs.existsSync(p))) throw Error('unexpected file')",
  "if (require('./calculator.js').add(4, 2) !== 6) throw Error('prior command escaped its copy')",
  "console.log('clean-copy-ok')",
].join('\n')

export async function fixtureScenario({ ctx, endpoint, token, workspaceId, root, requests }: Data) {
  assert.equal(process.platform, 'linux')
  assert.ok(
    ['DOT_USE_DSH_TOKEN', 'FIXTURE_API_KEY', 'DOT_USE_DSH_CONFIG', 'DSH_HOME', 'DOT_USE_DSH_BWRAP'].every(
      (key) => Object.hasOwn(process.env, key),
    ),
  )
  await mkdir(join(root, 'checks'))
  await writeFile(join(root, 'check.js'), check)
  await writeFile(
    join(root, 'checks', 'subproject.js'),
    [
      "const fs = require('node:fs')",
      "if (!fs.existsSync('subproject.js')) throw Error('wrong subproject')",
      "if (['calculator.js','../calculator.js','package.json','../package.json','../check.js'].some(p=>fs.existsSync(p))) throw Error('parent project leaked')",
      "console.log('subproject-only-ok')",
    ].join('\n'),
  )
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: 'fixture-calculator', private: true, scripts: { build: 'node build.js' } }),
  )
  await writeFile(join(root, 'build.js'), build)
  await writeFile(join(root, '.hidden'), sentinel, { mode: 0o600 })
  await writeFile(join(root, 'credentials.json'), JSON.stringify({ dummy: sentinel }), { mode: 0o600 })
  const before = await readdir(root, { recursive: true })
  const client = await connect(endpoint, token)
  async function call(name: string, args: Data) {
    const result = await client.callTool({ name: 'harness_' + name, arguments: args })
    const data = structured(result)
    assert.ok(!result.isError, name + ' failed: ' + data.code)
    return data
  }
  async function complete(task: string) {
    const { job_id } = await call('start_task', {
      request_id: randomUUID(),
      workspace_id: workspaceId,
      task,
    })
    for (let i = 0; i < 900; i++) {
      const job = await call('get_task', { job_id })
      if (!['accepted', 'starting', 'running'].includes(job.status)) {
        assert.equal(job.status, 'completed', job.reason ?? job.stage)
        return job
      }
      await wait(100)
    }
    throw new Error('Engineering fixture did not finish in 90s')
  }
  try {
    const job = await complete('ENGINEERING_FIX')
    assert.equal(job.result.text, 'engineering sequence finished')
    const evidence = job.checks.filter((item: Data) => item.tool === 'shell')
    assert.deepEqual(
      evidence.map((item: Data) => item.exit_code),
      [1, 0, 0, 0, 0, 0],
    )
    assert.ok(evidence.every((item: Data) => item.isolated && !item.matches_delivery))
    assert.notEqual(job.acceptance, 'passed')
    using cut = await ctx
      .get('sessionQuery')
      .observeSession(job.session_id, { projectionMode: 'none', signal: AbortSignal.timeout(5000) })
    const calls = cut.events.filter((e: Data) => e.type === 'tool/call')
    assert.deepEqual(
      calls.map((e: Data) => e.data.name),
      actions.map((a) => a.name),
    )
    const shell = calls
      .filter((e: Data) => e.data.name === 'shell')
      .map((e: Data, i: number) => {
        const msg = cut.events.find(
          (r: Data) => r.type === 'tool/result' && r.data.message.toolCallId === e.data.callId,
        )?.data.message
        assert.ok(msg, 'missing shell receipt ' + i)
        const text = msg.content
          .filter((part: Data) => part.type === 'text')
          .map((part: Data) => part.text)
          .join('\n')
        assert.ok(!text.includes(sentinel))
        assert.ok(
          text.startsWith('{'),
          'shell ' +
            i +
            ' did not return a structured receipt: ' +
            (/^[A-Z_]{3,40}$/.test(text) ? text : 'tool error'),
        )
        const receipt = JSON.parse(text)
        assert.equal(receipt.kind, 'isolated_shell')
        assert.equal(receipt.persisted, false)
        assert.equal(receipt.truncated, false)
        return receipt
      })
    assert.deepEqual(
      shell.map((r: Data) => r.exit_code),
      [1, 0, 0, 0, 0, 0],
    )
    assert.match(shell[1].stdout, /test\.js/)
    assert.match(shell[2].stdout, /build-copy-ok/)
    assert.match(shell[2].stderr, /build-stderr-ok/)
    assert.match(shell[3].stdout, /calculator\.js/)
    assert.match(shell[4].stdout, /clean-copy-ok/)
    assert.match(shell[5].stdout, /subproject-only-ok/)
    assert.equal(shell[5].snapshot.count, 1)
    assert.deepEqual((await readdir(root, { recursive: true })).sort(), before.sort())
    assert.equal(
      await readFile(join(root, 'calculator.js'), 'utf8'),
      'function add(a,b){return a+b}\nmodule.exports={add}\n',
    )
    assert.deepEqual(job.result.changed, ['calculator.js'])
    assert.ok(
      requests
        .filter((r: WireRequest) => r.tools?.length)
        .every((r: WireRequest) => r.tools?.some((t) => t.function.name === 'shell')),
    )
    assert.ok(!JSON.stringify(requests).includes(sentinel))
    assert.equal((await complete('ENGINEERING_INSPECT')).result.text, 'inspection finished')
    assert.deepEqual(
      requests
        .at(-1)
        .tools.map((t: Data) => t.function.name)
        .sort(),
      ['ask_user_question', 'edit', 'list', 'read', 'run_tests', 'shell', 'write'],
    )
  } finally {
    await client.close()
  }
}

if (!new URL(import.meta.url).searchParams.has('engineering')) {
  test(
    'Linux DSH rc.5 engineering: persistent edit, temporary Node/npm/Git work and credential isolation',
    {
      skip: process.platform !== 'linux' || process.env.DOT_USE_DSH_TEST_ENGINEERING !== '1',
      timeout: 235000,
    },
    async () => {
      await runFixture(new URL('?engineering=1', import.meta.url), { timeoutMs: 110000 })
    },
  )
}
