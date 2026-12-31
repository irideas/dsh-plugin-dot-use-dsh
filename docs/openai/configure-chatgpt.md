# 在 ChatGPT 安装 MCP 插件，用 ChatGPT Dots 或 Codex 验证

中文 · [English](configure-chatgpt.en.md)

[接入总览](../getting-started.md) · [创建通道](create-tunnel.md) → [准备运行密钥](create-runtime-key.md) → [添加 DSH 连接](../getting-started.md#dsh) → **安装 ChatGPT 插件**

先确认 DSH Web 的 **Dot 连接 → 培训联调** 显示「已连接」。DSH 插件提供工具，ChatGPT 插件决定从哪个入口调用。每条 Tunnel 单独配置一个入口，用不同的名称标明用途。

![ChatGPT 选择通道、安装插件后，在 DSH 会话、通知和发起委派的对话分别核对执行、回调和汇报](../images/configure-chatgpt.svg)

## 1. 添加自定义 MCP 插件

1. 在 ChatGPT 网页切换到目标工作区，打开 [Plugins](https://chatgpt.com/plugins)，点 **＋ → Add custom MCP server**。组织统一管理时，请管理员在 [Admin Console](https://admin.openai.com/) 选择目标工作区，进入 **Plugins → Add → Create MCP plugin**。入口取决于账号和工作区策略。
2. 名称填 `DSH 培训`，说明可写「查询培训样例或发起练习任务」。
3. **Connection** 选择 **Tunnel**，选中 `dsh-training`，核对编号与 DSH 中的 Tunnel ID 一致。如需 Channel，选 `main`。不要填写 DSH 登录链接、主机地址或密钥。[通道选择截图](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/chatgpt-connector-tunnel-select.png)
4. 本插件默认托管的私有通道使用 **Authentication → No authentication**。平台控制通道访问，客户端向本机 MCP 入口附加认证头。这里没有逐用户 OAuth，获准使用同一入口的人共用这条连接的 DSH 范围。若组织要求逐用户登录，请先与管理员确认。
5. 核对共享范围和风险提示，选择 **I understand and want to continue → Create as a plugin**。找到新插件，**安装并启用**。首次只给测试者使用，保留操作确认。[自定义 MCP 说明](https://developers.openai.com/api/docs/guides/custom-mcp-server)

## 2. 先验证范围，暂不交办

- **[ChatGPT Dots](https://learn.chatgpt.com/docs/dots)** 在目标工作区打开你的 Dot，用 `@` 选中「DSH 培训」。
- **Codex** 核对账号、工作区和已安装插件，在支持插件的会话选中该入口。CLI 可用 `/plugins` 检查本环境。网页安装后，某个 CLI 或 IDE 仍可能没有这组工具。[Codex 插件说明](https://developers.openai.com/codex/plugins)

> 用「DSH 培训」调用 harness_list_workspaces，只列出能访问的 DSH 工作区和可委派状态，不创建任务。

示例应只返回「培训样例」。切到 DSH 的「培训联调」，打开 **诊断**，核对工具名、时间和执行结果。若已关闭调用审计，可请维护者核对配置。范围不符时先断开连接。若没有工具，检查工作区、插件启用状态和通道关联。升级后刷新插件的工具列表，再确认当前会话已加载新工具。

<a id="verify"></a>

## 3. 派一次任务，核对答案

这一步会创建 DSH 会话并消耗所选模型的额度。先确认原生对话可用。想测试主动通知时，优先使用支持事件订阅的 Dot，并保持 DSH 进程和连接在线。[客户端差异](clients.md)

> 用「DSH 培训」在「培训样例」里新开一个会话，出三道 Git 分支练习题并附答案。只用虚构例子，不读写文件。先把工作号和委派号告诉我。完成后主动把第三题和答案原样发到这里。

| 在哪里核对 | 通过标志 |
|---|---|
| DSH 插件 → 工作 | 找到对应工作号和委派号。开始执行后可核对原生会话号 |
| DSH Web → 培训样例，或插件 → 成果 | 原生会话中有完整题目和答案，可核对第三题原文 |
| 插件 → 通知 | 同一委派有 `work.completed` 的订阅和投递记录，OpenAI 已接收 |
| ChatGPT Dots 中的原对话 | 没有追加提问就收到第三题的完整问答，与原文一致 |

**手动取回**时，在同一入口说「按刚才的委派号取回结果，原样给我最后一道问答，不重新派发」。长答复可用 `harness_read_result` 的 `mode=tail` 读末尾。要读全文，从 `mode=head` 开始，将 `next_cursor` 作为下一次的 `cursor`，核对同一版本的字节区间覆盖全文。任务详情中的预览可能截短。

查阅成功但交办失败，先查「工作」是否已有记录，再检查操作批准、工作区绑定和模型。已有结果但没有汇报，按[通知排查](../tunnel.md#完成通知)核对订阅、回调和对话显示，避免重复执行。

测试结束后先处理在途任务和订阅，再在 DSH 的 **设置** 断开测试连接，移除不需要的 ChatGPT 插件授权。永久停用时，另由 Platform 管理员清理专用密钥和通道。
