import assert from 'node:assert/strict'
import type { Data } from '../../src/types.ts'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
export async function connect(endpoint: string, token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' },
  })
  const client = new Client({ name: 'dsh-web-fixture', version: '0.2.0' })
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
