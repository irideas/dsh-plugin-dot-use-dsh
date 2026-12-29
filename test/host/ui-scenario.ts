import { join } from 'node:path'
import { lstat, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

async function openPanel(page: any, firstVisit = false) {
  const detail = page.locator('[data-plugin-detail="dot-work-with-dsh"]')
  const plugins = page.getByText(/^(插件|Plugins)$/).first()
  await plugins.waitFor()
  if (firstVisit)
    await page
      .getByText(/^(继续|Continue)$/)
      .first()
      .click()
  const choose = page.getByText(/^(添加 API Key|Add API key)$/i).first()
  if (
    await choose.waitFor({ timeout: 3500 }).then(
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
  if (!(await detail.isVisible())) {
    if (!(await page.locator('[data-plugin-panel]').isVisible())) await plugins.click()
    const card = page.locator('[data-plugin-package="dot-work-with-dsh"]')
    await card.locator('button').first().click()
  }
  await detail.waitFor()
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
  const panel = page.locator('[data-plugin-config] [data-dot-panel]')
  const control = (action: string) => panel.locator('[data-action="' + action + '"]')
  const input = (name: string) => panel.locator('[name="' + name + '"]')
  const row = panel.locator('[data-connection]')
  const name = '示例项目 · 只读'
  const capture = async (id: string) => {
    assert.ok(!(await page.content()).includes(key), 'Page exposed test key')
    await panel.evaluate((el: HTMLElement) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const sensitive = (await input('key').count()) && (await input('key').inputValue())
    const options = { animations: 'disabled', mask: sensitive ? [input('key')] : [] }
    await page.screenshot({ ...options, path: join(output, id + '.png') })
    await panel.screenshot({ ...options, path: join(output, id + '-panel.png') })
  }
  await openPanel(page, true)
  await panel.waitFor()
  assert.equal(await panel.count(), 1)
  await panel.locator('[data-action="add"],[role="alert"]').first().waitFor()
  if (!(await control('add').isVisible())) {
    await capture('failed-panel')
    throw Error('Unable to load DSH management settings')
  }
  await capture('01-connections')
  await control('add').click()
  const keyField = input('key')
  assert.equal(await keyField.getAttribute('type'), 'password')
  assert.equal(await input('autoStart').isChecked(), false)
  assert.equal(await input('access').inputValue(), 'read')
  assert.equal(await panel.locator('[name=source][value=dedicated]').isChecked(), true)
  assert.equal(await panel.locator('[name=source][value=dsh]').isDisabled(), true)
  await input('name').fill(name)
  await input('tunnelId').fill('tunnel_isolatedfixture01')
  await input('workspace').first().check()
  await capture('02-form')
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
  assert.match(await row.innerText(), /已断开/)
  assert.match(await row.innerText(), /查阅/)
  assert.equal(await control('disconnect').count(), 0)
  await verifySecret(dshHome, key, true)
  await capture('03-saved')
  console.log('UI add: empty workspace rejected; stored one private key; connection stopped')
  await page.reload()
  await openPanel(page)
  await row.getByText(name, { exact: true }).waitFor()
  assert.match(await row.innerText(), /已断开/)
  await control('edit').click()
  assert.equal(await input('autoStart').isChecked(), false)
  assert.equal(await input('access').inputValue(), 'read')
  assert.equal(await input('workspace').first().isChecked(), true)
  assert.ok((await keyField.inputValue()) === '', 'Stored key returned to the edit form')
  await control('discard').click()
  await control('tab-work').click()
  await panel.getByText(/还没有工作记录/).waitFor()
  await control('tab-diagnostics').click()
  await panel.getByText('近期调用', { exact: true }).waitFor()
  await capture('04-diagnostics')
  await control('tab-guide').click()
  await panel.getByText('让 Dot 访问你的工作区', { exact: true }).waitFor()
  await capture('05-guide')
  await control('tab-connections').click()
  console.log('UI reload: persisted permissions, empty edit password, record/diagnostic/guide tabs')
  await control('remove').click()
  await control('cancel-remove').click()
  assert.equal(await row.count(), 1)
  await control('remove').click()
  await control('confirm-remove').click()
  await row.waitFor({ state: 'detached' })
  await verifySecret(dshHome, key, false)
  await page.reload()
  await openPanel(page)
  await control('add').waitFor()
  assert.equal(await row.count(), 0)
  await capture('06-removed')
  console.log(
    'UI delete: cancel retained row; confirmation removed both connection and credential across reload',
  )
}
