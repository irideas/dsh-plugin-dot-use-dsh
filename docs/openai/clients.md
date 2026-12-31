# 选择客户端和取回结果

中文 · [English](clients.en.md) · [验证首次调用](configure-chatgpt.md#scope)

| 你想做什么 | 使用方式 |
|---|---|
| 离开后收到汇报 | 用支持事件订阅的 [ChatGPT Dots](https://learn.chatgpt.com/docs/dots/tasks-and-memory)，说明哪些情况要通知、多项任务逐项报还是汇总报 |
| 在 ChatGPT 或 Codex 中等结果 | 当前会话有工具权限时，可用 `harness_wait_tasks` 短时等待。长任务保留工作号和委派号，稍后再查 |
| 回到 DSH 查看原文 | 在 **Dot 连接** 选择原连接，按委派号查[工作和成果](../getting-started.md#records) |

<a id="apps"></a>

## 在对话里看交付清单

> 请列出刚才那项工作的答复和文件，保留委派号，不要重新执行。

客户端调用 `harness_review_delivery`，取回本页清单。支持 [MCP Apps](../../specs/03-mcp.md#apps) 的宿主可在对话中显示独立卡片。每行列出名称、版本提示和委派号。按委派号读答复，按清单中的文件路径和版本读文件。文件已变更或删除时，重新查询清单会标明旧版本不可用。

| 客户端 | 已核实的行为 |
|---|---|
| Codex 桌面会话 | 插件 0.8.2 实测显示两种清单。一次只有任务答复，一次包含任务答复和两份文件。两次可见内容均与工具结果一致 |
| ChatGPT Dots | 已验证委派和主动汇报。独立卡片能否显示仍待实测 |
| 其他 ChatGPT 或 Codex 会话 | 先确认工具可用。没有独立卡片时，直接请客户端按清单列出结果。主动通知需另查订阅能力 |

`ui://dot-use-dsh/delivery.html` 是宿主读取的界面模板。每次的内容来自当前工具调用。要交给另一个会话，请用[成果引用](../../specs/03-mcp.md#inputs)。

<a id="delivery"></a>

## 怎样确认主动汇报

用[一次练习](configure-chatgpt.md#verify)验证当前客户端。工具调用通过 Tunnel，主动汇报还需要客户端订阅和 DSH 向平台发送 HTTPS 回调。

1. 在 **通知** 按委派号查对应事件。「OpenAI 已接收」说明平台收到回调。
2. 有客户端回执时，可查看它已处理、合并或跳过了哪些事件。
3. 回到原对话，确认没有追问就出现了与 DSH 原文一致的答复。

需要排查时，查看[订阅和投递记录](../tunnel.md#完成通知)。[MCP Events](https://developers.openai.com/plugins/build/mcp-events) 的支持情况取决于当前客户端和工作区。

## 按委派号取回

> 请用原连接查询委派「填入委派号」，告诉我执行状态并原样返回最后一段，不重新派发。

工作号对应整组，委派号定位其中一次执行。长答复用 `harness_read_result` 的 `tail` 读末尾，全文从 `head` 开始按同一版本分页读取。

需要另一会话复核原文时，可以说「在同一工作区新开会话，引用第一版简短答复，逐条核对计算」。客户端可用 `inputs` 传入指定版本，限同一连接、同一工作区。[引用范围与大小限制](../../specs/03-mcp.md#inputs)
