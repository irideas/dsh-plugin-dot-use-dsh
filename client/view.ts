import { t, type Key } from './locale.ts'
import type { ConnectionDetail, SummaryList } from '../src/admin/panel-types.ts'
import { begin, errorCode, errorMessage, prepare, text, type Draft } from './model.ts'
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
type Location = { revision: string; view: View; positions: Map<Tab, number> }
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
  const [origin, setOrigin] = useState<{ view: View; top: number } | undefined>(undefined)
  const [syncError, setSyncError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [guide, setGuide] = useState(false)
  const [editing, edit] = useState<Edit | undefined>(undefined)
  const [failure, fail] = useState<{ code: string; reenter?: boolean } | undefined>(undefined)
  const error = failure ? errorMessage(failure.code) + (failure.reenter ? ' ' + t('panel.reenter') : '') : ''
  const [notice, tell] = useState<Key | ''>('')
  const [busy, work] = useState('')
  const [discard, setDiscard] = useState<{ leave: () => void } | undefined>(undefined)
  const secret = useRef<HTMLInputElement | null>(null)
  const summary = useRef<AbortController | null>(null)
  const scrolling = useRef<HTMLDivElement | null>(null)
  const memory = useRef(new Map<string, Location>())
  const channel = useRef<BroadcastChannel | null>(null)
  const mounted = useRef(true)
  const active = useRef<string | undefined | null>(null)
  const loading = useRef(false)
  const connections = list?.connections ?? []
  const current = connections.find((c) => c.id === id)
  const selected = view.tab
  const position = useRef(0)
  function choose(next?: string) {
    setOrigin(undefined)
    active.current = next
    setId(next)
    remember(next)
    const prior = next && memory.current.get(next)
    setView(prior ? prior.view : initial())
    setGuide(false)
    edit(undefined)
    fail(undefined)
    tell('')
  }
  function applySnapshot(snapshot: SummaryList, target?: string | null) {
    setSyncError('')
    setList(snapshot)
    const byId = new Map(snapshot.connections.map((c) => [c.id, c]))
    for (const [key, location] of memory.current) {
      if (byId.get(key)?.revision === location.revision) continue
      memory.current.delete(key)
      if (active.current === key) {
        setOrigin(undefined)
        setView((v) => ({ ...initial(), tab: v.tab }))
      }
    }
    if (active.current === null) {
      const last = previous()
      choose(last && byId.has(last) ? last : snapshot.connections[0]?.id)
    } else if (target !== undefined) {
      choose(target && byId.has(target) ? target : undefined)
    } else if (active.current && !byId.has(active.current)) {
      choose()
      tell('notice.removed')
    }
  }
  async function sync(target?: string | null) {
    summary.current?.abort()
    const abort = new AbortController()
    summary.current = abort
    try {
      const snapshot: SummaryList = await call('connections.summary', {}, abort.signal)
      if (!abort.signal.aborted) applySnapshot(snapshot, target)
    } catch (e) {
      if (!abort.signal.aborted) setSyncError(errorMessage(errorCode(e)))
    } finally {
      if (summary.current === abort) summary.current = null
    }
  }
  useEffect(() => {
    if (guide) return
    mounted.current = true
    void sync()
    const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel(lastConnection) : null
    channel.current = changes
    const check = () => {
      if (
        !document.hidden &&
        !loading.current &&
        !summary.current &&
        !document.querySelector('[data-dot-panel] .dw-editor, [data-dot-panel] dialog[open]')
      )
        void sync()
    }
    const timer = setInterval(check, 6000)
    const invalidate = () => {
      if (!loading.current && !document.querySelector('[data-dot-panel] .dw-editor')) void sync()
    }
    changes?.addEventListener('message', invalidate)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      changes?.close()
      channel.current = null
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      mounted.current = false
      summary.current?.abort()
      clearInterval(timer)
    }
  }, [call, guide])
  useLayoutEffect(() => {
    if (!id || !current || editing || guide) return
    const store = memory.current
    const place = store.get(id) ?? { revision: current.revision, positions: new Map<Tab, number>(), view }
    place.view = view
    store.set(id, place)
  }, [id, current?.revision, view, editing, guide])
  const route = [id, current?.revision, selected, !!editing, guide].join(':')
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
      fail(undefined)
      tell('')
      setGuide(false)
      setDiscard(undefined)
      fn()
    }
    if (editing?.dirty || secret.current?.value) setDiscard({ leave: proceed })
    else proceed()
  }
  function reload() {
    fail(undefined)
    tell('')
    void sync().then(() => {
      if (mounted.current) setRefresh((v) => v + 1)
    })
  }
  function go(to: Tab, query?: string) {
    leave(() => {
      setOrigin(query !== undefined ? { view, top: scrolling.current?.scrollTop ?? 0 } : undefined)
      if (query !== undefined && to !== 'settings') {
        memory.current.get(id!)?.positions.set(to, 0)
        setView((v) => ({
          ...v,
          tab: to,
          [to]: {
            ...listing(),
            query,
            expanded: to === 'artifacts' && query.startsWith('job_') ? query : undefined,
          },
        }))
      } else setView((v) => ({ ...v, tab: to }))
    })
  }
  function back() {
    if (!origin || !id) return
    memory.current.get(id)?.positions.set(origin.view.tab, origin.top)
    setView(origin.view)
    setOrigin(undefined)
  }
  async function refreshSpaces() {
    if (loading.current || !editing) return
    loading.current = true
    work('workspaces')
    fail(undefined)
    const c = editing.snap.connection
    try {
      const data: ConnectionDetail = await call(
        'connection.detail',
        c ? { id: c.id, revision: c.revision } : {},
        AbortSignal.timeout(15000),
      )
      if (mounted.current)
        edit(
          (current) =>
            current && {
              ...current,
              snap: { ...current.snap, workspaces: data.workspaces, observedAt: data.observedAt },
            },
        )
    } catch (e) {
      if (mounted.current) fail({ code: errorCode(e) })
    } finally {
      loading.current = false
      work('')
    }
  }
  async function start(snap?: ConnectionDetail) {
    if (loading.current) return
    loading.current = true
    work('edit')
    try {
      const data = snap ?? (await call('connection.detail'))
      if (mounted.current) edit({ snap: data, draft: begin(data.connection), dirty: false })
    } catch (e) {
      fail({ code: errorCode(e) })
    } finally {
      loading.current = false
      work('')
    }
  }
  async function run(action: string, payload: Record<string, unknown>) {
    if (loading.current) return
    loading.current = true
    work(action)
    fail(undefined)
    tell('')
    summary.current?.abort()
    try {
      const result = await call(
        action,
        payload,
        action === 'question.answer' ? AbortSignal.timeout(15000) : undefined,
      )
      if (
        action === 'question.answer' &&
        (result.accepted !== true || result.requestId !== payload.requestId)
      )
        return result
      if (!mounted.current) return
      if (action === 'connection.delete') {
        memory.current.delete(String(payload.id))
        await sync(null)
        channel.current?.postMessage('deleted')
        tell('notice.deleted')
      } else if (action === 'connection.save') {
        applySnapshot(result.snapshot, result.id)
        channel.current?.postMessage('saved')
        setView((v) => ({ ...v, tab: 'settings' }))
        tell(payload.id ? 'notice.saved' : payload.connect ? 'notice.created' : 'notice.disconnected')
      } else {
        await sync()
        if (action === 'task.archive') tell(payload.archived ? 'notice.archived' : 'notice.restored')
        if (action === 'question.answer') tell(result.applied ? 'notice.applied' : 'notice.accepted')
      }
      setRefresh((v) => v + 1)
      return result
    } catch (e) {
      if (mounted.current) fail({ code: errorCode(e), reenter: !!payload.key })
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
      fail({ code: errorCode(e) })
    }
  }
  function content() {
    if (guide) return h(Guide, null)
    if (editing)
      return box(
        'editor',
        section(
          title(editing.draft.id ? t('panel.edit') : t('panel.add')),
          h(Editor, {
            snap: editing.snap,
            d: editing.draft,
            updateDraft: (draft: Draft) => edit({ ...editing, draft, dirty: true }),
            dirty: () => edit({ ...editing, dirty: true }),
            close: () => leave(() => {}),
            submit,
            refreshSpaces,
            busy,
            error,
            secret,
          }),
        ),
      )
    if (!list) return error || syncError ? button('retry', t('reload'), reload) : fine(t('panel.loading'))
    if (!current) {
      if (connections.length) return box('empty', title(t('panel.choose')), fine(t('panel.chooseHint')))
      return section(
        box(
          'empty',
          box('feature', icon('logo', 42)),
          title(t('panel.first')),
          h('p', null, t('panel.firstHint')),
          button('add', t('panel.add'), () => start(), 'primary', 'plus', !!busy),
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
          button('settings', t('panel.access'), () => go('settings')),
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
    { 'data-dot-panel': '', 'data-dot-page': selected, 'aria-busy': !!busy },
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
        'aria-label': guide ? t('panel.guide') : current ? text(current.name) : undefined,
        id: guide ? undefined : 'dw-connection-panel',
      },
      box(
        'panel',
        !guide && !editing && origin
          ? box('flow', button('back', t('panel.previous'), back, 'link', undefined, !!busy))
          : null,
        !guide && !editing ? message(error || syncError, true) : null,
        message(notice ? t(notice) : ''),
        content(),
      ),
    ),
    discard
      ? h(
          Dialog,
          { title: t('panel.discard'), onClose: () => setDiscard(undefined) },
          fine(t('panel.discardHint')),
          spread(
            button('stay', t('panel.stay'), () => setDiscard(undefined)),
            button('leave', t('panel.leave'), discard.leave, 'danger'),
          ),
        )
      : null,
  )
}
