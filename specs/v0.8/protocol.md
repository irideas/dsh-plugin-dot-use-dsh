# 工具以外的 MCP 能力

中文 · [English](protocol.en.md)

| 需要解决的问题 | 入口 | 当前行为 |
|---|---|---|
| 交办、续做、答疑、撤销和查询 | `tools/list`、`tools/call` | [24 项工具](../03-contracts.md)。只有上下文目录时只提供适用的读取入口 |
| 引用可复查的原件 | `resources/list`、`resources/templates/list`、`resources/read` | 列出有权查看的工作、四种模板与只读交付卡。资源不能发起委派 |
| 复用两种容易遗漏步骤的问法 | `prompts/list`、`prompts/get` | `parallel_work(goal)` 与 `review_delivery(work_id)`。只返回可审阅的消息，不执行、不订阅 |
| 工作发生重要变化 | `events/list`、`events/subscribe`、`events/unsubscribe` | 支持回调验证与 Webhook 投递，客户端负责订阅。插件无法代替客户端创建任务唤醒能力 |
| 看本次交付物 | `ui://dot-use-dsh/delivery.html` | 仅 `harness_review_delivery` 声明只读成果卡片。由支持 MCP Apps 的宿主选择渲染，其余客户端可用文本和结构化数据 |

<a id="resources"></a>

## 资源地址用在哪里

**直接用 ChatGPT Dots 的人不必复制地址。** 想看原文，去 DSH 的「成果」或请你的 Dot 读原委派。资源地址供 MCP 客户端、插件和后续任务交换引用。浏览器不能打开它，拿到地址也不会获得访问权限。

| 你在哪里使用 | 谁负责读取 |
|---|---|
| DSH Web | 在「成果」选择委派查看。管理页使用插件的管理接口，无需粘贴 URI |
| 只提供工具的对话 | 请助手读某个委派，由它调用 `harness_read_result` 等工具。模型拿到地址，也不一定有通用读资源的入口 |
| 支持 MCP Resources 的客户端 | 人可以选择一项资源，客户端把 URI 交给已连接的服务读取。是否展示可点击入口由客户端决定 |
| 普通浏览器地址栏 | 没有可访问的网站。地址不包含服务器位置或身份凭据，也没有注册系统级处理程序 |

可以把读取过程理解为 **先选连接，再指定对象**。连接已经知道怎么到达这台 DSH。客户端把地址原样发过去，插件在服务器端解析路径并校验，最后将内容交回客户端显示。把这个地址单独发给其他人，既不能建立连接，也不能给对方授权。

举例来说，你让 DSH 修复计算器，然后补一项负数测试。第一次交付里的四种引用，第二次修改后有四种不同的含义。

| 引用 | 从哪个响应取得 | 第二次修改后再读取 |
|---|---|---|
| 工作 | `harness_start_task`、`harness_overview` 的 `uri` | 展示当前进展，包括第二次委派 |
| 第一次的答复 | `harness_read_result.uri` 或交付清单中 `kind=result` 的 `uri` | 仍指向第一次答复。原文和版本须可验证 |
| 第一次的测试文件 | `harness_review_delivery.items[]` 中 `kind=file` 的 `uri` | 文件版本已变，拒绝返回旧地址对应的内容。要保留旧文件请用 Git 或另存副本，委派归档不保存文件快照 |
| 第一次的代码差异 | `harness_list_changes.items[]` 中可读差异的 `uri` | 已保存的历史差异可以继续查看。文件已改时标记 `stale` |

只读一次答复时，使用 `harness_read_result` 已经足够。**需要把不同种类的东西放进同一份交付清单，或让下一项工作指定引用哪一版时，统一地址才有额外价值。**

### 从工具结果到资源原文

同一条 MCP 连接上，`resources/list` 分页列出可见工作，首页还有一张交付卡。`resources/templates/list` 描述地址格式。文件、答复和差异的具体地址从上表的工具响应取得，无需遍历文件系统。工具的 `content` 可以带 `resource_link`，完整清单按 `structuredContent.items` 翻页。

以下示例使用已连接的 MCP TypeScript 客户端和真实回执中的 `jobId`，不会创建新任务。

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

底层发送的是下面的 JSON-RPC 请求。地址为虚构示例，使用时原样传入上一步的 `item.uri`。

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

`dot-use-dsh://` 标识本插件的资源，`c-…` 是连接 ID 的摘要，帮助识别拿错连接的引用。实际读权限由服务端重新核对。路径分别为 `works/{work_id}`、`jobs/{job_id}/results/{revision}`、`artifacts/{artifact_id}/revisions/{revision}` 和 `jobs/{job_id}/changes/{change_id}/revisions/{revision}`。不能改写连接前缀来共享资料。

### 长文、引用和失效

- 资源读取只给有限的一页。答复有 `has_more` 时用 `harness_read_result` 和 `next_cursor` 续读。文件用清单提供的 `read.arguments` 与 `harness_read_file` 按版本读取，差异用 `harness_read_diff`。见[分段读取](../../docs/operation.md#7-长结果与调用审计)。
- 用户要求「按第一份答复复核」时，可在新委派的 `inputs` 放入 `[{uri: item.uri, purpose: '核对第一版结论'}]`。只允许同一连接、同一工作区内可完整读取的答复或文件，最多 4 项，正文合计不超过 32 KiB。工作和差异地址不能用作输入。地址负责定位，插件核验后把原文作为参考资料交给 DSH。
- 旧地址报错时回到原连接重新查清单。核对工作区、版本和可用性，请勿静默改用最新版。受测 SDK 会将资源不存在映射到 `-32602`，参数不合法也可能返回这个码。
- 客户端若只展示 Tools，可以直接用清单的 `read.tool` 和 `read.arguments`。交付卡是另一类供宿主渲染的 HTML 资源，支持 JSON 资源读取不代表聊天界面能显示卡片。

## 通知与回执

工作状态更新与事件记录同一事务提交。一次委派产生多个可取回成果时只发一条 `artifact.ready`，由调用方决定是否订阅。通常只需关注完成、失败和待处理。终态回调只证明该次执行结束。工作级订阅与任务级订阅的补发范围不同，要求逐项核对时按 `job_id` 订阅。

对一组并行任务，用回执中每个 `items[].job_id` 分别订阅。需要汇总时，收到事件后调用 `harness_overview`，核对 `group_finished`、`completed`、`failed` 和 `cancelled`。事件范围见[七类可订阅事件](../03-contracts.md#七事件与订阅契约)。

同一批可同时订阅完成、失败和取消。假如甲题已成功，仍可登记它的失败订阅。该订阅正常结束，不发送虚假的失败通知。甲题的完成事件按原事件号补发，乙题的订阅可以继续。

`harness_overview` 首次返回 `changes_cursor`，后续带回同一范围的游标取事件增量，`changes_truncated` 表示仍有下一页。游标有效期 7 天。`since` 使用 `next_cursor` 翻工作列表，两种游标不能互换。过期或权限变化时重新读取概览。`harness_wait_tasks` 仅短时等待，超时不会停止实际工作。

接到回调后，调用方可按原 `eventId`、`job_id` 和 `work_revision` 登记已处理、合并或忽略过期事件。`harness_acknowledge_event` 要求已记录对应平台接收，并在事件发生后 7 天内提交。回调与回执可能有先后差异。管理页只列实际记录的时间和 OpenAI 接收情况，有客户端回执才展示。插件无法观察对话中的显示情况。回执也不能证明用户已读。[如何判断事件是否触发了回复](../../docs/openai/clients.md#delivery)

## 互操作边界

当前走自有持久工作记录，不声明通用 MCP Tasks、资源变更推送或直接向模型暴露订阅密钥。普通答疑交给原生 DSH 问题处理链，不能用于代批操作。客户端不展示资源或模板时，工具仍可独立使用。参见 [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)、[Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts)、[ChatGPT UI](https://developers.openai.com/plugins/build/chatgpt-ui) 与 [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)。

### 核对订阅时间

`deliveries[].at_match` 给出入队时的订阅状态与时间，无入队时按事件时刻查询。顶层的订阅信息描述当前状态。新增投递在入队事务中保存快照。缺失的旧证据为 `unknown` 或 `null`。平台接收需要 HTTP 2xx 和确认时间。多条客户端回执各自保留处理结果。
