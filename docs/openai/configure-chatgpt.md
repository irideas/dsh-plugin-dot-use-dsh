# 在 ChatGPT 添加自定义 MCP 服务器

中文 · [English](configure-chatgpt.en.md) · [接入教程](../getting-started.md)

打开 [ChatGPT 网页版的「插件」](https://chatgpt.com/plugins)，确认当前工作区与 Tunnel 绑定的工作区一致。已有插件可以直接[核对访问范围](#scope)。

## 1. 在 DSH 找到 Tunnel ID

在 **Dot 连接 → DSH Demo → 设置** 复制完整的 **Tunnel ID**。下面的编号仅作示例。首次接入请先[创建连接](../getting-started.md#dsh)，确认显示「已连接」。

![DSH Web 设置中的 Tunnel ID 在连接名称下方](../screenshots/tunnel-id.png)

## 2. 在 ChatGPT 添加并安装

在「插件」页点击 **＋ → 添加自定义 MCP 服务器**（Add custom MCP server）。

![填写指南，连接方式选 Tunnel，选择 dsh-demo 或粘贴从 DSH 复制的编号，认证选 No authentication](../images/configure-chatgpt.svg)

1. **名称**填 `DSH 练习`，描述可留空。以后在对话里用这个名字选插件。
2. **连接方式**选 **Tunnel**。选择 `dsh-demo` 或粘贴刚复制的编号。如果出现 Channel 选项，选 `main`。DSH 网页地址和本机 MCP 地址都不用填。
3. **身份验证**选 **No authentication**。在插件默认托管模式下，Tunnel Client 用运行密钥连接 OpenAI，并为本机 MCP 请求附加认证。密钥只填在 DSH。
4. 核对使用范围。**能使用该插件的人共享这条连接获准访问的工作区。** 阅读风险提示，确认理解后点 **Create as a plugin**。检查发现的工具，再到个人或工作区插件列表中安装并启用。

<details>
<summary>找不到入口、Tunnel 或工具？</summary>

- **没有添加入口**　请管理员核对工作区的 [MCP 创建权限](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)。集中分发可用 [Admin Console](https://admin.openai.com/) → Plugins → Add → Create MCP plugin。
- **没有目标 Tunnel**　核对[工作区关联和权限](create-tunnel.md)。创建插件的账号也需要这条 Tunnel 的 Read 和 Use 权限。
- **没有预期工具**　确认 DSH 连接在线，在插件详情中核对工具开关并刷新。工作区管理员可查看[工具发现设置](https://learn.chatgpt.com/docs/enterprise/apps-and-connectors#manage-dynamic-tools)。

</details>

[OpenAI 添加指南](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Tunnel 接入说明](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels#connect-from-chatgpt)

<a id="scope"></a>

## 3. 检查访问范围

在 [ChatGPT Dots](https://learn.chatgpt.com/docs/dots) 用 `@` 选中「DSH 练习」。使用 [Codex](https://developers.openai.com/codex/plugins) 时，在当前会话确认已加载插件，CLI 可用 `/plugins` 查看。

> 用「DSH 练习」调用 harness_list_workspaces，只列出可访问的工作区和可委派状态，先不创建任务。

这次查询无需调用 DSH 模型。按本例应只看到「练习」。确认 `can_dispatch=true` 后再交办。在 DSH **诊断** 中核对调用时间和工具结果。范围不符时先断开，检查工作区选择和插件共享权限。

<a id="verify"></a>

## 4. 交办一次，核对原文

先在 DSH **设置 → 模型** 配好提供方。以下操作会新建会话并调用模型，可能产生费用。

> 用「DSH 练习」在「练习」工作区新开会话，出一道百分比口算题并附答案，不读写文件，不执行命令。先告诉我工作号和委派号。完成后把题目和答案原样发到这里。

在 DSH 的[工作和成果](../getting-started.md#records)中按委派号（`job_id`）核对原文。也可以在对话里提供原委派号，请客户端取回答复，无需重新派发。

[交付清单](clients.md#apps)由 `harness_review_delivery` 返回，支持卡片的客户端可直接展示。[主动汇报](clients.md#delivery)另需客户端订阅事件，并由 DSH 向平台发送 HTTPS 回调。请在原对话核对答复。
