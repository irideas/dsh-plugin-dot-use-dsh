import { ProtocolError, type Server } from '@modelcontextprotocol/server'
import type { Dispatcher } from './server.ts'
import { parseUri, resourceBase } from './uri.ts'
import { Fault, type Data } from '../types.ts'
import { sanitize } from '../redact.ts'
import { pluginVersion } from '../version.ts'

export const cardUri = 'ui://dot-use-dsh/delivery.html'
const cardMime = 'text/html;profile=mcp-app'
const json = 'application/json'
const card = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>交付清单</title>
<style>body{font:14px/1.55 system-ui;color-scheme:light dark;margin:16px;color:CanvasText}h2{font-size:17px}li{padding:8px 0;border-top:1px solid color-mix(in srgb,currentColor 15%,transparent);overflow-wrap:anywhere}ul{padding:0;list-style:none}small{opacity:.75}p{white-space:pre-wrap}</style>
<h2>交付清单</h2><small id="meta">正在读取…</small><ul></ul><p></p>
<script>
const send = obj=>parent.postMessage({jsonrpc:"2.0",...obj},"*")
let en=false, data
function render(){
 const pick=(zh,english)=>en?english:zh
 document.documentElement.lang=pick("zh-CN","en")
 document.title=pick("交付清单","Delivery checklist")
 document.querySelector("h2").textContent=document.title
 const list=document.querySelector("ul")
 const note=document.querySelector("p")
 list.replaceChildren()
 note.textContent=""
 document.querySelector("#meta").textContent=data===undefined ? pick("正在读取…","Loading…") : data?.work_id||pick("请在对话中查看结果","Check the chat for results.")
 if(!Array.isArray(data?.items))return
 for(const item of data.items){
  const li=document.createElement("li")
  const status=item.availability==="unavailable"?pick("版本不可用","Version unavailable"):
    item.availability==="available"?pick("版本已核对","Version verified"):pick("读取时校验","Verify when opened")
  li.textContent=[item.name,status,item.job_id].join(" · ")
  list.append(li)
 }
 const gaps=Array.isArray(data.gaps)?data.gaps:[]
 note.textContent=[!data.items.length?pick("暂无可核对的交付物","No artifacts to review."):"",
   data.has_more?pick("还有后续页","More pages available."):"",...gaps].filter(Boolean).join("\\n")
}
function setLocale(locale){
 if(typeof locale!=="string")return
 en=/^en(?:-|$)/i.test(locale)
 render()
}
window.addEventListener("message",event=>{
 if(event.source!==parent || event.data?.jsonrpc!=="2.0")return
 const {id,method,params,result}=event.data
 if(id===1 && result){
  setLocale(result.hostContext?.locale)
  send({method:"ui/notifications/initialized",params:{}})
 }else if(method==="ui/notifications/host-context-changed"){
  setLocale(params?.locale)
 }else if(method==="ui/notifications/tool-result"){
  data=params?.structuredContent??null
  render()
 }
})
send({id:1,method:"ui/initialize",params:{appInfo:{name:"dot-use-dsh",version:${JSON.stringify(pluginVersion)}},appCapabilities:{},protocolVersion:"2026-01-26"}})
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
          '。先核对工作区与授权。同一工作区的独立事项使用一次 start_task 的 parallel_tasks，保留整组回执。依赖事项先核对前项结果再做。按任务号核对每项状态，有缺项时明确指出。'
        : '核对工作 ' +
          value +
          ' 的交付内容。用 review_delivery 按版本回看答复、文件和差异，只读并注明来源和缺失内容。'
    return {
      description: prompt.description,
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }],
    }
  })
}
