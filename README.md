<div align="center">

中文 · [English](README.en.md)

<h1><a href="https://dot-use-dsh.irideas.pro/"><img src="site/logo.png" width="52" height="52" align="middle" alt=""></a> dot-use-dsh</h1>

<p><strong>把任务交给 Dot，让它在你的 DSH 工作区里执行。</strong></p>

[官网](https://dot-use-dsh.irideas.pro/) · [接入教程](docs/getting-started.md) · [npm](https://www.npmjs.com/package/dot-use-dsh) · [下载](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/latest) · [更新日志](CHANGELOG.md) · [MIT](LICENSE)

</div>

**dot-use-dsh** 将 [ChatGPT Dots](https://learn.chatgpt.com/docs/dots) 接入 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）Web。你可以让 Dot 并行派发任务、取回完整成果，或让另一个会话接手。

## 🚀 快速接入

使用 DSH Web `0.2.2-rc.5`、Node.js ≥ 24.22.0 和 pnpm，支持 Linux 与 macOS（x64、arm64）。先准备一个可供测试的工作区。

在 DSH Web 的「插件」中添加 `dot-use-dsh@0.8.2`，或在[目标实例环境](docs/operation.md#install)执行以下命令。

```sh
dsh plugin --profile web add dot-use-dsh@0.8.2
```

通过命令行安装后重新启动 DSH Web，从侧栏或「更多」打开「Dot 连接」。

1. **OpenAI Platform**  [创建 Tunnel](docs/openai/create-tunnel.md)，关联 Dot 所在的 ChatGPT 工作区，准备具备 Tunnels Read 和 Use 权限的[运行密钥](docs/openai/create-runtime-key.md)。
2. **DSH Web**  在 [Dot 连接](docs/getting-started.md#dsh) 填入 Tunnel ID 和凭据，只选择测试工作区，勾选「创建后立即连接」。点击「创建连接」，等状态变为「已连接」。
3. **ChatGPT 网页**  在 [插件 → ＋ → 添加自定义 MCP 服务器](docs/openai/configure-chatgpt.md) 选择同一条 Tunnel，创建并安装插件。

第一次使用时，在对话中输入 `@` 选中刚安装的插件，问一句「你能访问哪些工作区？先别派任务。」

共享连接的人可读取授权范围内的文件和会话，也可委派文件修改。任务内容可能发送给外部服务，模型调用可能计费。[管理访问权限](SECURITY.md)

## 💬 试着交办一项工作

> 帮我同时准备 Git、SQL 和接口测试三套练习，每科 30 题。每完成一套就告诉我，附上最后一题的原文。

Dot 可以并行派给三个 DSH 会话。打开「工作」就能看到每一项的进度。某一项失败时，可以单独处理。

![在同一项工作中查看三个会话的进度](docs/screenshots/work.png)

- **接着做**　「把 SQL 那套改成 PostgreSQL，其他两套保留。」
- **交给另一个会话**　「请在同一工作区另开会话，核对刚才那份简短的参考答案。」
- **核对原文**　按委派号打开「成果」，长答复可以分段读取。

[直接转交原件](specs/03-mcp.md#inputs)限同一连接和工作区，最多 4 项，每项须能一次读完，正文合计不超过 32 KiB。

主动汇报需要客户端订阅完成事件。可以在「通知」中核对平台回执，实际汇报以原对话为准。[ChatGPT Dots 与 Codex 的使用区别](docs/openai/clients.md)

<details>
<summary>查看成果、通知和调用记录</summary>

![按委派查看完整答复](docs/screenshots/artifact.png)
![核对完成事件与回执](docs/screenshots/delivery.png)
![定位一次工具调用的错误](docs/screenshots/calls.png)

</details>

## 🔗 工作原理

![ChatGPT Dots 通过 OpenAI Tunnel 访问 DSH Web 插件，DSH Agent 在选定工作区执行](docs/images/architecture.svg)

插件复用 DSH 中的模型和工作区。Tunnel Client 从 DSH 主机主动连接 OpenAI，DSH 登录页和 MCP 端口可以保持私有。

## 📚 相关文档

| 需求 | 入口 |
| --- | --- |
| 使用 | [查看交付清单](docs/openai/clients.md#apps) · [验证主动汇报](docs/openai/clients.md#delivery) |
| 部署与维护 | [安装与升级](docs/operation.md#install) · [代理配置](docs/tunnel.md#proxy) · [连接排障](docs/tunnel.md) |
| 开发与贡献 | [规格目录](specs/README.md) · [MCP 工具](specs/03-mcp.md) · [并行委派](specs/03-mcp.md#parallel) · [贡献指南](CONTRIBUTING.md) |
