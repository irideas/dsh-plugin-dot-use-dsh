import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ReceiptFold, type Event } from '../../src/dsh/observation.ts'
import type { Data } from '../../src/types.ts'

const row = (seq: number, type: string, data: Data): Event => ({ seq, type, time: Date.now(), data })
const input = { id: 'msg-1', source: { kind: 'user', rpcId: 'mine' } }
const other = { id: 'msg-2', source: { kind: 'user', rpcId: 'web' } }
const reply = {
  content: [
    { type: 'reasoning', text: 'hidden' },
    { type: 'text', text: 'visible' },
  ],
}
const started = [row(0, 'turn/start', { turn: 1 }), row(1, 'user/message', input)]
const answered = row(2, 'assistant/message', { turn: 1, message: reply })
const end = (seq: number, kind: string) => row(seq, 'turn/end', { turn: 1, reason: { kind } })

test('DSH receipt requires a closed matching turn with a visible answer', () => {
  const f = new ReceiptFold('mine')
  f.ingest(started)
  assert.equal(f.view(true).status, 'running')
  assert.equal(f.view(false).status, 'needs_check')
  assert.deepEqual(f.view(true, ['approval', 'question']).interactions, [
    { kind: 'approval', channel: 'dsh-web' },
    { kind: 'question', channel: 'dsh-web' },
  ])
  f.ingest([answered])
  assert.equal(f.view(true).status, 'running')
  f.ingest([end(3, 'completed')])
  assert.equal(f.view(true).status, 'completed')
  assert.equal(f.view(false).result?.text, 'visible')
  assert.equal(f.view(false).seq, 3)
  assert.equal(JSON.stringify(f.view(false)).includes('hidden'), false)
  f.ingest([row(4, 'turn/start', { turn: 2 }), row(5, 'user/message', other)])
  assert.deepEqual(f.view(true, ['approval']).interactions, [])
  assert.equal(f.latestTurn, 2)
  assert.equal(f.targetTurn, 1)
  assert.equal(f.view(true).status, 'completed')
})

test('DSH recovered interruptions, missing replies, inherited turns and cursor gaps are not success', () => {
  for (const [kind, status] of Object.entries({
    interrupted: 'needs_check',
    forked: 'needs_check',
    aborted: 'cancelled',
    blocked: 'failed',
    'max-tokens': 'failed',
    error: 'failed',
  })) {
    const f = new ReceiptFold('mine')
    f.ingest([...started, answered, end(3, kind)])
    assert.equal(f.view(false).status, status)
  }
  const incomplete = new ReceiptFold('mine')
  incomplete.ingest([...started, end(2, 'completed')])
  assert.equal(incomplete.view(false).reason, 'RESULT_UNVERIFIED')
  const copied = new ReceiptFold('mine')
  copied.ingest([...started, answered, end(3, 'completed')], 4)
  assert.equal(copied.view(true).reason, 'RECEIPT_MISSING')
  const gap = new ReceiptFold('mine')
  gap.ingest([...started, end(3, 'completed')])
  assert.equal(gap.view(true).gap, true)
  assert.equal(gap.view(true).seq, 1)
  gap.ingest([answered, end(3, 'completed')])
  assert.equal(gap.view(true).status, 'needs_check')
})

test('queued, claimed, edited, removed and shared DSH inputs have distinct receipts', () => {
  const splice = (seq: number, data: Data) =>
    row(seq, 'agent/inbox/spliced', { target: 'next-turn', start: 0, ...data })
  const queued = splice(0, { inserted: [input] })
  const canceled = splice(1, { removedCount: 1, outcome: 'canceled', inserted: [] })
  const f = new ReceiptFold('mine')
  f.ingest([queued])
  assert.equal(f.pendingId, 'msg-1')
  assert.equal(f.view(true).stage, 'inbox')
  assert.equal(f.view(false).reason, 'COLD_INBOX')
  f.ingest([row(1, 'turn/start', { turn: 1 }), splice(2, { removedCount: 1, inserted: [] })])
  assert.equal(f.view(true).stage, 'claimed')
  f.ingest([row(3, 'user/message', input), row(4, 'user/message', other), end(5, 'completed')])
  assert.equal(f.view(true).reason, 'SHARED_TURN')
  assert.equal(f.view(true).result, undefined)
  const removed = new ReceiptFold('mine')
  removed.ingest([queued, canceled])
  assert.equal(removed.view(true).stage, 'queue_removed')
  const edited = new ReceiptFold('mine')
  edited.ingest([
    queued,
    splice(1, { removedCount: 1, outcome: 'canceled', inserted: [{ ...input, id: 'edit' }] }),
  ])
  assert.equal(edited.view(true).reason, 'INPUT_REPLACED')
})

test('test evidence requires the matching tool, entrypoint, digest and a bounded manifest', () => {
  const files = [{ path: 'test.js', sha256: 'a'.repeat(64) }]
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const checks = (tool: string, manifest: Data[], revision = hash(manifest)) => {
    const value = { kind: 'guard_test', exit_code: 0, revision, files: manifest }
    const msg = { toolCallId: 'id', content: [{ type: 'text', text: JSON.stringify(value) }] }
    const f = new ReceiptFold('mine')
    f.ingest([
      ...started,
      row(2, 'tool/call', { turn: 1, callId: 'id', name: tool }),
      row(3, 'tool/result', { turn: 1, message: msg }),
    ])
    return f.view(true).checks
  }
  assert.deepEqual(checks('run_tests', files)?.[0].files, files)
  assert.deepEqual(checks('read', files), [])
  assert.deepEqual(checks('run_tests', files, 'tampered'), [])
  assert.deepEqual(checks('run_tests', [...files, ...files]), [])
  assert.deepEqual(checks('run_tests', [{ ...files[0], path: 'other.js' }]), [])
  assert.deepEqual(checks('run_tests', [...files, { ...files[0], path: '../other.js' }]), [])
  assert.deepEqual(
    checks('run_tests', [
      ...files,
      ...Array.from({ length: 32 }, (_, i) => ({ ...files[0], path: i + '.js' })),
    ]),
    [],
  )
})
