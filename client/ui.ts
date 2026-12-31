import { t, language, helpPath } from './locale.ts'
import { icon as renderIcon, type Glyph } from './icon.ts'
import { errorCode, errorMessage, stateName, text } from './model.ts'

export type Call = (action: string, payload?: Record<string, unknown>, signal?: AbortSignal) => Promise<any>
type SetState<T> = (value: T | ((before: T) => T)) => void
type Effect = (callback: () => void | (() => void), dependencies: unknown[]) => void
// DSH Web provides React through its client module loader.
export const React = require('react') as {
  createElement: (tag: any, props: any, ...children: any[]) => any
  useState: <T>(initial: T | (() => T)) => [T, SetState<T>]
  useRef: <T>(initial: T) => { current: T }
  useEffect: Effect
  useLayoutEffect: Effect
  useId: () => string
}
export const { createElement: h, useState, useRef, useEffect, useLayoutEffect } = React
export const icon = (name: Glyph, size = 16) => renderIcon(React, name, size)
export const box = (name: string, ...children: any[]) => h('div', { className: 'dw-' + name }, ...children)
export const fine = (...children: any[]) => box('fine', ...children)
export const section = (...children: any[]) => box('column', ...children)
export const group = (...children: any[]) => box('column tight', ...children)
export const spread = (...children: any[]) => box('flow dw-between', ...children)
export const title = (value: string) => h('h3', null, value)
export function button(
  action: string,
  label: string,
  onClick: () => void,
  variant = '',
  glyph?: Glyph,
  disabled = false,
) {
  return h(
    'button',
    { type: 'button', 'data-action': action, className: 'dw-button ' + variant, disabled, onClick },
    glyph && icon(glyph),
    label,
  )
}
export const message = (content: string, danger = false) =>
  content ? h('div', { role: danger ? 'alert' : 'status', className: 'dw-message' }, content) : null
const docs = 'https://github.com/irideas/dsh-plugin-dot-use-dsh/blob/main/docs/'
export const link = (label: string, path: string) =>
  h(
    'a',
    { href: docs + helpPath(path), target: '_blank', rel: 'noopener noreferrer' },
    label,
    icon('outside', 13),
  )

export function fields(...rows: any[][]) {
  return h(
    'dl',
    { className: 'dw-meta' },
    ...rows
      .filter(([, v]) => v != null && v !== '')
      .flatMap(([k, v]) => [h('dt', { key: k }, k), h('dd', { key: k + '-v' }, v)]),
  )
}
export function badge(status: string, label = stateName(status)) {
  const tone = ['received', 'completed', 'success', 'ready', 'ok'].includes(status)
    ? 'good'
    : ['failed', 'error', 'rejected'].includes(status)
      ? 'bad'
      : ['waiting_input', 'needs_check', 'not_queued', 'suppressed', 'blocked', 'attention'].includes(status)
        ? 'attention'
        : ['starting', 'accepted', 'running', 'pending', 'retrying', 'connecting', 'installing'].includes(
              status,
            )
          ? 'busy'
          : ''
  return h('span', { className: 'dw-pill ' + tone }, label)
}

export function timestamp(at?: string | null) {
  if (!at || !Number.isFinite(Date.parse(at))) return t('unknown')
  return new Date(at).toLocaleString(language(), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function Copy({ label, value }: { label: string; value: string }) {
  const [result, setResult] = useState<'' | 'copied' | 'copyFailed'>('')
  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(''), 3000)
    return () => clearTimeout(timer)
  }, [result])
  return h(
    'button',
    {
      className: 'dw-button',
      type: 'button',
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(value)
          setResult('copied')
        } catch {
          setResult('copyFailed')
        }
      },
      'aria-live': 'polite',
    },
    icon('copy', 14),
    result ? t(result) : label,
  )
}
export function copy(label: string, value: string) {
  return h(Copy, { label, value })
}
export function search(value: string, label: string, change: (v: string) => void, placeholder = label) {
  return h(
    'label',
    { className: 'dw-search' },
    icon('search', 17),
    h('input', {
      type: 'search',
      value,
      'aria-label': label,
      placeholder,
      maxLength: 120,
      onChange: (e: any) => change(e.currentTarget.value),
    }),
  )
}

export type Loaded<T> = { value?: T; error?: string; retry: () => void }
export function useLoad<T>(
  call: Call,
  action: string,
  payload: Record<string, unknown>,
  refresh = 0,
  enabled = true,
): Loaded<T> {
  const [attempt, retry] = useState(0)
  const key = JSON.stringify([action, payload, refresh, attempt, enabled])
  const [data, set] = useState<{ key: string; value?: T; error?: string }>({ key: '' })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    const live = ['connection.detail', 'events.page', 'works.page', 'work.detail', 'audit.page'].includes(
      action,
    )
    let timer: ReturnType<typeof setTimeout>
    async function load(background = false) {
      try {
        if (
          background &&
          (document.hidden ||
            document.querySelector(
              '[data-dot-panel][aria-busy=true], [data-dot-panel] dialog[open], [data-dot-page=artifacts]',
            ))
        )
          return
        const value = await call(action, payload, AbortSignal.any([signal, AbortSignal.timeout(20000)]))
        if (!signal.aborted && !(background && document.querySelector('[data-dot-panel] dialog[open]')))
          set({ key, value })
      } catch (e) {
        if (!signal.aborted && !(background && document.querySelector('[data-dot-panel] dialog[open]')))
          set({ key, error: errorCode(e) })
      } finally {
        if (live && !signal.aborted) timer = setTimeout(() => void load(true), 6000)
      }
    }
    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [call, key])
  return { ...(data.key === key ? data : {}), retry: () => retry((v) => v + 1) }
}
export function pending<T>(result: Loaded<T>, label = t('loading')) {
  return result.error
    ? group(
        message(errorMessage(result.error), true),
        box('flow', button('retry', t('reload'), result.retry, '', 'reload')),
      )
    : h('div', { className: 'dw-fine', role: 'status' }, label)
}
export function Dialog({
  title,
  children,
  onClose,
  locked,
}: {
  title: string
  children: any
  onClose: () => void
  locked?: boolean
}) {
  const dialog = useRef<HTMLDialogElement | null>(null)
  const id = React.useId()
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('input[type=search]')?.focus()
    return () => el.close()
  }, [])
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'dw-dialog',
      'aria-labelledby': id,
      onCancel: (e: any) => {
        e.preventDefault()
        if (!locked) onClose()
      },
      onClick: (e: any) => {
        if (e.target === dialog.current && !locked) onClose()
      },
    },
    box(
      'dialog-body dw-column',
      spread(
        h('h3', { id }, text(title)),
        h(
          'button',
          {
            type: 'button',
            className: 'dw-button flat',
            'aria-label': t('close'),
            onClick: onClose,
            disabled: locked,
          },
          icon('close', 18),
        ),
      ),
      children,
    ),
  )
}
