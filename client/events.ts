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
const labels: Record<string, string> = {
  'work.input_required': '等待回答',
  'work.approval_required': '需要审批',
  'work.blocked': '工作受阻',
  'work.completed': '执行完成',
  'work.failed': '执行失败',
  'work.cancelled': '已取消',
  'work.milestone_reached': '达到里程碑',
  'verification.failed': '验证失败',
  'verification.passed': '验证通过',
  'artifact.ready': '成果可取回',
  'work.accepted': '已受理',
  'work.started': '已开始',
  'work.progress': '进度变化',
  'connection.recovered': '恢复连接',
}
function Timeline({ n, e }: { n: Nav; e: Event }) {
  const facts: { title: string; explanation: string; at?: string; warn?: boolean }[] = [
    { title: labels[e.event] ?? e.event, explanation: e.event + ' · 修订 ' + e.revision, at: e.occurred },
  ]
  e.deliveries.forEach((d, i) => {
    const prefix = e.deliveries.length > 1 ? '目标 ' + (i + 1) + ' · ' : ''
    const label = { ...d, event: e.event }
    facts.push({
      title: prefix + '订阅生效',
      at: d.activated,
      explanation: d.verified ? '回调验证于 ' + timestamp(d.verified) : '无验证时间记录',
    })
    if (d.queued)
      facts.push({
        title: prefix + '已入队',
        at: d.queued,
        explanation: d.catchUp ? '补发原事件' : '实时投递',
      })
    if (d.sent)
      facts.push({ title: prefix + '发起回调', at: d.sent, explanation: '已尝试 ' + d.attempts + ' 次' })
    facts.push({
      title: prefix + deliveryLabel(label),
      at: d.received,
      explanation: d.error === 'timeout' ? '回调超时' : d.error || '平台回调记录，不能证明对话显示',
      warn: deliveryIssue(label),
    })
  })
  if (!e.deliveries.length)
    facts.push({
      title: '暂无匹配的投递记录',
      explanation: '未观察到该事件的回调。仅凭执行结果不能判断是否订阅。',
    })
  const outcome = e.receipt?.outcome
  facts.push({
    title:
      outcome === 'processed'
        ? '调用方确认处理'
        : outcome === 'merged'
          ? '调用方确认合并'
          : outcome === 'skipped_stale'
            ? '调用方已跳过旧事件'
            : '调用方是否处理',
    at: e.receipt?.at,
    explanation: e.receipt ? '调用方声明，不代表用户已读。' : '未观察到处理回执。',
  })
  facts.sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity))
  facts.push({ title: '对话是否显示', explanation: '未取得外部展示证据，请在原对话核对。' })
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
            f.warn ? '!' : f.at ? '✓' : '?',
          ),
          group(h('strong', null, f.title), fine(f.explanation)),
          h('time', null, timestamp(f.at)),
        ),
      ),
    ),
    e.truncated ? fine('当前仅显示前 16 项投递记录。') : null,
    box(
      'flow',
      button('result', '查看原结果', () => n.go('artifacts', e.jobId), 'primary'),
      copy(
        '复制查问指令',
        '请在当前连接中取回委派 ' +
          e.jobId +
          ' 的原结果，核对事件 ' +
          e.eventId +
          ' 的处理状态，不重新派发。',
      ),
    ),
    h(
      'details',
      null,
      h('summary', null, '事件来源'),
      fields(
        ['事件号', e.eventId],
        ['工作号', e.workId],
        ['委派号', e.jobId],
        ['当前约定', report(e.reportPolicy)],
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
      title('通知'),
      search(
        n.page.query,
        '搜索通知',
        (query) => n.change({ query, cursors: [], selected: undefined }, true),
        '工作、委派号或事件号',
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
                  fine(labels[e.event] ?? text(e.event), ' · ', timestamp(e.occurred)),
                ),
                e.deliveries.length === 1
                  ? badge(e.deliveries[0].status, deliveryLabel({ ...e.deliveries[0], event: e.event }))
                  : fine(e.deliveries.length + ' 项投递'),
                icon('chevron', 15),
              ),
              selected === e.eventId ? h(Timeline, { n, e }) : null,
            ),
          ),
          !data.items.length ? fine('暂无匹配的通知记录。') : null,
        )
      : pending(result),
    pages(n, data?.nextCursor),
  )
}
