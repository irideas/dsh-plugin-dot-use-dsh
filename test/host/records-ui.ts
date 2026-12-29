import assert from 'node:assert/strict'

export async function exerciseRecords(page: any, panel: any, capture: (s: string) => Promise<void>) {
  const routePath = '**/api/dotWorkAdmin/call'
  const at = '2026-01-26T07:15:42Z'
  let received = false
  const serve = async (route: any) => {
    const req = route.request().postDataJSON()
    assert.equal(req.payload.args.request.action, 'get')
    const job = {
      job_id: 'job_a',
      work_id: 'work_sample',
      session_id: 'session-offline',
      title: '订单对账检查',
      workspace: 'demo',
      created: at,
      updated_at: at,
      status: 'completed',
      mode: 'analysis',
      acceptance: 'pending',
    }
    const d = {
      event: 'work.completed',
      subscription: 'active',
      activated: '2026-01-26T07:12:11Z',
      queued: at,
      sent: at,
      attempts: 1,
    }
    const first = {
      id: 'a',
      name: '研发协作',
      attached: true,
      recent: [
        {
          ...job,
          notifications: {
            occurred: at,
            deliveries: [
              {
                ...d,
                status: received ? 'received' : 'pending',
                received: received ? '2026-01-26T07:15:43Z' : undefined,
              },
            ],
          },
        },
        {
          ...job,
          title: '确认发布范围',
          job_id: 'job_c',
          status: 'waiting_input',
          notifications: { deliveries: [] },
        },
        { ...job, title: '回归测试', job_id: 'job_d', status: 'running', notifications: { deliveries: [] } },
      ],
      activity: [
        {
          id: 1,
          tool: 'harness_read_result',
          at,
          status: 200,
          duration: 12,
          failed: true,
          code: 'SCOPE_DENIED',
        },
        { id: 2, tool: 'harness_list_sessions', at, status: 200, duration: 32, failed: false },
      ],
      status: { state: 'ready' },
    }
    const second = {
      id: 'b',
      name: '测试协作',
      attached: true,
      recent: [
        {
          ...job,
          job_id: 'job_b',
          notifications: { occurred: at, deliveries: [{ ...d, status: 'failed', error: 'timeout' }] },
        },
      ],
      activity: [],
      status: { state: 'ready' },
    }
    const data = {
      version: '0.3.0',
      clientVersion: '0.0.23',
      platform: 'linux-x64',
      connections: [first, second],
      workspaces: [{ id: 'demo', name: '培训样例' }],
      key: { configured: false },
    }
    await route.fulfill({
      json: { type: 'server-response', rpcId: req.rpcId, result: { ok: true, value: { ok: true, data } } },
    })
  }
  const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  const record = panel.locator('.dw-record')
  const find = (s: string) => panel.getByText(s, { exact: true }).first().waitFor()
  const search = panel.getByRole('searchbox')
  await page.route(routePath, serve)
  try {
    await click('工作记录')
    await click('刷新')
    await find('确认发布范围')
    await click('待处理')
    assert.equal(await record.count(), 1)
    await click('进行中')
    await find('回归测试')
    await click('全部')
    await search.fill('订单')
    assert.equal(await record.count(), 2)
    await panel.getByLabel('筛选连接').selectOption('a')
    assert.equal(await record.count(), 1)
    await record.getByRole('button').click()
    await find('等待重试')
    assert.ok(await panel.getByRole('button', { name: '会话不可用' }).isDisabled())
    received = true
    await click('刷新')
    await find('平台已接收')
    await find('验收 · 待复核')
    assert.equal(await search.inputValue(), '订单')
    await panel.getByLabel('筛选连接').selectOption('')
    await search.fill('')
    await record.first().getByRole('button').click()
    await capture('07-work')
    await search.fill('job_b')
    await record.getByRole('button').click()
    assert.match(await record.innerText(), /回调超时/)
    await click('诊断')
    await click('异常')
    assert.equal(await record.count(), 1)
    await record.getByRole('button').click()
    await find('200')
    await find('权限不足')
    await capture('10-calls')
    assert.match(await record.innerText(), /SCOPE_DENIED/)
    await click('通知投递')
    await click('异常')
    assert.equal(await record.count(), 1)
    await record.getByRole('button').click()
    assert.match(await record.innerText(), /job_b/)
    await click('全部')
    await record.first().getByRole('button').click()
    await capture('08-delivery')
    await page.setViewportSize({ width: 375, height: 740 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await capture('09-delivery-mobile')
    assert.ok(
      await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
    )
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.emulateMedia({ colorScheme: 'light' })
  } finally {
    await page.unroute(routePath, serve)
  }
  await click('刷新')
  await find('没有匹配的结束通知订阅记录。')
  console.log(
    'UI synthetic snapshots: status, connection, matching titles, refresh, delivery timeline, HTTP 200 tool failure',
  )
}
