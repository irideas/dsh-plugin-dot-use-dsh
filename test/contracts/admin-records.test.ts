import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionAccess, workGroup, deliveryIssue, deliveryLabel } from '../../client/records.ts'
import type { Delivery, Job } from '../../client/model.ts'

test('management page rechecks the host session, archive and workspace at navigation time', () => {
  const opened: string[] = []
  const list = { ids: ['s'], phase: 'pending', byId: { s: {} } }
  const space = {
    items: [{ workspaceId: 'A', sessionIds: ['s'] }],
    archivedSessionIds: [] as string[],
    state: 'idle',
    phase: 'ready',
  }
  const nav = sessionAccess({
    sessions: { list: { getSnapshot: () => list } },
    workspaces: { list: { getSnapshot: () => space } },
    uiWorkspace: { openSession: (id: string) => opened.push(id) },
  })
  assert.equal(nav.status('s', 'A'), '正在核对会话')
  list.phase = 'ready'
  assert.equal(nav.status('s', 'A'), '')
  nav.open('s', 'A')
  space.archivedSessionIds.push('s')
  assert.equal(nav.status('s', 'A'), '会话已归档')
  nav.open('s', 'A')
  space.archivedSessionIds = []
  space.items[0].workspaceId = 'B'
  assert.equal(nav.status('s', 'A'), '会话与工作区不匹配')
  nav.open('s', 'A')
  list.ids = []
  assert.equal(nav.status('s', 'B'), '会话不可用')
  nav.open('s', 'B')
  assert.deepEqual(opened, ['s'])
})

test('work needing intervention stays visible even after execution finishes', () => {
  const category = (status: string, acceptance?: string) => workGroup({ status, acceptance } as Job)
  for (const s of ['accepted', 'running', 'cancel_requested']) assert.equal(category(s), '进行中')
  for (const s of ['failed', 'needs_check', 'waiting_input']) assert.equal(category(s), '待处理')
  assert.equal(category('completed', 'failed'), '待处理')
  assert.equal(category('completed', 'passed'), '已结束')
  assert.equal(category('cancelled'), '已结束')
})

test('delivery distinguishes waiting, expiry, retries and platform acknowledgment', () => {
  const event = (status: string, attempts = 0, subscription = 'active'): Delivery => ({
    event: 'work.completed',
    status,
    subscription,
    attempts,
  })
  assert.equal(deliveryLabel(event('pending')), '待投递')
  assert.equal(deliveryLabel(event('pending', 1)), '等待重试')
  assert.equal(deliveryLabel(event('received', 1)), '平台已接收')
  assert.equal(deliveryLabel(event('waiting', 0, 'expired')), '订阅已过期')
  assert.ok(deliveryIssue(event('waiting', 0, 'expired')))
  assert.ok(!deliveryIssue(event('waiting')))
  assert.ok(!deliveryIssue(event('received', 1, 'expired')))
  for (const status of ['failed', 'suppressed', 'not_queued']) assert.ok(deliveryIssue(event(status)))
})
