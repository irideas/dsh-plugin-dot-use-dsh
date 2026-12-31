import { t, isKey } from './locale.ts'
import type { Event, Page } from '../src/admin/panel-types.ts'
import { stateName, text } from './model.ts'
import { filter, pages, report, request, type Nav } from './navigation.ts'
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

function summary(e: Event) {
  if (e.internal) return null
  if (!e.deliveries.length) return badge('none', t('evt8.noMatch'))
  if (e.deliveries.length > 1)
    return fine(
      t('evt8.targets', { count: e.moreDeliveries ? e.deliveries.length + '+' : e.deliveries.length }),
    )
  const delivery = e.deliveries[0]
  return badge(delivery.status, deliveryLabel({ ...delivery, event: e.event }))
}

function Timeline({ n, e }: { n: Nav; e: Event }) {
  const references = fields(
    [t('delivery.type'), e.event],
    [t('delivery.revision'), e.revision],
    [t('delivery.id'), e.eventId],
    [t('workId'), e.workId],
    [t('taskId'), e.jobId],
    [t('delivery.policy'), report(e.reportPolicy)],
  )
  const work = button('view-work', t('evt8.jobLink'), () => n.go('work', e.jobId))
  if (e.internal) return group(references, box('flow', work))
  const facts: { title: string; at?: string; warn?: boolean; explanation?: string }[] = [
    { title: eventLabel(e.event), at: e.occurred },
  ]
  e.deliveries.forEach((d, i) => {
    const prefix = e.deliveries.length > 1 ? t('delivery.target', { number: i + 1 }) + ' · ' : ''
    const label = { ...d, event: e.event }
    const delay = d.received ? Math.round((Date.parse(d.received) - Date.parse(e.occurred)) / 1000) : -1
    const uncertain = d.status === 'unknown' || (d.status === 'not_queued' && d.subscription === 'unknown')
    facts.push({
      title: prefix + deliveryLabel(label),
      at: d.received,
      explanation: uncertain
        ? t('evt8.unknownHint')
        : delay >= 0
          ? t('delivery.delay', { seconds: delay })
          : d.error === 'timeout'
            ? t('delivery.timeout')
            : d.error || (deliveryIssue(label) ? t('delivery.inspect') : undefined),
      warn: deliveryIssue(label),
    })
  })
  if (!e.deliveries.length) facts.push({ title: t('evt8.noMatch'), explanation: t('evt8.noMatchHint') })
  for (const receipt of e.receipts.slice().reverse()) {
    facts.push({
      title:
        receipt.outcome === 'merged'
          ? t('delivery.merged')
          : receipt.outcome === 'skipped_stale'
            ? t('delivery.skipped')
            : receipt.outcome === 'processed'
              ? t('delivery.processed')
              : t('evt8.unknown'),
      at: receipt.at,
      warn: receipt.outcome === 'unknown',
    })
  }
  return section(
    e.receipts.length
      ? fine(t('delivery.receipt'))
      : e.deliveries.some((d) => d.received)
        ? fine(t('evt8.check'))
        : null,
    e.truncated ? fine(t('evt8.limited')) : null,
    box(
      'flow',
      e.event === 'work.completed' || e.event === 'artifact.ready'
        ? button('result', t('delivery.original'), () => n.go('artifacts', e.jobId), 'primary')
        : null,
      work,
      copy(t('delivery.copy'), t('delivery.prompt', { task: e.jobId, event: e.eventId })),
    ),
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
            [t('evt8.scope'), t(d.scope === 'job' ? 'evt8.job' : 'evt8.work')],
            [t('evt8.atMatch'), d.subscription === 'unknown' ? t('unknown') : stateName(d.subscription)],
            [t('evt8.requested'), d.requested && timestamp(d.requested)],
            [t('delivery.verified'), timestamp(d.verified)],
            [t('delivery.activated'), timestamp(d.activated)],
            [t('evt8.renewed'), d.renewed && timestamp(d.renewed)],
            [t('evt8.expires'), d.expires && timestamp(d.expires)],
            [t('evt8.queued'), d.queued && timestamp(d.queued)],
            [t('evt8.attempt'), d.sent && timestamp(d.sent)],
            [t('delivery.attempts'), d.attempts],
            [t('evt8.retry'), d.nextAttempt && timestamp(d.nextAttempt)],
            ['HTTP', d.httpStatus],
            [t('evt8.received'), d.received && timestamp(d.received)],
            [t('delivery.error'), d.error],
            [
              t('evt8.current'),
              d.currentSubscription === 'unknown' ? t('unknown') : stateName(d.currentSubscription),
            ],
          ),
        ),
      ),
      references,
    ),
  )
}

export function Events(n: Nav) {
  const result = useLoad<Page<Event>>(n.call, 'events.page', request(n), n.refresh)
  const data = result.value
  const selected = n.page.selected
  const execution = n.page.filter === 'history'
  return section(
    spread(
      title(t('tab.events')),
      box(
        'flow',
        filter(n, { all: t('evt8.events'), history: t('evt8.execution') }),
        search(
          n.page.query,
          t('delivery.search'),
          (query) => n.change({ query, cursors: [], selected: undefined }, true),
          t('delivery.query'),
        ),
      ),
    ),
    execution ? fine(t('evt8.history')) : null,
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
                  onClick: () => n.change({ selected: selected === e.eventId ? undefined : e.eventId }),
                },
                group(
                  h('strong', null, text(e.title)),
                  fine(
                    eventLabel(e.event),
                    ' · ',
                    timestamp(e.occurred),
                    e.receipts.length
                      ? ' · ' +
                          t('evt8.receiptCount', {
                            count: e.moreReceipts ? e.receipts.length + '+' : e.receipts.length,
                          })
                      : '',
                  ),
                ),
                summary(e),
                icon('chevron', 15),
              ),
              selected === e.eventId ? h(Timeline, { n, e }) : null,
            ),
          ),
          !data.items.length ? fine(t(execution ? 'evt8.empty' : 'delivery.empty')) : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
