import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { localModelGate } from '../../scripts/fixture-openai.ts'

test('opt-in model gate rejects loose credentials and out-of-contract requests, pins model and limits calls without external I/O', async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dw-api-check-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'local')
  const secret = 'sk-' + randomBytes(16).toString('hex')
  const model = 'gpt-dummy'
  await writeFile(file, secret, { mode: 0o600 })
  await chmod(file, 0o644)
  await assert.rejects(localModelGate(file, model, 1), /0600/)
  await chmod(file, 0o600)
  await symlink(file, join(dir, 'symlink'))
  await assert.rejects(localModelGate(join(dir, 'symlink'), model, 1))
  await assert.rejects(localModelGate(file, 'http://localhost/', 1))
  await assert.rejects(localModelGate(file, model, 31))
  const realFetch = globalThis.fetch
  const mock = t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(input, 'https://api.openai.com/v1/responses')
    assert.equal(options.redirect, 'error')
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + secret)
    const payload = JSON.parse(String(options.body))
    assert.equal(payload.model, model)
    assert.equal(payload.store, false)
    assert.equal(payload.max_output_tokens, 4096)
    return new Response('data: fixture\n\n', { headers: { 'content-type': 'text/event-stream' } })
  })
  const gate = await localModelGate(file, model, 1)
  t.after(() => gate.close())
  assert.ok(!JSON.stringify(gate.live).includes(secret))
  const defaults = {
    model,
    stream: true,
    input: [{ type: 'message', role: 'user', content: 'fixture' }],
    tools: [{ name: 'read', type: 'function' }],
  }
  const request = (data = {}, auth = gate.live.credential) =>
    realFetch(gate.live.baseURL + '/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + auth },
      body: JSON.stringify({ ...defaults, ...data }),
    })
  assert.equal((await request({}, 'invalid')).status, 403)
  assert.equal((await request({ model: 'other' })).status, 400)
  assert.equal((await request({ tools: [{ type: 'web_search' }] })).status, 400)
  assert.equal((await request({ tools: [{ type: 'function', name: 'shell' }] })).status, 400)
  assert.equal((await request({ store: true })).status, 400)
  assert.equal((await request({ previous_response_id: 'external' })).status, 400)
  assert.equal(mock.mock.callCount(), 0)
  assert.equal(await (await request()).text(), 'data: fixture\n\n')
  assert.equal((await request()).status, 429)
  assert.equal(mock.mock.callCount(), 1)
  assert.equal(gate.calls(), 1)
})

import { runFixture } from './fixture.ts'

test(
  'DSH Web Responses request reaches a local replay through the opt-in model gate',
  { timeout: 190000 },
  async (t) => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'dw-dsh-gate-')))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'test-only')
    await writeFile(file, 'sk-' + randomBytes(16).toString('hex'), { mode: 0o600 })
    const model = 'gpt-dummy'
    const mock = t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
      assert.equal(input, 'https://api.openai.com/v1/responses')
      const data = JSON.parse(String(options.body))
      assert.equal(data.model, model)
      assert.deepEqual(data.tools.map((tool: { name: string }) => tool.name).sort(), [
        'ask_user_question',
        'edit',
        'list',
        'read',
        'run_tests',
        'write',
      ])
      const part = { type: 'output_text', text: 'offline response', annotations: [] }
      const item = {
        type: 'message',
        id: 'msg_offline',
        role: 'assistant',
        status: 'completed',
        content: [part],
      }
      const usage = {
        input_tokens: 20,
        output_tokens: 2,
        total_tokens: 22,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      }
      const result = {
        object: 'response',
        model,
        id: 'resp_test',
        status: 'completed',
        output: [item],
        usage,
      }
      const events = [
        { type: 'response.created', response: { ...result, status: 'in_progress', output: [] } },
        {
          type: 'response.output_item.added',
          output_index: 0,
          item: { ...item, status: 'in_progress', content: [] },
        },
        {
          type: 'response.content_part.added',
          output_index: 0,
          content_index: 0,
          item_id: item.id,
          part: { ...part, text: '' },
        },
        {
          type: 'response.output_text.delta',
          output_index: 0,
          content_index: 0,
          item_id: item.id,
          delta: part.text,
        },
        {
          type: 'response.output_text.done',
          output_index: 0,
          content_index: 0,
          item_id: item.id,
          text: part.text,
        },
        { type: 'response.content_part.done', output_index: 0, content_index: 0, item_id: item.id, part },
        { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: result },
      ]
      return new Response(
        events
          .map(
            (event, i) =>
              'event: ' +
              event.type +
              '\ndata: ' +
              JSON.stringify({ ...event, sequence_number: i + 1 }) +
              '\n\n',
          )
          .join(''),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    })
    const gate = await localModelGate(file, model, 1)
    t.after(() => gate.close())
    await runFixture(new URL('./responses.ts', import.meta.url), { live: gate.live })
    assert.equal(mock.mock.callCount(), 1)
  },
)
