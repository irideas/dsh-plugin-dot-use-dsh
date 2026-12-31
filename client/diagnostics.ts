import { t } from './locale.ts'
import type { Audit, ConnectionDetail, Page } from '../src/admin/panel-types.ts'
import { errorMessage, stateName, text } from './model.ts'
import { toolIssue } from './records.ts'
import { filter, pages, request, scope, type Nav } from './navigation.ts'
import {
  h,
  box,
  button,
  copy,
  fields,
  fine,
  group,
  icon,
  message,
  pending,
  search,
  section,
  spread,
  title,
  useLoad,
  badge,
  timestamp,
} from './ui.ts'
function Calls({ n }: { n: Nav }) {
  const result = useLoad<Page<Audit>>(n.call, 'audit.page', request(n), n.refresh)
  const data = result.value
  return section(
    spread(
      title(t('calls.heading')),
      box(
        'flow',
        filter(n, {
          samples: t('calls.recent'),
          failed: t('calls.failed'),
          success: t('calls.success'),
          all: t('calls.all'),
        }),
        search(
          n.page.query,
          t('calls.search'),
          (query) => n.change({ query, filter: 'all', cursors: [], selected: undefined }),
          t('calls.query'),
        ),
      ),
    ),
    data
      ? group(
          ...data.items.map((a) => {
            const id = String(a.id)
            const open = n.page.selected === id
            const issue = toolIssue(a.code)
            return h(
              'div',
              { className: 'dw-bundle', key: id },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dw-record-head',
                  'aria-expanded': open,
                  onClick: () => n.change({ selected: open ? undefined : id }),
                },
                group(
                  h('strong', null, text(a.tool), a.event ? ' · ' + text(a.event) : ''),
                  fine(timestamp(a.at), ' · HTTP ', a.status, ' · ', a.duration, ' ms'),
                ),
                badge(
                  a.failed ? 'failed' : 'success',
                  a.failed ? (issue?.[0] ?? t('calls.error')) : t('state.success'),
                ),
                icon('chevron', 15),
              ),
              open
                ? section(
                    fields(
                      [t('calls.id'), id],
                      ['HTTP', a.status],
                      [t('calls.toolError'), a.failed ? (a.code ?? t('calls.noCode')) : undefined],
                      [t('calls.rpcError'), a.rpcCode],
                      [t('taskId'), a.jobId],
                      [t('workId'), a.workId],
                      [t('sessionId'), a.sessionId],
                      [t('calls.sequence'), a.seq],
                      [
                        t('calls.bytes'),
                        a.start != null ? '[' + a.start + ', ' + a.end + ') / ' + a.total : undefined,
                      ],
                      [t('calls.more'), a.more || a.truncated ? t('calls.unread') : undefined],
                      [t('calls.prior'), a.priorWriteErrors],
                    ),
                    a.failed ? message(issue?.[1] ?? t('calls.check'), true) : null,
                  )
                : null,
            )
          }),
          !data.items.length ? fine(t('calls.empty')) : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
export function Diagnostics(n: Nav) {
  const result = useLoad<ConnectionDetail>(n.call, 'connection.detail', scope(n.current), n.refresh)
  const snap = result.value
  if (!snap?.connection) return pending(result)
  const c = snap.connection
  const d = snap.diagnostics
  const check = c.check
  const problem = n.current.status.code ?? check?.code
  const last = d?.lastSuccess
  const summary = [
    t('panel') + ' · ' + text(c.name),
    t('diagnostics.plugin', { version: snap.version }) +
      ' · ' +
      snap.platform +
      ' · tunnel-client ' +
      snap.clientVersion,
    stateName(n.current.status.state),
    check ? (check.ok ? t('diagnostics.passed') : t('diagnostics.failed')) + ' · ' + timestamp(check.at) : '',
    last ? text(last.tool) + ' · ' + timestamp(last.at) : '',
    problem ? errorMessage(problem) : '',
    d?.lastFailure?.code ?? '',
  ]
    .filter(Boolean)
    .join('\n')
  return section(
    spread(
      title(t('diagnostics.heading')),
      box(
        'flow',
        copy(t('diagnostics.copy'), summary),
        button(
          'check',
          n.busy === 'connection.check' ? t('diagnostics.checking') : t('diagnostics.check'),
          () => n.run('connection.check', scope(n.current)),
          'primary',
          undefined,
          !!n.busy,
        ),
      ),
    ),
    spread(
      group(h('strong', null, text(c.name)), fine(t('diagnostics.notice'))),
      badge(n.current.status.state),
    ),
    problem ? message(errorMessage(problem), true) : null,
    check
      ? fine(timestamp(check.at), ' · ', check.ok ? t('diagnostics.ok') : t('diagnostics.failure'))
      : null,
    !c.hasKey ? message(t('diagnostics.key'), true) : null,
    last
      ? fine(t('diagnostics.last'), ' · ', text(last.tool), ' · ', timestamp(last.at))
      : !snap.auditDisabled && !d?.auditUnavailable
        ? fine(t('diagnostics.test'))
        : null,
    box(
      'flow',
      button('events', t('diagnostics.events'), () => n.go('events'), 'link'),
      button('settings', t('diagnostics.settings'), () => n.go('settings'), 'link'),
    ),
    snap.auditDisabled
      ? fine(t('error.AUDIT_DISABLED'))
      : d?.auditUnavailable
        ? message(t('diagnostics.audit'), true)
        : h(Calls, { n }),
  )
}
