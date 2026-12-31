import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionAccess, workLabel, workCounts, deliveryIssue, deliveryLabel } from '../../client/records.ts'
import type { Delivery } from '../../client/model.ts'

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

test('work labels distinguish execution outcomes and incomplete plans', () => {
  const single = { rootCount: 1, cancelled: 0, failed: 0 }
  assert.equal(workLabel({ ...single, phase: 'completed' }), '已完成')
  assert.equal(workLabel({ ...single, phase: 'failed', failed: 1 }), '执行失败')
  assert.equal(workLabel({ ...single, phase: 'cancelled', cancelled: 1 }), '已取消')
  assert.equal(workLabel({ ...single, phase: 'waiting_input' }), '等待处理')
  assert.equal(workLabel({ ...single, phase: 'needs_check' }), '执行状态未知')
  assert.equal(workLabel({ ...single, phase: 'pending' }), '待启动')
  assert.equal(workLabel({ ...single, phase: 'pending', missing: 1 }), '计划未派齐')
  assert.equal(workLabel({ ...single, phase: 'pending', missing: 1, pending: 1 }), '待启动')
  assert.equal(workLabel({ ...single, phase: 'pending', queued: 1 }), '排队续做')
  assert.equal(workLabel({ ...single, phase: 'running' }), '进行中')
  const mixed = { rootCount: 3, completed: 1, failed: 1, cancelled: 1, finished: 3 }
  assert.equal(workLabel({ ...mixed, phase: 'failed' }), '部分失败（1 项）')
  assert.equal(workLabel({ ...mixed, phase: 'cancelled', failed: 0 }), '部分取消（1 项）')
  assert.equal(workCounts(mixed), '已登记 3 项 · 已结束 3 / 3 · 完成 1 项 · 失败 1 项 · 取消 1 项')
  assert.match(workCounts({ ...mixed, expected: 5 }), /待登记 2 项 · 已结束 3 \/ 5/)
  assert.equal(workCounts({ ...mixed, expected: 2 }), workCounts(mixed))
  assert.match(workCounts({ ...mixed, queued: 2, pending: 1 }), /待启动 1 项 · 排队续做 2 项/)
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
  assert.equal(deliveryLabel(event('received', 1)), 'OpenAI 已接收')
  assert.equal(deliveryLabel(event('waiting', 0, 'expired')), '订阅已过期')
  assert.ok(deliveryIssue(event('waiting', 0, 'expired')))
  assert.ok(!deliveryIssue(event('waiting')))
  assert.ok(!deliveryIssue(event('received', 1, 'expired')))
  for (const status of ['failed', 'suppressed', 'not_queued']) assert.ok(deliveryIssue(event(status)))
})
