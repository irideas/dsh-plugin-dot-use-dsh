import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Runtime } from '../host/runtime.ts'
import { sanitize } from '../redact.ts'
import type { Data } from '../types.ts'

function escape(value: unknown) {
  return String(value ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
function notifications(row: Data) {
  const items: Data[] = row.notifications?.deliveries ?? []
  if (!items.length) return '未找到匹配订阅'
  return items
    .map(
      (d) => `<small>${escape(d.event)} · ${escape(d.subscription)} · ${escape(d.status)}
    · ${escape(d.delivery_reason)} · ${escape(d.attempts)} 次<br>
    订阅生效 ${escape(d.activated_at)}<br>入队 ${escape(d.queued_at)}<br>
    发送 ${escape(d.sent_at)}<br>回执 ${escape(d.acknowledged_at)}<br>错误 ${escape(d.last_error)}</small>`,
    )
    .join('')
}
export function renderStatus(data: Data) {
  const h = escape
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>ChatGPT Dots × DSH · 连接状态</title>
 <style>body{font:15px/1.65 system-ui;color:#163048;background:#f2f6f8;margin:4vw auto;width:min(1040px,92vw)}article{padding:2rem;background:white;border-radius:18px}h1,h2{line-height:1.35}h2{font-size:1.1rem;margin:2rem 0 .5rem}header{color:#136751;font-weight:600}p{color:#4b6377}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:.8rem .5rem;vertical-align:top;border-bottom:1px solid #e4eaef}th{font-size:.85rem;color:#496276}code{font:12px/1.55 monospace;overflow-wrap:anywhere}div{overflow:auto}small{display:block;color:#627787}</style>
 <article><header>ChatGPT Dots × DeepSeek Harness　${h(data.version)}</header>
 <h1>${data.paused ? '暂停新委派' : '可受理工作'}</h1>
 <p>连接 ${h(data.connection_id)} · 可见工具 ${h(data.tool_count)} 项 · 最近核对 ${h(data.sync_at)}</p>
 <p>事件模式 ${h(data.event_delivery.mode)} · 订阅 ${h(data.event_delivery.state)} · 与 ChatGPT Dots 的连通性需另行核验</p>
 <h2>授权工作区</h2>
 ${data.workspaces.map((b: Data) => `<p>${h(b.name)}　<code>${h(b.workspace_id)}</code></p>`).join('')}
 <h2>最近委派</h2>
 <p>live 为实时通知，catch_up 为补发。received 表示接收端确认，Dot 是否已回复须在对话核实。时间使用 UTC。</p>
 <div><table><thead><tr><th>任务与工作号</th><th>执行与验收</th><th>委派与 DSH 会话</th><th>终态通知</th></tr></thead><tbody>
 ${data.recent.map((row: Data) => `<tr><td>${h(row.title)}<small><code>${h(row.work_id)}</code></small></td><td>${h(row.status)}<small>验收 ${h(row.acceptance)}</small></td><td><code>${h(row.job_id)}<br>${h(row.session_id)}</code></td><td>${notifications(row)}</td></tr>`).join('')}
 </tbody></table></div>
 <p>状态待核实时按请求号查询。文件修改需单独复核，取消不会撤回已发生的更改。</p></article></html>`
}

export async function statusPage(rt: Runtime, req: IncomingMessage, res: ServerResponse) {
  try {
    const recent = rt.tools().includes('harness_list_tasks')
      ? (await rt.call('harness_list_tasks', { limit: 5 })).items
      : []
    const workspaces = (await rt.call('harness_list_workspaces', { limit: 32 })).items
    for (const job of recent)
      job.notifications = rt.events.notifications(
        rt.access.connectionId,
        job.workspace_id,
        job.work_id,
        job.job_id,
      )
    const data = sanitize({ ...rt.status(), recent, workspaces })
    const html = req.headers.accept?.includes('text/html')
    res.writeHead(200, {
      'Content-Type': (html ? 'text/html' : 'application/json') + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
    })
    res.end(html ? renderStatus(data) : JSON.stringify(data))
  } catch {
    res.writeHead(503)
    res.end()
  }
}
