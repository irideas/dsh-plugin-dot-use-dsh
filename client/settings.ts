import { t } from './locale.ts'
import type { ConnectionDetail } from '../src/admin/panel-types.ts'
import {
  chosen,
  networkText,
  connectionLabel,
  credentialLabel,
  retryDownload,
  scopeLabel,
  scopeWarning,
  engineeringAvailable,
  sourceName,
  text,
  type Draft,
} from './model.ts'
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
  refreshSpaces,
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
  refreshSpaces: () => void
}) {
  const [immediate, setImmediate] = useState(true)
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
  const overLimit = selected.length > 32
  const missing = d.workspaceIds.filter((id) => !snap.workspaces.some((w) => w.id === id))
  const allIds = snap.workspaces.map((w) => w.id)
  function chooseAll() {
    update({ scope: 'all', workspaceIds: allIds, includeFuture: false })
  }
  function toggle(id: string, checked: boolean) {
    const ids = d.workspaceIds.filter((v) => v !== id)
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
          disabled: all || (!checked && selected.length >= 32),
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
    input('name', t('editor.name'), t('editor.example'), 120),
    group(
      input('tunnelId', 'Tunnel ID', 'tunnel_…', 135),
      existing
        ? fine(t('editor.tunnelBound'))
        : fine(t('editor.link'), ' ', link(t('editor.createTunnel'), 'openai/create-tunnel.md')),
    ),
    group(
      h('h4', null, t('editor.credentials')),
      box(
        'choices',
        choice(
          'source',
          t('editor.dedicated'),
          d.source === 'dedicated',
          () => {
            clearSecret()
            update({ source: 'dedicated' })
          },
          'dedicated',
        ),
        choice(
          'source',
          t('editor.reuse'),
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
                t('editor.permissions'),
                ' ',
                link(t('editor.restricted'), 'openai/create-runtime-key.md'),
              ),
              h('input', {
                ref: secret,
                onInput: dirty,
                type: 'password',
                name: 'key',
                autoComplete: 'new-password',
                spellCheck: false,
                autoCapitalize: 'off',
                'aria-label': t('editor.dedicated'),
                'data-lpignore': 'true',
                'data-1p-ignore': 'true',
                placeholder: previous ? t('editor.keepKey') : t('editor.enterKey'),
              }),
            ),
          )
        : fine(t('editor.reference')),
      fine(
        snap.key.unavailable
          ? t('error.CREDENTIAL_UNAVAILABLE')
          : snap.key.configured
            ? t('editor.detected', { source: sourceName(snap.key.source) })
            : t('editor.noKey'),
      ),
    ),
    group(
      h(
        'div',
        { className: 'dw-rule' },
        spread(
          h('h4', null, t('editor.scope')),
          box(
            'flow',
            fine(t('editor.selected', { count: selected.length, total: snap.workspaces.length })),
            button(
              'refresh-workspaces',
              busy === 'workspaces' ? t('loading') : t('diag8.reloadSpaces'),
              refreshSpaces,
              'flat',
              'reload',
              !!busy,
            ),
          ),
        ),
      ),
      box(
        'choices',
        choice(
          'scope',
          t('editor.choose'),
          !all,
          () => update({ scope: 'selected', includeFuture: false, workspaceIds: selected.map((w) => w.id) }),
          'selected',
        ),
        choice('scope', t('editor.all'), all, chooseAll, 'all'),
      ),
      all
        ? choice('includeFuture', t('editor.future'), d.includeFuture, () =>
            update({ includeFuture: !d.includeFuture, workspaceIds: allIds }),
          )
        : null,
      all && !d.includeFuture && selected.length < allIds.length
        ? button('select-current', t('editor.refresh'), chooseAll)
        : null,
      overLimit || (selected.length === 32 && allIds.length > 32)
        ? message(t('diag8.selectionLimit'), overLimit)
        : null,
      d.includeFuture ? fine(t('editor.futureNotice')) : null,
      controls.length ? box('list', ...controls) : fine(t('editor.noWorkspaces')),
      missing.length
        ? spread(
            h('span', { className: 'dw-attention' }, t('editor.missing', { count: missing.length })),
            button('remove-missing', t('editor.remove'), () =>
              update({ workspaceIds: selected.map((w) => w.id) }),
            ),
          )
        : null,
    ),
    group(
      !existing
        ? choice('immediate', t('editor.immediate'), immediate, () => {
            dirty()
            setImmediate(!immediate)
          })
        : null,
      choice('autoStart', t('editor.auto'), d.autoStart, () => update({ autoStart: !d.autoStart })),
      d.autoStart ? fine(t('editor.autoNotice')) : null,
      h(
        'details',
        { className: 'dw-rule' },
        h('summary', null, t('editor.advanced')),
        section(
          group(
            choice(
              'engineering',
              t('editor.engineering'),
              d.engineering && supportsShell,
              () => update({ engineering: !d.engineering }),
              undefined,
              !supportsShell,
            ),
            fine(supportsShell ? t('editor.sandbox') : t('editor.linux')),
          ),
          group(input('existing', t('editor.path'), t('editor.install'), 1024), fine(t('editor.pathHint'))),
          group(
            input('proxy', t('editor.proxy'), 'http://127.0.0.1:8080', 128),
            fine(t('net.blank'), ' ', networkText(snap, 'tunnel', undefined, true)),
            fine(t('editor.proxyHint')),
          ),
        ),
      ),
    ),
    existing ? fine(existing.enabled ? t('editor.reconnect') : t('editor.disconnected')) : null,
    box(
      'impact',
      h('strong', null, t('editor.access', { count: selected.length })),
      existing &&
        fine(
          t('editor.delta', {
            added: selected.filter((w) => !existing.workspaceIds.includes(w.id)).length,
            removed: existing.workspaceIds.filter((id) => !selected.some((w) => w.id === id)).length,
          }),
        ),
      fine(t('editor.warning')),
      fine(
        d.includeFuture ? t('editor.shareFuture') : t('editor.excludeFuture'),
        ' ',
        d.engineering ? t('editor.enabled') : t('editor.disabled'),
      ),
      existing &&
        fine(
          t(snap.diagnostics ? 'settings.active' : 'settings.unknown', {
            active: existing.active,
            subscriptions: existing.subscriptions,
          }),
          ' ',
          t('editor.review'),
        ),
    ),
    message(error, true),
    box(
      'flow dw-tail dw-rule',
      button('discard', t('cancel'), close, 'flat'),
      button(
        'save',
        busy === 'connection.save' ? t('editor.saving') : existing ? t('editor.save') : t('editor.create'),
        () => submit(existing ? existing.enabled : immediate),
        'primary',
        undefined,
        !!busy || overLimit,
      ),
    ),
  )
}
export function Guide() {
  const step = (heading: string, tip: string, label: string, path: string) =>
    box('step', group(h('h4', null, heading), fine(tip), link(label, path)))
  return section(
    spread(title(t('guide.title')), link(t('guide.full'), 'getting-started.md')),
    box(
      'column dw-steps',
      step(t('guide.create'), t('guide.createHint'), t('editor.createTunnel'), 'openai/create-tunnel.md'),
      step(t('guide.key'), t('guide.keyHint'), t('guide.createKey'), 'openai/create-runtime-key.md'),
      step(t('guide.add'), t('guide.addHint'), t('guide.configure'), 'openai/configure-chatgpt.md'),
    ),
    box(
      'card dw-column',
      h('h4', null, t('guide.verify')),
      ...[t('guide.promptWorkspaces'), t('guide.promptTask')].map((prompt, i) =>
        h(
          'div',
          { className: 'dw-row', key: prompt },
          h('span', { className: 'dw-fill' }, i + 1 + ' · ' + prompt),
          copy(t('guide.copy'), prompt),
        ),
      ),
      fine(t('guide.cost')),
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
  const effect = t(snap.diagnostics ? 'settings.active' : 'settings.unknown', {
    active: c.active,
    subscriptions: c.subscriptions,
  })
  const impact = removing
    ? t('settings.removeHint')
    : t('settings.stopHint') + ' ' + (c.autoStart ? t('settings.reopen') : t('settings.manual'))
  return section(
    spread(
      group(
        title(connectionLabel(n.current)),
        fine(t('settings.info', { version: snap.version, count: c.tools })),
      ),
      box(
        'flow',
        badge(status.state),
        button('edit', t('panel.edit'), () => n.edit(snap), '', undefined, !!n.busy),
      ),
    ),
    status.code ? message(errorMessage(status.code), true) : null,
    message(scopeWarning(n.current), true),
    fields(
      ['Tunnel ID', c.tunnelId],
      [t('editor.credentials'), credentialLabel(c, snap)],
      [t('net.tunnel'), networkText(snap, 'tunnel', c.proxy, true)],
      [t('net.events'), networkText(snap, 'callback', undefined, true)],
      [
        t('editor.scope'),
        group(
          scopeLabel(n.current),
          ...spaces.map((s) => h('span', { key: s.id }, text(s.name))),
          spaces.length !== c.workspaceIds.length ? fine(t('settings.scopeHint')) : null,
        ),
      ],
      [t('settings.auto'), c.autoStart ? t('editor.auto') : t('settings.off')],
      [t('settings.shell'), c.engineering ? t('settings.on') : t('settings.off')],
      [t('diag8.target'), snap.clientVersion],
    ),
    fine(t('settings.share')),
    box(
      'flow',
      !c.attached
        ? button(
            retryDownload(c) ? 'retry-download' : 'connect',
            retryDownload(c) ? t('diag8.downloadConnect') : t('settings.connect'),
            () => n.run('connection.connect', scope(c)),
            'primary',
            undefined,
            !!n.busy,
          )
        : null,
      status.state === 'ready' ? copy(t('guide.copy'), t('guide.promptWorkspaces')) : null,
      button('diagnose', t('settings.check'), () => n.go('diagnostics')),
    ),
    box(
      'rule dw-column',
      title(t('settings.danger')),
      fine(effect, ' ', t('settings.impact')),
      box(
        'flow',
        connected
          ? button('disconnect', t('settings.disconnect'), () => ask('disconnect'), '', undefined, !!n.busy)
          : null,
        button(
          'remove',
          t('settings.delete'),
          () => ask('delete'),
          'danger',
          undefined,
          !!n.busy || c.active > 0,
        ),
      ),
    ),
    confirm
      ? h(
          Dialog,
          {
            title: t(removing ? 'settings.deleteTitle' : 'settings.disconnectTitle', {
              name: connectionLabel(n.current),
            }),
            locked: !!n.busy,
            onClose: () => ask(undefined),
          },
          fine(effect),
          h('p', null, impact),
          box(
            'flow dw-tail',
            button('cancel-remove', t('cancel'), () => ask(undefined), '', undefined, !!n.busy),
            button(
              'confirm-remove',
              removing ? t('settings.confirmDelete') : t('settings.confirmDisconnect'),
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
