import { t } from './locale.ts'
import type { Artifact, ArtifactRead, Job, Page, Work, WorkDetail } from '../src/admin/panel-types.ts'
import { date, text } from './model.ts'
import { pager, pages, request, scope, type Nav } from './navigation.ts'
import { workLabel } from './records.ts'
import { toolRuns } from './work.ts'
import {
  h,
  box,
  button,
  copy,
  Dialog,
  fields,
  fine,
  group,
  message,
  pending,
  search,
  section,
  spread,
  title,
  useLoad,
  useState,
  badge,
} from './ui.ts'
type Change = {
  changeId: string
  path: string
  revision: string
  available: boolean
  stale: boolean
  source?: string
}
type Results<T> = { items: T[]; nextOffset?: number; partial?: boolean }
type Part = ArtifactRead & { stale?: boolean; truncated?: boolean }
function offsetPager(stack: number[], next: number | undefined, change: (stack: number[]) => void) {
  return pager(
    stack.map(String),
    next != null && next > (stack.at(-1) ?? 0) ? String(next) : undefined,
    (values) => change(values.map(Number)),
  )
}
function Reader({ n, j, item, close }: { n: Nav; j: Job; item: Artifact | Change; close: () => void }) {
  const [stack, turn] = useState<number[]>([])
  const diff = 'changeId' in item
  const offset = stack.at(-1) ?? 0
  const result = useLoad<Part>(
    n.call,
    diff ? 'change.read' : 'artifact.read',
    {
      ...scope(n.current),
      jobId: j.jobId,
      ...(diff ? { changeId: item.changeId } : { artifactId: item.artifactId }),
      artifactRevision: item.revision,
      offset,
    },
    n.refresh,
  )
  const page = result.value
  const range =
    page?.text !== undefined
      ? diff
        ? t('artifact.line', { line: offset + 1 })
        : t('artifact.range', { start: page.start, end: page.end, total: page.total })
      : ''
  return h(
    Dialog,
    { title: text(diff ? item.path : item.title), onClose: close },
    fields(
      [t('artifact.source'), text(j.title)],
      [t('taskId'), j.jobId],
      [t('artifact.version'), item.revision],
    ),
    page
      ? page.text === undefined
        ? message(t('artifact.summaryOnly'))
        : group(
            page.stale ? message(t('artifact.stale')) : null,
            spread(fine(range), copy(t(diff ? 'artifact.copyDiff' : 'artifact.copyText'), page.text)),
            h('pre', { key: offset, tabIndex: 0 }, page.text),
            page.truncated && page.nextOffset === undefined ? fine(t('artifact.truncated')) : null,
            offsetPager(stack, page.nextOffset, turn),
          )
      : pending(result),
  )
}
function Evidence({ n, j }: { n: Nav; j: Job }) {
  const [selected, set] = useState<Artifact | Change | undefined>(undefined)
  const [files, turnFiles] = useState<number[]>([])
  const [diffs, turnDiffs] = useState<number[]>([])
  const data = { ...scope(n.current), jobId: j.jobId }
  const review = useLoad<Results<Artifact>>(
    n.call,
    'artifacts.page',
    { ...data, offset: files.at(-1) ?? 0 },
    n.refresh,
  )
  const changes = useLoad<Results<Change>>(
    n.call,
    'changes.page',
    { ...data, offset: diffs.at(-1) ?? 0 },
    n.refresh,
  )
  return section(
    toolRuns(j),
    review.value
      ? group(
          ...review.value.items.map((a) =>
            h(
              'div',
              { className: 'dw-line', key: a.artifactId + a.revision },
              spread(
                h(
                  'strong',
                  null,
                  a.kind === 'result' ? t('artifact.text') : t('artifact.file'),
                  text(a.title),
                ),
                a.readable
                  ? button('read-artifact', t('artifact.read'), () => set(a))
                  : badge('attention', t('artifact.summary')),
              ),
              fine(
                date(a.createdAt),
                ' · ',
                a.bytes != null ? t('artifact.bytes', { count: a.bytes }) : '',
                t('revision', { revision: a.revision }),
              ),
              fine(text(a.source, 450)),
              a.availability === 'unverified' ? fine(t('artifact.recheck')) : null,
              a.summary && fine(text(a.summary, 500)),
            ),
          ),
          !review.value.items.length ? fine(t('artifact.unavailable')) : null,
          offsetPager(files, review.value.nextOffset, turnFiles),
        )
      : pending(review),
    changes.value
      ? group(
          ...changes.value.items.map((c) =>
            h(
              'div',
              { className: 'dw-line', key: c.changeId },
              spread(
                h('strong', null, t('artifact.diff'), text(c.path)),
                c.available
                  ? button('read-diff', t('artifact.readDiff'), () => set(c))
                  : fine(t('artifact.summary')),
              ),
              fine(
                c.stale ? t('artifact.changed') : '',
                text(c.source),
                ' · ',
                t('revision', { revision: c.revision }),
              ),
            ),
          ),
          changes.value.partial ? fine(t('artifact.partial')) : null,
          offsetPager(diffs, changes.value.nextOffset, turnDiffs),
        )
      : pending(changes),
    selected ? h(Reader, { n, j, item: selected, close: () => set(undefined) }) : null,
  )
}
function Bundle({ n, row }: { n: Nav; row: Work }) {
  const [history, turn] = useState<string[]>([])
  const result = useLoad<WorkDetail>(
    n.call,
    'work.detail',
    { ...scope(n.current), workId: row.workId, query: n.page.query, cursor: history.at(-1) },
    n.refresh,
  )
  if (!result.value) return pending(result)
  return group(
    ...result.value.items.map((j) =>
      h(
        'div',
        { className: 'dw-line', key: j.jobId },
        spread(
          group(h('strong', null, text(j.title)), fine(j.jobId, j.archived ? t('archivedSuffix') : '')),
          box(
            'flow',
            badge(j.status),
            button(
              'versions',
              n.page.expanded === j.jobId ? t('collapse') : t('artifact.versions'),
              () => n.change({ expanded: n.page.expanded === j.jobId ? undefined : j.jobId }),
              'link',
            ),
          ),
        ),
        n.page.expanded === j.jobId ? h(Evidence, { n, j }) : null,
      ),
    ),
    pager(history, result.value.nextCursor, turn),
  )
}
export function Artifacts(n: Nav) {
  const result = useLoad<Page<Work>>(n.call, 'works.page', request(n), n.refresh)
  const data = result.value
  const selected = n.page.selected ?? data?.items[0]?.workId
  return section(
    spread(
      title(t('artifact.heading')),
      search(
        n.page.query,
        t('artifact.search'),
        (query) => n.change({ query, cursors: [], selected: undefined, expanded: undefined }, true),
        t('artifact.query'),
      ),
    ),
    fine(t('artifact.notice')),
    data
      ? group(
          ...data.items.map((w) =>
            h(
              'div',
              { key: w.workId, className: 'dw-bundle' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dw-record-head',
                  'aria-expanded': w.workId === selected,
                  onClick: () =>
                    n.change({ selected: w.workId === selected ? '' : w.workId, expanded: undefined }),
                },
                group(
                  h('strong', null, text(w.title)),
                  fine(
                    text(w.workspaceName),
                    ' · ',
                    t('tasks', { count: w.jobCount }),
                    w.archived ? t('archivedSuffix') : '',
                  ),
                ),
                badge(w.phase, workLabel(w)),
                h('span', null, w.workId === selected ? '−' : '＋'),
              ),
              w.workId === selected ? h(Bundle, { n, row: w }) : null,
            ),
          ),
          !data.items.length ? fine(t('artifact.empty')) : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
