import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Runtime } from '../host/runtime.ts'
import { sanitize } from '../redact.ts'
import type { Data } from '../types.ts'
import { pluginVersion } from '../version.ts'

function statusLanguage(header = '') {
  let best = 0
  let language: 'zh-CN' | 'en' = 'zh-CN'
  for (const preference of header.split(',')) {
    const match = /^(en|zh)(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(
      preference.trim(),
    )
    if (!match) continue
    const weight = Number(match[2] ?? 1)
    if (weight > best) {
      best = weight
      language = match[1].toLowerCase() === 'en' ? 'en' : 'zh-CN'
    }
  }
  return language
}

function escape(value: unknown) {
  return String(value ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
function notifications(row: Data, en: boolean) {
  const items: Data[] = row.notifications?.deliveries ?? []
  if (!items.length) return en ? 'No matching subscription' : '未找到匹配订阅'
  return items
    .map(
      (d) => `<small>${escape(d.event)} · ${escape(d.subscription)} · ${escape(d.status)}
    · ${escape(d.delivery_reason)} · ${en ? 'Attempts' : '尝试次数'} ${escape(d.attempts)}<br>
    ${en ? 'Activated' : '订阅生效'} ${escape(d.activated_at)}<br>${en ? 'Queued' : '入队'} ${escape(d.queued_at)}<br>
    ${en ? 'Sent' : '发送'} ${escape(d.sent_at)}<br>${en ? 'Acknowledged' : '回执'} ${escape(d.acknowledged_at)}<br>${en ? 'Error' : '错误'} ${escape(d.last_error)}</small>`,
    )
    .join('')
}
export function renderStatus(data: Data, language: 'zh-CN' | 'en' = 'zh-CN') {
  const en = language === 'en'
  const columns = en
    ? ['Task and work ID', 'Status', 'Task and DSH session IDs', 'Final notification']
    : ['任务与工作号', '执行状态', '委派与 DSH 会话', '终态通知']
  const h = escape
  return `<!doctype html><html lang="${en ? 'en' : 'zh-CN'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>ChatGPT Dots × DSH · ${en ? 'Connection status' : '连接状态'}</title>
 <style>body{font:15px/1.65 system-ui;color:#163048;background:#f2f6f8;margin:4vw auto;width:min(1040px,92vw)}article{padding:2rem;background:white;border-radius:18px}h1,h2{line-height:1.35}h2{font-size:1.1rem;margin:2rem 0 .5rem}header{color:#136751;font-weight:600}p{color:#4b6377}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:.8rem .5rem;vertical-align:top;border-bottom:1px solid #e4eaef}th{font-size:.85rem;color:#496276}code{font:12px/1.55 monospace;overflow-wrap:anywhere}div{overflow:auto}small{display:block;color:#627787}</style>
 <article><header>ChatGPT Dots × DeepSeek Harness　${h(pluginVersion)}</header>
 <h1>${data.paused ? (en ? 'New tasks paused' : '暂停新委派') : en ? 'Accepting tasks' : '可受理工作'}</h1>
 <p>${en ? 'Connection' : '连接'} ${h(data.connection_id)} · ${en ? 'Visible tools' : '可见工具'} ${h(data.tool_count)} · ${en ? 'Last checked' : '最近核对'} ${h(data.sync_at)}</p>
 <p>${en ? 'Event mode' : '事件模式'} ${h(data.event_delivery.mode)} · ${en ? 'Subscription' : '订阅'} ${h(data.event_delivery.state)} · ${en ? 'Verify connectivity to ChatGPT Dots separately.' : '与 ChatGPT Dots 的连通性需另行核验'}</p>
 <h2>${en ? 'Authorized workspaces' : '授权工作区'}</h2>
 ${data.workspaces.map((b: Data) => `<p>${h(b.name)}　<code>${h(b.workspace_id)}</code></p>`).join('')}
 <h2>${en ? 'Recent tasks' : '最近委派'}</h2>
 <p>${en ? 'live means real-time delivery. catch_up means a later delivery. received means the endpoint acknowledged the event. Check the chat for a reply from your Dot. All times are UTC.' : 'live 为实时通知，catch_up 为补发。received 表示接收端确认，Dot 是否已回复须在对话核实。时间使用 UTC。'}</p>
 <div><table><thead><tr>${columns.map((label) => `<th>${label}</th>`).join('')}</tr></thead><tbody>
 ${data.recent.map((row: Data) => `<tr><td>${h(row.title)}<small><code>${h(row.work_id)}</code></small></td><td>${h(row.status)}${row.archived ? `<small>${en ? 'Archived' : '已归档'}</small>` : ''}</td><td><code>${h(row.job_id)}<br>${h(row.session_id)}</code></td><td>${notifications(row, en)}</td></tr>`).join('')}
 </tbody></table></div>
 <p>${en ? 'If the status is unknown, look up the request ID. Cancelling does not undo changes already made.' : '执行状态未知时，请按请求号查询。取消不会撤回已发生的更改。'}</p></article></html>`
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
    const language = statusLanguage(req.headers['accept-language'])
    res.writeHead(200, {
      Vary: 'Accept, Accept-Language',
      ...(html ? { 'Content-Language': language } : {}),
      'Content-Type': (html ? 'text/html' : 'application/json') + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
    })
    res.end(html ? renderStatus(data, language) : JSON.stringify(data))
  } catch {
    res.writeHead(503)
    res.end()
  }
}
