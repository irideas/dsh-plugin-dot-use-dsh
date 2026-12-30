import type { Page, Work as Row, WorkDetail, Job, Interaction, Answer } from '../src/admin/panel-types.ts'
import { date, errorMessage, stateName, text } from './model.ts'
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
  section,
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
  if (!session) return fine('暂无原生会话')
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
      if (status) fail(status)
      else n.sessions.open(check.sessionId, check.workspaceId)
    } catch (e) {
      if (!controller.signal.aborted) fail(errorMessage(e))
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  return group(
    button('session', unavailable || label || '打开原生会话', open, '', 'outside', busy || !!unavailable),
    message(error, true),
  )
}

function AnswerForm({ n, j, item, close }: { n: Nav; j: Job; item: Interaction; close: () => void }) {
  const [answers, setAnswers] = useState<Answer[]>(() =>
    item.questions!.map((q) => ({ id: q.id, selected: [] })),
  )
  const requestId = useRef(crypto.randomUUID())
  const valid = answers.every((a) => a.selected.length || a.custom?.trim())
  function update(index: number, value: Answer) {
    requestId.current = crypto.randomUUID()
    setAnswers(answers.map((a, i) => (i === index ? value : a)))
  }
  return h(
    Dialog,
    { title: '回答问题', onClose: close, locked: !!n.busy },
    fine(text(j.title), ' · 仅提交给本次委派'),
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
              '自行填写',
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
    fine('提交后请核对 DSH 是否采用；此处不能批准操作。'),
    box(
      'flow dw-tail',
      button('cancel-answer', '取消', close, 'flat', undefined, !!n.busy),
      button(
        'answer',
        '提交回答',
        async () => {
          await n.run('question.answer', {
            ...scope(n.current),
            jobId: j.jobId,
            interactionId: item.interactionId,
            requestId: requestId.current,
            answers,
          })
          close()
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
  const item = j.interactions.find((i) => i.interactionId && i.questions?.length) ?? j.interactions[0]
  return box(
    'impact warn',
    icon('info', 18),
    group(
      h('strong', null, text(j.title), ' · ', stateName(j.status)),
      h(
        'span',
        null,
        text(item?.questions?.[0]?.question || j.reason, 500) || '请在原生会话核对最新状态，避免重复派发。',
      ),
      box(
        'flow',
        item?.interactionId && item.questions?.length
          ? button('ask', '回答问题', () => set(item), 'primary')
          : h(Session, { n, j, label: '前往 DSH 处理' }),
      ),
      answer ? h(AnswerForm, { n, j, item: answer, close: () => set(undefined) }) : null,
    ),
  )
}

export function verification(j: Job) {
  return group(
    h(
      'strong',
      null,
      j.acceptance === 'passed' ? '验收通过' : j.acceptance === 'failed' ? '验收未通过' : '尚未确认验收',
    ),
    ...j.checks.map((c, i) =>
      h(
        'div',
        { className: 'dw-flow', key: i },
        badge(c.status),
        text(c.criterion || c.reason || c.source, 450),
        c.revision && fine('修订 ' + text(c.revision)),
      ),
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
        fine(text(j.reason || j.preview, 78) || date(j.updatedAt), j.archived ? ' · 已归档' : ''),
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
          open ? '收起' : '查看详情',
          icon(open ? 'down' : 'chevron', 14),
        ),
      ),
    ),
    open
      ? box(
          'inset dw-column',
          fields(
            ['委派号', j.jobId],
            ['会话号', j.sessionId],
            ['创建', date(j.createdAt)],
            ['更新', date(j.updatedAt)],
            ['结果修订', j.contentRevision],
          ),
          verification(j),
          j.preview && group(fine(j.truncated ? '结果节选' : '结果预览'), box('preview', j.preview)),
          box(
            'flow',
            h(Session, { n, j }),
            button('job-artifacts', '核对成果', () => n.go('artifacts', j.jobId)),
            button('job-events', '查看通知', () => n.go('events', j.jobId)),
            copy('复制委派号', j.jobId),
            ['completed', 'failed', 'cancelled'].includes(j.status)
              ? button(
                  'archive',
                  j.archived ? '恢复委派' : '归档委派',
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
  const { work: w, items, decisions, nextCursor } = result.value
  const total = Math.max(w.expected ?? 0, w.rootCount, 1)
  const progress =
    total === items.length && w.jobCount === w.rootCount
      ? items.map((j) =>
          h('span', {
            key: j.jobId,
            className:
              j.status === 'completed'
                ? 'done'
                : ['failed', 'waiting_input', 'needs_check'].includes(j.status)
                  ? 'hold'
                  : 'busy',
          }),
        )
      : total <= 30
        ? Array.from({ length: total }, (_, i) =>
            h('span', {
              key: i,
              className:
                i < w.completed
                  ? 'done'
                  : i < w.completed + w.blocked
                    ? 'hold'
                    : i < w.rootCount
                      ? 'busy'
                      : '',
            }),
          )
        : [
            h('span', { key: 'done', className: 'done', style: { flex: w.completed } }),
            h('span', { key: 'rest', style: { flex: total - w.completed } }),
          ]
  const waiting = items.filter((j) => !j.archived && j.status === 'waiting_input')
  return box(
    'work-detail dw-column',
    spread(
      group(
        h('h3', null, text(w.title)),
        fine(text(w.workspaceName), ' · ', w.jobCount, ' 项委派 · 修订 ', w.revision),
      ),
      copy('复制工作号', w.workId),
    ),
    group(
      h('div', { className: 'dw-progress', 'aria-hidden': true }, ...progress),
      spread(
        fine(w.completed, ' / ', total, ' 项已完成', w.groupFinished ? ' · 整组已结束' : ''),
        fine(report(w.reportPolicy)),
      ),
    ),
    ...waiting.map((j) => h(Attention, { n, j, key: j.jobId })),
    !waiting.length && w.gaps?.length
      ? box(
          'impact' + (w.group === 'attention' ? ' warn' : ''),
          icon('info', 18),
          group(
            h('strong', null, w.group === 'attention' ? '需要核对' : '验收提示'),
            ...w.gaps.map((g, i) => h('span', { key: i }, text(g, 350))),
          ),
        )
      : null,
    group(
      title('委派进展'),
      ...items.map((j) => h(JobRow, { key: j.jobId, j, n })),
      pager(history, nextCursor, (jobPages) => n.change({ jobPages, expanded: undefined })),
      spread(
        button('work-artifacts', '查看成果与验收', () => n.go('artifacts', w.workId), 'link'),
        button('work-events', '核对回报', () => n.go('events', w.workId), 'link'),
      ),
    ),
    h(
      'details',
      null,
      h('summary', null, '目标与决定'),
      fields(['工作号', w.workId], ['目标', text(w.objective, 400)], ['最近更新', date(w.updatedAt)]),
      ...decisions.map((d, i) => h('p', { key: i }, text(d.kind), ' · ', text(d.text, 350))),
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
  }, [n.refresh])
  return box(
    'split',
    box(
      'side dw-column',
      search(
        p.query,
        '搜索工作',
        (query) =>
          n.change({ query, cursors: [], selected: undefined, expanded: undefined, jobPages: [] }, true),
        '搜索这条连接的工作',
      ),
      spread(
        fine('最近工作'),
        filter(n, {
          all: '全部',
          attention: '待我处理',
          running: '进行中',
          review: '待复核',
          archived: '已归档',
        }),
      ),
      stamp.current !== n.current.workRevision
        ? button(
            'newer',
            '有更新，刷新工作',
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
                fine(stateName(w.group), ' · ', w.jobCount, ' 项委派 · ', date(w.updatedAt)),
                fine(
                  text(w.workspaceName),
                  w.group === 'attention' && w.gaps?.[0] ? ' · ' + text(w.gaps[0], 50) : '',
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
            title(p.query || p.filter !== 'all' ? '没有匹配的工作' : '还没有工作记录'),
            fine(
              p.query || p.filter !== 'all'
                ? '试试标题、工作号、委派号或会话号。'
                : '在 ChatGPT Dots 中用这条连接交办任务，回到这里核对进展。',
            ),
          )
        : null,
  )
}
