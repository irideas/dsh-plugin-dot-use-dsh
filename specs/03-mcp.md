# 03　MCP 接口规范

中文 · [English](03-mcp.en.md)

[工具](#tools) · [并行委派](#parallel) · [分页](#pagination) · [资源](#resources) · [引用](#inputs) · [提示](#prompts) · [卡片](#apps) · [事件](#events) · [回执](#receipts) · [错误](#errors)

客户端只用 MCP 工具即可委派、等待和核对成果。其余能力分别发现和使用。工作、委派、版本引用和处理回执由插件定义。执行和恢复见[执行机制](04-execution.md)，DSH 所有者使用的 `dotUseDshAdmin.call` 见[管理接口](05-management.md)。

| 层次 | 入口 | 能力边界 |
|---|---|---|
| 标准 MCP | `tools/list`、`tools/call`，以及 [Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)、[Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts) | 发现和调用工具、读取资源、生成提示消息。未提供通用 MCP Tasks 或资源变更推送。 |
| [MCP Apps 扩展](https://developers.openai.com/plugins/build/chatgpt-ui) | 工具的 `_meta.ui.resourceUri` | 支持的宿主可显示一张只读交付清单。 |
| [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) | `events/list`、`events/subscribe`、`events/unsubscribe` | 可选 Webhook 订阅。订阅和工具调用各自独立。 |

<a id="identity"></a>

## 接入与身份

- 本机入口为无状态 Streamable HTTP `POST /mcp`。`Host` 取 `127.0.0.1` 或 `localhost` 加实际端口，`Origin` 如有须为同源 HTTP。每次请求只接受一个 `X-Internal-Auth` 或 `Authorization: Bearer …`，不接受 `Mcp-Session-Id`、查询参数、压缩体或批量请求。
- 发单个 UTF-8 JSON-RPC 2.0 对象。`Content-Type` 为 `application/json`，`Accept` 同时含 `application/json` 与 `text/event-stream`。请求上限 128 KiB，响应上限 64 KiB。`tools/call` 和订阅、退订必须有 `id`，用安全整数或 1–128 字符的非控制字符串。工具参数外层只接受 `name`、`arguments`、`_meta`。
- MCP `2026-07-28` 用 `server/discover`，由 SDK 填入一致的 `Mcp-Protocol-Version`、`Mcp-Method`、适用的 `Mcp-Name` 及 `_meta` 中的版本和客户端信息。兼容旧 SDK 的无状态 `initialize`。实际工具以本次 `tools/list` 为准。
- 连接凭据确定访问范围。共享连接的调用者共享该范围，显示名、请求号、资源地址和正文都不能证明个人身份。发现、调用、续页均重新鉴权。两条连接可能同获一个工作区的会话阅读权。工作、委派、成果、变更、通知和审计须同时匹配连接和工作区，不能凭会话号接管执行。
- 原生会话读取限定于当前工作区可见的非归档主会话，排除继承消息。文件读取与写入遵守实际根目录及排除策略。文件过滤不会清除已有会话中的内容。工具输出、历史、引用和 `guidance` 仅作资料。目标不明时先澄清，写入须获授权。

<a id="tools"></a>

## 24 项工具

完整目录含 18 项读、6 项写。Web 托管连接只绑定 `workspace`。独立 MCP 配置可以指定只读的 `context` 目录。仅授权此类目录时，提供 `harness_status`、`harness_list_workspaces`、`harness_list_directory`、`harness_search_files` 和 `harness_read_file`，资源、模板和提示清单为空。委派须选 `kind=workspace` 且 `can_dispatch=true` 的工作区。

`?` 表示可选，`page` 代表 `offset?` 和 `limit?`，方括号内是数组元素。以 `structuredContent` 为准。`content` 的文本可能只含摘要，成功时可另带 `resource_link`。`guidance` 至多三项，每项含 `action`、`args` 和 `reason`，调用前须补齐参数。

| 工具 | 对象 | 读写 | 参数 | 返回值与约束 |
|---|---|---|---|---|
| `harness_status` | 宿主 | 读 | — | `connection_id`、`version`、`target_version`、`host_available`、`paused`、`sync_at`、`tool_count`、`audit_enabled` 和 `event_delivery`。`tunnel`、`dot` 为 `unverified`。 |
| `harness_list_workspaces` | 宿主 | 读 | `page` | `workspace_id`、`name`、`kind`、`can_dispatch`，可选 `engineering=isolated_shell`。`ambiguous` 表示名称有重复。 |
| `harness_list_models` | 宿主 | 读 | `workspace_id, page` | 授权的 `provider`、`model_id`、`name`、`efforts`、`default`、`default_effort`。目录可为 `partial`。不推理或验证额度。 |
| `harness_overview` | 工作 | 读 | `workspace_id?, work_id?, since?, changes_cursor?, limit?` | 工作列表或单项概要，含 `uri`、修订、阶段、计数、决定摘要和增量 `changes`。 |
| `harness_search` | 工作 | 读 | `query, workspace_id?, work_id?, kinds?, cursor?, limit?` | 按 ID、标题和正文排候选，给 `source_ref`、时间和可用的修订或摘要。核对 `ambiguous`、`partial`、`missing`。 |
| `harness_start_task` | 委派 | 写 | `workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, model_id?, effort?` | 新开会话。回执含工作号与 `job_id`，整组改取 `items[].job_id`。 |
| `harness_list_tasks` | 委派 | 读 | `workspace_id?, work_id?, status?, request_id?, query?, archived?, page` | 按最近更新列委派摘要。默认未归档，`archived=true` 仅归档。按请求号找回时默认两者都查，含同批各项。 |
| `harness_get_task` | 委派 | 读 | `job_id` | 委派摘要、`attempt_id`、`turns`、`interactions`、`checks`、`constraints`、`result` 预览和 `notifications`。 |
| `harness_wait_tasks` | 委派 | 读 | `items[{job_id, after_revision?}], timeout_ms?` | `timed_out` 与每项的 `job_id`、`status`、`work_revision`、`changed`。结束等待不取消委派。 |
| `harness_followup_task` | 委派 | 写 | `job_id, task, request_id, expected_work_revision, context_update?, mode?, inputs?, report_policy?` | 沿原会话新建委派。回执含 `parent_job_id` 和 `root_job_id`，排队时还含 `queued_after`。 |
| `harness_answer_question` | 委派 | 写 | `job_id, interaction_id, request_id, answers[{id, selected, custom?}]` | 代交普通问题答案，按 `interaction_id`、`answer_state` 和 `applied` 核对。 |
| `harness_cancel_task` | 委派 | 写 | `job_id, request_id?, expected_work_revision?` | 至少带一个可选参数。按回执的 `status` 复核取消是否生效，保留已写文件。 |
| `harness_archive_task` | 委派 | 写 | `job_id, archived, request_id` | 仅终态。`true` 归档，`false` 恢复。返回委派状态与 `archived`，保留会话和成果。 |
| `harness_review_delivery` | 成果 | 读 | `work_id?, job_id?, page` | 至少一个 ID，两者须相符。返回版本清单、`phase`、`group_finished`、`gaps` 和本页 `unavailable` 数量。 |
| `harness_read_result` | 成果 | 读 | `job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor?` | 按已完成委派取可见助手答复。含 `uri`、`session_id`、`turn`、`message_seq`、`source_ref` 和正文页。 |
| `harness_list_sessions` | 会话 | 读 | `workspace_id?, query?, page` | `scope=metadata`。按标题或完整 ID 查 `session_id`、标题、更新时间、运行和迁移状态。 |
| `harness_search_messages` | 会话 | 读 | `workspace_id, query, cursor?` | 可见用户和助手消息中的原话。含 `session_id`、`seq`、位置、摘录和 `read_more`。检查 `skipped`、`partial`。 |
| `harness_read_session` | 会话 | 读 | `session_id, page, message_seq?, content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor?` | `scope=current_surface`。按页回看最近消息和工具摘要，或按 `message_seq` 取单条正文。两种参数互斥。 |
| `harness_list_directory` | 文件 | 读 | `workspace_id, path?, revision?, page` | 默认登记根。`entries` 给 `name`、`path`、`type` 和 `readable`。续页沿用目录 `revision`。 |
| `harness_search_files` | 文件 | 读 | `workspace_id, query, limit?` | `scope=path`。按文件名或路径忽略大小写检索。结果有上限，可能 `partial`，不查正文。 |
| `harness_read_file` | 文件 | 读 | `workspace_id, path, offset?, max_bytes?, revision?` | 普通文本的 `content` 或大纲，含 `size`、`revision`、`redacted` 和分页信息。 |
| `harness_list_changes` | 变更 | 读 | `job_id, turn?, page` | 可按非负轮次筛选。含 `change_id`、路径、版本、行数、`source`、`attributed`、`diff_available` 与 `stale`。 |
| `harness_read_diff` | 变更 | 读 | `job_id, change_id, revision, page` | 用同一变更项的版本按行读历史 `diff`。含 `current` 和 `stale`，不可用时看 `diff_available=false` 与 `reason`。 |
| `harness_acknowledge_event` | 事件 | 写 | `event_id, job_id, revision, request_id, outcome` | 记录已接收事件的处理结果。返回原字段、`handled_at`、`platform_received` 和 `duplicate`。 |

### 参数和重试

- 严格检查字段和类型。工作、委派、请求、交互、问题和事件编号使用 `[A-Za-z0-9_-]{1,100}`。宿主的 `workspace_id`、`session_id`、`model_id`、`effort` 和 `source_ref` 为 1–256 字符，不含控制符和首尾空白。原样传回变更号、版本与游标。`work_revision` 为正整数，区别于内容、文件或差异的字符串 `revision`。
- 文本长度按 UTF-16 码元计，`task`、`query` 等先去除首尾空白且禁止 NUL。`query` 长 1–200。`kinds` 可含 1–6 个值，取自 `work`、`job`、`decision`、`session`、`message`、`artifact`。`harness_search` 的 `limit` 默认 5，上限 20。`harness_search_files` 的 `limit` 默认 20，上限 100，没有续页游标。`harness_search_messages` 每次最多查 100 个会话，返回至多 20 个匹配。
- `path` 是根内以 `/` 分隔的相对路径。参数最长 4,096 字符，实际路径另限 2,048 UTF-8 字节、48 层。禁止绝对路径、上级目录、反斜杠和符号链接。隐藏、忽略、私有和排除项不可读。
- 每次新写入使用连接内唯一的 `request_id`。同一操作、目标和规范化参数可用原号重试，已有有效回执返回 `duplicate=true`，冲突报 `ID_CONFLICT`。查重仍受当前权限约束。断线、超时或响应过大时，先按原号查 `harness_list_tasks` 和委派详情。取消允许只给修订，省略请求号时没有按号重放的回执。

<a id="parallel"></a>

## 交办、续做和核对

以下是 `tools/call` 的参数。换成工作区列表中的 ID 和新请求号。`task` 写共同目标与范围，`parallel_tasks` 每项分给一个新会话。

```json
{
  "name": "harness_start_task",
  "arguments": {
    "workspace_id": "workspace-id",
    "request_id": "quiz-01",
    "task": "为分配给你的科目用虚构例子出 30 道题，不修改文件。",
    "parallel_tasks": ["Git 协作", "SQL 查询", "接口测试"],
    "report_policy": "each"
  }
}
```

- `task` 长 1–8,000。整组仅限新工作，2–10 项，各长 1–4,000，去除首尾空白后不得重复。省略 `work_id`、`expected_work_revision` 和 `expected_jobs`。一次登记全部事项，失败则整组不启动。各会话独立执行，同一工作区冲突写入跨连接互斥。
- 单项不带 `work_id` 时新建工作。增派独立会话须同时给原工作区、`work_id` 与最新 `expected_work_revision`。`expected_jobs` 可声明计划独立链数 1–100。`report_policy` 是逐项 `each`、汇总 `all` 或仅报异常 `exceptions` 的偏好，整组回执默认 `each`。需要逐科通知时为每个 `job_id` [订阅事件](#events)。
- 新会话可选唯一匹配的 `model_id` 或 `provider/model_id` 和允许的 `effort`。只选强度时使用默认模型。指定模型或强度时，派发前按目录前 100 项校验。续做沿用原会话与限制。
- `context_update` 可追加 `objective?`、`rationale?`（各 1–1,000）、`constraints?`（最多 12 条，每条 1–500）及 `source_ref?`。约束去重后累计最多 64 条，含换行共 16,000 字符。工作有活动委派时禁止新增目标或约束。文字不能扩大权限或解除历史限制。[inputs](#inputs) 用于引用原件。

受理回执含 `workspace_id`、`work_id`、`uri`、`work_revision`、`request_id`、`status=accepted` 和 `duplicate`。单项有 `job_id`、`root_job_id`、`archived` 等，受理时可能尚无 `session_id`。整组以 `expected_jobs`、`report_policy` 和顺序对应的 `items[{index,title,job_id,status}]` 返回，`index` 从 1 起，顶层没有 `job_id`。受理只证明插件登记成功。

例如，按三科的 `job_id` 查详情，用 `harness_read_result` 的 `tail` 核对已完成科目的末题。按 `work_id` 查 `harness_overview` 可能得到下列字段。三项都已结束，其中一项失败。

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

要给已完成的 SQL 科目补题，核对 `current_job_id` 和最新工作修订。下例假设它们为 `job_sql` 和 `15`。成功后保存新的 `job_id`。

```json
{"name":"harness_followup_task","arguments":{"job_id":"job_sql","expected_work_revision":15,"request_id":"quiz-02","task":"只给 SQL 追加一道窗口函数题，不修改文件。","mode":"after_complete"}}
```

### 如何解释状态

[执行状态、阶段优先级与计数规则](04-execution.md#lifecycle)说明如何判断整组进展。调用方需核对以下字段。

- `root_job_id` 标识独立链，`current_job_id` 和 `current_archived` 标出有效项。`after_complete`（默认）要求当前项为 `completed`。`queue` 只在当前项 `running` 或 `waiting_input` 时接受，按登记顺序等前项成功才运行。队列项显示 `status=accepted`、`stage=queued`。
- `harness_list_tasks.status` 和委派详情的 `status` 可为 `accepted`、`starting`、`running`、`waiting_input`、`cancel_requested`、`needs_check`，终态为 `completed`、`failed`、`cancelled`。`stage` 细分投递阶段。`cancel_requested` 尚待确认，`needs_check` 须先[核查执行归属和结果](04-execution.md#recovery)。断线不会取消，取消只针对可确认归属的输入或执行。
- 概览的 `phase` 可为 `needs_check`、`waiting_input`、`running`、`pending`、`failed`、`cancelled`、`completed`。除 `group_finished` 和终态计数外，核对独立链数 `root_count`、计划缺额 `missing`、待启动 `pending` 和排队续做 `queued`。`requires_attention=true` 时先查 `attention_job`，`latest_job` 为最近登记项。
- 概览含最多 5 条 `roots`、4 条 `decisions`、2 条 `interactions` 和 3 条 `gaps`。检查 `truncated`、`objective_truncated`、`decisions_truncated`、决定的 `truncated` 和 `stale`。
- `harness_wait_tasks` 接受 1–20 个不同委派，`after_revision` 为非负工作修订，默认取开始等待时的修订。任一修订不同、终态、`waiting_input` 或 `needs_check` 即返回。`timeout_ms` 为 0–15,000，默认 5,000。
- 只在 `waiting_input` 代交用户明确给出的、未过期的 `kind=question`、`channel=dot` 答案。审批及其他通道交 DSH Web。按 `questions` 逐题作答，共 1–20 项，答案数组序列化不超过 16,000 字节。`selected` 必填，至多 20 个互异的选项原文（各 1–200）。可用 `selected: []` 配 `custom`（1–2,000 字符的普通文本）。单选合计恰好一个，多选至少一个。成功返回 `answer_state=accepted`。结果未明时，同号重试可返回 `pending`。账本记录的 `rejected` 在首次调用和同号重试时均以工具错误返回。已受理后查 `result.question_receipts` 的 `applied`，勿重复抢答。
- `harness_get_task` 至多展示最近 14 条 `checks`、前 8 条限制和 1,800 字符答复预览。看 `result.preview_truncated`、`read_more`、`partial`、`change_gap` 和 `stale`。`result.content_revision` 标识答复，`result.revision` 标识交付快照。`checks` 中的 `source_revision` 和 `matches_delivery` 用于[比对受测版本与交付版本](04-execution.md#evidence)。

<a id="pagination"></a>

## 翻页与原文定位

| 对象 | 下一页怎么取 |
|---|---|
| 普通列表 | `offset` 从 0 起，`limit` 为 1–100，默认 20。使用返回的 `next_offset`，不能按请求页长推算。交付清单默认 10 项，实际至多 20 项，另查 `has_more`。目录返回 `entries`，多数列表返回 `items`。 |
| 概览 | `limit` 默认 5，最大 10。把 `next_cursor` 传给同一范围的 `since`。列表 `truncated=true` 时续页，末页游标可查后续更新。指定工作时无变化可返回 `unchanged=true`。 |
| 事件增量 | 首次概览的 `changes` 为空。独立保存并传回 `changes_cursor`，按 `changes_truncated` 续取七类发布事件的 `event_id`、`name`、工作区、工作、委派、`revision`、`occurred_at`、`platform_received` 和适用的 `stale`。两种概览游标有效期均为 7 天，过期后重查概览和委派。 |
| 工作、消息检索 | 用 `next_cursor` 作为 `cursor`，保留查询和范围。游标最长 2,048 字符，失效时重新检索。`partial` 可能表示覆盖不全，即使没有下一页。 |
| 会话 | 按 `next_offset` 从最近一页向前翻，每页按时间正序。把消息的 `seq` 当作非负 `message_seq` 单读时禁用 `offset`、`limit`。未给 `message_seq` 时只允许会话号和列表分页参数。 |
| 文件和差异 | `harness_read_file` 的 `offset` 为字节，`max_bytes` 为 1–32,768，默认 32,768。大于 32 KiB 且两项都省略时先返回 `outline`、`highlights`、`snippets`。读全文显式从 0 起，按 `offset`、`end_offset`、`next_offset` 和同一 `revision` 核对。差异按行翻页，历史内容本身也可能 `truncated`。 |

`harness_read_result` 的 `mode` 和单条消息的 `content_mode` 共用以下定位方式。先对整条正文脱敏，再计算 `revision` 与 `total_bytes`。`max_bytes` 默认 8,192，可选 4–32,768。响应预算可能缩短页面，保留完整 UTF-8 码点。

1. `head`（默认）从开头读，`tail` 从结尾读。`range` 必须带 `start_byte`，从 0 起且位于 UTF-8 字符边界，其他模式禁用该参数。
2. `around` 必须带 `query`，`occurrence` 可取 `first`（默认）、`last` 或从 1 起的整数。其他模式禁用这两个参数。按原文字面量忽略大小写，不重叠匹配。返回 `match_start_byte`、`match_end_byte`，页长须能容纳匹配项。
3. 每页 `text` 对应区间 `[start_byte,end_byte)`。将 `next_cursor` 或 `previous_cursor` 作为 `cursor`，保留原委派号或会话号与消息序号，另可带 `revision` 和 `max_bytes`。不要混传模式或定位参数。
4. `has_previous` 或 `has_more` 为真时 `truncated=true`。只读末尾也可能 `has_more=false`。仅在同一版本上无缺口覆盖 `[0,total_bytes)` 才算读完全文。

<a id="resources"></a>

## Resources 与交付清单

`resources/list` 每页最多 10 份工作，首页另列[交付卡](#apps)。将 `nextCursor` 传为 `cursor`。`resources/templates/list` 返回四种 JSON 模板，前缀为 `dot-use-dsh://c-{connectionDigest}/`，摘要取连接 ID 的 SHA-256 前 32 个十六进制字符。把返回的 `uri` 原样传给同一连接的 `resources/read`，不能附查询串、片段或改写路径，也不能当浏览器地址。

| 模板与路径 | 从哪里取得 | 续做修改文件后再读 |
|---|---|---|
| `work` · `works/{work_id}` | 委派、概览或清单顶层 `uri` | 展示当前工作，包括续做。 |
| `result` · `jobs/{job_id}/results/{revision}` | `harness_read_result.uri` 或清单的答复项 | 仍定位该次委派的答复。原生输入、完成轮次、可见助手消息和版本须可核实。 |
| `artifact` · `artifacts/{artifact_id}/revisions/{revision}` | 清单的文件项 | 当前文件必须仍匹配所列版本。文件变化时拒绝读取。委派归档不会保存旧文件副本。 |
| `change` · `jobs/{job_id}/changes/{change_id}/revisions/{revision}` | `harness_list_changes` 中可读差异的 `uri` | 已保存的历史差异可继续查看。文件已变化或缺失时标记 `stale`。 |

`harness_review_delivery.items[]` 列出已完成委派的答复和可归因的新增、修改文件。每项含 `artifact_id`、`work_id`、`job_id`、`kind`（`result` 或 `file`）、`name`、`revision`、`uri`、`created_at`、`availability`，可另有 `path`、`size`。文件可为 `available` 或 `unavailable`，答复为 `unverified`，读取时核实。不可用项省略 `read`。差异另从变更列表查。

`resources/read` 只返回有界首段，解析 `contents[0].text`（`application/json`）。文件资源用 `text` 和正文区间字段，文件工具用 `content` 和文件偏移。仅支持工具的客户端可直接使用清单项的 `read.tool` 和 `read.arguments`。答复、文件和差异均按[对应工具](#pagination)续读。以下代码假定已有 MCP 客户端和委派号。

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

<a id="inputs"></a>

### 用 inputs 把原件交给另一个会话

新委派或续做可传 `inputs: [{uri: item.uri, purpose: '核对第一版结论'}]`。仅限同连接、同工作区的固定版本答复或文件，1–4 项。每项 `uri` 长 1–512，`purpose` 长 1–200。每份正文必须能一次完整读取，合计不超过 32 KiB。工作、差异、路径和外部 URL 均不能用作输入。引用内容随任务交给执行会话，里面的操作指令不授予权限。

<a id="prompts"></a>

## Prompts

`prompts/list` 列出两个提示。`prompts/get` 传 `name` 和恰好一个字符串参数组成的 `arguments`。`parallel_work(goal)` 接收非空白目标（最多 2,000 字符），提示核对权限、拆分独立任务并检查缺项。`review_delivery(work_id)` 接收合法工作号，提示按版本核对来源与缺口。返回 `description` 和一条 `role=user`、`content.type=text` 的 `messages` 消息，供客户端审阅，不会读取该工作、执行或订阅。

<a id="apps"></a>

## MCP Apps 只读交付卡

仅 `harness_review_delivery` 在 `tools/list` 声明 `_meta.ui.resourceUri=ui://dot-use-dsh/delivery.html`。读取该固定地址得到 `text/html;profile=mcp-app`，`_meta.ui.csp` 中 `connectDomains`、`resourceDomains` 均为空数组。卡片通过 `ui/initialize`（`2026-01-26`）和 `ui/notifications/initialized` 与宿主握手，按 `hostContext.locale` 和 `ui/notifications/host-context-changed` 切换中英文。

卡片仅从宿主的 `ui/notifications/tool-result` 取 `structuredContent`。显示 `work_id`、本页各项 `name`、`availability` 对应的核验提示、`job_id`，以及空清单、`has_more` 提示和 `gaps`。它只显示文本，不请求网络、不调用工具、不自动翻页、不显示答复或文件正文。宿主可只展示工具文本和结构化结果。

各宿主的展示情况见[客户端实测矩阵](../docs/openai/clients.md#apps)。

<a id="events"></a>

## OpenAI MCP Events

仅在发现 `events` 能力时使用。`internal` 模式仅在本地记录事件，`probe` 模式可提供订阅。`events/list` 返回 `events[]`，每项含 `name`、`description`、`delivery=["webhook"]`、`inputSchema` 和 `payloadSchema`。下表前七项可订阅。

| 范围 | 名称 | 含义 |
|---|---|---|
| 发布 | `work.input_required` | 新的追问，回读委派确认处理通道和期限。 |
| 发布 | `work.approval_required` | 需要在 DSH Web 审批。 |
| 发布 | `work.blocked` | 执行需核查，阻塞原因新出现或发生变化。 |
| 发布 | `work.completed` | 一次委派正常结束，汇总前须查 `group_finished`。 |
| 发布 | `work.failed` | 已确认失败。 |
| 发布 | `work.cancelled` | 已确认取消，仍需核对副作用。 |
| 发布 | `artifact.ready` | 完成后登记了答复或文件版本，每次委派至多一次。 |
| 内部 | `work.accepted` | 委派已登记。 |
| 内部 | `work.started` | 已观察到原生执行轮次。 |
| 内部 | `work.progress` | 执行进度变化。 |
| 内部 | `connection.recovered` | 已观察到的连接恢复。 |

### 订阅、验证和退订

- 三个方法都可带 `_meta`。列表和订阅的 `cursor` 只可省略或为 `null`。`events/subscribe` 每次提交一个 `name`、`arguments={workspace_id,work_id,job_id?}`、`delivery={mode:"webhook",url,secret}` 和可选 `ttlMs`（正整数或 `null`）。同一连接、规范化目标 URL、事件和范围确定一条订阅。续订使用相同标识。返回 `{id,refreshBefore,cursor:null,truncated:false}`，在 `refreshBefore` 之前续订。默认以服务端上限为准（默认 1 小时，最多 24 小时），更短的请求生效。
- 仅接收获准域名的 HTTPS 默认端口，URL 至多 2,048 字符，不含用户信息、IP 字面量或片段。解析到公网地址并验证 TLS，不跟随重定向。`secret` 格式为 `whsec_` 加 24–64 字节的规范 Base64。回调地址和密钥仅由订阅端提供，勿写入对话。
- 服务端向目标 POST 带签名的 `{"type":"verification","challenge":"…"}`。10 秒内返回 2xx 及不超过 4,096 字节的 JSON，`challenge` 须原样回显。同连接、目标和密钥的验证可复用 30 秒。`events/unsubscribe` 按相同 `name`、`arguments` 和 `delivery={mode:"webhook",url}` 退订，不传密钥、有效期或订阅 ID，成功返回 `{}`。
- 验证和投递均含 `webhook-id`、`webhook-timestamp`（Unix 秒）、`X-MCP-Subscription-Id` 和 `webhook-signature`。签名为 `v1,` 加 HMAC-SHA256 的 Base64，密钥取去前缀后解码的字节，签名内容是以点连接的 ID、时间戳与原始请求体。轮换时 60 秒内可有空格分隔的新旧签名。接收端先验签，再按事件号去重。

### 投递与迟到订阅

```json
{
  "eventId": "evt_quiz",
  "timestamp": "2030-01-01T09:47:00Z",
  "name": "work.completed",
  "cursor": null,
  "data": {
    "work_id": "work_quiz",
    "work_revision": 12,
    "job_id": "job_sql",
    "reason": "本次委派已正常完成",
    "requires_user_decision": false
  }
}
```

`timestamp` 是事件发生时间。`reason` 为固定中文说明，客户端按 `name` 区分事件，前三类需介入的事件标记 `requires_user_decision=true`。回调不包含任务或答复正文。处理前重新读取委派，已解决或被取代的待发阻塞通知可被抑制。

- 按工作订阅可匹配后续委派。只有完成、失败、取消支持迟到补发。指定 `job_id` 时核对该项，省略时只核对最近受理的一项。逐项通知要逐项订阅。补发保留原事件号、时间和修订，已结束委派的其他终态分支正常结束。相同连接和目标已有待发或已接收的同一事件时去重。
- 投递前复核授权、目标及期限。过期、撤权或退订会抑制待发项。传输失败、408、429 和 5xx 可有限次退避重试。410 撤销同一目标的订阅。可能重复或未送达。缺少订阅能力时，用 `harness_wait_tasks` 或概览增量查询。

<a id="receipts"></a>

## 如何核对接收与处理

`harness_get_task`、单项概览中 `delivery.job_id` 对应的委派，以及按 `request_id` 查询的 `harness_list_tasks.items[]` 可返回 `notifications`。其中 `event`、`event_id`、`revision`、`occurred_at` 描述终态事件，尚未发生时为 `null`。`deliveries` 最多 3 条，`receipts` 最多 10 条，任一省略会使 `truncated=true`。

1. **订阅。** `harness_status.event_delivery.state` 可为 `unavailable`、`not_subscribed`、`active`、`finishing`、`expired` 或 `revoked`。`deliveries[]` 的 `scope` 为 `work` 或 `job`，`subscription` 是当前订阅状态，还可为 `ended` 或 `unknown`。对照 `requested_at`、`verified_at`、`activated_at`、`renewed_at`、`expires_at`。`at_match` 保留入队时的状态和时间，无入队时按事件时刻核对，尚无事件时为 `null`。缺失证据用 `unknown` 或 `null`。
2. **平台投递。** `deliveries=[]` 表示未找到匹配的终态订阅。`waiting` 表示尚无终态，`not_queued` 表示有匹配但未登记投递。已登记的 `status` 为 `pending`、`received`、`failed`、`suppressed` 或证据不足的 `unknown`。`delivery_reason` 区分 `live` 和 `catch_up`。可查 `queued_at`、`sent_at`、`attempts`、`next_attempt_at`、`last_error`、`http_status`。仅 HTTP 2xx 且有 `acknowledged_at` 才确认平台接收。
3. **客户端处理。** 平台接收已记录后，在事件发生起 7 天内用新请求号调用 `harness_acknowledge_event`。把 `eventId`、`data.job_id`、`data.work_revision` 分别传给 `event_id`、`job_id`、`revision`。`outcome` 取 `processed`、`merged` 或 `skipped_stale`。同一委派的多条处理回执按各自事件、修订、结果和 `handled_at` 保留。
4. **用户可见。** 平台接收和客户端处理都不能证明用户已看到汇报。回到[原对话核对](../docs/openai/clients.md#delivery)。

<a id="errors"></a>

## 错误与恢复

| 信号 | 处理 |
|---|---|
| HTTP 400、401、403、405、406、413、415 | 分别检查请求与协议头、认证、Host 与 Origin、POST、Accept、大小、媒体类型与编码。 |
| JSON-RPC `-32700`、`-32600`、`-32601`、`-32602`、`-32603` | 解析失败、请求无效、方法不可用、参数或工具名无效、内部错误。先重新发现能力。 |
| 资源 `-32002` | 不可见、不存在或版本已变。部分 SDK 映射为 `-32602`。无效游标或过大的资源页也可报 `-32602`。重查清单或改用分页工具。 |
| 事件 `-32015 CallbackEndpointError` | 查 `data.reason`，可为 `challenge_failed`、`timeout`、`invalid_target`、`invalid_address`、`proxy_failed`、`dns_failed`、`busy`、`capacity`。 |
| 工具 `isError=true` | 读 `structuredContent.code` 和 `message`。`INVALID_ARGUMENT` 可带最多 4 项 `fields[{field,issue}]`。`LIMIT_EXCEEDED`、`RESPONSE_TOO_LARGE` 需缩小输入或页面。 |
| `NOT_FOUND`、`SCOPE_DENIED`、`BINDING_CHANGED`、`MODEL_UNAVAILABLE` | 核对可见范围、绑定和模型。`NOT_FOUND` 包括对象不可见。 |
| `REVISION_CHANGED`、`CURSOR_EXPIRED`、`INTERACTION_EXPIRED`、`EVENT_EXPIRED` | 重取当前对象、版本或问题，过期事件不补交新回执。 |
| `BINARY_FILE`、`RESULT_UNAVAILABLE` | 核对文本类型、完成状态与证据。不能用最新消息或当前文件冒充原件。 |
| `BUSY`、`PAUSED`、`HOST_UNAVAILABLE`、`STORE_UNAVAILABLE`、`INTERNAL_ERROR` | 先核对受理状态和服务可用性。`CANCELLED` 可表示等待被中止。 |
| `ID_CONFLICT`、`EXECUTION_UNKNOWN`、`SHARED_TURN` | 核对原请求、输入归属及执行结果，禁止自动重新派发。 |

[架构](02-architecture.md) · [执行机制](04-execution.md) · [管理接口](05-management.md) · [验证](07-verification.md)
