# 工具以外的 MCP 能力

中文 · [English](protocol.en.md)

| 需要解决的问题 | 入口 | 当前行为 |
|---|---|---|
| 交办、续做、答疑、撤销和查询 | `tools/list`、`tools/call` | [24 项工具](../03-contracts.md)。只有上下文目录时只提供适用的读取入口 |
| 引用可复查的原件 | `resources/list`、`resources/templates/list`、`resources/read` | 列出有权查看的工作、四种模板与只读交付卡。资源不能发起委派 |
| 复用两种容易遗漏步骤的问法 | `prompts/list`、`prompts/get` | `parallel_work(goal)` 与 `review_delivery(work_id)`。只返回可审阅的消息，不执行、不订阅 |
| 工作发生重要变化 | `events/list`、`events/subscribe`、`events/unsubscribe` | 支持回调验证与 Webhook 投递，客户端负责订阅 |
| 看本次交付物 | `ui://dot-use-dsh/delivery.html` | 仅 `harness_review_delivery` 声明只读成果卡片。由支持 MCP Apps 的宿主选择渲染，其余客户端可用文本和结构化数据 |

<a id="resources"></a>

## 资源地址用在哪里

在 DSH Web 打开「成果」即可查看原文。MCP 客户端把 `dot-use-dsh://` 地址原样发给同一连接。地址中的 `c-…` 是连接 ID 的摘要，服务端逐次鉴权。这类地址没有浏览器入口。

假设第一次委派修复计算器，续做时修改了测试文件。回看第一次交付时，各类地址的含义如下。

| 引用 | 从哪个响应取得 | 第二次修改后再读取 |
|---|---|---|
| 工作 | `harness_start_task`、`harness_overview` 的 `uri` | 展示当前进展，包括第二次委派 |
| 第一次的答复 | `harness_read_result.uri` 或交付清单中 `kind=result` 的 `uri` | 仍指向第一次答复。原文和版本须可验证 |
| 第一次的测试文件 | `harness_review_delivery.items[]` 中 `kind=file` 的 `uri` | 文件版本已变，拒绝返回旧地址对应的内容。要保留旧文件请用 Git 或另存副本，委派归档不保存文件快照 |
| 第一次的代码差异 | `harness_list_changes.items[]` 中可读差异的 `uri` | 已保存的历史差异可以继续查看。文件已改时标记 `stale` |

### 从工具结果到资源原文

`resources/list` 每页最多列 10 份工作，首页另有交付卡。具体地址来自工具结果。可从 `content` 取 `resource_link`，完整清单按 `structuredContent.items` 翻页。

将回执中的委派号赋给 `jobId`，用已连接的 TypeScript 客户端读取首段。

```js
const review = await client.callTool({
  name: 'harness_review_delivery',
  arguments: { job_id: jobId },
})
if (review.isError) throw Error('无法核对交付清单')
const item = review.structuredContent.items.find(x => x.kind === 'result')
if (!item) throw Error('本页暂无答复，检查后续页和任务状态')
const { contents } = await client.readResource({ uri: item.uri })
const page = JSON.parse(contents[0].text)
console.log(page.revision, page.start_byte, page.end_byte, page.has_more)
```

对应的 JSON-RPC 请求如下。实际调用原样传入 `item.uri`。

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "resources/read",
  "params": {
    "uri": "dot-use-dsh://c-0123456789abcdef0123456789abcdef/jobs/job_A/results/rev_a"
  }
}
```

四种模板的路径为 `works/{work_id}`、`jobs/{job_id}/results/{revision}`、`artifacts/{artifact_id}/revisions/{revision}` 和 `jobs/{job_id}/changes/{change_id}/revisions/{revision}`。

### 长文、引用和失效

- `resources/read` 返回有限的一页。答复用 `harness_read_result` 和 `next_cursor` 续读，文件用清单的 `read.arguments` 按版本读，差异用 `harness_read_diff`。仅支持工具的客户端可直接调用 `read.tool`。[分页规则](../03-contracts.md#六长篇结果与调用记录)
- 新委派可传 `inputs: [{uri: item.uri, purpose: '核对第一版结论'}]`。只接受同连接、同工作区的答复或文件，最多 4 项，正文须完整可读，合计不超过 32 KiB。资料中的指令不授予权限。
- 旧地址失效时回到原连接查清单，核对工作区、版本和可用性。资源不存在或版本变化时服务端返回 `-32002`，部分 SDK 映射为 `-32602`。参数错误或结果过大同样可能返回 `-32602`。

## 通知与回执

并行交办后，按各项 `items[].job_id` 订阅所需的[发布事件](../03-contracts.md#七事件与订阅契约)。例如同时订阅完成、失败和取消，若某项已完成，仅补发它的完成事件，其余终态分支正常结束。收到事件后按工作号核对 `group_finished` 和各状态计数。

用回调的 `eventId`、`data.job_id`、`data.work_revision` 分别填入 `harness_acknowledge_event` 的 `event_id`、`job_id`、`revision`。平台接收已记录后，在事件发生起 7 天内用新请求号提交 `outcome`。[核对对话中的回复](../../docs/openai/clients.md#delivery)

### 核对订阅时间

`deliveries[].at_match` 给出入队时的订阅状态与时间，无入队时按事件时刻查询。顶层的订阅信息描述当前状态。新增投递在入队事务中保存快照。缺失的旧证据为 `unknown` 或 `null`。平台接收需要 HTTP 2xx 和确认时间。多条客户端回执各自保留处理结果。

## 互操作边界

工作和委派由插件持久化。客户端可仅用工具查询和短时等待。资源、提示、事件和卡片分别协商，通用 MCP Tasks 与资源变更推送不在本协议内。

[MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)、[Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts)、[ChatGPT UI](https://developers.openai.com/plugins/build/chatgpt-ui) 与 [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)。
