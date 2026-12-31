import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { z } from 'zod'
import { zh } from '../../client/zh.ts'
import { en } from '../../client/en.ts'
import { t, helpPath, language, registerLocale, localeNamespace } from '../../client/locale.ts'
import { begin, errorMessage, stateName, text } from '../../client/model.ts'
import { workGap, workLabel } from '../../client/records.ts'

function loadClient(url: URL) {
  return runInNewContext(readFileSync(url, 'utf8'), {
    navigator: { languages: ['zh-CN'] },
    window: {
      __ModuleLoader__: {
        load: ({ factory }: { factory: (require: (id: string) => unknown) => unknown }) =>
          factory((id: string) => (id === 'zod' ? { z } : {})),
      },
    },
  })
}

function createLocale() {
  const { LocaleRuntime } = loadClient(new URL(import.meta.resolve('@deepseek-ai/dsh-client-locale/client')))
  return new LocaleRuntime({ emit() {} })
}

test('the Chinese and English UI dictionaries agree on keys and named placeholders', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const tokens = (value: string) => value.match(/\{\w+\}/g)?.sort() ?? []
  for (const key of Object.keys(zh) as (keyof typeof zh)[]) {
    assert.ok(zh[key].trim() && en[key].trim(), key)
    assert.doesNotMatch(en[key], /\p{Script=Han}/u, key)
    assert.deepEqual(tokens(en[key]), tokens(zh[key]), key)
  }
})

test('DSH resolves live UI copy and documentation without translating workspace content', () => {
  const locale = createLocale()
  assert.equal(t('panel'), 'Dot 连接')
  const dispose = registerLocale(locale)
  try {
    assert.equal(language(), 'zh-CN')
    assert.equal(helpPath('getting-started.md'), 'getting-started.md')
    assert.equal(begin().autoStart, true)
    const work = { rootCount: 2, expected: 3, gaps: ['已登记 2 项，计划 3 项', '用户原文'] }
    assert.equal(workGap(work, 0, 100), work.gaps[0])
    locale.setLocale('en')
    assert.equal(language(), 'en')
    assert.equal(helpPath('openai/create-tunnel.md'), 'openai/create-tunnel.en.md')
    assert.equal(t('panel.ready', { count: 1, total: 2 }), 'Connected 1 / 2')
    assert.equal(stateName('received'), 'Received by OpenAI')
    assert.equal(
      workLabel({ phase: 'failed', failed: 1, cancelled: 0, rootCount: 2 }),
      'Partially failed (1)',
    )
    assert.equal(workGap(work, 0, 100), 'Registered: 2 of 3 planned')
    assert.equal(workGap(work, 1, 100), '用户原文')
    assert.equal(text('工作'), '工作')
    assert.equal(errorMessage('EMPTY_NAME'), 'Enter a connection name.')
    assert.equal(t('settings.deleteTitle', { name: '添加连接' }), 'Delete “添加连接”?')
    locale.addLanguage({ id: 'it', label: 'Italiano', fallback: 'en' })
    locale.setLocale('it')
    assert.equal(t('tab.work'), 'Work')
    locale.setLocale('zh')
    assert.equal(stateName('received'), 'OpenAI 已接收')
  } finally {
    dispose()
  }
  assert.equal(locale.bind(localeNamespace)('panel'), 'panel')
  assert.equal(t('panel'), 'Dot 连接')
})

test('changing DSH locale reuses the existing panel, sidebar and shortcut registrations', async () => {
  const plugin = loadClient(new URL('../../dist/client.js', import.meta.url))
  const locale = createLocale()
  assert.ok(plugin.inject.includes('locale'))
  const entries = new Map<string, { label?: () => string; locale: string }>()
  const effects: (() => void)[] = []
  const slots = {
    inject: (_: string, apply: () => void) => apply(),
    register(options: { name: string; locale: string }) {
      assert.ok(!entries.has(options.name))
      entries.set(options.name, options)
    },
  }
  const ctx = {
    locale,
    slots,
    effect: (apply: () => () => void) => effects.push(apply()),
    remote: { $mount: () => () => {} },
    inject: (_: string[], apply: (child: { slots: typeof slots }) => void) => {
      apply({ slots })
      return { dispose: () => entries.clear() }
    },
  }
  for (let activation = 0; activation < 2; activation++) {
    const disable = await plugin.apply(ctx)
    assert.deepEqual([...entries.keys()], ['main', 'sidebar.panellist', 'plugins.bundle.config'])
    for (const options of entries.values()) assert.equal(options.locale, localeNamespace)
    const label = entries.get('sidebar.panellist')!.label!
    for (const [language, expected] of [
      ['zh', 'Dot 连接'],
      ['en', 'Dot connections'],
      ['zh', 'Dot 连接'],
    ]) {
      locale.setLocale(language)
      assert.equal(label(), expected)
      assert.equal(entries.size, 3)
    }
    await disable()
    for (const dispose of effects.splice(0)) dispose()
    assert.equal(entries.size, 0)
    assert.equal(locale.bind(localeNamespace)('panel'), 'panel')
  }
})
