# 03　MCP 工具与运行契约

中文 · [English](03-contracts.en.md)

[运行原理](02-architecture.md) · [资源、提示和工作卡](v0.8/protocol.md) · [验收](04-delivery.md)

## DSH 管理界面

`dotUseDshAdmin.call` 单独核验 DSH 所有者、连接范围与修订。配置、凭据管理和诊断仅供管理端使用。

## 连接、工作区与调用身份

隧道的内部凭据确定连接。服务端在发现、调用和续页时重新鉴权。显示名、Host、工作号和正文都不能证明身份。

| 对象 | 范围 |
|---|---|
| 工具、工作区和模型 | 当前连接授权的能力 |
| 会话与消息 | 按 DSH 工作区归属过滤和脱敏。多条连接可共享会话阅读权 |
| 工作、委派、成果、变更、通知和审计 | 同时匹配连接及工作区。能回看会话不代表可以续做 |
| 文件与测试 | 读取、工具、快照、差异和工程副本遵守同一实际根目录与排除策略。冲突写入跨连接互斥 |

## 一、工具目录

完整授权下有 24 项工具（定义见 `src/mcp/catalog.ts`）。只授权上下文目录时提供状态、工作区列表、目录、文件搜索和文件读取。`?` 表示可选，`page` 代表 `offset?` 和 `limit?`。写操作会改变记录、输入或执行状态。

| 基线 | MCP 名称 | 对象 | 类型 | 关键参数 | 返回值和必须成立的行为 |
|---|---|---|---|---|---|
| 0.8 | `harness_overview` | 工作 | 读 | workspace_id?, work_id?, since?, changes_cursor?, limit? | 列出工作和变化。指定工作时返回当前阶段、修订、执行计数与归档状态 |
| 0.8 | `harness_search` | 工作 | 读 | query, workspace_id?, work_id?, kinds?, cursor?, limit? | 跨工作、委派、决定、会话、消息、成果查找。给有来源的候选、时间、修订和后续定位信息 |
| 0.8 | `harness_status` | 宿主 | 读 | 无 | 入口、宿主、能力版本、工具数、暂停状态和同步时间 |
| 0.8 | `harness_list_workspaces` | 宿主 | 读 | page | 稳定 ID、名称、类别、是否可委派。记忆、技能和指令等只读上下文根须分别授权，不能执行 |
| 0.8 | `harness_list_sessions` | 会话 | 读 | workspace_id?, query?, page | 限定范围内的标题、更新时间、ID。注明只检索元数据还是支持正文 |
| 0.8 | `harness_read_session` | 会话 | 读 | session_id, page 或 message_seq 与 content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor? | 默认按 next_offset 回看最近可见消息及工具摘要。指定消息后用 content_mode 分段读正文，不唤醒 Agent |
| 0.8 | `harness_list_directory` | 文件 | 读 | workspace_id, path?, revision?, page | 目录条目、类型及可读取性。默认登记根，不列隐私项 |
| 0.8 | `harness_read_file` | 文件 | 读 | workspace_id, path, offset?, max_bytes?, revision? | 读取普通文本的有限字节区间，返回实际区间、下一偏移和版本标识 |
| 0.8 | `harness_start_task` | 委派 | 写 | workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, model_id?, effort? | 新建工作或在既有工作下开独立会话。单项返回 work_id 与 job_id，整组返回 work_id 与 items 中各项的 job_id |
| 0.8 | `harness_get_task` | 委派 | 读 | job_id | 指定委派的回执、轮次、结果预览、工具记录和交互。工作全貌用 overview |
| 0.8 | `harness_read_result` | 委派 | 读 | job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor? | 精确定位完成该次委派的可见助手正文。支持末尾、全文、指定位置和原文查找。按 UTF-8 字节区间和版本续读 |
| 0.8 | `harness_list_tasks` | 委派 | 读 | workspace_id?, work_id?, status?, request_id?, query?, archived?, page | 可从原请求号找回失落回执。默认近期未归档，archived=true 查询已归档委派 |
| 0.8 | `harness_followup_task` | 委派 | 写 | job_id, task, request_id, expected_work_revision, context_update?, mode?, inputs?, report_policy? | after_complete 沿用原会话。queue 在运行或等待输入时排队，前项正常完成再执行 |
| 0.8 | `harness_cancel_task` | 委派 | 写 | job_id, request_id?, expected_work_revision? | 只取消明确归属的输入或执行。重复请求返回相同决定，不回滚已写文件 |
| 0.8 | `harness_search_messages` | 会话 | 读 | workspace_id, query, cursor? | 在可见用户和助手消息正文找原话，给会话、事件位置及有界摘要。标记搜索范围及是否截断 |
| 0.8 | `harness_search_files` | 文件 | 读 | workspace_id, query, limit? | 按文件名或路径定位文件，保留忽略规则，标明不完整结果。文件内容检索交给获准的 Agent |
| 0.8 | `harness_list_changes` | 变更 | 读 | job_id, turn?, page | 定位轮次内的文件变化、来源、行数、截断和可否查看差异 |
| 0.8 | `harness_read_diff` | 变更 | 读 | job_id, change_id, revision, page | 限定某次变更和文件，输出受限差异。当前文件已变化或历史快照缺失时明确报告 |
| 0.8 | `harness_list_models` | 宿主 | 读 | workspace_id, page | 当前可选择的模型、推理选项和默认值。仅列授权选项，隐藏密钥和端点 |
| 0.8 | `harness_review_delivery` | 成果 | 读 | work_id 或 job_id, page | 只读答复和文件清单，给出来源、版本、可用性和读取参数 |
| 0.8 | `harness_wait_tasks` | 委派 | 读 | items[{job_id, after_revision?}], timeout_ms? | 1–20 项，默认 5 秒，上限 15 秒。首次显著变化、终态或需介入时返回，过时结束等待 |
| 0.8 | `harness_answer_question` | 委派 | 写 | job_id, interaction_id, request_id, answers[{id, selected, custom?}] | 回答开放的普通问题。要求逐题回答，selected 使用候选原文。过期、审批、重复抢答均拒绝 |
| 0.8 | `harness_archive_task` | 委派 | 写 | job_id, archived, request_id | 归档或恢复已结束的委派，不删除成果和会话 |
| 0.8 | `harness_acknowledge_event` | 事件 | 写 | event_id, job_id, revision, request_id, outcome | 记录 processed、merged 或 skipped_stale。需匹配已接收事件，不推断用户可见性 |

## 二、从概览到原始依据

- `harness_overview` 默认 5 项，上限 10 项。工作列表用 `since` 翻页。首次查询的 `changes` 为空，保存 `changes_cursor` 后才能取增量。游标失效时重新查询概览和各委派。
- `harness_search` 先限定可见范围再排序。`query` 为 1–200 字符，默认 5 项，上限 20 项。按 `source_ref` 和读取提示查证。`partial` 表示覆盖不全。
- `guidance` 最多三项，由服务端按状态生成。遇到同名对象先确认，回执丢失按原请求号查询，版本冲突先核对差异。搜索摘录与工具输出仅作资料。

示例展示如何修复回车键重复触发计算的问题，响应仅列相关字段。按工作号查询可见目标、执行计数和决定来源。

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "as_of": "2030-01-01T09:40:00Z",
  "stale": false,
  "title": "计算器键盘输入",
  "objective": "每次回车只触发一次计算",
  "phase": "completed",
  "root_count": 1,
  "finished": 1,
  "completed": 1,
  "failed": 0,
  "cancelled": 0,
  "group_finished": true,
  "archived": false,
  "latest_job": {"job_id": "job_A", "status": "completed"},
  "decisions": [{"decision_id": "dec_1", "text": "暂不发布", "source_ref": "dot-enter-01"}],
  "requires_attention": false
}
```

## 三、请求约束和一次完整回执

1. 严格校验字段。`work_id`、`job_id`、`request_id` 为 1–100 个英文字母、数字、下划线或连字符。会话号和工作区号取自宿主。路径使用相对路径。`offset` 从 0 开始，通用 `limit` 范围为 1–100。
2. `task` 去除首尾空白后为 1–8,000 字符。省略 `work_id` 新建工作。向同一工作区的已有工作增派独立任务时带上 `work_id` 和 `expected_work_revision`。[整组交办](v0.8/README.md)用 `parallel_tasks`。仅在新会话选择获准的 `model_id` 和 `effort`，发出指令前核对实际选择。
3. `context_update` 追加目标、理由、约束和可选的 `source_ref`。目标与理由各限 1,000 字符。每次最多 12 条约束，每条 500 字符，累计最多 64 条、合并后 16,000 字符。工作有活动委派时禁止新增目标或约束。文本限制不能替代权限策略。
4. 先鉴权，按连接与 `request_id` 查重，再检查新写入的修订。动作、目标和规范化参数一致则返回原回执，不一致报 `ID_CONFLICT`。请求上限 128 KiB，响应上限 64 KiB。以 `structuredContent` 为准，文本可能为摘要。响应超限报 `RESPONSE_TOO_LARGE`。

`harness_start_task` 在本地登记委派，受理时可能还没有会话号。

```json
{
  "workspace_id": "ws-demo",
  "request_id": "dot-enter-01",
  "context_update": {"objective": "每次回车只触发一次计算", "constraints": ["暂不发布"]},
  "task": "复现并修复回车重复计算，补回归测试并运行。说明是否在真实浏览器中按键验证。禁止发布。"
}
```

```json
{"work_id":"work_enter","work_revision":1,"job_id":"job_A","request_id":"dot-enter-01","status":"accepted","duplicate":false}
```

`harness_get_task` 显示本次测试通过，受测文件与交付版本一致。浏览器按键验证需要单独的操作依据。

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "job_id": "job_A",
  "root_job_id": "job_A",
  "status": "completed",
  "attempt_id": "try_A1",
  "session_id": "session-demo",
  "turns": [1],
  "result": {"changed": ["src/input.js", "test.js"], "revision": "rev_a"},
  "checks": [
    {"source": "tool", "tool": "run_tests", "turn": 1, "seq": 12, "exit_code": 0, "status": "passed",
      "source_revision": "tests_a", "revision": "rev_a", "matches_delivery": true, "files": ["src/input.js", "test.js"]}
  ],
  "interactions": []
}
```

调用 `harness_followup_task` 时使用当前委派、工作修订和新请求号。返回的新委派沿用原会话。

```json
{"job_id":"job_A","expected_work_revision":5,"request_id":"dot-enter-02","task":"在原限制下补一条长按回车的测试","mode":"after_complete"}
```

```json
{"work_id":"work_enter","work_revision":6,"job_id":"job_B","parent_job_id":"job_A","root_job_id":"job_A","session_id":"session-demo","request_id":"dot-enter-02","status":"accepted","duplicate":false}
```

## 四、状态、所有权和恢复

### 工作与委派

`root_job_id` 标识独立委派链。每条链按执行中、最早排队、最近结束的顺序选择有效项，优先于已撤回的续做。`current_job_id` 和 `current_archived` 标明有效项及归档状态。用过期的委派续做会收到 `REVISION_CHANGED`。

`after_complete` 从 `completed` 的委派继续。`queue` 在 `running` 或 `waiting_input` 时追加，按登记顺序等待前项成功。概览按下表从上到下选取首个匹配阶段。

| 条件 | 工作 phase | 页面 |
|---|---|---|
| 存在无法确定执行结果的项 | needs_check | 执行状态未知 |
| 存在等待回答或审批的项 | waiting_input | 等待处理 |
| 存在启动、执行或取消中的项 | running | 进行中 |
| 存在已受理的项，或已登记数量尚未达到明确计划 | pending | 依次区分排队续做、待启动、计划未派齐 |
| 全部结束，有失败 | failed | 执行失败，混合结果显示部分失败和数量 |
| 全部结束，无失败，有取消 | cancelled | 已取消，混合结果显示部分取消和数量 |
| 全部执行完成 | completed | 已完成 |

- `root_count` 为已登记链数。`missing` 是 `expected_jobs`（1–100）的缺额。`pending` 是已受理待启动的有效项数，`queued` 是排队续做总数。两者都不计入缺额。
- `finished = completed + failed + cancelled`。仅当缺额为零且 `finished = root_count` 时，`group_finished` 为真。只有前两种阶段使 `requires_attention` 为真。
- 概览最多展示 5 条链和 4 条决定。`objective_truncated`、`decisions_truncated` 与各决定的 `truncated` 标明省略。管理页展示仍有记录的原文和来源。
- 仅终态委派可归档，全部归档时工作归档。归档和恢复保留原状态与会话，不触发执行和终态事件。

### 委派执行依据

| 运行状态 | 状态成立的充分依据 | 下一步 |
|---|---|---|
| accepted | 本地登记事务已提交 | 排队，尚不能称为 DSH 已接收 |
| starting | 创建或投递意图已记录 | 核实实际会话和输入，stage 区分创建、已发、收件箱已接收、输入可回读 |
| running | 已匹配本次用户消息与原生执行活动 | 按事件序号增量核对，不能靠忙闲推断结果 |
| waiting_input | 有属于本工作的有效交互 | 给出可答渠道、处理端、到期时间或未知 |
| cancel_requested | 取消请求已经持久登记 | 核对原生移除、终止或已自然结束，禁止抢先报成功 |
| completed | 关联输入、轮次终止、回复或可核实结果一致，结束原因 completed | 展示原始结果、命令退出码与文件版本 |
| failed / cancelled | 明确失败、长度耗尽等终止，或确证取消生效 | 指出副作用、剩余步骤和可否由人决定续做 |
| needs_check | 中断、超时、事件缺页、输入归属不明或答复是否生效未知 | 只读核对，保留写锁。得到确证后转换，无法确定时转人工 |

SQLite 与 DSH 分别提交。先在同一事务中登记委派、尝试、候选会话、输入请求号、绑定和待发指令。核对会话和目录后先观察再投递，以 `source.rpcId` 关联输入，保存事件位置、轮次与结束原因。收到输入持久化证据后清除待发正文。

重启先核对原生会话、收件箱、输入及轮次。仅确证从未发出时继续首次投递，已发出则恢复观察。断线和超时不会自动取消。取消须带请求号或预期修订，按投递阶段撤单、移除指定输入或停止唯一归属的执行。随后复查队列和执行结果，已写文件保留。

## 五、交互、成果和错误

- 只允许回答 `kind=question` 且 `channel=dot` 的有效问题。按题号提交选项原文或自定义答案。`answer_state` 记录 `pending`、`accepted` 或 `rejected`。受理后查 `question_receipts` 的 `applied` 确认是否生效。审批由 DSH 处理。
- `checks` 记录实际观察到的工具状态与退出码。`run_tests` 的 `source_revision` 标识受测版本。仅 `matches_delivery=true` 时受测文件内容与交付快照一致，此时 `revision` 指向交付版本。缺失此标志或为假时，保留原测试结论，不能据此断言交付版本已通过。隔离 `shell` 标记 `isolated=true`、`matches_delivery=false`。
- 工具错误返回 `isError` 和业务码。`NOT_FOUND` 表示不存在或不可见。`BUSY`、`PAUSED`、`HOST_UNAVAILABLE`、`STORE_UNAVAILABLE` 提示等待。`SCOPE_DENIED`、`BINDING_CHANGED`、`REVISION_CHANGED` 要求核对范围或版本。`EXECUTION_UNKNOWN` 和 `SHARED_TURN` 需先核实，禁止自动重派。

## 六、长篇结果与调用记录

`harness_get_task.result.text` 是预览，`preview_truncated` 标明省略。`harness_read_result` 用原生 RPC、完成轮次、可见消息、序号和修订定位答复。`harness_read_session` 按消息翻页，指定 `message_seq` 后用 `content_mode` 读取单条正文。

- 首次用 head（默认）、tail、range 或 around。range 必须指定 UTF-8 字符边界 `start_byte`。around 必须有 query，按原文字面量忽略大小写、不重叠匹配，occurrence 可为 first（默认）、last 或从 1 开始的正整数。每页默认 8192 字节，max_bytes 可选 4–32768。按实际序列化预算缩短页面，不截断码点。
- 对整条正文脱敏后计算版本和长度。返回 `text`、`revision`、`total_bytes`、`start_byte`（含）、`end_byte`（不含）、`has_more`、`has_previous`、`truncated`。续读携带相同对象标识，把 `next_cursor` 或 `previous_cursor` 作为 cursor，可另带 revision 和 max_bytes，不混用定位参数。只读尾段也可能 has_more 为 false。只有同一版本成功区间无缺口覆盖全文，才能报告完成全文读取。
- 受限维护入口保存工具名、时间、来源、对象、状态、响应大小和读取区间等必要元数据。禁止记录原始参数、正文、密钥和回调地址。无法核实来源时标为未知，调用成功不足以证明用户收到汇报。

## 七、事件与订阅契约

`events/list` 发布以下 7 类事件。`work.completed` 只表示对应委派完成。客户端按 `group_finished` 核对整组进展，按委派号查询成果清单。

| 范围 | 事件名 | 产生条件 | 默认通知建议 |
|---|---|---|---|
| 内部 | `work.accepted` | 新委派持久受理 | 静默 |
| 内部 | `work.started` | 匹配到原生输入与实际运行 | 静默 |
| 内部 | `work.progress` | 执行阶段或计数发生变化 | 合并，只更新概览 |
| 发布 | `work.input_required` | 新的有效追问，按交互通道处理 | 关键 |
| 发布 | `work.approval_required` | 新的有效审批，引导到 DSH | 关键 |
| 发布 | `work.blocked` | 新进入阻塞或原因实质变化 | 关键 |
| 发布 | `work.failed` | 已确认失败 | 关键 |
| 发布 | `work.completed` | 核实本次委派正常结束 | 关键 |
| 发布 | `work.cancelled` | 核实目标已取消 | 按需 |
| 发布 | `artifact.ready` | 委派有可取回的成果版本，每次委派至多一次 | 按需 |
| 内部 | `connection.recovered` | 已观察的连接从不可用恢复 | 仅供连接诊断 |

```json
{
  "eventId": "evt_208",
  "timestamp": "2030-01-01T09:47:00Z",
  "name": "work.input_required",
  "cursor": null,
  "data": {
    "work_id": "work_enter",
    "work_revision": 8,
    "job_id": "job_B",
    "reason": "任务正在等候回答，请回读委派确认最新问题和可用渠道",
    "requires_user_decision": true
  }
}
```

1. `events/subscribe` 在当前连接下指定工作区、工作、可选委派、事件和有效期，经 Webhook 验证后生效。`events/unsubscribe` 停止订阅。投递前复查授权、期限和目标。
2. 完成、失败和取消支持迟到订阅。指定委派时只查该项，按工作订阅时只查最近受理的委派。补发沿用原事件号、时间和修订。未匹配的终态分支正常结束。相同连接、目标和事件已有待发或确认记录时去重。
3. `harness_get_task`、单项概览和按请求号查询的委派列表返回 `notifications`，最多三条相关记录。`deliveries=[]` 表示没有匹配订阅。`waiting` 表示尚无终态，`not_queued` 表示订阅匹配但未登记投递。`delivery_reason` 区分 `live` 和 `catch_up`。
4. 订阅状态包括 `unavailable`、`not_subscribed`、`active`、`finishing`、`expired` 和 `revoked`。投递状态包括 `pending`、`received`、`failed` 和 `suppressed`。`received` 表示平台已接收。另查[订阅时间与客户端回执](v0.8/protocol.md#通知与回执)。
