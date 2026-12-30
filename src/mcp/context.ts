import { ProtocolError, type Server } from '@modelcontextprotocol/server'
import type { Dispatcher } from './server.ts'
import { parseUri, resourceBase } from './uri.ts'
import { Fault, type Data } from '../types.ts'
import { sanitize } from '../redact.ts'

export const cardUri = 'ui://dot-use-dsh/delivery.html'
const cardMime = 'text/html;profile=mcp-app'
const json = 'application/json'
const card = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>交付清单</title>
<style>body{font:14px/1.55 system-ui;color-scheme:light dark;margin:16px;color:CanvasText}h2{font-size:17px}li{padding:8px 0;border-top:1px solid color-mix(in srgb,currentColor 15%,transparent);overflow-wrap:anywhere}ul{padding:0;list-style:none}small{opacity:.75}p{white-space:pre-wrap}</style>
<h2>交付清单</h2><small id="meta">正在读取…</small><ul></ul><p></p>
<script>
const send = obj=>parent.postMessage({jsonrpc:"2.0",...obj},"*")
window.addEventListener("message",event=>{
 if (event.source!==parent || event.data?.jsonrpc!=="2.0")return
 const {id,method,params,result}=event.data
 if (id===1 && result)send({method:"ui/notifications/initialized",params:{}})
 if(method!=="ui/notifications/tool-result")return
 const d=params?.structuredContent
 const list=document.querySelector("ul")
 list.replaceChildren()
 document.querySelector("#meta").textContent=d?.work_id||"请在对话中查看结果"
 if(!Array.isArray(d?.items))return
 for(const item of d.items){
  const li=document.createElement("li")
  li.textContent=item.name+" · "+(item.availability==="unavailable"?"版本不可用":item.availability==="available"?"版本已核对":"读取时校验")+" · "+item.job_id
  list.append(li)
 }
 document.querySelector("p").textContent=[!d.items.length?"暂无可核对的交付物":"",d.has_more?"还有后续页":"",...(d.gaps||[])].filter(Boolean).join("\\n")
})
send({id:1,method:"ui/initialize",params:{appInfo:{name:"dot-use-dsh",version:"0.5.0"},appCapabilities:{},protocolVersion:"2026-01-26"}})
</script></html>`

const templates = [
  ['work', '工作进展', 'works/{work_id}'],
  ['result', '委派答复', 'jobs/{job_id}/results/{revision}'],
  ['artifact', '文件交付物', 'artifacts/{artifact_id}/revisions/{revision}'],
  ['change', '历史差异', 'jobs/{job_id}/changes/{change_id}/revisions/{revision}'],
]
const prompts = [
  {
    name: 'parallel_work',
    description: '将同一目标拆分成独立任务并汇总',
    arguments: [{ name: 'goal', description: '工作目标和范围', required: true }],
  },
  {
    name: 'review_delivery',
    description: '按原始交付物核对工作',
    arguments: [{ name: 'work_id', description: '工作编号', required: true }],
  },
]

function visible(d: Dispatcher) {
  return d.tools().includes('harness_review_delivery')
}
async function connection(d: Dispatcher) {
  if (!visible(d)) throw new Fault('NOT_FOUND')
  const status = await d.call('harness_status', {})
  return status.connection_id as string
}
async function read(d: Dispatcher, uri: string): Promise<Data> {
  const t = parseUri(uri, await connection(d))
  switch (t.kind) {
    case 'work':
      return d.call('harness_overview', { work_id: t.work_id })
    case 'result':
      return d.call('harness_read_result', { job_id: t.job_id, revision: t.revision })
    case 'change':
      return d.call('harness_read_diff', { job_id: t.job_id, change_id: t.change_id, revision: t.revision })
    case 'artifact':
      if (!d.readArtifact) throw new Fault('RESULT_UNAVAILABLE')
      return d.readArtifact({ artifact_id: t.artifact_id, revision: t.revision })
  }
}

export function registerContext(server: Server, d: Dispatcher) {
  server.setRequestHandler('resources/list', async ({ params }) => {
    if (!visible(d)) return { resources: [] }
    try {
      const page = await d.call('harness_overview', { since: params?.cursor, limit: 10 })
      const resources = (page.items ?? [])
        .filter((v: Data) => v.uri)
        .map((v: Data) => ({ uri: v.uri, name: v.work_id, title: v.title || v.work_id, mimeType: json }))
      if (!params?.cursor)
        resources.unshift({ uri: cardUri, name: 'delivery', title: '交付清单', mimeType: cardMime })
      if (!visible(d)) return { resources: [] }
      return { resources, ...(page.truncated ? { nextCursor: page.next_cursor } : {}) }
    } catch {
      throw new ProtocolError(-32602, 'Invalid or expired cursor')
    }
  })
  server.setRequestHandler('resources/templates/list', async () => {
    if (!visible(d)) return { resourceTemplates: [] }
    const base = resourceBase(await connection(d))
    return {
      resourceTemplates: templates.map(([name, title, path]) => ({
        name,
        title,
        uriTemplate: base + path,
        mimeType: json,
      })),
    }
  })
  server.setRequestHandler('resources/read', async ({ params: { uri } }) => {
    if (!visible(d)) throw new ProtocolError(-32002, 'Resource not found')
    if (uri === cardUri)
      return {
        contents: [
          {
            uri,
            mimeType: cardMime,
            text: card,
            _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
          },
        ],
      }
    try {
      const value = await read(d, uri)
      if (!visible(d)) throw new Fault('NOT_FOUND')
      const text = JSON.stringify(sanitize(value))
      if (Buffer.byteLength(JSON.stringify(text)) > 58 * 1024)
        throw new ProtocolError(-32602, 'Use the paginated tool')
      return { contents: [{ uri, text, mimeType: json }] }
    } catch (e) {
      if (e instanceof ProtocolError) throw e
      throw new ProtocolError(
        -32002,
        e instanceof Fault && e.code === 'REVISION_CHANGED' ? 'Revision changed' : 'Resource not found',
      )
    }
  })
  server.setRequestHandler('prompts/list', async () => ({ prompts: visible(d) ? prompts : [] }))
  server.setRequestHandler('prompts/get', async ({ params: { name, arguments: args } }) => {
    const prompt = prompts.find((p) => p.name === name)
    const value = prompt && args?.[prompt.arguments[0].name]
    if (
      !prompt ||
      !visible(d) ||
      typeof value !== 'string' ||
      !value.trim() ||
      value.length > 2000 ||
      Object.keys(args ?? {}).length !== 1 ||
      (name === 'review_delivery' && !/^[\w-]{1,100}$/.test(value))
    )
      throw new ProtocolError(-32602, 'Invalid prompt arguments')
    const text =
      name === 'parallel_work'
        ? '目标 ' +
          JSON.stringify(value) +
          '。先核对工作区与授权。同一工作区的独立事项使用一次 start_task 的 parallel_tasks，保留整组回执。依赖事项等前项通过再做。按任务号核对每项状态，有缺项时明确指出。'
        : '核对工作 ' +
          value +
          ' 的验收要求。查 review_delivery，按版本回看答复、文件和差异。只读，列明证据和仍未核实的部分。'
    return {
      description: prompt.description,
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }],
    }
  })
}
