import {
  date,
  text,
  stateName,
  sourceName,
  errorMessage,
  type Snapshot,
  type Job,
  type Activity,
  type Delivery,
} from './model.ts'
import { icon } from './icon.ts'

export type Sessions = {
  status: (id: string, workspace: string) => string
  open: (id: string, workspace: string) => void
}

export function sessionAccess(host: any): Sessions {
  function status(id: string, workspace: string) {
    const sessions = host.sessions.list.getSnapshot()
    const spaces = host.workspaces.list.getSnapshot()
    if (spaces.state === 'error' || sessions.state === 'error') return '会话不可用'
    if (sessions.phase === 'pending' || spaces.phase === 'pending') return '正在核对会话'
    if (spaces.archivedSessionIds.includes(id)) return '会话已归档'
    if (!sessions.ids.includes(id)) return '会话不可用'
    const space = spaces.items.find((item: { workspaceId: string }) => item.workspaceId === workspace)
    return space?.sessionIds.includes(id) ? '' : '会话与工作区不匹配'
  }
  return {
    status,
    open(id, workspace) {
      if (!status(id, workspace)) host.uiWorkspace.openSession(id)
    },
  }
}

export function workGroup(j: Job) {
  if (['failed', 'needs_check', 'waiting_input'].includes(j.status) || j.acceptance === 'failed')
    return '待处理'
  return ['completed', 'cancelled'].includes(j.status) ? '已结束' : '进行中'
}

export function deliveryLabel(d: Delivery) {
  if (d.status === 'pending') return d.attempts ? '等待重试' : '待投递'
  if (d.status === 'waiting' && d.subscription !== 'active') return '订阅' + stateName(d.subscription)
  return stateName(d.status)
}

export function deliveryIssue(d: Delivery) {
  return (
    ['failed', 'suppressed', 'not_queued'].includes(d.status) ||
    (d.status === 'waiting' && ['expired', 'revoked', 'rejected'].includes(d.subscription))
  )
}
const toolIssues: Record<string, [string, string]> = {
  NOT_FOUND: ['未找到', '核对对象编号和连接。其他连接的委派即使在同一工作区也可能不可见。'],
  SCOPE_DENIED: ['权限不足', '核对这条连接允许访问的工作区和操作。'],
  INVALID_ARGUMENT: ['参数有误', '核对工具参数及所引用的对象类型。'],
  BUSY: ['操作繁忙', '先查工作记录确认上次请求的状态，避免重复派发。'],
}

const accent = (s: string) =>
  ['received', 'completed', 'success', 'ready'].includes(s)
    ? 'good'
    : ['failed', 'error'].includes(s)
      ? 'bad'
      : ['waiting_input', 'needs_check', 'not_queued', 'suppressed'].includes(s)
        ? 'attention'
        : ['starting', 'accepted', 'running', 'pending', 'retrying'].includes(s)
          ? 'busy'
          : ''
const events: Record<string, string> = {
  'work.completed': '执行完成',
  'work.failed': '执行失败',
  'work.cancelled': '已取消',
}
const hints: Record<string, string> = {
  waiting_input: '等待你的输入，请打开关联会话查看请求。',
  needs_check: '执行状态待核实，请先核对原会话，避免重复派发。',
  failed: '执行失败，请在原会话中查看失败位置。',
}
const failures: Record<string, string> = {
  timeout: '回调超时',
  transport_error: '回调连接失败',
  proxy_failed: '代理连接失败',
  dns_failed: '域名解析失败',
  endpoint_rejected: '回调地址被拒绝',
  queue_full: '投递队列已满',
  no_longer_current: '事件已失效',
}

function timestamp(at?: string) {
  if (!at || !Number.isFinite(Date.parse(at))) return '—'
  return new Date(at).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function records(React: any, snap: Snapshot, sessions: Sessions, work: boolean) {
  const h = React.createElement
  const [scope, setScope] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState('全部')
  const [mode, setMode] = React.useState('近期调用')
  const [selected, select] = React.useState('')
  const list = snap.connections.filter((c) => !scope || scope === c.id)
  const names = new Map(snap.workspaces.map((w) => [w.id, w.name]))
  const matches = (...xs: (string | undefined)[]) =>
    xs.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const div = (cn: string, ...parts: any[]) => h('div', { className: 'dw-' + cn }, ...parts)
  const sub = (...parts: any[]) => div('fine', ...parts)
  const badge = (s: string, label = stateName(s)) => h('span', { className: 'dw-pill ' + accent(s) }, label)
  const action = (label: string, fn: () => void) =>
    h('button', { className: 'dw-button flat', type: 'button', onClick: fn }, label)
  const fields = (...rows: any[][]) =>
    h(
      'dl',
      { className: 'dw-meta' },
      ...rows
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .flatMap(([k, v]) => [h('dt', { key: k }, k), h('dd', { key: k + '-v' }, v)]),
    )
  const segment = (options: string[], active: string, set: (v: string) => void, label: string) =>
    h(
      'div',
      { className: 'dw-segment', role: 'group', 'aria-label': label },
      ...options.map((v) =>
        h(
          'button',
          {
            key: v,
            type: 'button',
            'aria-pressed': active === v,
            onClick: () => {
              select('')
              set(v)
            },
          },
          v,
        ),
      ),
    )
  const reset = () => {
    setScope('')
    setQuery('')
    setFilter('全部')
    select('')
  }
  const scopeInput = h(
    'select',
    {
      'aria-label': '筛选连接',
      value: scope,
      onChange: (e: any) => {
        setScope(e.target.value)
        select('')
      },
    },
    h('option', { value: '' }, '全部连接'),
    ...snap.connections.map((c) => h('option', { key: c.id, value: c.id }, text(c.name))),
    scope && !list.length ? h('option', { value: scope }, '连接不可用') : null,
  )
  const search = h('input', {
    type: 'search',
    className: 'dw-search',
    'aria-label': work ? '搜索工作记录' : '搜索诊断记录',
    placeholder: work ? '搜索标题、工作区或编号' : '搜索工具、事件或编号',
    value: query,
    onChange: (e: any) => {
      setQuery(e.currentTarget.value)
      select('')
    },
  })
  function row(id: string, title: string, summary: string, state: any, body: () => any) {
    const active = selected === id
    return h(
      'article',
      { key: id, className: 'dw-record' },
      h(
        'button',
        {
          type: 'button',
          className: 'dw-record-head',
          'aria-expanded': active,
          onClick: () => select(active ? '' : id),
        },
        h(
          'span',
          { className: 'dw-record-title' },
          h('strong', null, title),
          h('span', { className: 'dw-fine' }, summary),
        ),
        state,
        icon(React, 'chevron', 16),
      ),
      active ? div('record-detail', body()) : null,
    )
  }
  function link(j: Job) {
    const id = j.session_id
    if (!id) return sub('暂未关联会话')
    const unavailable = sessions.status(id, j.workspace)
    return h(
      'button',
      {
        type: 'button',
        className: 'dw-button',
        'data-action': 'open-session',
        disabled: !!unavailable,
        onClick: () => sessions.open(id, j.workspace),
      },
      unavailable || '打开会话',
      unavailable ? null : icon(React, 'outside', 15),
    )
  }
  function delivery(d: Delivery, i: number) {
    const error = d.error && (failures[d.error] ?? d.error)
    return h(
      'div',
      { key: i, className: 'dw-column tight dw-delivery' },
      div(
        'flow dw-between',
        h(
          'strong',
          null,
          (d.status === 'waiting' ? '订阅事件' : (events[d.event] ?? '结束通知')) + ' · ' + text(d.event),
        ),
        badge(d.status, deliveryLabel(d)),
      ),
      sub(
        '订阅',
        stateName(d.subscription),
        ' · ',
        d.catchUp ? '补发 · ' : '',
        '尝试 ',
        d.attempts,
        ' 次',
        error ? ' · ' + error : '',
      ),
      div(
        'timeline',
        ...(
          [
            ['订阅生效', d.activated],
            ['进入队列', d.queued],
            ['最近发送', d.sent],
            ['平台回执', d.received],
          ] as const
        ).map(([label, t]) => h('div', { key: label }, sub(label), timestamp(t))),
      ),
    )
  }
  function detail(j: Job) {
    const n = j.notifications
    const acceptance = j.acceptance === 'passed' ? '通过' : j.acceptance === 'failed' ? '未通过' : '待复核'
    return div(
      'column',
      div('flow dw-between', sub(hints[j.status] || '验收 · ' + acceptance), link(j)),
      fields(
        ['创建时间', timestamp(j.created)],
        ['更新于', timestamp(j.updated_at)],
        ['工作号', j.work_id],
        ['委派号', j.job_id],
        ['会话号', j.session_id],
      ),
      div(
        'flow dw-between',
        h('strong', null, '通知投递'),
        n.occurred ? sub('结束事件 · ', timestamp(n.occurred)) : null,
      ),
      ...n.deliveries.map(delivery),
      !n.deliveries.length ? sub('没有匹配的结束通知订阅记录。') : null,
      n.truncated ? sub('仅展示最近 3 条匹配记录。') : null,
      n.deliveries.some((d) => d.status === 'received')
        ? sub('回执只确认平台已接收，主动汇报请在原对话核对。')
        : null,
    )
  }
  function callInfo(a: Activity) {
    return fields(
      ['调用时间', timestamp(a.at)],
      ['请求耗时', a.duration + ' ms'],
      ['HTTP 状态', a.status],
      ['工具错误', a.code],
      ['排查建议', a.failed && a.code ? toolIssues[a.code]?.[1] : undefined],
      ['RPC 错误', a.rpcCode],
      ['委派号', a.job],
      ['会话号', a.session],
      ['消息序号', a.seq],
      [
        '读取字节',
        a.start != null && a.end != null
          ? '[' + a.start + ', ' + a.end + ')' + (a.total != null ? ' / ' + a.total : '')
          : undefined,
      ],
      ['内容', a.more ? '后面还有内容' : a.truncated ? '有截断' : undefined],
    )
  }
  const jobs = list
    .flatMap((c) => c.recent.map((j) => ({ c, j })))
    .sort((a, b) => Date.parse(b.j.updated_at) - Date.parse(a.j.updated_at))
  const calls = list
    .flatMap((c) => c.activity.map((a) => ({ c, a })))
    .sort((a, b) => Date.parse(b.a.at) - Date.parse(a.a.at))
  const history = work || mode === '通知投递'
  const shown = history
    ? jobs
        .filter(({ c, j }) => {
          if (
            !matches(
              c.name,
              j.title,
              j.work_id,
              j.job_id,
              j.session_id,
              names.get(j.workspace),
              ...j.notifications.deliveries.map((d) => d.event),
            )
          )
            return false
          if (work) return filter === '全部' || filter === workGroup(j)
          return (
            j.notifications.deliveries.length > 0 &&
            (filter === '全部' || j.notifications.deliveries.some(deliveryIssue))
          )
        })
        .map(({ c, j }) => {
          const n = j.notifications.deliveries
          const event = n.find(deliveryIssue) ?? n[0]
          const summary = [
            text(c.name),
            text(names.get(j.workspace)),
            j.mode === 'develop' ? '开发' : j.mode === 'analysis' ? '分析' : '',
            date(j.updated_at),
          ]
            .filter(Boolean)
            .join(' · ')
          return row(
            c.id + ':' + j.job_id,
            text(j.title) || '未命名工作',
            summary,
            work
              ? badge(j.status)
              : badge(event.status, deliveryLabel(event) + (n.length > 1 ? ' 等 ' + n.length + ' 条' : '')),
            () => detail(j),
          )
        })
    : calls
        .filter(
          ({ c, a }) =>
            (filter === '全部' || a.failed) &&
            matches(a.tool, c.name, a.code, a.job, a.session, String(a.status)),
        )
        .map(({ c, a }) =>
          row(
            c.id + ':' + a.id,
            text(a.tool),
            text(c.name) + ' · ' + timestamp(a.at) + ' · ' + a.duration + ' ms',
            badge(
              a.failed ? 'failed' : 'success',
              a.failed ? (a.code && toolIssues[a.code]?.[0]) || '调用失败' : '成功',
            ),
            () => callInfo(a),
          ),
        )
  const filtered = scope || query || filter !== '全部'
  const unavailable = list.filter((c) => (history ? c.recordsUnavailable : c.auditUnavailable))
  const noResults = filtered
    ? '没有符合筛选条件的记录。'
    : unavailable.length
      ? '部分记录无法读取。'
      : work
        ? '还没有工作记录。在 Dot 中委派任务后，可在此查看进展。'
        : history
          ? '没有匹配的结束通知订阅记录。'
          : '暂无调用记录。'
  return div(
    'column',
    !work
      ? h(
          'details',
          { className: 'dw-environment' },
          h('summary', null, '运行环境 · 插件 ' + text(snap.version) + ' · ' + text(snap.platform)),
          fields(
            ['所需客户端版本', text(snap.clientVersion)],
            ['DSH 密钥', snap.key.configured ? '已检测 · ' + sourceName(snap.key.source) : '未检测到'],
            ...list.map((c) => [
              text(c.name) + ' · ' + stateName(c.status.state),
              c.status.code
                ? errorMessage(c.status.code)
                : c.check
                  ? c.check.ok
                    ? '最近检查通过'
                    : '最近检查未通过'
                  : '尚未手动检查',
            ]),
          ),
        )
      : null,
    div(
      'flow dw-between',
      work
        ? segment(['全部', '待处理', '进行中', '已结束'], filter, setFilter, '工作状态')
        : segment(
            ['近期调用', '通知投递'],
            mode,
            (v) => {
              setMode(v)
              setQuery('')
              setFilter('全部')
            },
            '诊断类别',
          ),
      div('flow dw-tools', scopeInput, search),
    ),
    div(
      'flow dw-between',
      sub(
        history
          ? '每个连接最多显示最近 8 项委派' +
              (work ? '，按更新时间排列。' : '的结束通知，按委派更新时间排列。')
          : '每个连接最多显示最近 12 次调用。',
      ),
      work ? sub(shown.length, ' 项') : segment(['全部', '异常'], filter, setFilter, '诊断状态'),
    ),
    !history && snap.auditDisabled ? sub('调用审计已关闭，列表仅显示已保存的历史记录。') : null,
    unavailable.length
      ? h(
          'div',
          { className: 'dw-message', role: 'alert' },
          unavailable.map((c) => text(c.name)).join('、') + ' 的记录暂不可用，请刷新或核对连接。',
        )
      : null,
    shown.length
      ? div('records', ...shown)
      : div('empty dw-card', sub(noResults), filtered ? action('清除筛选', reset) : null),
  )
}
