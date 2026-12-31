import { t } from './locale.ts'
import type { SummaryList } from '../src/admin/panel-types.ts'
import { icon } from './icon.ts'
import { panelStyle } from './style.ts'

export function renderShortcut(React: any, call: (action: string) => Promise<SummaryList>, open: () => void) {
  const h = React.createElement
  const [stats, setStats] = React.useState(undefined)
  const summary =
    stats === undefined
      ? t('panel.summary')
      : stats === null
        ? t('panel.error')
        : stats.total
          ? t('panel.ready', stats)
          : t('panel.empty')
  React.useEffect(() => {
    let active = true
    void call('connections.summary').then(
      ({ connections }) => {
        if (!active) return
        const ready = connections.filter((c) => c.status.state === 'ready').length
        setStats({ count: ready, total: connections.length })
      },
      () => {
        if (active) setStats(null)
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
        icon(React, 'logo', 24),
        h('strong', null, t('panel')),
        h('span', { className: 'dw-fine' }, summary),
      ),
      h(
        'button',
        { type: 'button', className: 'dw-button', onClick: open },
        t('panel.open'),
        icon(React, 'outside', 15),
      ),
    ),
  )
}
