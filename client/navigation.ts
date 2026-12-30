import type { Summary } from '../src/admin/panel-types.ts'
import type { Sessions } from './records.ts'
import type { Tab } from './page.ts'
import { h, box, button, spread, fine, type Call } from './ui.ts'

export type Listing = {
  query: string
  filter: string
  cursors: string[]
  selected?: string
  offsets?: number[]
  expanded?: string
  jobPages?: string[]
}
export function listing(filter = 'all'): Listing {
  return { query: '', filter, cursors: [] }
}
export function initial() {
  return {
    tab: 'work' as Tab,
    work: listing(),
    events: listing(),
    artifacts: listing(),
    diagnostics: listing('samples'),
  }
}
export type View = ReturnType<typeof initial>
export type Nav = {
  current: Summary
  sessions: Sessions
  call: Call
  refresh: number
  reload: () => void
  page: Listing
  change: (update: Partial<Listing>, top?: boolean) => void
  go: (to: Tab, query?: string) => void
  busy: string
  run: (action: string, payload: Record<string, unknown>) => Promise<any>
}
export function scope(c: Summary) {
  return { id: c.id, revision: c.revision }
}
export function request(n: Nav) {
  const { cursors, query, filter } = n.page
  return { ...scope(n.current), query, filter, cursor: cursors.at(-1) }
}
export function pager(history: string[], next: string | undefined, set: (v: string[]) => void) {
  if (!history.length && !next) return null
  return spread(
    box(
      'flow',
      button('first', '首页', () => set([]), 'flat', undefined, !history.length),
      fine('第 ' + (history.length + 1) + ' 页'),
    ),
    box(
      'flow',
      button('prev', '上一页', () => set(history.slice(0, -1)), '', undefined, !history.length),
      button('next', '下一页', () => next && set([...history, next]), '', undefined, !next),
    ),
  )
}
export function pages(n: Nav, next?: string) {
  return pager(n.page.cursors, next, (cursors) =>
    n.change({ cursors, selected: undefined, expanded: undefined, jobPages: [] }, true),
  )
}
export function filter(n: Nav, items: Record<string, string>) {
  return h(
    'select',
    {
      'aria-label': '筛选状态',
      value: n.page.filter,
      onChange: (e: any) =>
        n.change(
          {
            filter: e.currentTarget.value,
            cursors: [],
            selected: undefined,
            expanded: undefined,
            jobPages: [],
          },
          true,
        ),
    },
    ...Object.entries(items).map(([value, label]) => h('option', { value, key: value }, label)),
  )
}
export function report(policy?: string) {
  return policy === 'all'
    ? '全部结束后汇报'
    : policy === 'each'
      ? '每项分别汇报'
      : policy === 'exceptions'
        ? '仅异常时提醒'
        : '未约定汇报方式'
}
