# 工具以外的 MCP 能力

| 需要解决的问题 | 入口 | 当前行为 |
|---|---|---|
| 交办、续做、答疑、撤销和查询 | `tools/list`、`tools/call` | [24 项工具](../03-contracts.md)。只有上下文目录时只提供适用的读取入口 |
| 引用可复查的原件 | `resources/list`、`resources/templates/list`、`resources/read` | 列出有权查看的工作、四种模板与只读交付卡。资源不能发起委派 |
| 复用两种容易遗漏步骤的问法 | `prompts/list`、`prompts/get` | `parallel_work(goal)` 与 `review_delivery(work_id)`。只返回可审阅的消息，不执行、不订阅 |
| 工作发生重要变化 | `events/list`、`events/subscribe`、`events/unsubscribe` | 支持回调验证与 Webhook 投递，客户端负责订阅。插件无法代替客户端创建任务唤醒能力 |
| 看本次交付物 | `ui://dot-use-dsh/delivery.html` | 仅交付复核工具声明只读卡片。由支持 MCP Apps 的宿主选择渲染，其余客户端可用文本和结构化数据 |

## 为什么用资源

交付清单给出一个地址，客户端可把它附在报告里供同一连接复核。`dot-use-dsh://` 是本插件的 MCP 资源标识，交给原连接的 `resources/read`；它没有注册为操作系统协议，也不要求在浏览器打开。范围标识来自连接 ID 的摘要，只用于防串线，授权仍在服务端复查。请原样使用服务返回的 URI。

| 同一范围前缀后的路径 | 内容 |
|---|---|
| `works/{work_id}` | 当前工作概览，随工作更新 |
| `jobs/{job_id}/results/{revision}` | 该次委派答复的指定版本 |
| `artifacts/{artifact_id}/revisions/{revision}` | 由工具记录和文件快照共同确认的文件，文件已变时拒绝替代 |
| `jobs/{job_id}/changes/{change_id}/revisions/{revision}` | 指定历史差异 |

资源按有限页面返回 JSON。长结果用 `harness_read_result`，文件用 `harness_read_file`，差异用 `harness_read_diff`。使用资源元数据提供的版本和游标。`inputs` 只接受同一连接、同一工作区的固定结果或文件，最多 4 项，合计最多 32 KiB，单项必须可完整取回。拒绝任意路径、外部 URL、跨范围引用、缺页和失效版本。

## 通知与回执

工作状态更新与事件记录同一事务提交。一次委派产生多个可取回成果时只发一条 `artifact.ready`，由调用方决定是否订阅。通常只需关注完成、失败和待处理。终态回调只证明该次执行结束。工作级订阅与任务级订阅的补发范围不同，要求逐项核对时按 `job_id` 订阅。

同一批可同时订阅完成、失败和取消。假如甲题已成功，仍可登记它的失败订阅。该订阅正常结束，不发送虚假的失败通知。甲题的完成事件按原事件号补发，乙题的订阅可以继续。诊断页可搜索具体事件名，如 `work.failed`。

`harness_overview` 首次返回 `changes_cursor`，后续带回同一范围的游标取事件增量，`changes_truncated` 表示仍有下一页。游标有效期 7 天。`since` 使用 `next_cursor` 翻工作列表，两种游标不能互换。过期或权限变化时重新读取概览。`harness_wait_tasks` 仅短时等待，超时不会停止实际工作。

接到回调后，调用方可按原 `eventId`、`job_id` 和 `work_revision` 登记已处理、合并或忽略过期事件。`harness_acknowledge_event` 要求已记录对应平台接收，并在事件发生后 7 天内提交。回调与回执可能有先后差异。未经外部确认，`user_visible` 保持 `unknown`。

## 互操作边界

当前走自有持久工作记录，不声明通用 MCP Tasks、资源变更推送或直接向模型暴露订阅密钥。普通答疑交给原生 DSH 问题处理链，不能用于代批操作。客户端不展示资源或模板时，工具仍可独立使用。参见 [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)、[Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts)、[ChatGPT UI](https://developers.openai.com/plugins/build/chatgpt-ui) 与 [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)。
