# 03　MCP 工具与运行契约

[总览](../README.md) · [运行原理](02-architecture.md) · [验收](04-delivery.md) · [原版注册源码](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js) · [Backlog](backlog.md)

本页描述 0.5 的接口。表中列出调用参数，后文的响应示例只展示部分字段。采用上游同名工具便于核对实际行为，扩展参数和状态单独定义。未承诺与原插件二进制或协议无缝互换。工具列表按授权发布，数量为完整授权下的上限。在客户端刷新前必须由服务端拒绝无权调用，工具注解只供客户端识别。

## DSH 管理界面

`dotUseDshAdmin.call` 是 DSH 管理接口，独立于对话侧工具。选中连接后，工作、成果、通知、诊断和设置分开加载。管理调用核验当前 owner、范围与版本，返回受限视图。诊断不返回消息正文、请求参数、密钥或回调地址。

## 连接、工作区与调用身份

所有隧道接入同一 MCP 服务。每次请求用该通道独有的内部凭据建立可信连接上下文。发现和调用都要核验。调用者提供的连接名、Tunnel ID、工作区显示名、Host、来源地址、正文指令或请求号均不能替代认证。拒绝模糊凭据，错误不返回可枚举其他连接的信息。

| 请求对象 | 校验和可见范围 |
|---|---|
| 工具发现、状态、工作区、模型 | 仅本连接授权范围。活动状态、工作区范围和缺失原因只涉及本连接。配置管理和凭据读写不注册为 MCP 工具 |
| 会话列表、消息检索、会话正文 | 以 DSH 登记的工作区、实际成员关系和连接范围为准。按工作区共享的会话可在多连接读取，保持可见性过滤及脱敏。读者不自动取得委派控制权 |
| 工作、委派、续做、取消、任务结果、变更和通知 | 必须同时匹配当前连接和工作区范围，不能通过已知的 `work_id`、`job_id`、原生会话号、搜索片段或游标绕过。`harness_read_result` 按 Job 归属，`harness_read_session` 按会话所在工作区授权 |
| 文件、写入和测试 | MCP 文件读取、Agent 工具、快照、差异和工程副本执行统一的实际根目录和排除策略。同一物理目录不能因多条连接重复登记而放松限制。写互斥跨连接生效 |
| 订阅、回调和调用审计 | 连接身份进入订阅查找、回调去重、状态查询、审计和覆盖率计算。其他连接不能续订、取消、查看或补收。管理界面按连接展示经过过滤的活动，不把审计库交给模型 |

混合检索分别过滤原生记录和工作记录，再进行排序、聚合和分页。显式指定工作号时不得将其他连接或全工作区的匹配用作结果补全。旧游标、工作区 ID 及缓存均须在当前身份和权限下重新核对。

## 一、工具目录

**面向 Agent 的入口。** 优先优化 `harness_overview`、`harness_search`、`harness_list_workspaces`、`harness_start_task`、`harness_get_task`、`harness_followup_task`、`harness_cancel_task` 七个入口。调用前核对目标连接和可用工作区。工具描述须说明使用时机、与相近操作的区别、对象标识来源和副作用。

**发现机制。** 客户端实测支持时采用按连接发现和按需加载。否则发布稳定的工具清单，并明确启用专业能力的入口。加载顺序、名称和参数保持稳定，不因某项工作忙闲而反复更换工具定义。服务端始终重新鉴权。客户端发现某项工具不保证该工具已经进入本次推理上下文。

表中带 ? 的参数可选。page 代表 offset? 和 limit? 两个字段。读表示不触发 Agent 推理或写入，写表示会改变工作记录、输入、文件或执行授权。对任务的读取也限制在本连接内。

| 基线 | MCP 名称 | 对标 | 类型 | 关键参数 | 返回值和必须成立的行为 |
|---|---|---|---|---|---|
| 0.5 | `harness_overview` | 增强 | 读 | workspace_id?, work_id?, since?, changes_cursor?, limit? | 当前授权范围的待办、变化、阶段和下一步。指定工作时取得该项 HEAD，返回时间、修订与证据缺口 |
| 0.5 | `harness_search` | 增强 | 读 | query, workspace_id?, work_id?, kinds?, cursor?, limit? | 跨工作、委派、决定、会话、消息、成果查找。给有来源的候选、时间、修订和后续定位信息 |
| 0.5 | `harness_status` | 原版 | 读 | 无 | 入口、Host、能力版本、工具数、暂停和同步时间。不得虚报通道另一端在线 |
| 0.5 | `harness_list_workspaces` | 原版 | 读 | page | 稳定 ID、名称、类别、是否可委派。记忆、技能和指令等只读上下文根须分别授权，不能执行 |
| 0.5 | `harness_list_sessions` | 原版 | 读 | workspace_id?, query?, page | 限定范围内的标题、更新时间、ID。注明只检索元数据还是支持正文 |
| 0.5 | `harness_read_session` | 原版 | 读 | session_id, page 或 message_seq 与 content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor? | 默认按 next_offset 回看最近可见消息及工具摘要。指定消息后用 content_mode 分段读正文，不唤醒 Agent |
| 0.5 | `harness_list_directory` | 原版 | 读 | workspace_id, path?, revision?, page | 目录条目、类型及可读取性。默认登记根，不列隐私项 |
| 0.5 | `harness_read_file` | 原版 | 读 | workspace_id, path, offset?, max_bytes?, revision? | 读取普通文本的有限字节区间，返回实际区间、下一偏移和版本标识 |
| 0.5 | `harness_start_task` | 原版 | 写 | workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, acceptance?, model_id?, effort? | 新建 Work 或在指定 Work 下独立开会话，返回 work_id 与 job_id。修改与测试须符合用户的要求 |
| 0.5 | `harness_get_task` | 原版 | 读 | job_id | 指定委派的回执、轮次、结果预览、待办和验证缺口。工作全貌用 overview |
| 0.5 | `harness_read_result` | 增强 | 读 | job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor? | 精确定位完成该次委派的可见助手正文。支持末尾、全文、指定位置和原文查找。按 UTF-8 字节区间和版本续读 |
| 0.5 | `harness_list_tasks` | 原版 | 读 | workspace_id?, work_id?, status?, request_id?, query?, archived?, page | 可从原请求号找回失落回执。默认近期未归档，archived=true 查询已归档委派 |
| 0.5 | `harness_followup_task` | 原版 | 写 | job_id, task, request_id, expected_work_revision, context_update?, mode?, acceptance?, inputs?, report_policy? | after_complete 沿用原会话。queue 在运行或等待输入时排队，前项成功再执行 |
| 0.5 | `harness_cancel_task` | 原版 | 写 | job_id, request_id?, expected_work_revision? | 只取消明确归属的输入或执行。重复请求返回相同决定，不回滚已写文件 |
| 0.5 | `harness_search_messages` | 增强 | 读 | workspace_id, query, cursor? | 在可见用户和助手消息正文找原话，给会话、事件位置及有界摘要。标记搜索范围及是否截断 |
| 0.5 | `harness_search_files` | 增强 | 读 | workspace_id, query, limit? | 按文件名或路径定位文件，保留忽略规则，标明不完整结果。文件内容检索交给获准的 Agent |
| 0.5 | `harness_list_changes` | 增强 | 读 | job_id, turn?, page | 定位轮次内的文件变化、来源、行数、截断和可否查看差异 |
| 0.5 | `harness_read_diff` | 增强 | 读 | job_id, change_id, revision, page | 限定某次变更和文件，输出受限差异。当前文件已变化或历史快照缺失时明确报告 |
| 0.5 | `harness_list_models` | 增强 | 读 | workspace_id, page | 当前可选择的模型、推理选项和默认值。不探测余额、不试扣费、不显示密钥或内部端点 |
| 0.5 | `harness_review_delivery` | 增强 | 读 | work_id 或 job_id, page | 对照答复、文件、当前可用性、来源、版本与缺口，返回可直接使用的读取参数 |
| 0.5 | `harness_wait_tasks` | 增强 | 读 | items[{job_id, after_revision?}], timeout_ms? | 1–20 项，默认 5 秒，上限 15 秒。首次显著变化、终态或需介入时返回，过时结束等待 |
| 0.5 | `harness_answer_question` | 增强 | 写 | job_id, interaction_id, request_id, answers[{id, selected, custom?}] | 回答开放的普通问题。要求逐题回答，selected 使用候选原文。过期、审批、重复抢答均拒绝 |
| 0.5 | `harness_archive_task` | 增强 | 写 | job_id, archived, request_id | 归档或恢复已结束的委派，不删除成果和会话 |
| 0.5 | `harness_acknowledge_event` | 增强 | 写 | event_id, job_id, revision, request_id, outcome | 记录 processed、merged 或 skipped_stale。需匹配已接收事件，不推断用户可见性 |

**0.5.0 基线**　24 项工具。[整组交办](v0.5/README.md)沿用 start_task。[资源、提示、事件与工作卡](v0.5/protocol.md)单独协商。运行时精确约束以 `src/mcp/catalog.ts` 为准。


## 二、从概览到原始依据

- `harness_overview` 不带参数时先返回本连接可见的待决定、受阻和近期变化，按紧急程度及更新时间排序。默认最多 5 项，上限 10 项。指定 work_id 时给出单项概览。since 为上次返回的范围绑定变化游标，过期则明确要求刷新。查询不改变已读状态，不登记订阅。
- `harness_search` 先限定权限和工作区，再按 kinds 选取 work、job、decision、session、message、artifact。1–200 字符的查询默认返回最多 5 个命中，上限 20。按确切标识、名称、内容命中以及更新时间排序，通过稳定 ID 破同分。每项含 kind、id、title、时间、可见短摘录、source_ref 和可用的下一步。尚无可用索引的来源标注 partial 与缺失范围，不能把检索不全说成没有记录。
- 搜索可定位获准的成果引用及验证缺口。用 `harness_read_result` 读取指定 Job 的可见助手正文，或按命中位置用 `harness_read_session` 回看。读取不启动模型、重新跑测试或代验收。
- 读取大文件默认优先给带行号的章节或符号索引，定位可靠时提供匹配段落。无法解析时给有界首尾片段及偏移。显式字节范围按原契约执行。日志给失败位置、必要前后行及继续读取位置。变更先列文件和统计，按需返回具体差异。目录和摘要的引用须按使用时权限复核。
- HEAD 初始预算为 300–800 Token，单项委派详情为 500–1,500 Token。短回复无需填满。优先保留待用户决定的操作、风险和缺口。超出预算给 next_cursor、truncated 和保留范围。Token 为评测估算，独立于字节硬限制。

**概览示例**　用户换了一个空白对话，已授权连接按工作号查询。以下均为合成数据。

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "as_of": "2026-12-29T09:40:00Z",
  "stale": false,
  "title": "计算器键盘输入",
  "objective": "每次回车只触发一次计算",
  "phase": "review",
  "latest_job": {"job_id": "job_A", "status": "completed"},
  "decisions": [{"decision_id": "dec_1", "text": "暂不发布", "source_ref": "ref_1"}],
  "delivery": {"revision": "rev_a", "acceptance": "pending"},
  "gaps": ["尚无真实浏览器键盘验证"],
  "requires_attention": true,
  "guidance": [{"action": "harness_get_task", "args": {"job_id": "job_A"}, "reason": "查看此轮测试依据"}]
}
```

**操作引导。** guidance 是由受信程序生成的独立数组，每次至多三项，按对象、状态和建议类型节流。说明客观现状、何时适用、允许的下一步及必要参数。将原始工具输出、用户文件和历史摘录放在数据字段，不允许这些内容声明操作、授权或覆盖提示。提示只能选择已授权且本版可用的能力。不得在重试建议中产生新的副作用。

| 触发条件 | 应返回的纠偏信息 |
|---|---|
| 同名工作或工作区 | 返回有限候选、最近活动和短编号。待确认前不写入 |
| 忙碌或等待批准 | 说明当前阶段和 DSH 处理位置。显式选择 queue 可排队续做，不改写执行中的输入，也不能替代审批 |
| 工作或文件发生变化 | 返回当前可见修订与差异定位，要求先核对。不得自动套用原写入 |
| 回执丢失或状态未知 | 按 request_id 找回，给安全查询路径。禁止直接重建或重派 |
| 证据不足、内容截断 | 标出缺失条件、可读的证据位置和下一页参数。无新变化不重复催促 |

## 三、请求约束和一次完整回执

- 每项工具都采用严格 JSON Schema，拒绝额外字段。标识符不得有控制字符。work_id、request_id 与 job_id 为 1–100 个英文字母、数字、下划线或连字符。session_id 和 workspace_id 保留宿主格式，不接受以目录名替代 ID。
- offset 为非负整数，limit 为 1–100，默认 20。query 上限 200 字符。目录和文件只接受相对路径。单次文本读取最多 32,768 字节，UTF-8 边界由返回偏移指示。分页期间版本有变化则要求重新定位。
- task 去除两端空白后 1–8,000 字符。acceptance 最多 12 条，每条 500 字符。新任务用目标、约束和验收条件描述工作。续做的 mode 仅表示投递时机。
- model_id 和 effort 仅可用于新会话，省略时沿用 DSH 已生效的默认值。显式选择必须在允许目录内，创建后回读实际选择，无法确认则不发指令。不得写回全局配置或静默切换其他模型。
- 结果同时给出 MCP structuredContent 和等价短文本。单次响应目标上限 64 KiB，超出给分页与截断标记。敏感内容在返回前过滤。对工具执行错误用 isError 和稳定业务码，协议层错误按 MCP 处理。

**工作身份与修订。** start_task 省略 work_id 时自动建立工作，带 work_id 时要求 expected_work_revision 与现有工作区匹配。followup_task 由原 job_id 确定工作归属。先鉴权和查重，再校验新写入对应的预期修订。相同请求重传返回原回执，旧修订的新写入返回 REVISION_CHANGED。取消始终只作用于指定委派。同一 work_id 不能据此推断某个会话可写。

context_update 可随正常交办提交 objective、constraints、rationale 和来源引用。仅允许新增说明和收紧限制，来源应可核实。constraints 记录用户限制，能够由策略执行的禁令须同时落到工具和权限边界。无法满足限制时拒绝自动执行并报告缺口。模型声明的身份或「已同意」不能当作确认。

**示例**　以下为构造的请求及响应，非实际运行记录。在 ChatGPT Dots 中，一个 Dot 调用 harness_start_task。

```json
{
  "workspace_id": "ws-demo",
  "request_id": "dot-enter-01",
  "context_update": {"objective": "每次回车只触发一次计算", "constraints": ["暂不发布"]},
  "task": "修复回车重复计算，补回归测试并运行，禁止发布。",
  "acceptance": ["修复前可复现，修复后用例通过", "真实浏览器按一次回车只计算一次"]
}
```

服务端先持久受理，回执允许尚无会话 ID。

```json
{"work_id":"work_enter","work_revision":1,"job_id":"job_A","request_id":"dot-enter-01","status":"accepted","duplicate":false}
```

稍后查询 harness_get_task 的结果示意。此时应向用户说明单测通过、真实浏览器仍待验证。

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
  "result": {"changed": ["src/input.js", "test/enter.js"], "revision": "rev_a"},
  "checks": [
    {"id": "c1", "status": "passed", "source": "tool", "revision": "rev_a", "evidence": "ev_a"},
    {"id": "c2", "status": "unverified", "reason": "没有真实浏览器事件"}
  ],
  "acceptance": "pending",
  "interactions": []
}
```

追加要求时，该 Dot 使用上次看到的工作修订和新的请求号调用 harness_followup_task。

```json
{"job_id":"job_A","expected_work_revision":5,"request_id":"dot-enter-02","task":"在原限制下补一条长按回车的测试","mode":"after_complete"}
```

```json
{"work_id":"work_enter","work_revision":6,"job_id":"job_B","parent_job_id":"job_A","root_job_id":"job_A","session_id":"session-demo","request_id":"dot-enter-02","status":"accepted","duplicate":false}
```

若产生 rev_b 必须有自己的证据。work_revision 指工作记录修订，revision 在成果、差异、目标等接口分别指该对象的版本，不能相互代用。

## 四、状态、所有权和恢复

下表只描述 Job。Work 的 phase 从本工作当前有效的委派及决定归纳，优先级为 needs_check、waiting_input、blocked、running、pending、review。归档由 archived 单独标识。只要存在多个并行委派，概览列出阻塞和运行数。roots 最多列出五项，完整清单用 harness_list_tasks 按 work_id 翻页获取。已被新委派明确解决的历史失败不反复触发提醒。验收状态 acceptance 独立取 pending、passed 或 failed。review 表示等待复核，closed 只能来自明确的工作收尾记录。只有已定义的全部验收条件有对应版本的合格证据，且要求人工确认的条件已被明确确认，才可以报告通过。无验收条件时保持待确认。

| 运行状态 | 状态成立的充分依据 | 下一步 |
|---|---|---|
| accepted | 本地登记事务已提交 | 排队，尚不能称为 DSH 已接收 |
| starting | 创建或投递意图已记录 | 核实实际会话和输入，stage 区分创建、已发、收件箱已接收、输入可回读 |
| running | 已匹配本次用户消息与原生执行活动 | 按事件序号增量核对，不能靠忙闲推断结果 |
| waiting_input | 有属于本工作的有效交互 | 给出可答渠道、处理端、到期时间或未知 |
| cancel_requested | 取消请求已经持久登记 | 核对原生移除、终止或已自然结束，禁止抢先报成功 |
| completed | 关联输入、轮次终止、回复或可核实结果一致，结束原因 completed | 单独列出任务结果和验收缺口。命令失败时不得汇报测试通过 |
| failed / cancelled | 明确失败、长度耗尽等终止，或确证取消生效 | 指出副作用、剩余步骤和可否由人决定续做 |
| needs_check | 中断、超时、事件缺页、输入归属不明或答复是否生效未知 | 只读核对，保留写锁。得到确证后转换，无法确定时转人工 |

**登记**　连接身份从服务端认证得到。以 (connection_id, request_id) 唯一约束和动作、目标、规范化参数摘要识别重试。先检查当前访问权，再返回旧记录。相同键不同参数报 ID_CONFLICT。重复取消按工作和原生执行身份归并。无请求号的操作须核对最新工作版本，不能将旧取消应用到后续任务。工具传输 ID 不充当工作标识。

**投递**　一次数据库事务写入 job、attempt、候选 session_id、独立 prompt_request_id、工作区绑定、策略修订与待发送指令。匹配实际会话后先观察、再执行。用 user/message 的 source.rpcId 或经验证的等价标识关联输入，持久保存游标、实际轮次、终止原因与证据。遇到原生返回不同会话 ID、目录或权限，停在发送前。收到原生持久输入证据后清除待发送正文。

**恢复**　SQLite 和 DSH 之间没有分布式事务。重启先核对原生会话、收件箱、已记录的输入、事件序号和轮次。能确定从未发出的才继续首次投递。已投递的只补观察。工作区发生迁移、人工在 Web 插入指令、磁盘写入失败、版本未知时禁止盲目重派。请求超时、MCP 中断、发起委派的 Dot 离线都不等于取消。

**并发与取消**　不同会话可并行启动。首次调用 `write` 或 `edit` 时，调度器按工作区登记写入者，其他委派写入同一目录会收到 `BUSY`。委派结束后自动释放，状态待核对时继续保留。始终按会话和实际可写目录排斥冲突，父子目录、软链接别名和共享 checkout 均须识别。此约束只对插件调度有效，Web 和外部写入须检测。尚未发出则本地撤单，已入队则按确切输入移除，活跃且唯一归属时才请求原生 cancel。DSH 会保留 inbox，需复查队列和仍运行的进程，不能宣称所有子进程都已退出。无法单独撤销时不允许误停整轮。

## 五、交互、成果和错误

1. 普通追问只在有效交互标记为 `channel: dot` 时允许经 `harness_answer_question` 回答。审批留在 DSH，普通答复不能代批。
2. 验收逐项区分模型自述、真实工具、独立复验和用户确认。文件变化后旧证据仅代表旧版。
3. 错误响应提供错误码、可采取的动作和是否适合用原 ID 再查。NOT_FOUND 统一表示不可见或不存在。BUSY、PAUSED、HOST_UNAVAILABLE、STORE_UNAVAILABLE 提示等待。SCOPE_DENIED、BINDING_CHANGED、REVISION_CHANGED 要求更新选择。EXECUTION_UNKNOWN 和 SHARED_TURN 禁止自动重试副作用。

## 六、长篇结果与调用记录

- `harness_get_task` 的 `result.text` 仅作预览。`preview_truncated` 表示预览不全。用 `harness_read_result` 按委派读取。必须复核原生 RPC、完成轮次、可见输入及助手消息、消息序号与内容修订。禁止按最新回复或预览推断结果。
- `harness_read_session` 的 offset 按消息翻页。指定 `message_seq` 时，以 `content_mode` 使用相同正文规则。搜索提供多次命中的字节位置及 `read_more` 引用，区分用户和助手。
- 首次用 head（默认）、tail、range 或 around。range 必须指定 UTF-8 字符边界 `start_byte`。around 必须有 query，按原文字面量忽略大小写、不重叠匹配，occurrence 可为 first（默认）、last 或从 1 开始的正整数。每页默认 8192 字节，max_bytes 可选 4–32768。按实际序列化预算缩短页面，不截断码点。
- 对整条正文脱敏后计算版本和长度。返回 `text`、`revision`、`total_bytes`、`start_byte`（含）、`end_byte`（不含）、`has_more`、`has_previous`、`truncated`。续读携带相同对象标识，把 `next_cursor` 或 `previous_cursor` 作为 cursor，可另带 revision 和 max_bytes，不混用定位参数。只读尾段也可能 has_more 为 false。只有同一版本成功区间无缺口覆盖全文，才能报告完成全文读取。
- 受限维护入口保存工具名、时间、来源、对象、状态、响应大小和读取区间等必要元数据。禁止记录原始参数、正文、密钥和回调地址。无法核实来源时标为未知，调用成功不足以证明用户收到汇报。

## 七、事件与订阅契约

`artifact.ready` 指这次委派已有可定位的答复或可信文件版本。一批成果产生一条事件，订阅方按委派号查清单。`work.input_required` 先核对交互通道，仅 `kind=question` 且 `channel=dot` 的普通问题可经工具答复。受理后以原生工具结果中的 `question_receipts` 核实实际应用。

当前基线对外发布 10 类事件，另有 4 类内部记录。发现事件和订阅权限分别核对。work.* 描述工作中一次委派产生的变化，其中 completed 只表示对应 job_id 正常结束。一个 Work 内可以有多次合法完成，不能凭事件名关闭 Work。

| 范围 | 事件名 | 产生条件 | 默认通知建议 |
|---|---|---|---|
| 内部 | `work.accepted` | 新委派持久受理 | 静默 |
| 内部 | `work.started` | 匹配到原生输入与实际运行 | 静默 |
| 内部 | `work.progress` | 执行阶段或计数发生变化 | 合并，只更新概览 |
| 发布 | `work.milestone_reached` | 到达用户关注的阶段 | 按需 |
| 发布 | `work.input_required` | 新的有效追问，引导到 DSH | 关键 |
| 发布 | `work.approval_required` | 新的有效审批，引导到 DSH | 关键 |
| 发布 | `work.blocked` | 新进入阻塞或原因实质变化 | 关键 |
| 发布 | `work.failed` | 已确认失败 | 关键 |
| 发布 | `work.completed` | 核实本次委派正常结束 | 关键 |
| 发布 | `work.cancelled` | 核实目标已取消 | 按需 |
| 发布 | `verification.failed` | 具体条件有明确失败证据，缺证据不算失败 | 关键 |
| 发布 | `verification.passed` | 指定版本通过全部适用条件 | 按需 |
| 发布 | `artifact.ready` | 委派有可取回的成果版本，每次委派至多一次 | 按需 |
| 内部 | `connection.recovered` | 已观察的连接从不可用恢复 | 仅供连接诊断 |

**关键**表示可进入已订阅范围的通知候选，不能替用户订阅。一个状态变化同时触发多条候选时，保留完整的内部事实，对外优先送达可处理的阻塞、失败或决定。输入请求和审批优先于泛化的 blocked。完成伴随验证失败时合并呈现，不能只报喜。进度心跳和相同原因不重复触发。

**示例事件**　由订阅适配器按平台约定封装。外部标识仅在授权范围内有效。

```json
{
  "eventId": "evt_208",
  "timestamp": "2026-12-29T09:47:00Z",
  "name": "work.input_required",
  "cursor": null,
  "data": {
    "work_id": "work_enter",
    "work_revision": 8,
    "job_id": "job_B",
    "reason": "任务正在等待你在 DSH 中回答问题",
    "requires_user_decision": true,
    "verification_failed": false
  }
}
```

1. `events/list` 返回允许发现的事件、过滤条件和字段结构。`events/subscribe` 按可信连接、工作区、work_id、job_id、类别和有效期取授权交集。`events/unsubscribe` 立即停止对应订阅。发现、续订和取消是协议操作，不增加 MCP 工具数。
2. 使用官方支持的回调方式。交付前校验目标、订阅所有者、授权、期限和当前修订。只带必要的变化原因和受限引用，排除原始日志、路径、密钥和未授权的内部正文。消息只作线索，答复和批准须重新核对交互是否仍然有效。
3. 同一事件重试保留 eventId。按连接、订阅及 eventId 去重，以 work_revision 防止旧状态覆盖新状态。游标断档、无法回放或接收顺序未知时，用 overview 和 get_task 恢复当前事实，再决定是否提醒。禁止从旧事件自动重发用户要求。
4. 内部 Job 与 MCP Tasks 的 taskId 分开。仅在双方明确协商扩展时映射异步任务和 input_required。常规回执始终保留 work_id、job_id 或其可查询映射。MCP Tasks 状态变化不能代替已确认的独立通知。
5. 回传通知状态时区分 unavailable、not_subscribed、active、finishing、expired、revoked。对单次投递分别记录 pending、received、failed、suppressed。received 仅指回调接收，不能宣称已唤醒目标 Dot、已读或已作出决定。
6. 允许迟到的 work.completed、work.failed、work.cancelled 订阅补发匹配终态。合法订阅先核验授权与回调。委派已结束时，未发生的分支正常结束，不投递，也不影响同批其他订阅。按工作订阅时只找最近受理的委派，按 job_id 订阅时只找指定委派。补发使用原事件编号、修订及发生时间。对同一连接内的同一回调目标和事件，已有待发或确认记录时不重复入队。不同合法目标独立投递。服务启动不会主动补扫旧订阅，已持久化的待发项仍按原策略恢复。
7. 查询 harness_get_task、单项 harness_overview 或按 request_id 查询 harness_list_tasks 时，notifications 返回终态事件、发生时间和最多三条相关订阅与投递信息。无匹配订阅为 deliveries 空数组。waiting 表示尚未产生终态，not_queued 表示存在匹配订阅但没有该订阅对应的投递记录。delivery_reason 为 live 或 catch_up。回调地址、签名材料和原始错误不得进入结果。
