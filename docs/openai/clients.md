# 选择客户端和取回结果

中文 · [English](clients.en.md) · [验证首次调用](configure-chatgpt.md#scope)

| 你想做什么 | 使用方式 |
|---|---|
| 离开后收到汇报 | 用支持事件订阅的 [ChatGPT Dots](https://learn.chatgpt.com/docs/dots/tasks-and-memory)，说明哪些情况要通知、多项任务逐项报还是汇总报 |
| 在 ChatGPT 或 Codex 中等结果 | 当前会话有工具权限时，可用 `harness_wait_tasks` 短时等待。长任务保留工作号和委派号，稍后再查 |
| 回到 DSH 查看原文 | 在 **Dot 连接** 选择原连接，按委派号查[工作和成果](../getting-started.md#records) |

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

需要另一会话复核原文时，可以说「在同一工作区新开会话，引用第一版完整答复，逐条核对计算」。客户端可用 `inputs` 传入指定版本，限同一连接、同一工作区。[引用范围与大小限制](../../specs/v0.8/protocol.md#长文引用和失效)
