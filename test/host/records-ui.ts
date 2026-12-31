import assert from 'node:assert/strict'
import { dirname, join, sep } from 'node:path'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { Journal } from '../../src/work/index.ts'
import { Events } from '../../src/events/index.ts'
import { pin } from '../../src/policy/config.ts'
import { changes, snapshot } from '../../src/files/changes.ts'
import { createAudit } from '../../src/audit/store.ts'

const content =
  Array.from(
    { length: 95 },
    (_, i) =>
      '第 ' +
      (i + 1) +
      ' 题 · 如何验证订单同步？\n请覆盖有效请求、重复提交与网络重试，说明如何确认每笔交易只处理一次。\n',
  ).join('\n') + '末题校验 · 完成'
async function examples(home: string, root: string, workspace: string, ids: string[]) {
  const stateDir = join(home, 'dot-use-dsh/state')
  const dir = dirname(home)
  assert(dir.split(sep).at(-1)?.startsWith('dot-ui-'))
  assert.equal(await realpath(root), root)
  assert.ok(root.startsWith(dir + sep), 'Must use a disposable DSH workspace')
  const before = await snapshot(root)

  const path = '接口测试.md'
  await writeFile(join(root, path), content, { flag: 'wx' })
  const after = await snapshot(root)
  const diff = changes(before, after).find((c) => c.path === path)
  assert(diff?.sha256)
  const journal = new Journal(stateDir)
  const events = new Events(journal.db)
  journal.emit = (e) => events.record(e)
  const args = { workspace_id: workspace, binding_key: pin(root) }
  const db = journal.db
  try {
    for (const [i, connectionId] of ids.entries()) {
      const owner = { connectionId, workspaceIds: [workspace] }
      const tasks =
        i === 0
          ? ['接口测试', 'SQL 查询', 'Git 协作']
          : i === 1
            ? ['测试通道 · 复核数据库版本']
            : ['协作组 · 校对术语', '协作组 · 整理附录']
      const extra =
        i === 0
          ? ['发布前检查', '结算异常复盘']
          : Array.from({ length: i === 1 ? 4 : 13 }, (_, j) => '练习 ' + j)
      for (const task of extra) {
        const job = journal.submit(owner, { ...args, task, request_id: task })
        journal.claim(job.job_id)
        journal.observe(job.job_id, {
          status: 'completed',
          stage: 'turn_end',
          seq: 5,
          result: { text: '复核完成' },
        })
      }
      let work = {}
      for (const task of tasks) {
        const j = journal.submit(owner, {
          ...args,
          task,
          request_id: task,
          ...(Object.keys(work).length
            ? work
            : {
                context_update: { objective: '新人培训题库' },
                report_policy: 'each',
                expected_jobs: tasks.length,
              }),
        })
        journal.claim(j.job_id)
        const failed = task === 'SQL 查询'
        const cancelled = task === '协作组 · 整理附录'
        const file = task === '接口测试'
        const observed = journal.observe(j.job_id, {
          status: failed ? 'failed' : cancelled ? 'cancelled' : 'completed',
          stage: 'turn_end',
          seq: 6,
          reason: failed ? '未指定目标数据库。请确认版本后继续。' : undefined,
          checks: file ? [{ source: 'tool', tool: 'shell', isolated: true, exit_code: 0, seq: 4 }] : [],
          changes: file ? [{ ...diff, attributed: true }] : [],
          result:
            failed || cancelled
              ? undefined
              : { text: '题目已整理，请核对原始交付物。', revision: after.revision },
        })
        work = { work_id: j.work_id, expected_work_revision: observed.work_revision }
        if (!file) continue
        const event = db
          .prepare("SELECT id,revision,occurred FROM dw_events WHERE job=? AND kind='work.completed'")
          .get(j.job_id)!
        const t = Number(event.occurred)
        db.prepare(
          "INSERT INTO dw_subscriptions(id,owner,workspace,work,job,kind,destination,expires,state,verified_at,activated_at) VALUES('example',?,?,?,?,'work.completed','example',?,'ended',?,?)",
        ).run(connectionId, workspace, j.work_id, j.job_id, t + 1000, t - 60000, t - 50000)
        db.prepare(
          "INSERT INTO dw_outbox(subscription,event,status,attempts,nextAttempt,queued_at,sent_at,acknowledged_at,delivery_reason,lastCode) VALUES('example',?,'received',1,0,?,?,?,'live',204)",
        ).run(event.id, t, t + 1, t + 2)
        db.prepare(
          "INSERT INTO dw_receipts(owner,event_id,job_id,revision,request_id,outcome,handled_at) VALUES(?,?,?,?,'example','processed',?)",
        ).run(connectionId, event.id, j.job_id, event.revision, t + 3)
      }
    }
    for (const id of [ids[0], ids[2]]) {
      const audit = createAudit(stateDir, id, {}, undefined, [workspace])!
      try {
        for (const tool of [
          'harness_list_sessions',
          ...Array(id === ids[0] ? 1 : 13).fill('harness_read_result'),
        ])
          audit.record(
            {
              tool,
              method: 'tools/call',
              started: performance.now() - 20,
              status: 200,
              isError: tool === 'harness_read_result',
              code: tool === 'harness_read_result' ? 'SCOPE_DENIED' : undefined,
            },
            {},
            {},
            'internal',
          )
      } finally {
        audit.close()
      }
    }
  } finally {
    events.close()
    journal.close()
  }
}

export async function exerciseRecords(
  page: any,
  panel: any,
  capture: (s: string) => Promise<void>,
  home: string,
  key: string,
  openSibling: () => Promise<any>,
  restart: (seed: () => Promise<void>) => Promise<void>,
) {
  const control = (action: string) => panel.locator('[data-action="' + action + '"]')
  const input = (name: string) => panel.locator('[name="' + name + '"]')
  const rows = panel.locator('[data-connection]')
  const add = async (i: number, name: string) => {
    await control('add').click()
    await input('immediate').uncheck()
    await input('autoStart').uncheck()
    await input('name').fill(name)
    await input('tunnelId').fill('tunnel_fixture_secondary_' + i)
    await input('key').fill(key + '-' + i)
    await input('workspace').first().check()
    await control('save').click()
    await rows.nth(i).waitFor()
  }
  await add(1, '团队 · 测试通道')
  await add(2, '协作组 · 主通道')
  const ids = await rows.evaluateAll((buttons: HTMLElement[]) => buttons.map((b) => b.dataset.connection))
  await control('tab-settings').click()
  await control('edit').click()
  const workspace = await input('workspace').first().inputValue()
  const root = await panel.locator('.dw-list .dw-row .dw-fine').first().innerText()
  assert.equal(await rows.count(), 3)
  assert.equal(await control('tab-settings').getAttribute('aria-pressed'), 'true')
  assert.equal(await panel.getByRole('navigation', { name: '当前连接' }).getByRole('button').count(), 5)
  await capture('14-edit')
  await input('name').fill('草稿名称')
  await control('tab-work').click()
  await control('stay').click()
  assert.equal(await input('name').inputValue(), '草稿名称')
  await control('tab-work').click()
  await control('leave').click()
  assert.equal(await control('tab-work').getAttribute('aria-pressed'), 'true')
  await control('tab-settings').click()
  await control('edit').click()
  assert.equal(await input('name').inputValue(), '协作组 · 主通道')
  await input('key').fill(key + '-not-saved')
  await rows.first().click()
  await control('stay').click()
  await rows.first().click()
  await control('leave').click()
  await restart(() => examples(home, root, workspace, ids))
  await rows.first().click()
  const find = (s: string) => panel.getByText(s, { exact: true }).first().waitFor()
  await find('SQL 查询')
  await find('部分失败（1 项）')
  await find('已登记 3 项 · 已结束 3 / 3 · 完成 2 项 · 失败 1 项 · 取消 0 项')
  await capture('07-work')
  assert.ok(
    await rows.evaluateAll((buttons: HTMLElement[]) =>
      buttons.every((b) => {
        const label = b.querySelector('strong')!
        return label.scrollWidth <= label.clientWidth
      }),
    ),
  )
  const filter = panel.getByLabel('筛选状态')
  await filter.selectOption('attention')
  await find('没有匹配的工作')
  await filter.selectOption('completed')
  await panel.locator('.dw-work-detail').getByText('已完成', { exact: true }).waitFor()
  await control('job').first().click()
  await control('archive').click()
  await find('已归档委派，原会话与交付物仍保留。')
  await filter.selectOption('archived')
  await panel.locator('.dw-work-detail').getByText('已归档', { exact: true }).waitFor()
  await panel.locator('.dw-work-detail').getByText('已完成', { exact: true }).waitFor()
  await control('job').first().click()
  await control('archive').click()
  await find('委派已恢复。')
  await find('没有匹配的工作')
  await filter.selectOption('all')
  await find('SQL 查询')
  await rows.nth(2).click()
  await filter.selectOption('cancelled')
  await find('部分取消（1 项）')
  await find('已登记 2 项 · 已结束 2 / 2 · 完成 1 项 · 失败 0 项 · 取消 1 项')
  await rows.first().click()
  await page.setViewportSize({ width: 1440, height: 710 })
  const workSearch = panel.getByLabel('搜索工作')
  await workSearch.fill('培训')
  await find('Git 协作')
  await control('job').first().click()
  await find('会话不可用')
  const scroll = panel.locator('.dw-scroll')
  await scroll.evaluate((el: HTMLElement) => {
    el.scrollTop = 120
  })
  await page.waitForFunction(() => document.querySelector('.dw-scroll')!.scrollTop >= 119)
  await rows.nth(1).click()
  await find('测试通道 · 复核数据库版本')
  assert.equal(await panel.getByText('SQL 查询', { exact: true }).count(), 0)
  await control('tab-events').click()
  await rows.first().click()
  await find('会话不可用')
  assert.equal(await workSearch.inputValue(), '培训')
  await page.waitForFunction(() => document.querySelector('.dw-scroll')!.scrollTop >= 119)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await rows.nth(1).click()
  assert.equal(await control('tab-events').getAttribute('aria-pressed'), 'true')
  await control('tab-guide').click()
  await panel.getByRole('region', { name: '使用指南' }).waitFor()
  assert.equal(await rows.count(), 0)
  assert.equal(await panel.locator('[role=tablist], [role=tabpanel], .dw-count').count(), 0)
  for (const action of ['refresh', 'add', 'tab-events']) assert.equal(await control(action).count(), 0)
  await control('tab-guide').click()
  await rows.nth(1).waitFor()
  assert.equal(await rows.nth(1).getAttribute('aria-selected'), 'true')
  assert.equal(await control('tab-events').getAttribute('aria-pressed'), 'true')
  await rows.first().click()
  const rpc = new URL('/api/dotUseDshAdmin/call', page.url()).href
  const late = Promise.withResolvers<void>()
  const sent = Promise.withResolvers<void>()
  const done = Promise.withResolvers<void>()
  let held = false
  const delay = async (route: any) => {
    const request = route.request().postDataJSON().payload.args.request
    if (held || request.action !== 'work.detail' || request.payload.id !== ids[0]) return route.fallback()
    held = true
    const response = await route.fetch()
    const json = await response.json()
    json.result.value.data.work.title = '不应出现的旧工作详情'
    sent.resolve()
    await late.promise
    try {
      await route.fulfill({ json })
    } catch {
    } finally {
      done.resolve()
    }
  }
  await page.route(rpc, delay)
  try {
    await control('refresh').click()
    await sent.promise
    await rows.nth(1).click()
    await rows.first().click()
    await find('会话不可用')
    late.resolve()
    await done.promise
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    assert.equal(await panel.getByText('不应出现的旧工作详情').count(), 0)
    await find('SQL 查询')
  } finally {
    late.resolve()
    await page.unroute(rpc, delay)
  }
  const requests: any[] = []
  const pendingQuestion = async (route: any) => {
    const req = route.request().postDataJSON().payload.args.request
    if (req.action === 'question.answer') {
      requests.push(req.payload)
      const postData = route.request().postDataJSON()
      postData.payload.args.request = { action: 'connections.summary', payload: {} }
      const response = await route.fetch({ postData })
      const fixture = await response.json()
      const accepted = requests.length === 2
      fixture.result.value.data = { accepted, applied: accepted, requestId: req.payload.requestId }
      return route.fulfill({ response, json: fixture })
    }
    if (req.action !== 'work.detail' || requests.length >= 2) return route.fallback()
    const response = await route.fetch()
    const fixture = await response.json()
    Object.assign(fixture.result.value.data.items[0], {
      status: 'waiting_input',
      interactions: [
        {
          kind: 'question',
          interactionId: 'ordinary',
          questions: [
            {
              id: 'level',
              question: '选择培训级别',
              options: [{ label: '基础' }, { label: '进阶' }],
              multiple: false,
              allowCustom: false,
            },
          ],
        },
      ],
    })
    return route.fulfill({ response, json: fixture })
  }
  await page.route(rpc, pendingQuestion)
  try {
    await control('refresh').click()
    await control('ask').first().click()
    const option = panel.getByRole('radio', { name: '进阶' })
    await option.check()
    await control('answer').click()
    await control('answer-retry').waitFor()
    assert.equal(await option.isChecked(), true)
    await control('answer-retry').click()
    await panel.locator('dialog[open]').waitFor({ state: 'detached' })
    assert.equal(requests.length, 2)
    assert.ok(requests[0].requestId)
    assert.deepEqual(requests[0], requests[1])
  } finally {
    await page.unroute(rpc, pendingQuestion)
  }
  await control('tab-artifacts').click()
  await find('成果与变更')
  await control('versions').last().click()
  await find('隔离执行 · 退出码 0')
  await control('read-artifact').first().click()
  await panel.locator('pre').waitFor()
  const pageOne = await panel.locator('pre').textContent()
  await capture('11-artifact')
  await panel.locator('dialog [data-action=next]').click()
  await panel
    .locator('pre')
    .getByText(/末题校验/)
    .waitFor()
  const whole = pageOne + (await panel.locator('pre').textContent())
  assert.equal(whole, content)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await control('copy-complete').click()
  await page.waitForFunction(async (s: string) => (await navigator.clipboard.readText()) === s, content)
  await page.context().clearPermissions()
  await page.keyboard.press('Escape')
  await control('tab-events').click()
  await panel.getByLabel('搜索通知').fill('work.completed')
  await panel.locator('.dw-record-head').filter({ hasText: '接口测试' }).click()
  await find('客户端已处理')
  assert.equal(await panel.getByText(/对话是否显示/).count(), 0)
  await find('投递详情')
  await capture('08-delivery')
  const live = async (route: any) => {
    const req = route.request().postDataJSON().payload.args.request
    if (req.action !== 'events.page') return route.fallback()
    const response = await route.fetch()
    const json = await response.json()
    for (const item of json.result.value.data.items)
      if (item.title.includes('接口测试')) item.title += ' · 本轮更新'
    await route.fulfill({ json })
  }
  await page.route(rpc, live)
  try {
    await panel
      .locator('.dw-record-head[aria-expanded=true]')
      .filter({ hasText: '本轮更新' })
      .waitFor({ timeout: 16000 })
    assert.equal(await panel.getByLabel('搜索通知').inputValue(), 'work.completed')
  } finally {
    await page.unroute(rpc, live)
  }
  await control('view-work').first().click()
  await panel.locator('.dw-work-detail').waitFor()
  await control('back').click()
  await find('投递详情')
  assert.equal(await panel.getByLabel('搜索通知').inputValue(), 'work.completed')
  await page.setViewportSize({ width: 390, height: 820 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await capture('09-delivery-mobile')
  assert.ok(
    await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
  )
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light' })
  await control('tab-diagnostics').click()
  await panel.locator('.dw-record-head').filter({ hasText: 'harness_read_result' }).click()
  await find('SCOPE_DENIED')
  await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight
  })
  await capture('10-calls')
  async function switchLanguage(en: boolean) {
    await page.getByRole('button', { name: en ? '账号菜单' : 'Account menu', exact: true }).click()
    await page
      .getByText(en ? '设置' : 'Settings', { exact: true })
      .filter({ visible: true })
      .last()
      .click()
    await page.getByRole('button', { name: en ? '中文' : 'English', exact: true }).click()
    await page
      .getByText(en ? 'English' : '中文', { exact: true })
      .last()
      .click()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: en ? 'Dot connections' : 'Dot 连接', exact: true }).waitFor()
    assert.equal(await panel.count(), 1)
  }
  await switchLanguage(true)
  await control('tab-work').click()
  await find('SQL 查询')
  assert.equal(await control('tab-work').innerText(), 'Work')
  await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => {
    el.scrollTop = 0
  })
  await capture('07-work.en')
  await control('tab-events').click()
  const enHeader = panel.locator('.dw-record-head').filter({ hasText: '接口测试' }).first()
  if ((await enHeader.getAttribute('aria-expanded')) !== 'true') await enHeader.click()
  await find('Processed by client')
  await capture('08-delivery.en')
  await page.setViewportSize({ width: 390, height: 820 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await capture('09-delivery-mobile.en')
  assert.ok(
    await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1),
  )
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light' })
  await control('tab-artifacts').click()
  await control('versions').last().waitFor()
  if ((await control('versions').last().innerText()) !== 'Collapse') await control('versions').last().click()
  await control('read-artifact').first().click()
  await panel.locator('pre').waitFor()
  await capture('11-artifact.en')
  await page.keyboard.press('Escape')
  await control('tab-diagnostics').click()
  await panel.locator('.dw-record-head').filter({ hasText: 'harness_read_result' }).waitFor()
  await capture('10-calls.en')
  const technical = panel.locator('details[data-diagnostics]')
  await technical.locator('summary').first().click()
  await technical.locator('details[data-capabilities] summary').click()
  await technical
    .getByText(/harness_read_result/)
    .first()
    .waitFor()
  await panel.locator('.dw-scroll').evaluate((el: HTMLElement) => {
    el.scrollTop = 0
  })
  await capture('04-diagnostics.en')
  await control('tab-guide').click()
  assert.equal(await rows.count(), 0)
  await capture('05-guide.en')
  await control('tab-guide').click()
  await control('tab-settings').click()
  await control('edit').click()
  assert.equal(await input('name').inputValue(), '团队 · 主通道')
  await control('discard').click()
  await switchLanguage(false)
  await control('tab-events').click()
  await find('客户端已处理')
  await control('result').click()
  await control('read-artifact').first().waitFor()
  assert.match(
    await panel.locator('.dw-line:has([data-action=read-artifact])').first().innerText(),
    /接口测试/,
  )
  for (let i = 3; i < 12; i++)
    await add(
      i,
      [
        '运营排期',
        '培训复核',
        '业务运营',
        '文档维护',
        '市场活动',
        '反馈整理',
        '帮助中心',
        '研发回归',
        '研发预发布 · 工作区范围和连接名称都很长的中文标签示例',
      ][i - 3],
    )
  await rows.last().press('Home')
  await rows.first().press('End')
  assert.equal(await rows.last().getAttribute('aria-selected'), 'true')
  await capture('12-tabs')
  await switchLanguage(true)
  await capture('12-tabs.en')
  await switchLanguage(false)
  await page.setViewportSize({ width: 390, height: 820 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await control('find').click()
  const search = panel.getByRole('combobox', { name: '搜索连接名称或范围' })
  await search.fill('研发')
  await search.press('ArrowDown')
  await capture('13-finder-mobile')
  await search.press('Enter')
  await panel.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await rows.last().getAttribute('aria-selected'), 'true')
  assert.ok(
    await rows.last().evaluate((el: HTMLElement) => {
      const r = el.getBoundingClientRect(),
        parent = el.parentElement!.getBoundingClientRect()
      return r.left >= parent.left - 1 && r.right <= parent.right + 1
    }),
  )
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light' })
  for (const name of ['alternate', 'sample-a', 'sample-b']) {
    await mkdir(join(dirname(home), 'home', name))
    await page.getByRole('button', { name: '添加工作区', exact: true }).click()
    await page.getByText(name, { exact: true }).first().click()
    await page.getByRole('button', { name: '打开', exact: true }).last().click()
    await panel.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'Dot 连接', exact: true }).click()
    await rows.nth(1).waitFor()
  }
  const countWorks = async (n: number) => {
    if (n)
      await panel
        .locator('.dw-items button')
        .nth(n - 1)
        .waitFor()
    else await find('当前范围内没有工作记录')
    assert.equal(await panel.locator('.dw-items button').count(), n)
  }
  const responseFor = (action: string) =>
    page.waitForResponse(
      (res: any) => res.url() === rpc && res.request().postDataJSON().payload.args.request.action === action,
    )
  const saveScope = async (mode: 'alternate' | 'all' | 'original', expected?: number) => {
    await control('tab-settings').click()
    await control('edit').click()
    await input('workspace').nth(3).waitFor()
    await input('scope').first().check()
    const choices = await input('workspace').all()
    const alternate = (await Promise.all(choices.map((item: any) => item.inputValue()))).find(
      (id) => id !== workspace,
    )
    for (const item of choices)
      await item.setChecked(
        mode === 'all' || (await item.inputValue()) === (mode === 'original' ? workspace : alternate),
      )
    const [save] = await Promise.all([responseFor('connection.save'), control('save').click()])
    const saved = (await save.json()).result.value.data
    const connection = saved.snapshot.connections.find((c: any) => c.id === saved.id)
    assert.equal(connection.workspaceCount, mode === 'all' ? 4 : 1)
    await control('edit').waitFor()
    const [query] = await Promise.all([responseFor('works.page'), control('tab-work').click()])
    const payload = query.request().postDataJSON().payload.args.request.payload
    assert.equal(payload.id, saved.id)
    assert.equal(payload.revision, connection.revision)
    assert.equal(payload.cursor, undefined)
    if (expected !== undefined) {
      const result = (await query.json()).result.value.data
      assert.equal(result.items.length, expected)
      await countWorks(expected)
    }
  }
  await rows.nth(1).click()
  await control('tab-work').click()
  await countWorks(5)
  const sibling = await openSibling()
  try {
    const mirror = sibling.locator('[data-dot-page]')
    await mirror.locator('[data-connection]').nth(1).click()
    await mirror.locator('[data-action=tab-work]').click()
    const fifth = mirror.locator('.dw-items button').nth(4)
    await fifth.waitFor()
    await saveScope('alternate', 0)
    await mirror.getByText('当前范围内没有工作记录').waitFor({ timeout: 4500 })
    await saveScope('all', 5)
    await fifth.waitFor({ timeout: 4500 })
    assert.equal(await mirror.locator('.dw-items button').count(), 5)
    await mirror.locator('[data-action=tab-settings]').click()
    await mirror.locator('[data-action=edit]').click()
    const draft = mirror.locator('[name=name]')
    await draft.fill('尚未保存的草稿')
    await saveScope('alternate', 0)
    await saveScope('original', 5)
    assert.equal(await draft.inputValue(), '尚未保存的草稿')
    await mirror.locator('[data-action=save]').click()
    await mirror.locator('[role=alert]').first().waitFor()
    assert.equal(await draft.inputValue(), '尚未保存的草稿')
  } finally {
    await sibling.close()
  }
  await rows.nth(2).click()
  await control('tab-work').click()
  await filter.selectOption('all')
  const histories = ['work', 'artifacts', 'events', 'diagnostics']
  for (const tab of histories) {
    await control('tab-' + tab).click()
    await control('next').first().click()
    await find('第 2 页')
  }
  await saveScope('alternate')
  await countWorks(0)
  await saveScope('original')
  for (const tab of histories) {
    await control('tab-' + tab).click()
    await find('第 1 页')
    assert.equal(await control('retry').count(), 0)
  }
  await rows.nth(1).click()
  await countWorks(5)
  console.log(
    'UI scope: saved revision matched first query, 1/0 → 4/5, same-size replacement and four history pages',
  )
  for (let i = 11; i > 0; i--) {
    await rows.nth(i).click()
    await control('tab-settings').click()
    await control('remove').click()
    await control('confirm-remove').click()
    await rows.nth(i).waitFor({ state: 'detached' })
  }
  await rows.first().click()
  console.log(
    'UI isolated histories: 3 and 12 connections, per-tab state, exact artifact pages, event receipts, tool errors, mobile finder',
  )
}
