import { panelStyle } from './style.ts'
import type { Snapshot } from './model.ts'
import { icon } from './icon.ts'

const tabs = {
  connections: '连接',
  work: '工作记录',
  diagnostics: '诊断',
  guide: '使用指南',
}
export type Tab = keyof typeof tabs

interface Page {
  data: Snapshot | null
  tab: Tab
  busy: boolean
  formTitle?: string
  closeForm: () => void
  select: (tab: Tab) => void
  refresh: () => void
  add: () => void
}

export function managementPage(React: any, p: Page, ...content: any[]) {
  const h = React.createElement
  const connections = p.data?.connections ?? []
  const ready = connections.filter((c) => c.status.state === 'ready').length
  const list = p.tab === 'connections' && connections.length > 0
  const title = p.formTitle || 'Dot 连接'
  return h(
    'section',
    { 'data-dot-panel': '', 'data-dot-page': '', 'aria-label': 'Dot 连接管理' },
    h('style', null, panelStyle),
    h(
      'header',
      { className: 'dw-head' },
      h(
        'div',
        { className: 'dw-flow dw-between' },
        h(
          'div',
          { className: 'dw-flow dw-heading' },
          p.formTitle
            ? h(
                'button',
                {
                  className: 'dw-button flat',
                  type: 'button',
                  'aria-label': '返回连接列表',
                  'data-action': 'cancel',
                  disabled: p.busy,
                  onClick: p.closeForm,
                },
                icon(React, 'back', 18),
              )
            : h('span', { className: 'dw-feature' }, icon(React, 'link', 21)),
          h('h2', null, title),
          !p.formTitle && connections.length > 0
            ? h('span', { className: 'dw-count' }, '已连接 ' + ready + ' / ' + connections.length)
            : null,
        ),
        p.formTitle
          ? null
          : h(
              'div',
              { className: 'dw-flow' },
              h(
                'button',
                {
                  type: 'button',
                  title: '刷新',
                  'aria-label': '刷新',
                  className: 'dw-button flat',
                  'data-action': 'refresh',
                  disabled: p.busy,
                  onClick: p.refresh,
                },
                icon(React, 'reload', 17),
              ),
              list
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dw-button primary',
                      'data-action': 'add',
                      onClick: p.add,
                      disabled: p.busy,
                    },
                    icon(React, 'plus'),
                    '添加连接',
                  )
                : null,
            ),
      ),
      p.formTitle
        ? h('p', { className: 'dw-fine' }, '离开此页将丢弃未保存的内容。')
        : h(
            'nav',
            { className: 'dw-tabs', 'aria-label': '连接管理' },
            ...Object.entries(tabs).map(([id, label]) =>
              h(
                'button',
                {
                  type: 'button',
                  key: id,
                  'aria-pressed': p.tab === id,
                  'data-action': 'tab-' + id,
                  disabled: p.busy,
                  onClick: () => p.select(id as Tab),
                },
                label,
              ),
            ),
          ),
    ),
    h(
      'div',
      {
        key: p.formTitle || p.tab,
        className: 'dw-scroll',
        tabIndex: 0,
        role: 'region',
        'aria-label': p.formTitle || tabs[p.tab],
      },
      h('div', { className: 'dw-panel' + (p.formTitle ? ' dw-editor' : '') }, ...content),
    ),
  )
}
