import type { ConnectionDetail, SummaryList } from '../src/admin/panel-types.ts'
import { begin, errorMessage, prepare, text, type Draft } from './model.ts'
import { Connections, Heading, Sections, type Tab } from './page.ts'
import { Editor, Guide, Settings } from './settings.ts'
import { Diagnostics } from './diagnostics.ts'
import { Work } from './work.ts'
import { Events } from './events.ts'
import { Artifacts } from './artifacts.ts'
import { initial, listing, type Nav, type View } from './navigation.ts'
import type { Sessions } from './records.ts'
import { panelStyle } from './style.ts'
import {
  h,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  box,
  section,
  fine,
  title,
  button,
  icon,
  message,
  Dialog,
  spread,
  type Call,
} from './ui.ts'

const lastConnection = 'dot-use-dsh.connection'
type Edit = { snap: ConnectionDetail; draft: Draft; dirty: boolean }
type Location = { view: View; positions: Map<Tab, number> }
function remember(id?: string) {
  try {
    if (id) localStorage.setItem(lastConnection, id)
    else localStorage.removeItem(lastConnection)
  } catch {}
}
function previous() {
  try {
    return localStorage.getItem(lastConnection)
  } catch {
    return null
  }
}

export function renderPanel(call: Call, sessions: Sessions) {
  const [list, setList] = useState<SummaryList | undefined>(undefined)
  const [id, setId] = useState<string | undefined>(undefined)
  const [view, setView] = useState<View>(initial)
  const [refresh, setRefresh] = useState(0)
  const [guide, setGuide] = useState(false)
  const [editing, edit] = useState<Edit | undefined>(undefined)
  const [error, fail] = useState('')
  const [notice, tell] = useState('')
  const [busy, work] = useState('')
  const [discard, setDiscard] = useState<{ leave: () => void } | undefined>(undefined)
  const secret = useRef<HTMLInputElement | null>(null)
  const summary = useRef<AbortController | null>(null)
  const scrolling = useRef<HTMLDivElement | null>(null)
  const memory = useRef(new Map<string, Location>())
  const mounted = useRef(true)
  const active = useRef<string | undefined | null>(null)
  const loading = useRef(false)
  const connections = list?.connections ?? []
  const current = connections.find((c) => c.id === id)
  const selected = view.tab
  const position = useRef(0)
  function choose(next?: string) {
    active.current = next
    setId(next)
    remember(next)
    const prior = next && memory.current.get(next)
    setView(prior ? prior.view : initial())
    setGuide(false)
    edit(undefined)
    fail('')
    tell('')
  }
  async function sync(target?: string | null) {
    summary.current?.abort()
    const abort = new AbortController()
    summary.current = abort
    try {
      const snapshot: SummaryList = await call('connections.summary', {}, abort.signal)
      if (abort.signal.aborted) return
      setList(snapshot)
      const has = (key?: string | null) => snapshot.connections.some((c) => c.id === key)
      for (const key of memory.current.keys()) if (!has(key)) memory.current.delete(key)
      if (active.current === null) {
        const last = previous()
        choose(last && has(last) ? last : snapshot.connections[0]?.id)
      } else if (target !== undefined) {
        choose(target && has(target) ? target : undefined)
      } else if (active.current && !has(active.current)) {
        choose()
        tell('这条连接已移除，请选择其他连接。')
      }
    } catch (e) {
      if (!abort.signal.aborted) fail(errorMessage(e))
    } finally {
      if (summary.current === abort) summary.current = null
    }
  }
  useEffect(() => {
    if (guide) return
    mounted.current = true
    void sync()
    const timer = setInterval(() => {
      if (!document.hidden && !loading.current && !summary.current) void sync()
    }, 6000)
    return () => {
      mounted.current = false
      summary.current?.abort()
      clearInterval(timer)
    }
  }, [call, guide])
  useLayoutEffect(() => {
    if (!id || editing || guide) return
    const store = memory.current
    const place = store.get(id) ?? { positions: new Map<Tab, number>(), view }
    place.view = view
    store.set(id, place)
  }, [id, view, editing, guide])
  const route = [id, selected, !!editing, guide].join(':')
  useLayoutEffect(() => {
    const el = scrolling.current
    if (!el) return
    const loc = !editing && !guide && id ? memory.current.get(id) : undefined
    position.current = loc?.positions.get(selected) ?? 0
    const restore = () => {
      const to = position.current
      el.scrollTop = to
      if (el.scrollTop >= to - 1) position.current = 0
    }
    restore()
    const observer = new ResizeObserver(() => {
      if (position.current > 0) restore()
    })
    observer.observe(el.firstElementChild!)
    const stop = () => {
      position.current = 0
    }
    const track = () => {
      if (!position.current) loc?.positions.set(selected, el.scrollTop)
    }
    el.addEventListener('scroll', track)
    el.addEventListener('wheel', stop)
    el.addEventListener('touchstart', stop)
    return () => {
      el.removeEventListener('scroll', track)
      observer.disconnect()
      el.removeEventListener('wheel', stop)
      el.removeEventListener('touchstart', stop)
    }
  }, [route])
  useEffect(() => {
    if (!editing?.dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editing?.dirty])
  function leave(fn: () => void) {
    if (busy) return
    const proceed = () => {
      if (secret.current) secret.current.value = ''
      edit(undefined)
      fail('')
      tell('')
      setGuide(false)
      setDiscard(undefined)
      fn()
    }
    if (editing?.dirty || secret.current?.value) setDiscard({ leave: proceed })
    else proceed()
  }
  function reload() {
    fail('')
    tell('')
    setRefresh((v) => v + 1)
    void sync()
  }
  function go(to: Tab, query?: string) {
    leave(() => {
      if (query !== undefined && to !== 'settings') {
        memory.current.get(id!)?.positions.set(to, 0)
        setView((v) => ({ ...v, tab: to, [to]: { ...listing(), query } }))
      } else setView((v) => ({ ...v, tab: to }))
    })
  }
  async function start(snap?: ConnectionDetail) {
    if (loading.current) return
    loading.current = true
    work('edit')
    try {
      const data = snap ?? (await call('connection.detail'))
      if (mounted.current) edit({ snap: data, draft: begin(data.connection), dirty: false })
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      loading.current = false
      work('')
    }
  }
  async function run(action: string, payload: Record<string, unknown>) {
    if (loading.current) return
    loading.current = true
    work(action)
    fail('')
    tell('')
    summary.current?.abort()
    try {
      const result = await call(action, payload)
      if (!mounted.current) return
      if (action === 'connection.delete') {
        memory.current.delete(String(payload.id))
        await sync(null)
        tell('已删除连接。DSH 原生会话和文件仍保留。')
      } else if (action === 'connection.save') {
        edit(undefined)
        memory.current.delete(result.id)
        await sync(result.id)
        if (!payload.connect) tell('连接已保存，当前未连接。')
      } else {
        await sync()
        if (action === 'task.archive')
          tell(payload.archived ? '已归档委派，原会话与交付物仍保留。' : '委派已恢复。')
        if (action === 'question.answer')
          tell(
            result.applied
              ? '回答已采用。'
              : result.accepted
                ? '回答已受理，刷新后核对 DSH 是否已采用。'
                : '未确认受理，请核对原会话。',
          )
      }
      setRefresh((v) => v + 1)
      return result
    } catch (e) {
      if (mounted.current) fail(errorMessage(e) + (payload.key ? ' 为保护凭据，请重新输入独立 Key。' : ''))
    } finally {
      loading.current = false
      work('')
    }
  }
  function submit(connect: boolean) {
    if (!editing) return
    const key = secret.current?.value.trim()
    try {
      const data = prepare(editing.draft, editing.snap, connect, !!key)
      if (secret.current) secret.current.value = ''
      void run('connection.save', { ...data, ...(key ? { key } : {}) })
    } catch (e) {
      fail(errorMessage(e))
    }
  }
  function content() {
    if (guide) return h(Guide, null)
    if (editing)
      return box(
        'editor',
        section(
          title(editing.draft.id ? '编辑连接' : '添加连接'),
          h(Editor, {
            snap: editing.snap,
            d: editing.draft,
            updateDraft: (draft: Draft) => edit({ ...editing, draft, dirty: true }),
            dirty: () => edit({ ...editing, dirty: true }),
            close: () => leave(() => {}),
            submit,
            busy,
            error,
            secret,
          }),
        ),
      )
    if (!list) return error ? button('retry', '重新读取', reload) : fine('正在读取连接…')
    if (!current) {
      if (connections.length)
        return box('empty', title('请选择一条连接'), fine('通过上方标签或查找打开连接。'))
      return section(
        box(
          'empty',
          box('feature', icon('link', 22)),
          title('添加第一条 Dot 连接'),
          h('p', null, '准备好 Tunnel ID 和受限运行密钥，选择允许访问的 DSH 工作区。'),
          button('add', '添加连接', () => start(), 'primary', 'plus', !!busy),
        ),
        h(Guide, null),
      )
    }
    function change(update: Partial<Nav['page']>, top?: boolean) {
      if (top && scrolling.current) {
        scrolling.current.scrollTop = 0
        position.current = 0
      }
      setView((v) => (v.tab === 'settings' ? v : { ...v, [v.tab]: { ...v[v.tab], ...update } }))
    }
    if (current.status.code === 'BINDING_CHANGED' && selected !== 'settings' && selected !== 'diagnostics')
      return section(
        message(errorMessage('BINDING_CHANGED'), true),
        box(
          'flow',
          button('settings', '核对授权', () => go('settings')),
        ),
      )
    const nav: Nav = {
      current,
      call,
      sessions,
      refresh,
      reload,
      page: selected === 'settings' ? listing() : view[selected],
      change,
      go,
      busy,
      run,
    }
    const Component = {
      work: Work,
      events: Events,
      artifacts: Artifacts,
      diagnostics: Diagnostics,
      settings: Settings,
    }[selected]
    return h(Component, { key: [id, current.revision, selected].join(':'), ...nav, edit: start })
  }
  return h(
    'section',
    { 'data-dot-panel': '', 'data-dot-page': '' },
    h('style', null, panelStyle),
    box(
      'head',
      h(Heading, {
        connections,
        busy: !!busy,
        refresh: () => leave(reload),
        guide: () => leave(() => setGuide(!guide)),
        returning: guide,
      }),
      !guide && connections.length
        ? section(
            h(Connections, {
              connections,
              current,
              select: (next: string) => {
                if (next !== id || editing) leave(() => choose(next))
              },
              busy: !!busy,
              add: () => leave(() => void start()),
            }),
            current && (!editing || editing.draft.id === current.id)
              ? h(Sections, { current, tab: editing ? 'settings' : selected, select: go, busy: !!busy })
              : null,
          )
        : null,
    ),
    h(
      'div',
      {
        className: 'dw-scroll',
        ref: scrolling,
        key: route,
        role: guide ? 'region' : current ? 'tabpanel' : undefined,
        'aria-label': guide ? '使用指南' : current ? text(current.name) : undefined,
        id: guide ? undefined : 'dw-connection-panel',
      },
      box('panel', editing ? null : message(error, true), message(notice), content()),
    ),
    discard
      ? h(
          Dialog,
          { title: '放弃未保存的设置？', onClose: () => setDiscard(undefined) },
          fine('当前更改和本次输入的密钥将被清除。'),
          spread(
            button('stay', '继续编辑', () => setDiscard(undefined)),
            button('leave', '放弃更改', discard.leave, 'danger'),
          ),
        )
      : null,
  )
}
