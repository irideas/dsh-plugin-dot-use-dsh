import assert from 'node:assert/strict'
import test from 'node:test'
import { coverage } from '../../src/audit/coverage.ts'
import type { Data } from '../../src/types.ts'

test('audit coverage ignores retries, failures, mixed revisions and separate authentication channels', () => {
  const page = (start_byte: number, end_byte: number, change: Data = {}) => ({
    session_id: 's',
    message_seq: 19,
    job_id: 'j',
    auth_channel: 'internal',
    revision: 'v1',
    is_error: false,
    status: 200,
    start_byte,
    end_byte,
    total_bytes: 32,
    content_bytes: end_byte - start_byte,
    tool: 'harness_read_result',
    ...change,
  })
  const parts = [
    page(18, 32),
    page(16, 24),
    page(16, 24),
    page(0, 10),
    page(10, 16, { is_error: true }),
    page(0, 16, { status: 499 }),
    page(10, 16, { content_bytes: 3 }),
    page(10, 16, { tool: 'harness_search' }),
    page(0, 16, { revision: 'v2' }),
    page(0, 16, { auth_channel: 'bearer' }),
  ]
  const summary = coverage(parts)
  assert.equal(summary.length, 3)
  assert.equal(summary[0].covered_bytes, 26)
  assert.deepEqual(summary[0].gaps, [[10, 16]])
  assert.ok(summary.every((row) => !row.complete))
  assert.ok(coverage([...parts, page(9, 20)])[0].complete)
})
