import { exerciseRecords } from './records-ui.ts'
import { join } from 'node:path'
import { lstat, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

async function onboard(page: any, firstVisit = false) {
  const plugins = page.getByText(/^(插件|Plugins)$/).first()
  await plugins.waitFor()
  if (firstVisit)
    await page
      .getByText(/^(继续|Continue)$/)
      .first()
      .click()
  const choose = page.getByText(/^(添加 API Key|Add API key)$/i).first()
  if (
    await choose.waitFor({ timeout: firstVisit ? 15000 : 3500 }).then(
      () => true,
      () => false,
    )
  ) {
    await choose.click()
    await page
      .getByText(/^(稍后配置|Configure later)$/)
      .first()
      .click()
  }
}

const dotEntry = (page: any) => page.getByRole('button', { name: 'Dot 连接', exact: true })
const pluginEntry = (page: any) => page.locator('[data-plugin-package="dot-use-dsh"]')
async function plugins(page: any) {
  await page.getByRole('button', { name: /^(插件|Plugins)$/ }).click()
  await pluginEntry(page).waitFor()
}
async function openPanel(page: any) {
  const entry = dotEntry(page)
  await entry.click()
  await page.locator('[data-dot-page]').waitFor()
  assert.equal(await entry.getAttribute('aria-current'), 'page')
  assert.equal(await entry.count(), 1)
}

async function verifySecret(home: string, key: string, present: boolean) {
  const file = join(home, '.credentials.yaml')
  const stat = await lstat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err
  })
  if (!stat) {
    assert.equal(present, false, 'Missing isolated credential')
    return
  }
  assert.ok(stat.isFile() && stat.nlink === 1 && (stat.mode & 0o077) === 0)
  assert.equal((await readFile(file, 'utf8')).includes(key), present, 'Unexpected isolated credential state')
}

export async function exerciseUI(page: any, output: string, key: string, dshHome: string) {
  const panel = page.locator('[data-dot-page]')
  const control = (action: string) => panel.locator('[data-action="' + action + '"]')
  const input = (name: string) => panel.locator('[name="' + name + '"]')
  const row = panel.locator('[data-connection]')
  const name = '团队 · 主通道'
  const capture = async (id: string) => {
    assert.ok(!(await page.content()).includes(key), 'Page exposed test key')
    await panel.evaluate((el: HTMLElement) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const sensitive = (await input('key').count()) && (await input('key').inputValue())
    const options = { animations: 'disabled', mask: sensitive ? [input('key')] : [] }
    await page.screenshot({ ...options, path: join(output, id + '.png') })
    await panel.screenshot({ ...options, path: join(output, id + '-panel.png') })
  }
  await onboard(page, true)
  await openPanel(page)
  await panel.waitFor()
  assert.equal(await panel.count(), 1)
  await panel.locator('[data-action="add"],[role="alert"]').first().waitFor()
  if (!(await control('add').isVisible())) {
    await capture('failed-panel')
    throw Error('Unable to load DSH management settings')
  }
  await panel.locator('.dw-heading img').evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    if (img.naturalWidth !== 96) throw Error('Project logo missing')
  })
  await capture('01-connections')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await dotEntry(page).hover()
  await button('从侧边栏取消固定Dot 连接').click()
  await dotEntry(page).waitFor({ state: 'detached' })
  await page.getByRole('navigation', { name: '全局面板' }).getByRole('button', { name: '更多' }).click()
  await page.getByRole('menuitem', { name: 'Dot 连接', exact: true }).hover()
  await page.getByRole('menuitem', { name: '将Dot 连接固定到侧边栏' }).click()
  await dotEntry(page).waitFor()
  await button('收起侧边栏').click()
  await button('打开侧边栏').waitFor()
  await openPanel(page)
  await button('打开侧边栏').click()
  await button('收起侧边栏').waitFor()
  console.log('UI sidebar: pin, unpin, compact rail, return')
  await plugins(page)
  await panel.waitFor({ state: 'detached' })
  await pluginEntry(page).locator('button').first().click()
  const shortcut = page.locator('[data-plugin-config] [data-dot-shortcut]')
  await shortcut.getByText('尚未添加连接').waitFor()
  assert.equal(await panel.count(), 0)
  await shortcut.getByRole('button', { name: '打开 Dot 连接管理' }).click()
  await control('add').waitFor()
  assert.equal(await dotEntry(page).getAttribute('aria-current'), 'page')
  console.log('UI navigation: dedicated sidebar page and plugin shortcut')
  await control('add').click()
  const keyField = input('key')
  assert.equal(await keyField.getAttribute('type'), 'password')
  assert.equal(await input('autoStart').isChecked(), true)
  assert.equal(await input('immediate').isChecked(), true)
  assert.equal(await control('save').innerText(), '创建连接')
  await input('autoStart').uncheck()
  await input('immediate').uncheck()
  assert.equal(await panel.locator('select[name=access],select[name=override]').count(), 0)
  assert.equal(await panel.locator('[name=source][value=dedicated]').isChecked(), true)
  assert.equal(await panel.locator('[name=source][value=dsh]').isDisabled(), true)
  await input('name').fill(name)
  await input('tunnelId').fill('tunnel_isolatedfixture01')
  await input('workspace').first().check()
  await capture('02-form')
  await keyField.fill(key)
  await control('refresh-workspaces').click()
  await page.waitForFunction(() => document.querySelector('[data-action=refresh-workspaces]:enabled'))
  assert.ok((await keyField.inputValue()) === key, 'Draft credential was cleared')
  assert.equal(await input('workspace').first().isChecked(), true)
  assert.equal(await input('name').inputValue(), name)
  assert.equal(await input('tunnelId').inputValue(), 'tunnel_isolatedfixture01')
  assert.equal(await input('autoStart').isChecked(), false)
  assert.equal(await input('immediate').isChecked(), false)
  await input('workspace').first().uncheck()
  await keyField.fill(key)
  await control('save').click()
  await panel.getByText(/至少选择一个/).waitFor()
  assert.equal(await row.count(), 0)
  await input('workspace').first().check()
  await keyField.fill(key)
  await control('save').click()
  await row.getByText(name, { exact: true }).waitFor()
  assert.equal(await row.count(), 1)
  await panel.locator('.dw-scope').getByText('已断开').waitFor()
  await control('tab-settings').click()
  await panel.getByText(/24 个 MCP 工具/).waitFor()
  assert.equal(await control('disconnect').count(), 0)
  await verifySecret(dshHome, key, true)
  const deployment = 'http://127.0.0.1:8181 · DOT_USE_DSH_TUNNEL_PROXY'
  await panel.getByText(deployment, { exact: true }).nth(1).waitFor()
  await control('edit').click()
  await panel.locator('details:has(input[name=proxy])').locator('summary').first().click()
  assert.equal(await input('proxy').inputValue(), '')
  await input('proxy').fill('http://127.0.0.1:8282')
  await control('save').click()
  await panel.getByText('http://127.0.0.1:8282 · 本连接设置', { exact: true }).waitFor()
  assert.equal(await panel.getByText(deployment, { exact: true }).count(), 1)
  await control('edit').click()
  await panel.locator('details:has(input[name=proxy])').locator('summary').first().click()
  await input('proxy').clear()
  await control('save').click()
  await panel.getByText(deployment, { exact: true }).nth(1).waitFor()
  await capture('03-saved')
  await page.setViewportSize({ width: 390, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await capture('03-mobile')
  const fits = () =>
    panel.locator('.dw-scroll').evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1)
  assert.ok(await fits(), 'Narrow card overflows')
  await control('edit').click()
  assert.ok(await fits(), 'Narrow form overflows')
  assert.equal(await input('immediate').count(), 0)
  assert.equal(await control('save').innerText(), '保存更改')
  assert.equal(await control('tab-settings').getAttribute('aria-pressed'), 'true')
  await control('tab-work').click()
  assert.equal(await control('tab-work').getAttribute('aria-pressed'), 'true')
  await control('tab-settings').click()
  await control('edit').click()
  await control('discard').click()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light' })
  await button('收起侧边栏').waitFor()
  console.log('UI add: empty workspace rejected; stored one private key; connection stopped')
  await page.reload()
  await onboard(page)
  await openPanel(page)
  await row.getByText(name, { exact: true }).waitFor()
  await panel.locator('.dw-scope').getByText('已断开').waitFor()
  await control('tab-settings').click()
  await control('edit').click()
  assert.equal(await input('autoStart').isChecked(), false)
  assert.equal(await panel.locator('select[name=access],select[name=override]').count(), 0)
  assert.equal(await input('workspace').first().isChecked(), true)
  assert.ok((await keyField.inputValue()) === '', 'Stored key returned to the edit form')
  await control('discard').click()
  await control('tab-work').click()
  await panel.getByText(/当前范围内没有工作记录/).waitFor()
  await panel.getByText(/连接已断开/).waitFor()
  await control('tab-diagnostics').click()
  await panel.getByText('调用记录', { exact: true }).waitFor()
  const diagnostic = panel.locator('details[data-diagnostics]')
  await diagnostic.locator('summary').first().click()
  const summary = diagnostic.locator('pre[data-diagnostic-summary]')
  await summary.waitFor()
  assert.ok(!(await summary.innerText()).includes(key))
  assert.match(await summary.innerText(), /DOT_USE_DSH_TUNNEL_PROXY/)
  assert.doesNotMatch(await summary.innerText(), /127\.0\.0\.1|8181|8282/)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await diagnostic.locator('button').first().click()
  await page.waitForFunction(
    async () =>
      (await navigator.clipboard.readText()) ===
      document.querySelector('[data-diagnostic-summary]')?.textContent,
  )
  await page.context().clearPermissions()
  const tools = diagnostic.locator('details[data-capabilities]')
  await tools.locator('summary').click()
  await tools
    .getByText(/harness_read_result/)
    .first()
    .waitFor()
  await capture('04-diagnostics')
  const openSibling = async () => {
    const sibling = await page.context().newPage()
    await sibling.goto(page.url())
    await onboard(sibling)
    await openPanel(sibling)
    return sibling
  }
  await exerciseRecords(page, panel, capture, dshHome, key, openSibling, async (seed) => {
    await plugins(page)
    const enabled = pluginEntry(page).getByRole('switch').first()
    await enabled.click()
    await pluginEntry(page).locator('[role=switch][aria-checked=false]:enabled').waitFor()
    await dotEntry(page).waitFor({ state: 'detached' })
    await seed()
    await enabled.click()
    await openPanel(page)
  })
  await control('tab-guide').click()
  await panel.getByText('让 ChatGPT Dots 访问你的工作区', { exact: true }).waitFor()
  await capture('05-guide')
  await control('tab-guide').click()
  await control('tab-settings').click()
  console.log('UI reload: persisted workspace selection, empty edit password, record/diagnostic/guide tabs')
  await control('remove').click()
  await control('cancel-remove').click()
  assert.equal(await row.count(), 1)
  await control('remove').click()
  await control('confirm-remove').click()
  await row.waitFor({ state: 'detached' })
  await verifySecret(dshHome, key, false)
  await page.reload()
  await onboard(page)
  await openPanel(page)
  await control('add').waitFor()
  assert.equal(await row.count(), 0)
  await capture('06-removed')
  await plugins(page)
  const enabled = pluginEntry(page).getByRole('switch').first()
  await enabled.click()
  await pluginEntry(page).locator('[role=switch][aria-checked=false]:enabled').waitFor()
  await dotEntry(page).waitFor({ state: 'detached' })
  await enabled.click()
  try {
    await openPanel(page)
  } catch (error) {
    await page.screenshot({ path: join(output, 'reenable.png') })
    throw error
  }
  await control('add').waitFor()
  assert.equal(await panel.count(), 1)
  console.log('UI lifecycle: disable removes entry; re-enable restores one functional page')
  console.log(
    'UI delete: cancel retained row; confirmation removed both connection and credential across reload',
  )
}
