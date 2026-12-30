import type { Audit, ConnectionDetail, Page } from '../src/admin/panel-types.ts'
import { errorMessage, stateName, text } from './model.ts'
import { toolIssues } from './records.ts'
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
      title('调用记录'),
      box(
        'flow',
        filter(n, { samples: '异常及最近成功', failed: '异常', success: '工具成功', all: '全部调用' }),
        search(
          n.page.query,
          '搜索调用',
          (query) => n.change({ query, filter: 'all', cursors: [], selected: undefined }),
          '工具、错误码或编号',
        ),
      ),
    ),
    data
      ? group(
          ...data.items.map((a) => {
            const id = String(a.id)
            const open = n.page.selected === id
            const issue = a.code && Object.hasOwn(toolIssues, a.code) ? toolIssues[a.code] : undefined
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
                badge(a.failed ? 'failed' : 'success', a.failed ? (issue?.[0] ?? '调用异常') : '成功'),
                icon('chevron', 15),
              ),
              open
                ? section(
                    fields(
                      ['调用号', id],
                      ['HTTP', a.status],
                      ['工具错误', a.failed ? (a.code ?? '未记录错误码') : undefined],
                      ['RPC 错误', a.rpcCode],
                      ['委派号', a.jobId],
                      ['工作号', a.workId],
                      ['会话号', a.sessionId],
                      ['消息序号', a.seq],
                      [
                        '字节范围',
                        a.start != null ? '[' + a.start + ', ' + a.end + ') / ' + a.total : undefined,
                      ],
                      ['后续内容', a.more || a.truncated ? '可能还有未读内容' : undefined],
                      ['此前写入错误', a.priorWriteErrors],
                    ),
                    a.failed ? message(issue?.[1] ?? '核对该次请求的工具参数和连接范围。', true) : null,
                  )
                : null,
            )
          }),
          !data.items.length ? fine('当前范围内暂无匹配的调用。') : null,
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
  const rows: Array<[string, string, string, string | undefined, string?]> = [
    [
      '官方客户端',
      d?.clientVerifiedAt ? '已校验' : '待检查',
      'tunnel-client ' + snap.clientVersion + ' · 点击「检查连接」校验客户端并运行 doctor。',
      d?.clientVerifiedAt,
      d?.clientVerifiedAt ? 'ok' : '',
    ],
    [
      '通道凭据',
      c.hasKey ? '已配置' : c.keyUnavailable || snap.key.unavailable ? '未知' : '未配置',
      (c.source === 'dsh' ? '引用 DSH 的 OPENAI_API_KEY' : '独立运行 Key') + '，配置状态不代表隧道权限。',
      snap.observedAt,
      c.hasKey ? 'ok' : 'attention',
    ],
    [
      '本机 MCP',
      c.attached ? '路由已挂载' : '未挂载',
      c.tools + ' 个 MCP 工具。挂载状态只说明本机注册情况。',
      snap.observedAt,
      c.attached ? 'ok' : '',
    ],
    [
      '读取 Tunnel',
      check?.readable ? '读取成功' : check ? '读取失败' : '未检查',
      check
        ? '客户端自检' + (check.doctor ? '通过' : '未通过') + '。元数据可读只证明 Read。'
        : '检查 Tunnels Read 权限。',
      check?.at,
      check?.readable ? 'ok' : check ? 'failed' : '',
    ],
    [
      '客户端在线',
      stateName(n.current.status.state),
      '连接需具备 Use 权限。断开后历史记录仍可查。',
      snap.observedAt,
      n.current.status.state,
    ],
    [
      '远程工具调用',
      last ? '有成功样本' : '未证实',
      last
        ? text(last.tool) + ' · 来源未独立确认。请与外部客户端对照。'
        : '在外部客户端列出工作区，回到下方核对调用时间和业务结果。',
      last?.at,
    ],
    [
      '事件验证',
      d?.verifiedAt ? '有验证记录' : d?.eventsEnabled ? '暂无证据' : '未启用',
      '核对客户端是否为对应委派建立有效订阅。',
      d?.verifiedAt,
      d?.verifiedAt ? 'ok' : '',
    ],
    [
      '平台回执',
      d?.receivedAt ? '平台已接收' : '暂无证据',
      '平台接收仅证明回调成功。',
      d?.receivedAt,
      d?.receivedAt ? 'ok' : '',
    ],
    ['调用方处理', d?.processedAt ? '有处理回执' : '未知', '在通知中按事件核对处理结果。', d?.processedAt],
    ['对话显示', '未知', '请到原对话确认消息是否可见。', undefined],
  ]
  const summary = [
    'Dot 连接 · ' + text(c.name),
    '插件 ' + snap.version + ' · ' + snap.platform,
    ...rows.map((r) => r[0] + ' · ' + r[1] + ' · ' + timestamp(r[3])),
    problem ? errorMessage(problem) : '',
    d?.lastFailure?.code ?? '',
  ]
    .filter(Boolean)
    .join('\n')
  return section(
    spread(
      title('连接诊断'),
      box(
        'flow',
        copy('复制诊断摘要', summary),
        button(
          'check',
          n.busy ? '检查中…' : '检查连接',
          () => n.run('connection.check', scope(n.current)),
          'primary',
          undefined,
          !!n.busy,
        ),
      ),
    ),
    fine(
      '一次检查可能安装官方客户端并读取 Tunnel 元数据。不会派发任务。各项展示独立的最近证据，可能来自不同委派。',
    ),
    problem ? message(errorMessage(problem), true) : null,
    group(
      ...rows.map(([label, value, description, at, status]) =>
        h(
          'div',
          { key: label, className: 'dw-line' },
          spread(
            group(h('strong', null, label), fine(description)),
            group(badge(status ?? '', value), fine(timestamp(at))),
          ),
        ),
      ),
    ),
    box(
      'flow',
      button('events', '查看通知经过', () => n.go('events'), 'link'),
      button('settings', '核对连接设置', () => n.go('settings'), 'link'),
    ),
    snap.auditDisabled
      ? fine('此站点未启用调用审计。')
      : d?.auditUnavailable
        ? message('审计记录暂时无法读取。', true)
        : h(Calls, { n }),
  )
}
