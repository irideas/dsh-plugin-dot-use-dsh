import { t, isKey } from './locale.ts'
import type { Event, Page } from '../src/admin/panel-types.ts'
import { text } from './model.ts'
import { pages, report, request, type Nav } from './navigation.ts'
import { deliveryIssue, deliveryLabel } from './records.ts'
import {
  h,
  box,
  button,
  copy,
  fields,
  fine,
  group,
  pending,
  search,
  section,
  spread,
  title,
  useLoad,
  badge,
  timestamp,
  icon,
} from './ui.ts'
function eventLabel(event: string) {
  const key = 'event.' + event
  return isKey(key) ? t(key) : text(event)
}
function Timeline({ n, e }: { n: Nav; e: Event }) {
  const facts: { title: string; at?: string; warn?: boolean; explanation?: string }[] = [
    { title: eventLabel(e.event), at: e.occurred },
  ]
  e.deliveries.forEach((d, i) => {
    const prefix = e.deliveries.length > 1 ? t('delivery.target', { number: i + 1 }) + ' · ' : ''
    const label = { ...d, event: e.event }
    const delay = d.received
      ? Math.max(0, Math.round((Date.parse(d.received) - Date.parse(e.occurred)) / 1000))
      : undefined
    facts.push({
      title: prefix + deliveryLabel(label),
      at: d.received,
      explanation: d.received
        ? t('delivery.delay', { seconds: delay }) + (d.catchUp ? t('delivery.catchUp') : '')
        : d.error === 'timeout'
          ? t('delivery.timeout')
          : d.error || (deliveryIssue(label) ? t('delivery.inspect') : undefined),
      warn: deliveryIssue(label),
    })
  })
  if (!e.deliveries.length)
    facts.push({ title: t('delivery.none'), explanation: t('delivery.needSubscription') })
  if (e.receipt)
    facts.push({
      title:
        e.receipt.outcome === 'merged'
          ? t('delivery.merged')
          : e.receipt.outcome === 'skipped_stale'
            ? t('delivery.skipped')
            : t('delivery.processed'),
      at: e.receipt.at,
      explanation: t('delivery.receipt'),
    })
  return section(
    box(
      'timeline',
      ...facts.map((f, i) =>
        h(
          'div',
          { key: i, className: 'dw-fact' },
          h(
            'span',
            { className: 'dw-bullet ' + (f.warn ? 'bad' : f.at ? 'good' : '') },
            f.warn ? '!' : f.at ? '✓' : '·',
          ),
          group(h('strong', null, f.title), f.explanation && fine(f.explanation)),
          f.at && h('time', null, timestamp(f.at)),
        ),
      ),
    ),
    e.truncated ? fine(t('delivery.truncated')) : null,
    box(
      'flow',
      button('result', t('delivery.original'), () => n.go('artifacts', e.jobId), 'primary'),
      copy(t('delivery.copy'), t('delivery.prompt', { task: e.jobId, event: e.eventId })),
    ),
    h(
      'details',
      null,
      h('summary', null, t('delivery.details')),
      ...e.deliveries.map((d, i) =>
        h(
          'div',
          { key: i },
          e.deliveries.length > 1 ? fine(t('delivery.target', { number: i + 1 })) : null,
          fields(
            [t('delivery.activated'), d.activated && timestamp(d.activated)],
            [t('delivery.verified'), d.verified && timestamp(d.verified)],
            [t('delivery.queued'), d.queued && timestamp(d.queued)],
            [t('delivery.sent'), d.sent && timestamp(d.sent)],
            [t('delivery.attempts'), d.attempts],
            [t('delivery.error'), d.error],
          ),
        ),
      ),
      fields(
        [t('delivery.type'), e.event],
        [t('delivery.revision'), e.revision],
        [t('delivery.id'), e.eventId],
        [t('workId'), e.workId],
        [t('taskId'), e.jobId],
        [t('delivery.policy'), report(e.reportPolicy)],
      ),
    ),
  )
}
export function Events(n: Nav) {
  const result = useLoad<Page<Event>>(n.call, 'events.page', request(n), n.refresh)
  const data = result.value
  const selected = n.page.selected ?? data?.items[0]?.eventId
  return section(
    spread(
      title(t('tab.events')),
      search(
        n.page.query,
        t('delivery.search'),
        (query) => n.change({ query, cursors: [], selected: undefined }, true),
        t('delivery.query'),
      ),
    ),
    data
      ? group(
          ...data.items.map((e) =>
            h(
              'div',
              { key: e.eventId, className: 'dw-bundle' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dw-record-head',
                  'aria-expanded': selected === e.eventId,
                  onClick: () => n.change({ selected: selected === e.eventId ? '' : e.eventId }),
                },
                group(
                  h('strong', null, text(e.title)),
                  fine(eventLabel(e.event), ' · ', timestamp(e.occurred)),
                ),
                e.deliveries.length === 1
                  ? badge(e.deliveries[0].status, deliveryLabel({ ...e.deliveries[0], event: e.event }))
                  : fine(t('delivery.count', { count: e.deliveries.length })),
                icon('chevron', 15),
              ),
              selected === e.eventId ? h(Timeline, { n, e }) : null,
            ),
          ),
          !data.items.length ? fine(t('delivery.empty')) : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
