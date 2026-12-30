import type { Summary } from '../src/admin/panel-types.ts'
import { text, stateName } from './model.ts'
import {
  React,
  h,
  useLayoutEffect,
  useRef,
  useState,
  icon,
  Dialog,
  box,
  fine,
  badge,
  spread,
  button,
} from './ui.ts'

export const tabs = { work: '工作', artifacts: '成果', events: '通知', diagnostics: '诊断', settings: '设置' }
export type Tab = keyof typeof tabs

type Navigate = { connections: Summary[]; current?: Summary; select: (id: string) => void; busy: boolean }
function dot(c: Summary) {
  return h('span', { 'aria-hidden': true, className: 'dw-dot ' + c.status.state })
}
function indicator(c: Summary) {
  return c.attention == null
    ? h('span', { className: 'dw-count', title: '待处理数未知' }, '—')
    : c.attention > 0
      ? h('span', { className: 'dw-attention' }, c.attention + ' 待办')
      : null
}

function Finder({ connections, current, select, close }: Navigate & { close: () => void }) {
  const [query, queryChange] = useState('')
  const [index, point] = useState(
    Math.max(
      0,
      connections.findIndex((c) => c.id === current?.id),
    ),
  )
  const results = useRef<HTMLDivElement | null>(null)
  const matches = connections.filter((c) =>
    [text(c.name), text(c.scopeLabel)]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  )
  const active = Math.min(index, matches.length - 1)
  const listId = React.useId()
  useLayoutEffect(() => {
    results.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, query])
  function keydown(e: any) {
    if (e.nativeEvent.isComposing || !matches.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      point((active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
    } else if (e.key === 'Enter') select(matches[active].id)
    else return
    e.preventDefault()
  }
  return h(
    Dialog,
    { title: '查找标签', onClose: close },
    h(
      'label',
      { className: 'dw-search' },
      icon('search'),
      h('input', {
        type: 'search',
        role: 'combobox',
        'aria-label': '搜索连接名称或范围',
        value: query,
        placeholder: '搜索连接名称或范围',
        'aria-controls': listId,
        'aria-expanded': true,
        'aria-activedescendant': active >= 0 ? listId + '-' + active : undefined,
        onChange: (e: any) => {
          queryChange(e.currentTarget.value)
          point(0)
        },
        onKeyDown: keydown,
      }),
    ),
    h(
      'div',
      { ref: results, id: listId, role: 'listbox', 'aria-label': '匹配的连接', className: 'dw-found' },
      ...matches.map((c, i) =>
        h(
          'button',
          {
            role: 'option',
            id: listId + '-' + i,
            key: c.id,
            tabIndex: -1,
            type: 'button',
            'aria-selected': i === active,
            onClick: () => select(c.id),
          },
          dot(c),
          box('fill', h('strong', null, text(c.name)), fine(text(c.scopeLabel))),
          indicator(c),
          badge(c.status.state),
        ),
      ),
    ),
    !matches.length ? fine('未找到连接。试试名称的一部分。') : null,
  )
}

export function Connections({ connections, current, select, busy, add }: Navigate & { add: () => void }) {
  const [show, setShow] = useState(false)
  const strip = useRef<HTMLDivElement | null>(null)
  const finder = useRef<HTMLButtonElement | null>(null)
  const focus = useRef(false)
  const order = connections.map((c) => c.id).join('|')
  useLayoutEffect(() => {
    const el = strip.current!
    function reveal() {
      const button = el.querySelector<HTMLButtonElement>('[aria-selected=true]')
      if (!button) return
      const parent = el.getBoundingClientRect(),
        target = button.getBoundingClientRect()
      if (target.left < parent.left) el.scrollLeft -= parent.left - target.left
      else if (target.right > parent.right) el.scrollLeft += target.right - parent.right
      if (focus.current) {
        button.focus({ preventScroll: true })
        focus.current = false
      }
    }
    reveal()
    const watcher = new ResizeObserver(reveal)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [current?.id, order, show])
  function choose(id: string) {
    setShow(false)
    focus.current = true
    select(id)
    if (id === current?.id)
      strip.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus({ preventScroll: true })
  }
  function move(e: any, i: number) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const n = connections.length
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % n
        : e.key === 'ArrowLeft'
          ? (i + n - 1) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    choose(connections[to].id)
  }
  return box(
    'bar',
    h(
      'div',
      {
        className: 'dw-strip',
        style: { '--dw-rail': connections.length * 232 + 'px' },
        ref: strip,
        role: 'tablist',
        'aria-label': '连接标签',
        onWheel: (e: any) => {
          const el = strip.current!
          if (!e.ctrlKey && !e.shiftKey && !e.deltaX && el.scrollWidth > el.clientWidth)
            el.scrollLeft += e.deltaY
        },
      },
      ...connections.map((c, i) => {
        const active = c.id === current?.id
        const name = text(c.name)
        const hint = [
          name,
          text(c.scopeLabel),
          stateName(c.status.state),
          c.attention == null ? '待处理数未知' : c.attention + ' 项待处理',
        ].join(' · ')
        return h(
          'button',
          {
            type: 'button',
            role: 'tab',
            key: c.id,
            title: hint,
            'aria-label': hint,
            'data-connection': c.id,
            'aria-selected': active,
            'aria-controls': active ? 'dw-connection-panel' : undefined,
            tabIndex: active || (!current && !i) ? 0 : -1,
            disabled: busy,
            onClick: () => select(c.id),
            onKeyDown: (e: any) => move(e, i),
          },
          dot(c),
          h('strong', null, name),
          indicator(c),
        )
      }),
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'dw-button flat',
        'data-action': 'add',
        'aria-label': '添加连接',
        title: '添加连接',
        onClick: add,
        disabled: busy,
      },
      icon('plus', 18),
    ),
    h(
      'button',
      {
        ref: finder,
        type: 'button',
        className: 'dw-button flat dw-find',
        'data-action': 'find',
        'aria-label': '查找标签',
        'aria-haspopup': 'dialog',
        'aria-expanded': show,
        title: '查找标签',
        onClick: () => setShow(true),
        disabled: busy,
      },
      icon('down', 18),
    ),
    show
      ? h(Finder, {
          connections,
          current,
          select: choose,
          close: () => {
            setShow(false)
            finder.current?.focus()
          },
        })
      : null,
  )
}

export function Sections({
  current,
  tab,
  select,
  busy,
}: {
  current: Summary
  tab: Tab
  select: (tab: Tab) => void
  busy: boolean
}) {
  return box(
    'subbar',
    h(
      'nav',
      { className: 'dw-tabs', 'aria-label': '当前连接' },
      ...Object.entries(tabs).map(([id, label]) =>
        h(
          'button',
          {
            key: id,
            type: 'button',
            'aria-pressed': tab === id,
            'data-action': 'tab-' + id,
            disabled: busy,
            onClick: () => select(id as Tab),
          },
          label,
        ),
      ),
    ),
    box(
      'scope',
      h('strong', null, text(current.name)),
      h('span', null, '· ' + text(current.scopeLabel)),
      badge(current.status.state),
    ),
  )
}

export function Heading({
  connections,
  busy,
  refresh,
  guide,
  returning,
}: {
  connections: Summary[]
  busy: boolean
  refresh: () => void
  guide: () => void
  returning: boolean
}) {
  if (returning)
    return spread(
      box('flow dw-heading', box('feature', icon('link', 21)), h('h2', null, '使用指南')),
      button('tab-guide', '返回管理页', guide, 'flat', 'back', busy),
    )
  const count = connections.filter((c) => c.status.state === 'ready').length
  return spread(
    box(
      'flow dw-heading',
      box('feature', icon('link', 21)),
      h('h2', null, 'Dot 连接'),
      !!connections.length &&
        h('span', { className: 'dw-count' }, '已连接 ' + count + ' / ' + connections.length),
    ),
    box(
      'flow',
      button('tab-guide', '使用指南', guide, 'flat', undefined, busy),
      h(
        'button',
        {
          type: 'button',
          title: '刷新',
          'aria-label': '刷新',
          'data-action': 'refresh',
          className: 'dw-button flat',
          disabled: busy,
          onClick: refresh,
        },
        icon('reload', 18),
      ),
    ),
  )
}
