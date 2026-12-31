import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { zh } from './zh.ts'
import { en } from './en.ts'

export const localeNamespace = 'dot-use-dsh'
export type Key = keyof typeof zh
export function isKey(key: string): key is Key {
  return Object.hasOwn(zh, key)
}
type Params = Record<string, unknown>
type Locale = Pick<LocaleRuntime, 'register' | 'bind' | 'getSnapshot' | 'resolveText'>
let host: { locale: Locale; translate: (key: Key, params?: Params) => string } | undefined

export function registerLocale(locale: Locale) {
  const dispose = locale.register(localeNamespace, { zh, en })
  const current = { locale, translate: locale.bind(localeNamespace) }
  host = current
  return () => {
    if (host === current) host = undefined
    dispose()
  }
}

export function language() {
  const active = host?.locale.getSnapshot().active
  return !active || active === 'zh' ? 'zh-CN' : active
}

export function helpPath(path: string) {
  return host?.locale.resolveText({ zh: path, en: path.replace(/\.md$/, '.en.md') }) ?? path
}

export function t(key: Key, params?: Params): string {
  if (host) return host.translate(key, params)
  return params
    ? zh[key].replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    : zh[key]
}
