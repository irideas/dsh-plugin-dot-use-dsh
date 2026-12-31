import { t } from './locale.ts'
import type { Audit, ConnectionDetail, Page } from '../src/admin/panel-types.ts'
import {
  callOutcome,
  connectionLabel,
  diagnosticSummary,
  errorMessage,
  recoveryHint,
  retryDownload,
  scopeWarning,
  text,
  toolTitle,
} from './model.ts'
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
function toolName(tool: string) {
  const label = toolTitle(tool)
  return label ? label + ' · ' + tool : text(tool)
}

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
            const reference = a.workId ?? a.jobId ?? a.sessionId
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
                  h('strong', null, toolName(a.tool), a.event ? ' · ' + text(a.event) : ''),
                  fine(
                    timestamp(a.at),
                    ' · HTTP ',
                    a.status,
                    ' · ',
                    a.duration,
                    ' ms',
                    a.failed && issue ? ' · ' + issue[0] : '',
                  ),
                ),
                badge(a.failed ? 'failed' : 'success', callOutcome(a)),
                icon('chevron', 15),
              ),
              open
                ? section(
                    fields(
                      [t('calls.id'), id],
                      ['HTTP', a.status],
                      [
                        t('diag8.channel'),
                        a.channel === 'internal'
                          ? 'X-Internal-Auth'
                          : a.channel === 'bearer'
                            ? 'Bearer'
                            : t('unknown'),
                      ],
                      [t('diag8.code'), a.failed ? text(a.code) || t('calls.noCode') : undefined],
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
                    a.failed ? message(issue?.[1] ?? recoveryHint(a), true) : null,
                    reference
                      ? box(
                          'flow',
                          button('audit-work', t('diag8.related'), () => n.go('work', reference), 'link'),
                        )
                      : null,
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
  const status = n.current.status
  const last = d?.lastSuccess
  const failure = d?.lastFailure
  const summary = diagnosticSummary(snap, c)
  const manualError = check?.code && check.code !== status.code ? errorMessage(check.code) : ''
  const retry = retryDownload(c)
  return section(
    spread(
      title(t('diagnostics.heading')),
      box(
        'flow',
        retry && c.enabled
          ? button(
              'retry-download',
              t('diag8.downloadConnect'),
              () => n.run('connection.connect', scope(c)),
              '',
              'reload',
              !!n.busy,
            )
          : null,
        button(
          retry && !c.enabled ? 'retry-download' : 'check',
          n.busy === 'connection.check'
            ? t('diagnostics.checking')
            : retry && !c.enabled
              ? t('diag8.downloadCheck')
              : t('diagnostics.check'),
          () => n.run('connection.check', scope(n.current)),
          'primary',
          undefined,
          !!n.busy,
        ),
      ),
    ),
    spread(
      group(h('strong', null, connectionLabel(n.current)), fine(t('diagnostics.notice'))),
      badge(status.state),
    ),
    group(
      status.code ? message(errorMessage(status.code), true) : null,
      message(scopeWarning(n.current), true),
      !c.hasKey
        ? message(c.keyUnavailable ? t('error.CREDENTIAL_UNAVAILABLE') : t('diagnostics.key'), true)
        : null,
      fine(
        t('diag8.manual'),
        ' · ',
        check
          ? [timestamp(check.at), check.ok ? t('diagnostics.ok') : t('diagnostics.failure'), manualError]
              .filter(Boolean)
              .join(' · ')
          : t('noRecord'),
      ),
      last ? fine(t('diagnostics.last'), ' · ', toolName(last.tool), ' · ', timestamp(last.at)) : null,
      failure
        ? fine(
            t('diag8.lastFailure'),
            ' · ',
            toolName(failure.tool),
            ' · HTTP ',
            failure.status,
            ' · ',
            callOutcome(failure),
            ' · ',
            timestamp(failure.at),
            ' · ',
            toolIssue(failure.code)?.[1] ?? recoveryHint(failure),
          )
        : null,
      fine(t('diag8.evidence')),
      !last && !snap.auditDisabled && d && !d.auditUnavailable
        ? fine(t(status.state === 'ready' ? 'diagnostics.test' : 'diag8.connectFirst'))
        : null,
    ),
    h(
      'details',
      { className: 'dw-rule', 'data-diagnostics': '' },
      h('summary', null, t('diag8.technical')),
      section(
        spread(fine(t('diag8.safe')), copy(t('diagnostics.copy'), summary)),
        h('pre', { 'data-diagnostic-summary': '' }, summary),
        c.capabilities?.length
          ? h(
              'details',
              { 'data-capabilities': '' },
              h('summary', null, t('diag8.capabilities', { count: c.capabilities.length })),
              group(
                fine(t('diag8.catalog')),
                ...c.capabilities.map(({ name, readOnly }) =>
                  h(
                    'div',
                    { key: name, className: 'dw-row' },
                    box('fill', toolName(name)),
                    fine(t(readOnly ? 'diag8.readOnly' : 'diag8.write')),
                  ),
                ),
              ),
            )
          : null,
      ),
    ),
    box(
      'flow',
      button('events', t('diagnostics.events'), () => n.go('events'), 'link'),
      button('settings', t('diagnostics.settings'), () => n.go('settings'), 'link'),
    ),
    snap.auditDisabled
      ? fine(t('error.AUDIT_DISABLED'))
      : !d || d.auditUnavailable
        ? message(t('diagnostics.audit'), true)
        : h(Calls, { n }),
  )
}
