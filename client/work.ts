import { t } from './locale.ts'
import type { Page, Work as Row, WorkDetail, Job, Interaction, Answer } from '../src/admin/panel-types.ts'
import { date, errorCode, errorMessage, stateName, text } from './model.ts'
import { workGap, workCounts, workLabel, workEvidence } from './records.ts'
import { filter, pager, pages, report, request, scope, type Nav } from './navigation.ts'
import {
  h,
  box,
  button,
  copy,
  Dialog,
  fields,
  fine,
  group,
  icon,
  message,
  pending,
  search,
  spread,
  title,
  useEffect,
  useLoad,
  useRef,
  useState,
  badge,
} from './ui.ts'

function Session({ n, j, label }: { n: Nav; j: Job; label?: string }) {
  const [error, fail] = useState('')
  const signal = useRef<AbortController | null>(null)
  const [busy, wait] = useState(false)
  useEffect(() => () => signal.current?.abort(), [])
  const session = j.sessionId
  if (!session) return fine(t('session.none'))
  const unavailable = n.sessions.status(session, j.workspaceId)
  async function open() {
    const controller = new AbortController()
    signal.current = controller
    wait(true)
    try {
      const check = await n.call(
        'session.check',
        { ...scope(n.current), jobId: j.jobId, sessionId: session, workspaceId: j.workspaceId },
        controller.signal,
      )
      if (controller.signal.aborted) return
      const status = n.sessions.status(check.sessionId, check.workspaceId)
      if (status) fail('session')
      else n.sessions.open(check.sessionId, check.workspaceId)
    } catch (e) {
      if (!controller.signal.aborted) fail(errorCode(e))
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  return group(
    button('session', unavailable || label || t('session.open'), open, '', 'outside', busy || !!unavailable),
    message(error === 'session' ? unavailable : error ? errorMessage(error) : '', true),
  )
}

function AnswerForm({ n, j, item, close }: { n: Nav; j: Job; item: Interaction; close: () => void }) {
  const [answers, setAnswers] = useState<Answer[]>(() =>
    item.questions!.map((q) => ({ id: q.id, selected: [] })),
  )
  const requestId = useRef(crypto.randomUUID())
  const [uncertain, mark] = useState(false)
  const sending = useRef(false)
  const valid = answers.every((a) => a.selected.length || a.custom?.trim())
  function update(index: number, value: Answer) {
    if (sending.current) return
    requestId.current = crypto.randomUUID()
    mark(false)
    setAnswers(answers.map((a, i) => (i === index ? value : a)))
  }
  return h(
    Dialog,
    { title: t('work.answer'), onClose: close, locked: !!n.busy },
    fine(text(j.title), t('work.onlyTask')),
    ...item.questions!.map((q, i) => {
      const answer = answers[i]
      return h(
        'fieldset',
        { key: q.id, disabled: !!n.busy, className: 'dw-column' },
        h('legend', null, text(q.question, 2000)),
        q.detail && fine(text(q.detail, 2000)),
        ...q.options.map((o) => {
          const checked = answer.selected.includes(o.label)
          return h(
            'label',
            { className: 'dw-check', key: o.label },
            h('input', {
              type: q.multiple ? 'checkbox' : 'radio',
              checked,
              name: q.id,
              onChange: () =>
                update(i, {
                  ...answer,
                  selected: q.multiple
                    ? checked
                      ? answer.selected.filter((v) => v !== o.label)
                      : [...answer.selected, o.label]
                    : [o.label],
                  custom: q.multiple ? answer.custom : undefined,
                }),
            }),
            group(text(o.label), o.description && fine(text(o.description, 500))),
          )
        }),
        q.allowCustom
          ? h(
              'label',
              { className: 'dw-field' },
              t('work.custom'),
              h('input', {
                value: answer.custom ?? '',
                maxLength: 2000,
                onChange: (e: any) =>
                  update(i, {
                    ...answer,
                    custom: e.currentTarget.value || undefined,
                    selected: q.multiple ? answer.selected : [],
                  }),
              }),
            )
          : null,
      )
    }),
    fine(t('work.approval')),
    fields([t('w8.request'), requestId.current]),
    uncertain && message(t('w8.uncertain'), true),
    box(
      'flow dw-tail',
      button('cancel-answer', t('cancel'), close, 'flat', undefined, !!n.busy),
      button(
        uncertain ? 'answer-retry' : 'answer',
        uncertain ? t('w8.retry') : t('work.submit'),
        async () => {
          if (sending.current) return
          sending.current = true
          try {
            const result = await n.run('question.answer', {
              ...scope(n.current),
              jobId: j.jobId,
              interactionId: item.interactionId,
              requestId: requestId.current,
              answers,
            })
            if (result?.accepted === true && result.requestId === requestId.current) close()
            else mark(true)
          } catch {
            mark(true)
          } finally {
            sending.current = false
          }
        },
        'primary',
        undefined,
        !!n.busy || !valid,
      ),
    ),
  )
}

function Attention({ n, j }: { n: Nav; j: Job }) {
  const [answer, set] = useState<Interaction | undefined>(undefined)
  const item =
    j.interactions.find((i) => i.kind === 'question' && i.interactionId && i.questions?.length) ??
    j.interactions[0]
  return box(
    'impact warn',
    icon('info', 18),
    group(
      h('strong', null, text(j.title), ' · ', stateName(j.status)),
      h('span', null, text(item?.questions?.[0]?.question || j.reason, 500) || t('work.checkSession')),
      box(
        'flow',
        item?.kind === 'question' && item.interactionId && item.questions?.length
          ? button('ask', t('work.answer'), () => set(item), 'primary')
          : h(Session, { n, j, label: t('work.handle') }),
      ),
      answer ? h(AnswerForm, { n, j, item: answer, close: () => set(undefined) }) : null,
    ),
  )
}

export function toolRuns(j: Job) {
  if (!j.checks.length) return null
  return group(
    h('strong', null, t('work.tools')),
    fine(t('w8.evidence')),
    j.checksTruncated && fine(t('w8.checksOmitted')),
    ...j.checks.map((c, i) =>
      h(
        'div',
        { className: 'dw-column tight', key: i },
        box(
          'flow',
          text(c.tool),
          c.status === 'passed' && c.exitCode === 0
            ? badge('completed', t(c.isolated ? 'w8.runPassed' : 'w8.passed'))
            : c.status === 'failed'
              ? badge('failed', t(c.isolated ? 'w8.runFailed' : 'w8.failed'))
              : fine(t('w8.unknown')),
          fine(c.isolated ? t('work.isolated') : '', t('work.exit', { code: c.exitCode })),
        ),
        fine(workEvidence(c, j.revision)),
        !c.isolated &&
          fields(
            [
              t('w8.execution'),
              c.sourceRevision ?? (c.matchesDelivery === true ? t('unknown') : (c.revision ?? t('unknown'))),
            ],
            [t('w8.delivery'), j.revision ?? t('unknown')],
          ),
      ),
    ),
  )
}

export function chainLabel(j: Job) {
  if (j.stage === 'withdrawn') return t('w8.withdrawn')
  if (j.stage === 'queued') return t('w8.queue')
  if (j.currentJobId !== j.jobId) return t('w8.previous')
  return j.parentJobId ? t('w8.followup') : ''
}

export function chainDetails(n: Nav, j: Job) {
  if (!j.parentJobId && j.currentJobId === j.jobId) return null
  return group(
    fields(
      [t('w8.root'), j.rootJobId],
      [t('w8.parent'), j.parentJobId],
      [t('w8.after'), j.queuedAfter],
      [j.currentArchived ? t('w8.currentArchived') : t('w8.current'), j.currentJobId],
    ),
    j.currentJobId !== j.jobId &&
      box(
        'flow',
        button(
          'locate-current',
          t('w8.locate'),
          () =>
            n.change(
              {
                query: j.currentJobId,
                selected: j.workId,
                expanded: j.currentJobId,
                filter: 'all',
                cursors: [],
                jobPages: [],
              },
              true,
            ),
          'link',
        ),
        copy(t('w8.copyCurrent'), j.currentJobId),
      ),
  )
}

function JobRow({ n, j }: { n: Nav; j: Job }) {
  const open = n.page.expanded === j.jobId
  return box(
    'line',
    spread(
      group(
        h('strong', null, text(j.title)),
        chainLabel(j) && fine(chainLabel(j)),
        fine(text(j.reason || j.preview, 78) || date(j.updatedAt), j.archived ? t('archivedSuffix') : ''),
      ),
      box(
        'flow',
        badge(j.status),
        h(
          'button',
          {
            type: 'button',
            className: 'dw-button link',
            'data-action': 'job',
            'aria-expanded': open,
            onClick: () => n.change({ expanded: open ? undefined : j.jobId }),
          },
          open ? t('collapse') : t('details'),
          icon(open ? 'down' : 'chevron', 14),
        ),
      ),
    ),
    open
      ? box(
          'inset dw-column',
          fields(
            [t('taskId'), j.jobId],
            [t('sessionId'), j.sessionId],
            [t('created'), date(j.createdAt)],
            [t('updated'), date(j.updatedAt)],
            [t('work.resultRevision'), j.contentRevision],
          ),
          chainDetails(n, j),
          toolRuns(j),
          j.preview &&
            group(fine(j.truncated ? t('work.excerpt') : t('work.preview')), box('preview', j.preview)),
          box(
            'flow',
            h(Session, { n, j }),
            button('job-artifacts', t('work.review'), () => n.go('artifacts', j.jobId)),
            button('job-events', t('work.events'), () => n.go('events', j.jobId)),
            copy(t('work.copyTask'), j.jobId),
            ['completed', 'failed', 'cancelled'].includes(j.status)
              ? button(
                  'archive',
                  j.archived ? t('work.restore') : t('work.archive'),
                  () =>
                    n.run('task.archive', {
                      ...scope(n.current),
                      jobId: j.jobId,
                      archived: !j.archived,
                      requestId: crypto.randomUUID(),
                    }),
                  'flat',
                  undefined,
                  !!n.busy,
                )
              : null,
          ),
        )
      : null,
  )
}
function Detail({ n, row }: { n: Nav; row: Row }) {
  const history = n.page.jobPages ?? []
  const result = useLoad<WorkDetail>(
    n.call,
    'work.detail',
    { ...scope(n.current), workId: row.workId, query: n.page.query, cursor: history.at(-1) },
    n.refresh,
  )
  if (!result.value) return pending(result)
  const {
    work: w,
    items,
    decisions,
    decisionsTruncated,
    originalObjective,
    originalSource,
    nextCursor,
  } = result.value
  const total = Math.max(w.expected ?? 0, w.rootCount)
  const progress = {
    done: w.completed,
    failed: w.failed,
    cancelled: w.cancelled,
    hold: w.blocked,
    busy: w.running,
    pending: total - w.finished - w.blocked - w.running,
  }
  const waiting = items.filter((j) => !j.archived && j.status === 'waiting_input')
  return box(
    'work-detail dw-column',
    spread(
      group(
        box(
          'flow',
          h('h3', null, text(w.title)),
          badge(w.phase, workLabel(w)),
          w.archived && badge('archived'),
        ),
        fine(
          text(w.workspaceName),
          ' · ',
          t('tasks', { count: w.jobCount }),
          ' · ',
          t('revision', { revision: w.revision }),
        ),
      ),
      copy(t('work.copyId'), w.workId),
    ),
    group(
      h(
        'div',
        { className: 'dw-progress', 'aria-hidden': true },
        ...Object.entries(progress)
          .filter(([, count]) => count > 0)
          .map(([name, count]) => h('span', { key: name, className: name, style: { flex: count } })),
      ),
      spread(fine(workCounts(w)), fine(report(w.reportPolicy))),
    ),
    ...waiting.map((j) => h(Attention, { n, j, key: j.jobId })),
    w.gaps.length
      ? box(
          'impact' + (w.group === 'attention' || w.group === 'failed' ? ' warn' : ''),
          icon('info', 18),
          group(
            h('strong', null, t('work.status')),
            ...w.gaps.map((_, i) => h('span', { key: i }, workGap(w, i, 350))),
          ),
        )
      : null,
    group(
      title(t('work.progress')),
      ...items.map((j) => h(JobRow, { key: j.jobId, j, n })),
      pager(history, nextCursor, (jobPages) => n.change({ jobPages, expanded: undefined })),
      spread(
        button('work-artifacts', t('work.artifacts'), () => n.go('artifacts', w.workId), 'link'),
        button('work-events', t('work.reports'), () => n.go('events', w.workId), 'link'),
      ),
    ),
    h(
      'details',
      null,
      h('summary', null, t('work.decisions')),
      fields(
        [t('workId'), w.workId],
        [t('w8.objective'), originalObjective || w.objective],
        [t('w8.source'), w.objectiveSource],
        [t('w8.reference'), originalSource],
        [t('lastUpdated'), date(w.updatedAt)],
      ),
      w.objectiveTruncated && !originalObjective && fine(t('w8.summary')),
      decisionsTruncated && fine(t('w8.moreDecisions')),
      ...decisions
        .filter((d) => d.kind !== 'objective' || d.revision !== 1)
        .map((d, i) =>
          h(
            'div',
            { className: 'dw-line', key: i },
            h(
              'strong',
              null,
              d.kind === 'constraint'
                ? t('w8.constraint')
                : d.kind === 'rationale'
                  ? t('w8.rationale')
                  : t('objective'),
            ),
            box('preview', d.text),
            fields([t('w8.source'), d.source], [t('w8.reference'), d.suppliedRef]),
            fine(t('revision', { revision: d.revision })),
          ),
        ),
    ),
  )
}
export function Work(n: Nav) {
  const p = n.page
  const result = useLoad<Page<Row>>(n.call, 'works.page', request(n), n.refresh)
  const list = result.value
  const row = list?.items.find((w) => w.workId === p.selected) ?? list?.items[0]
  const stamp = useRef(n.current.workRevision)
  useEffect(() => {
    stamp.current = n.current.workRevision
  }, [n.refresh, list])
  useEffect(() => {
    if (row && row.workId !== p.selected) n.change({ selected: row.workId })
  }, [row?.workId, p.selected])
  return box(
    'split',
    box(
      'side dw-column',
      search(
        p.query,
        t('work.search'),
        (query) =>
          n.change({ query, cursors: [], selected: undefined, expanded: undefined, jobPages: [] }, true),
        t('work.searchHint'),
      ),
      spread(
        fine(t('work.recent')),
        filter(n, {
          all: t('all'),
          attention: t('state.pending'),
          missing: t('w8.missing'),
          pending: t('w8.waiting'),
          running: t('work.running'),
          completed: t('work.completed'),
          failed: t('work.failed'),
          cancelled: t('state.cancelled'),
          archived: t('state.archived'),
        }),
      ),
      stamp.current !== n.current.workRevision
        ? button(
            'newer',
            t('work.refresh'),
            () => {
              n.change({ cursors: [], jobPages: [] })
              n.reload()
            },
            'link',
            'reload',
          )
        : null,
      list
        ? h(
            'div',
            { className: 'dw-items' },
            ...list.items.map((w) =>
              h(
                'button',
                {
                  key: w.workId,
                  type: 'button',
                  'aria-current': row?.workId === w.workId,
                  onClick: () => n.change({ selected: w.workId, expanded: undefined, jobPages: [] }, true),
                },
                spread(h('strong', null, text(w.title)), icon('chevron', 14)),
                fine(
                  workLabel(w),
                  w.missing && w.group !== 'missing'
                    ? ' · ' + t('work.outstanding', { count: w.missing })
                    : '',
                  w.queued ? ' · ' + t('w8.queuedCount', { count: w.queued }) : '',
                  w.archived ? t('archivedSuffix') : '',
                  ' · ',
                  t('tasks', { count: w.jobCount }),
                  ' · ',
                  date(w.updatedAt),
                ),
                fine(
                  text(w.workspaceName),
                  (w.group === 'attention' || w.group === 'failed' || w.phase === 'pending') &&
                    !w.archived &&
                    w.gaps[0]
                    ? ' · ' + workGap(w, 0, 50)
                    : '',
                ),
              ),
            ),
          )
        : pending(result),
      pages(n, list?.nextCursor),
    ),
    row
      ? h(Detail, { key: row.workId, n, row })
      : list
        ? box(
            'empty',
            title(p.query || p.filter !== 'all' ? t('work.unmatched') : t('work.empty')),
            p.query || p.filter !== 'all'
              ? group(
                  fine(t('work.searchTip')),
                  button('reset', t('work.reset'), () =>
                    n.change(
                      {
                        query: '',
                        filter: 'all',
                        cursors: [],
                        selected: undefined,
                        expanded: undefined,
                        jobPages: [],
                      },
                      true,
                    ),
                  ),
                )
              : n.current.status.state === 'ready'
                ? group(
                    fine(t('work.start')),
                    button('settings', t('panel.access'), () => n.go('settings')),
                  )
                : n.current.status.state === 'stopped'
                  ? group(
                      fine(t('work.offline')),
                      button('settings', t('tab.settings'), () => n.go('settings')),
                    )
                  : group(
                      fine(stateName(n.current.status.state)),
                      button('diagnostics', t('tab.diagnostics'), () => n.go('diagnostics')),
                    ),
          )
        : null,
  )
}
