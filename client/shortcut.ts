import type { SummaryList } from '../src/admin/panel-types.ts'
import { icon } from './icon.ts'
import { panelStyle } from './style.ts'

export function renderShortcut(React: any, call: (action: string) => Promise<SummaryList>, open: () => void) {
  const h = React.createElement
  const [summary, setSummary] = React.useState('管理连接、工作记录与诊断')
  React.useEffect(() => {
    let active = true
    void call('connections.summary').then(
      ({ connections }) => {
        if (!active) return
        const ready = connections.filter((c) => c.status.state === 'ready').length
        setSummary(connections.length ? '已连接 ' + ready + ' / ' + connections.length : '尚未添加连接')
      },
      () => {
        if (active) setSummary('无法读取连接状态，请打开管理页查看。')
      },
    )
    return () => {
      active = false
    }
  }, [])
  return h(
    'section',
    { 'data-dot-panel': '', 'data-dot-shortcut': '' },
    h('style', null, panelStyle),
    h(
      'div',
      { className: 'dw-flow dw-between dw-card' },
      h(
        'div',
        { className: 'dw-flow' },
        icon(React, 'link', 18),
        h('strong', null, 'Dot 连接'),
        h('span', { className: 'dw-fine' }, summary),
      ),
      h(
        'button',
        { type: 'button', className: 'dw-button', onClick: open },
        '打开 Dot 连接管理',
        icon(React, 'outside', 15),
      ),
    ),
  )
}
