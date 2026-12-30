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
        ? '从第 ' + (offset + 1) + ' 行起'
        : '字节 [' + page.start + ', ' + page.end + ') / ' + page.total
      : ''
  return h(
    Dialog,
    { title: text(diff ? item.path : item.title), onClose: close },
    fields(['来源', text(j.title)], ['委派号', j.jobId], ['版本', item.revision]),
    page
      ? page.text === undefined
        ? message('此版仅保留摘要。可在工作中核对其他修订。')
        : group(
            page.stale ? message('当前文件已变化，以下为历史差异。') : null,
            spread(fine(range), copy('复制本页' + (diff ? '差异' : '原文'), page.text)),
            h('pre', { key: offset, tabIndex: 0 }, page.text),
            page.truncated && page.nextOffset === undefined
              ? fine('差异不完整，此版本没有更多可读内容。')
              : null,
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
                h('strong', null, a.kind === 'result' ? '原文 · ' : '文件 · ', text(a.title)),
                a.readable
                  ? button('read-artifact', '查看原文', () => set(a))
                  : badge('attention', '此版仅保留摘要'),
              ),
              fine(
                date(a.createdAt),
                ' · ',
                a.bytes != null ? a.bytes + ' 字节 · ' : '',
                '修订 ',
                a.revision,
              ),
              fine(text(a.source, 450)),
              a.availability === 'unverified' ? fine('读取时重新核对版本。') : null,
              a.summary && fine(text(a.summary, 500)),
            ),
          ),
          !review.value.items.length ? fine('暂无可取回的成果。') : null,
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
                h('strong', null, '差异 · ', text(c.path)),
                c.available ? button('read-diff', '查看差异', () => set(c)) : fine('此版仅保留摘要'),
              ),
              fine(c.stale ? '文件已变化 · ' : '', text(c.source), ' · 修订 ', c.revision),
            ),
          ),
          changes.value.partial ? fine('部分改动无法核对，不能据此判断完整性。') : null,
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
          group(h('strong', null, text(j.title)), fine(j.jobId, j.archived ? ' · 已归档' : '')),
          box(
            'flow',
            badge(j.status),
            button(
              'versions',
              n.page.expanded === j.jobId ? '收起' : '查看版本和依据',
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
      title('成果与变更'),
      search(
        n.page.query,
        '搜索成果',
        (query) => n.change({ query, cursors: [], selected: undefined, expanded: undefined }, true),
        '工作标题、委派号或会话号',
      ),
    ),
    fine('读取原文时核对版本，历史差异不代表当前文件。'),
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
                  fine(text(w.workspaceName), ' · ', w.jobCount, ' 项委派', w.archived ? ' · 已归档' : ''),
                ),
                badge(w.phase, workLabel(w)),
                h('span', null, w.workId === selected ? '−' : '＋'),
              ),
              w.workId === selected ? h(Bundle, { n, row: w }) : null,
            ),
          ),
          !data.items.length ? fine('没有匹配的成果记录。') : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
