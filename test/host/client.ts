import assert from 'node:assert/strict'
import type { Data } from '../../src/types.ts'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
export async function connect(endpoint: string, token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' },
  })
  const client = new Client({ name: 'dsh-web-fixture', version: '0.8.0' })
  await client.connect(transport)
  return client
}

export function structured(result: { structuredContent?: unknown }): Data {
  const data = result.structuredContent
  assert(
    data && typeof data === 'object' && !Array.isArray(data),
    'Expected an object in MCP structuredContent',
  )
  return data
}

export async function completedTask(client: Client, job_id: string): Promise<Data> {
  const deadline = performance.now() + 20000
  for (;;) {
    const remaining = Math.ceil(deadline - performance.now())
    assert.ok(remaining > 0, 'No terminal result within 20s')
    const reply = await client.callTool({
      name: 'harness_wait_tasks',
      arguments: { items: [{ job_id }], timeout_ms: Math.min(remaining, 15000) },
    })
    const page = structured(reply)
    assert.ok(!reply.isError, JSON.stringify(page))
    assert.equal(page.items.length, 1)
    const [item] = page.items
    assert.equal(item.job_id, job_id)
    if (!['accepted', 'running', 'starting', 'cancel_requested'].includes(item.status)) break
  }
  const result = await client.callTool({ name: 'harness_get_task', arguments: { job_id } })
  const job = structured(result)
  assert.ok(!result.isError, JSON.stringify(job))
  assert.equal(job.job_id, job_id)
  assert.equal(job.status, 'completed', JSON.stringify(job))
  return job
}

export async function jsonResource(client: Client, uri: string): Promise<Data> {
  const { contents } = await client.readResource({ uri })
  assert.equal(contents.length, 1)
  const [content] = contents
  assert.equal(content.uri, uri)
  assert.equal(content.mimeType, 'application/json')
  assert.ok('text' in content)
  return JSON.parse(content.text)
}
