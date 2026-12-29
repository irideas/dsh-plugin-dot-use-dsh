import {
  begin,
  chosen,
  date,
  descriptions,
  engineeringAvailable,
  errorMessage,
  levels,
  levelFor,
  prepare,
  sourceName,
  stateName,
  text,
  type Access,
  type Connection,
  type Draft,
  type Snapshot,
} from './model.ts'
import { panelStyle } from './style.ts'

type Tab = 'connections' | 'work' | 'diagnostics' | 'guide'
const tabs: Record<Tab, string> = {
  connections: '连接',
  work: '工作记录',
  diagnostics: '诊断',
  guide: '使用指南',
}
const docs = 'https://github.com/irideas/dsh-plugin-dot-work-with-dsh/blob/main/docs/'
const paths = {
  plus: 'M12 5v14M5 12h14',
  back: 'm11 5-7 7 7 7M4 12h16',
  reload: 'M20 10a8 8 0 1 0-1.8 7M20 4v6h-6',
  link: 'M10 14 14 10M8.5 10.5 6 13a4 4 0 0 0 5.6 5.6l2.8-2.8a4 4 0 0 0 0-5.6M15.5 13.5 18 11a4 4 0 0 0-5.6-5.6L9.6 8.2a4 4 0 0 0 0 5.6',
  outside: 'M7 17 17 7M7 7h10v10',
}
const success: Record<string, string> = {
  connect: '已请求连接，请查看通道状态。',
  disconnect: '已断开连接。',
  delete: '已删除本地连接。',
  save: '已保存连接，当前处于断开状态。',
  check: '已完成检查，请查看连接结果。',
}
const idle = () => ({ action: '', id: '' })

export function renderPanel(React: any, call: (action: string, payload?: any) => Promise<any>): any {
  const h = React.createElement
  const [data, setData] = React.useState(null) as [Snapshot | null, (s: Snapshot) => void]
  const [tab, setTab] = React.useState('connections') as [Tab, (t: Tab) => void]
  const [draft, setDraft] = React.useState(null) as [Draft | null, (d: Draft | null) => void]
  const [confirm, setConfirm] = React.useState('')
  const [busy, setBusy] = React.useState(idle)
  const [notice, setNotice] = React.useState('')
  const [error, setError] = React.useState('')
  const [refreshError, setRefreshError] = React.useState('')
  const request = React.useRef(call)
  request.current = call
  const secret = React.useRef(null)
  const lock = React.useRef(false)
  const mounted = React.useRef(false)
  const serial = React.useRef(0)
  const loading = React.useRef(false)
  const clearSecret = () => {
    if (secret.current) secret.current.value = ''
  }
  async function refresh() {
    if (lock.current || loading.current) return
    const seq = ++serial.current
    loading.current = true
    try {
      const snapshot = await request.current('get', {})
      if (mounted.current && serial.current === seq) {
        setData(snapshot)
        setRefreshError('')
      }
    } catch (e) {
      if (mounted.current && serial.current === seq) setRefreshError(errorMessage(e))
    } finally {
      if (seq === serial.current) loading.current = false
    }
  }
  React.useEffect(() => {
    mounted.current = true
    void refresh()
    const poll = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) void refresh()
    }, 6000)
    return () => {
      mounted.current = false
      clearInterval(poll)
      serial.current++
      loading.current = false
      clearSecret()
    }
  }, [])
  function clearMessages() {
    setError('')
    setNotice('')
  }
  function edit(d: Draft | null) {
    clearMessages()
    setConfirm('')
    clearSecret()
    setDraft(d)
  }
  async function act(action: string, payload: any) {
    if (lock.current) return
    lock.current = true
    const seq = ++serial.current
    loading.current = false
    setBusy({ action, id: payload.id ?? '' })
    clearMessages()
    try {
      const snapshot = await request.current(action, payload)
      if (mounted.current && serial.current === seq) {
        setData(snapshot)
        setRefreshError('')
        setConfirm('')
        if (action === 'save') setDraft(null)
        setNotice(
          action === 'save' && payload.connect
            ? '已保存，请查看连接状态。'
            : action === 'save' && payload.autoStart
              ? '已保存。手动连接一次后，DSH 下次启动时会自动连接。'
              : success[action],
        )
      }
    } catch (e) {
      if (mounted.current && serial.current === seq)
        setError(
          errorMessage(e) +
            (action === 'save' && payload.key ? ' 已清空输入的 Key，如需更新请重新输入。' : ''),
        )
    } finally {
      lock.current = false
      if (mounted.current && serial.current === seq) setBusy(idle())
    }
  }
  function save(connect: boolean) {
    if (!draft || !data || lock.current) return
    try {
      const key = draft.source === 'dedicated' ? secret.current?.value.trim() : ''
      const config = prepare(draft, data, connect, !!key)
      clearSecret()
      void act('save', key ? { ...config, key } : config)
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const box = (name: string, ...children: any[]) => h('div', { className: 'dw-' + name }, ...children)
  const fine = (...children: any[]) => box('fine', ...children)
  const section = (...children: any[]) => box('column', ...children)
  const group = (...children: any[]) => box('column tight', ...children)
  const spread = (...children: any[]) => box('flow dw-between', ...children)
  const title = (value: string) => h('h3', null, value)
  const icon = (n: keyof typeof paths, size = 16) =>
    h(
      'svg',
      {
        className: 'dw-svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: paths[n] }),
    )
  const link = (label: string, path: string) =>
    h(
      'a',
      {
        href: path.startsWith('https://') ? path : docs + path,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      label,
      icon('outside', 13),
    )
  function button(
    action: string,
    label: string,
    onClick: () => void,
    variant = '',
    glyph?: keyof typeof paths,
    disabled = false,
  ) {
    return h(
      'button',
      {
        type: 'button',
        'data-action': action,
        className: 'dw-button ' + variant,
        disabled: disabled || !!busy.action,
        onClick,
      },
      glyph && icon(glyph),
      label,
    )
  }
  const message = (content: string, danger = false) =>
    content ? h('div', { role: danger ? 'alert' : 'status', className: 'dw-message' }, content) : null
  const code = (value: string) => h('span', { className: 'dw-code' }, text(value))
  function pill(value: string) {
    const tone = ['ready', 'completed', 'received', 'ok', 'delivered', 'success'].includes(value)
      ? 'good'
      : ['error', 'failed'].includes(value)
        ? 'bad'
        : ['waiting_input', 'needs_check'].includes(value)
          ? 'attention'
          : ['running', 'connecting', 'retrying', 'installing'].includes(value)
            ? 'busy'
            : ''
    return h('span', { className: 'dw-pill ' + tone }, stateName(value))
  }
  const empty = (content: string) => box('empty dw-card', fine(content))
  function card(c: Connection, snap: Snapshot) {
    const state = c.status.state
    const running = ['ready', 'connecting', 'retrying', 'installing'].includes(state)
    const waiting = (action: string) => busy.action === action && c.id === busy.id
    const spaces = chosen(c, snap.workspaces)
    const summary =
      spaces
        .map((w) => text(w.name, 40))
        .slice(0, 3)
        .join('、') + (spaces.length > 3 ? ' 等 ' + spaces.length + ' 个' : '')
    const missing = (c.workspaceIds ?? []).filter((id) => !snap.workspaces.some((w) => w.id === id)).length
    const overrides = spaces.filter((w) => levelFor(c, w.id) !== c.access).length
    const count = c.active ?? 0
    const check = c.check
    return h(
      'article',
      { key: c.id, className: 'dw-card dw-column', 'data-connection': c.id },
      spread(
        box('flow', title(text(c.name)), pill(state)),
        fine(count ? count + ' 项进行中' : '暂无执行中任务'),
      ),
      group(
        fine('工作区　', summary || '暂无可用工作区', c.includeFuture ? ' · 含未来新增' : ''),
        fine(
          '权限　',
          levels[c.access],
          overrides ? ' · ' + overrides + ' 个单独设置' : '',
          c.engineering ? ' · 高级工程' : '',
          '　',
          c.tools,
          ' 个工具',
        ),
        fine('最近活动　', date(c.activity?.[0]?.at ?? c.recent?.[0]?.updated_at)),
      ),
      missing > 0 ? message('有 ' + missing + ' 个已选工作区不可用，请编辑连接核对。', true) : null,
      c.status.code ? message(errorMessage(c.status.code), c.status.code !== 'TUNNEL_NOT_READY') : null,
      state === 'retrying' && c.status.retry_in_ms
        ? fine('约 ', Math.ceil(c.status.retry_in_ms / 1000), ' 秒后自动重试')
        : null,
      check
        ? group(
            h('div', { className: check.ok ? 'dw-good' : 'dw-bad' }, check.ok ? '检查通过' : '检查未通过'),
            fine(
              '客户端诊断',
              check.doctor ? '通过' : '未通过',
              ' · 通道读取',
              check.readable ? '通过' : '未通过',
            ),
            !check.ok && check.code ? message(errorMessage(check.code), true) : null,
          )
        : null,
      confirm === c.id
        ? group(
            h('strong', null, '删除「' + text(c.name) + '」的本地连接？'),
            fine('删除后需要重新配置才能再次连接。OpenAI 平台上的隧道仍会保留。'),
            box(
              'flow dw-tail',
              button('cancel-remove', '取消', () => setConfirm('')),
              button(
                'confirm-remove',
                waiting('delete') ? '删除中…' : '确认删除',
                () => void act('delete', { id: c.id }),
                'danger',
              ),
            ),
          )
        : spread(
            box(
              'flow',
              button('edit', '编辑', () => edit(begin(c)), 'flat'),
              button(
                'remove',
                '删除',
                () => {
                  clearMessages()
                  setConfirm(c.id)
                },
                'danger',
              ),
            ),
            box(
              'flow',
              button('check', waiting('check') ? '检查中…' : '检查', () => void act('check', { id: c.id })),
              running
                ? button(
                    'disconnect',
                    waiting('disconnect') ? '断开中…' : '断开',
                    () => void act('disconnect', { id: c.id }),
                  )
                : button(
                    'connect',
                    waiting('connect') ? '连接中…' : '连接',
                    () => void act('connect', { id: c.id }),
                    'primary',
                  ),
            ),
          ),
    )
  }
  function connections(snap: Snapshot) {
    const add = () => button('add', '添加连接', () => edit(begin()), 'primary', 'plus')
    if (!snap.connections.length)
      return box(
        'empty dw-card',
        box('feature', icon('link', 26)),
        title('将 Dot 连接到 DSH'),
        h(
          'p',
          { className: 'dw-fine' },
          '绑定 OpenAI 隧道，选择可见的工作区和权限。首次使用建议只开放一个测试工作区。',
        ),
        add(),
        link('查看配置步骤', 'getting-started.md'),
      )
    return section(
      spread(fine('共 ', snap.connections.length, ' 个连接'), add()),
      ...snap.connections.map((c) => card(c, snap)),
    )
  }
  function form(d: Draft, snap: Snapshot) {
    const existing = snap.connections.find((c) => c.id === d.id)
    const previous = !!existing && existing.source === 'dedicated' && existing.hasKey
    function update(next: Partial<Draft>) {
      if (lock.current) return
      clearMessages()
      setDraft({ ...d, ...next })
    }
    const input = (name: keyof Draft, label: string, placeholder: string, max = 128) =>
      h(
        'label',
        { className: 'dw-field' },
        h('span', { className: 'dw-label' }, label),
        h('input', {
          name,
          value: d[name],
          readOnly: name === 'tunnelId' && !!existing,
          placeholder,
          maxLength: max,
          autoComplete: 'off',
          spellCheck: false,
          onChange: (e: any) => update({ [name]: e.currentTarget.value }),
        }),
      )
    const choice = (
      name: string,
      label: any,
      checked: boolean,
      change: () => void,
      radio?: string,
      disabled = false,
    ) =>
      h(
        'label',
        { className: 'dw-check' },
        h('input', {
          type: radio ? 'radio' : 'checkbox',
          name,
          value: radio,
          checked,
          onChange: change,
          disabled,
        }),
        h('span', null, label),
      )
    function access(value: string, onChange: (value: string) => void, workspace?: string) {
      return h(
        'select',
        {
          name: workspace ? 'override' : 'access',
          value,
          'aria-label': workspace ? workspace + ' 的权限' : '默认权限',
          onChange: (e: any) => onChange(e.currentTarget.value),
        },
        workspace ? h('option', { value: '' }, '默认 · ' + levels[d.access]) : null,
        ...Object.entries(levels).map(([value, label]) => h('option', { key: value, value }, label)),
      )
    }
    const all = d.scope === 'all'
    const selected = chosen(d, snap.workspaces)
    const missing = d.workspaceIds.filter((id) => !snap.workspaces.some((w) => w.id === id))
    const allIds = snap.workspaces.map((w) => w.id)
    function chooseAll() {
      update({ scope: 'all', workspaceIds: allIds, includeFuture: false })
    }
    function toggle(id: string, checked: boolean) {
      const ids = selected.map((w) => w.id).filter((v) => v !== id)
      if (checked) ids.push(id)
      update({ scope: 'selected', includeFuture: false, workspaceIds: ids })
    }
    function override(id: string, value: string) {
      const overrides = { ...d.overrides }
      if (!value) delete overrides[id]
      else
        Object.defineProperty(overrides, id, { value, writable: true, configurable: true, enumerable: true })
      update({ overrides })
    }
    const controls = snap.workspaces.map((w) => {
      const checked = selected.some((s) => s.id === w.id)
      return h(
        'div',
        { className: 'dw-row', key: w.id },
        h(
          'label',
          { className: 'dw-check dw-fill' },
          h('input', {
            name: 'workspace',
            type: 'checkbox',
            value: w.id,
            checked,
            disabled: all,
            onChange: () => toggle(w.id, !checked),
          }),
          group(h('span', null, text(w.name)), fine(text(w.path || w.id, 230))),
        ),
        checked
          ? access(
              Object.hasOwn(d.overrides, w.id) ? d.overrides[w.id] : '',
              (v) => override(w.id, v),
              w.name,
            )
          : null,
      )
    })
    const role = engineeringAvailable(d, snap)
    return h(
      'fieldset',
      { className: 'dw-column', disabled: !!busy.action },
      spread(
        title(d.id ? '编辑连接' : '添加连接'),
        button('cancel', '返回', () => edit(null), 'flat', 'back'),
      ),
      input('name', '连接名称', '例如，开发工作区', 120),
      group(
        input('tunnelId', 'Tunnel ID', 'tunnel_…', 135),
        existing
          ? fine('此连接已绑定通道。更换 Tunnel ID 请添加新连接。')
          : fine('隧道需关联目标 ChatGPT 工作区。', link('创建隧道', 'openai/create-tunnel.md')),
      ),
      group(
        h('h4', null, '通道凭据'),
        box(
          'choices',
          choice(
            'source',
            '独立 Key',
            d.source === 'dedicated',
            () => {
              clearSecret()
              update({ source: 'dedicated' })
            },
            'dedicated',
          ),
          choice(
            'source',
            '复用 DSH 的 OPENAI_API_KEY',
            d.source === 'dsh',
            () => {
              clearSecret()
              update({ source: 'dsh' })
            },
            'dsh',
            !snap.key.configured,
          ),
        ),
        d.source === 'dedicated'
          ? group(
              h(
                'label',
                { className: 'dw-field' },
                h(
                  'span',
                  { className: 'dw-fine' },
                  '仅授予 Tunnels 的 Read 和 Use 权限。',
                  link('创建受限 Key', 'openai/create-runtime-key.md'),
                ),
                h('input', {
                  ref: secret,
                  type: 'password',
                  name: 'key',
                  autoComplete: 'new-password',
                  spellCheck: false,
                  autoCapitalize: 'off',
                  'aria-label': '独立 Key',
                  'data-lpignore': 'true',
                  'data-1p-ignore': 'true',
                  placeholder: previous ? '已配置，留空保留原 Key' : '输入隧道运行 Key',
                }),
              ),
            )
          : fine('只引用服务端现有密钥。复用前请确认它有隧道读取和使用权限。'),
        fine(
          'DSH 密钥　',
          snap.key.configured ? '检测到 · ' + sourceName(snap.key.source) : '未检测到可用来源',
        ),
      ),
      group(
        h(
          'div',
          { className: 'dw-rule' },
          spread(h('h4', null, '工作区权限'), fine('已选 ', selected.length, ' / ', snap.workspaces.length)),
        ),
        spread(
          h('span', null, '默认权限'),
          access(d.access, (v) => update({ access: v as Access })),
        ),
        fine(descriptions[d.access]),
        box(
          'choices',
          choice(
            'scope',
            '指定工作区',
            !all,
            () =>
              update({ scope: 'selected', includeFuture: false, workspaceIds: selected.map((w) => w.id) }),
            'selected',
          ),
          choice('scope', '全部当前工作区', all, chooseAll, 'all'),
        ),
        all
          ? choice('includeFuture', '自动包含未来新增的工作区', d.includeFuture, () =>
              update({ includeFuture: !d.includeFuture, workspaceIds: allIds }),
            )
          : null,
        all && !d.includeFuture && selected.length < allIds.length
          ? button('refresh-workspaces', '将新工作区加入本次范围', chooseAll)
          : null,
        d.includeFuture ? fine('新增工作区将自动按默认权限开放。') : null,
        controls.length ? box('list', ...controls) : fine('请先在 DSH 中创建工作区，再返回这里刷新。'),
        missing.length
          ? spread(
              h('span', { className: 'dw-attention' }, missing.length + ' 个工作区已不可用'),
              button('remove-missing', '移除失效选择', () =>
                update({ workspaceIds: selected.map((w) => w.id) }),
              ),
            )
          : null,
        fine('连接使用者共享上述权限。会话和文件内容可能发送至外部服务。'),
      ),
      group(
        choice('autoStart', 'DSH 启动时自动连接', d.autoStart, () => update({ autoStart: !d.autoStart })),
        d.autoStart ? fine('需先连接一次。仅保存或手动断开后，需再次连接才能恢复自动连接。') : null,
        h(
          'details',
          { className: 'dw-rule' },
          h('summary', null, '高级选项'),
          section(
            group(
              choice(
                'engineering',
                '启用高级工程命令',
                d.engineering && role,
                () => update({ engineering: !d.engineering }),
                undefined,
                !role,
              ),
              fine(
                snap.platform !== 'linux-x64'
                  ? '仅 Linux x64 主机支持此选项。'
                  : role
                    ? '仅对开发工作区开放，工程命令在受限副本中离线运行。'
                    : '需要先为工作区开放开发权限。',
              ),
            ),
            group(
              input('existing', '已安装的客户端路径', '留空自动安装', 1024),
              fine('DSH 主机上 tunnel-client 可执行文件的绝对路径。'),
            ),
            group(
              input('proxy', '隧道 HTTP 代理', 'http://127.0.0.1:18000', 128),
              fine('可选。使用 DSH 主机上的本地回环代理。'),
            ),
          ),
        ),
      ),
      existing && ['ready', 'connecting', 'installing', 'retrying'].includes(existing.status.state)
        ? fine('「保存连接」会断开当前通道。要立即使用新配置，请选「保存并连接」。')
        : null,
      message(error, true),
      box(
        'flow dw-tail dw-rule',
        button('discard', '取消', () => edit(null), 'flat'),
        button('save', busy.action === 'save' ? '保存中…' : '保存连接', () => save(false)),
        button('save-connect', '保存并连接', () => save(true), 'primary'),
      ),
    )
  }
  function work(snap: Snapshot) {
    const records = snap.connections
      .flatMap((c) => c.recent.map((j) => ({ c, j })))
      .sort((a, b) => Date.parse(b.j.updated_at) - Date.parse(a.j.updated_at))
    if (!records.length) return empty('还没有工作记录。在 Dot 中委派任务后，可在此查看进展。')
    return section(
      ...records.map(({ c, j }) =>
        h(
          'article',
          { key: c.id + '-' + j.job_id, className: 'dw-card dw-column' },
          spread(h('h4', { className: 'dw-fill' }, text(j.title) || '未命名工作'), pill(j.status)),
          group(
            fine(text(c.name), ' · ', date(j.updated_at)),
            fine('委派　', code(j.job_id)),
            j.work_id && fine('工作　', code(j.work_id)),
            j.session_id && fine('会话　', code(j.session_id)),
            j.acceptance &&
              fine(
                '验收　',
                j.acceptance === 'passed' ? '通过' : j.acceptance === 'failed' ? '未通过' : '待复核',
              ),
          ),
        ),
      ),
    )
  }
  function diagnostics(snap: Snapshot) {
    const events = snap.connections.flatMap((c) =>
      c.recent.flatMap((j) => (j.notifications?.deliveries ?? []).map((d) => ({ c, j, d }))),
    )
    const actions = snap.connections.flatMap((c) => (c.activity ?? []).map((a) => ({ c, a })))
    function time(v: any) {
      return typeof v === 'number' ? v : Date.parse(v)
    }
    actions.sort((a, b) => time(b.a.at) - time(a.a.at))
    return section(
      group(
        title('运行环境'),
        fine(
          '插件 ',
          text(snap.version),
          ' · tunnel-client ',
          text(snap.clientVersion) || '自动安装',
          ' · ',
          text(snap.platform),
        ),
        fine('DSH 密钥　', snap.key.configured ? '已检测 · ' + sourceName(snap.key.source) : '未检测到'),
      ),
      group(
        title('近期调用'),
        actions.length
          ? box(
              'list',
              ...actions.map(({ a, c }, i) =>
                h(
                  'div',
                  { className: 'dw-row', key: i },
                  box('fill', code(a.tool), fine(text(c.name), ' · ', date(a.at))),
                  pill(String(a.status)),
                ),
              ),
            )
          : empty('暂无调用记录。'),
      ),
      group(
        title('通知投递'),
        events.length
          ? box(
              'list',
              ...events.map(({ c, j, d }, i) =>
                h(
                  'div',
                  { className: 'dw-row', key: i },
                  box('fill', code(d.event), fine(text(c.name), ' · ', text(j.title, 62))),
                  pill(d.status),
                ),
              ),
            )
          : empty('暂无通知投递记录。'),
        fine('通知已接收只说明回调成功，是否触发处理请在 Dot 中核对。'),
      ),
    )
  }
  function guide() {
    const step = (heading: string, tip: string, label: string, path: string) =>
      box('step', group(h('h4', null, heading), fine(tip), link(label, path)))
    return section(
      spread(title('让 Dot 访问你的工作区'), link('完整使用指南', 'getting-started.md')),
      box(
        'column dw-steps',
        step(
          '创建私有隧道',
          '在 OpenAI 平台创建隧道，关联 Dot 所在的工作区并复制 Tunnel ID。',
          '创建隧道',
          'openai/create-tunnel.md',
        ),
        step(
          '配置受限密钥',
          '为隧道单独创建具备 Tunnels Read 和 Use 权限的密钥。也可以使用已具备权限的 DSH 密钥。',
          '创建运行密钥',
          'openai/create-runtime-key.md',
        ),
        step(
          '添加连接并选择范围',
          '先开放一个工作区的查阅权限。选择保存并连接，等待隧道就绪，再完成 ChatGPT 侧配置。',
          '在 ChatGPT 中配置',
          'openai/configure-chatgpt.md',
        ),
      ),
      box(
        'card dw-column',
        h('h4', null, '在 Dot 中验证连接'),
        h('p', null, '“请列出 DSH 中我可以使用的工作区，不修改任何文件。”'),
        fine('在「诊断」核对新调用，再按需要开启分析或开发权限。'),
      ),
    )
  }
  const list = tab === 'connections'
  const page =
    tab === 'guide'
      ? guide()
      : data
        ? draft
          ? form(draft, data)
          : list
            ? connections(data)
            : tab === 'work'
              ? work(data)
              : diagnostics(data)
        : refreshError
          ? null
          : fine('正在读取连接…')
  return h(
    'section',
    { 'data-dot-panel': '', 'aria-label': 'Dot 连接管理' },
    h('style', null, panelStyle),
    box(
      'panel',
      !draft
        ? spread(
            box('flow', title('Dot 连接'), data && fine('v' + text(data.version))),
            button(
              'refresh',
              '刷新',
              () => {
                clearMessages()
                void refresh()
              },
              'flat',
              'reload',
            ),
          )
        : null,
      !draft
        ? h(
            'nav',
            { className: 'dw-tabs', 'aria-label': '连接管理' },
            ...Object.entries(tabs).map(([id, label]) =>
              h(
                'button',
                {
                  key: id,
                  'data-action': 'tab-' + id,
                  type: 'button',
                  'aria-pressed': tab === id,
                  disabled: !!busy.action,
                  onClick: () => {
                    clearMessages()
                    setConfirm('')
                    setTab(id as Tab)
                  },
                },
                label,
              ),
            ),
          )
        : null,
      message(refreshError, true),
      !draft && message(error, true),
      !draft && message(notice),
      page,
    ),
  )
}
