import type { ConnectionDetail } from '../src/admin/panel-types.ts'
import { chosen, engineeringAvailable, sourceName, text, type Draft } from './model.ts'
import { h, group, box, section, spread, fine, message, title, link, button, copy } from './ui.ts'
export function Editor({
  snap,
  d,
  updateDraft,
  close,
  submit,
  busy,
  error,
  secret,
  dirty,
}: {
  snap: ConnectionDetail
  d: Draft
  updateDraft: (value: Draft) => void
  close: () => void
  submit: (connect: boolean) => void
  busy: string
  error: string
  secret: { current: HTMLInputElement | null }
  dirty: () => void
}) {
  const clearSecret = () => {
    if (secret.current) secret.current.value = ''
  }

  const existing = snap.connection
  const previous = !!existing && existing.source === 'dedicated' && existing.hasKey
  function update(next: Partial<Draft>) {
    if (busy) return
    dirty()
    updateDraft({ ...d, ...next })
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
    )
  })
  const supportsShell = engineeringAvailable(snap)
  return h(
    'fieldset',
    { className: 'dw-column', disabled: !!busy },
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
                onInput: dirty,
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
        spread(h('h4', null, '工作区范围'), fine('已选 ', selected.length, ' / ', snap.workspaces.length)),
      ),
      box(
        'choices',
        choice(
          'scope',
          '指定工作区',
          !all,
          () => update({ scope: 'selected', includeFuture: false, workspaceIds: selected.map((w) => w.id) }),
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
      d.includeFuture ? fine('新增工作区也会自动开放给此连接。') : null,
      controls.length ? box('list', ...controls) : fine('请先在 DSH 中创建工作区，再返回这里刷新。'),
      missing.length
        ? spread(
            h('span', { className: 'dw-attention' }, missing.length + ' 个工作区已不可用'),
            button('remove-missing', '移除失效选择', () =>
              update({ workspaceIds: selected.map((w) => w.id) }),
            ),
          )
        : null,
      fine('连接使用者可读取所选工作区的会话和文件，也可委派任务修改文件。内容可能发送至外部服务。'),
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
              '启用隔离工程命令',
              d.engineering && supportsShell,
              () => update({ engineering: !d.engineering }),
              undefined,
              !supportsShell,
            ),
            fine(
              supportsShell
                ? '在不联网的临时源码副本里运行 Shell。命令结束后丢弃副本。关闭此项仍可用文件工具修改工作区。'
                : '仅 Linux x64 主机支持此选项。',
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
    box(
      'impact',
      h('strong', null, '保存后将开放 ' + selected.length + ' 个工作区'),
      fine(
        d.includeFuture ? '未来新增工作区也会自动开放。' : '未来新增工作区不会自动开放。',
        d.engineering ? '允许隔离工程命令。' : '隔离工程命令已关闭。',
      ),
      existing &&
        fine(
          '当前有 ',
          existing.active,
          ' 项未结束委派，',
          existing.subscriptions,
          ' 项有效订阅。保存前请核对范围。',
        ),
    ),
    message(error, true),
    box(
      'flow dw-tail dw-rule',
      button('discard', '取消', close, 'flat'),
      button('save', busy === 'save' ? '保存中…' : '保存连接', () => submit(false)),
      button('save-connect', '保存并连接', () => submit(true), 'primary'),
    ),
  )
}
export function Guide() {
  const step = (heading: string, tip: string, label: string, path: string) =>
    box('step', group(h('h4', null, heading), fine(tip), link(label, path)))
  return section(
    spread(title('让 ChatGPT Dots 访问你的工作区'), link('完整使用指南', 'getting-started.md')),
    box(
      'column dw-steps',
      step(
        '创建私有隧道',
        '在 OpenAI 平台创建隧道，关联你的 Dot 所在的 ChatGPT 工作区并复制 Tunnel ID。',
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
        '选择一个测试工作区。选择保存并连接，等待隧道就绪，再完成 ChatGPT 侧配置。',
        '在 ChatGPT 中配置',
        'openai/configure-chatgpt.md',
      ),
    ),
    box(
      'card dw-column',
      h('h4', null, '在 ChatGPT Dots 中验证连接'),
      ...[
        '请列出这条连接能访问的工作区，先别派任务。',
        '请在测试工作区出一道虚构的计算题，先告诉我委派号。',
        '请另出一道题，完成后主动把题目和答案发给我。',
      ].map((prompt, i) =>
        h(
          'div',
          { className: 'dw-row', key: prompt },
          h('span', { className: 'dw-fill' }, i + 1 + ' · ' + prompt),
          copy('复制指令', prompt),
        ),
      ),
      fine('在「诊断」核对新调用，在「工作」核实委派。平台收到回调后，仍需在原 Dot 对话核对主动汇报。'),
    ),
  )
}

import { scope, type Nav } from './navigation.ts'
import { Dialog, fields, pending, useLoad, useState, badge } from './ui.ts'
import { errorMessage } from './model.ts'
export function Settings(n: Nav & { edit: (snap: ConnectionDetail) => void }) {
  const [confirm, ask] = useState<'delete' | 'disconnect' | undefined>(undefined)
  const result = useLoad<ConnectionDetail>(n.call, 'connection.detail', scope(n.current), n.refresh)
  const snap = result.value
  if (!snap?.connection) return pending(result)
  const c = snap.connection
  const status = n.current.status
  const spaces = snap.workspaces.filter((w) => c.workspaceIds.includes(w.id))
  const removing = confirm === 'delete'
  const connected = c.attached || c.enabled
  const effect =
    '当前有 ' +
    c.active +
    ' 项未结束委派，' +
    (snap.diagnostics ? c.subscriptions + ' 项有效订阅' : '有效订阅数未知') +
    '。'
  const impact = removing
    ? '移除本连接、专用凭据和订阅。原生会话和文件仍保留。删除后不能再通过此入口查阅记录。'
    : '停止通道并关闭自动重连。已受理的委派继续执行，既有订阅仍可能投递。'
  return section(
    spread(
      group(
        title(text(c.name)),
        fine('仅修改这条连接 · 插件 ', snap.version, ' · ', c.tools, ' 个 MCP 工具'),
      ),
      box(
        'flow',
        badge(status.state),
        button('edit', '编辑连接', () => n.edit(snap), '', undefined, !!n.busy),
      ),
    ),
    status.code ? message(errorMessage(status.code), true) : null,
    fields(
      ['Tunnel ID', c.tunnelId],
      [
        '通道凭据',
        (c.source === 'dedicated' ? '独立运行 Key' : '引用 DSH 的 OPENAI_API_KEY') +
          ' · ' +
          (c.hasKey ? '已配置' : c.keyUnavailable ? '状态未知' : '未配置'),
      ],
      [
        '工作区范围',
        group(
          c.scopeLabel,
          ...spaces.map((s) => h('span', { key: s.id }, text(s.name))),
          spaces.length !== c.workspaceIds.length ? fine('有工作区不可用，请重新核对范围。') : null,
        ),
      ],
      ['自动连接', c.autoStart ? (c.enabled ? '已开启' : '已设置，连接一次后生效') : '关闭'],
      ['隔离工程命令', c.engineering ? '开启 · 仅在临时副本执行' : '关闭'],
      ['客户端版本', snap.clientVersion],
    ),
    fine('共享工作区中的文件和原生会话可能被其他获准入口读取。工作、通知与调用历史按连接隔离。'),
    box(
      'flow',
      !c.attached
        ? button(
            'connect',
            '连接',
            () => n.run('connection.connect', scope(c)),
            'primary',
            undefined,
            !!n.busy,
          )
        : null,
      button('diagnose', '检查与诊断', () => n.go('diagnostics')),
    ),
    box(
      'rule dw-column',
      title('断开与删除'),
      fine(effect, '断开不会取消委派。删除不会删除原生会话和文件。'),
      box(
        'flow',
        connected ? button('disconnect', '断开连接', () => ask('disconnect'), '', undefined, !!n.busy) : null,
        button('remove', '删除连接', () => ask('delete'), 'danger', undefined, !!n.busy || c.active > 0),
      ),
    ),
    confirm
      ? h(
          Dialog,
          {
            title: (removing ? '删除' : '断开') + '「' + text(c.name) + '」？',
            locked: !!n.busy,
            onClose: () => ask(undefined),
          },
          fine(effect),
          h('p', null, impact),
          box(
            'flow dw-tail',
            button('cancel-remove', '取消', () => ask(undefined), '', undefined, !!n.busy),
            button(
              'confirm-remove',
              removing ? '确认删除' : '确认断开',
              async () => {
                await n.run('connection.' + confirm, scope(c))
                ask(undefined)
              },
              'danger',
              undefined,
              !!n.busy,
            ),
          ),
        )
      : null,
  )
}
