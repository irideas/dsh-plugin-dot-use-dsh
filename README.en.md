<div align="center">

[中文](README.md) · English

<h1><a href="https://dot-use-dsh.irideas.pro/en/"><img src="site/logo.png" width="52" height="52" align="middle" alt=""></a> dot-use-dsh</h1>

<p><strong>Give your Dot a task. Run it in your DSH workspace.</strong></p>

[Website](https://dot-use-dsh.irideas.pro/en/) · [Setup guide](docs/getting-started.en.md) · [npm](https://www.npmjs.com/package/dot-use-dsh) · [Releases](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/latest) · [Changelog](CHANGELOG.en.md) · [MIT](LICENSE)

</div>

**dot-use-dsh** connects [ChatGPT Dots](https://learn.chatgpt.com/docs/dots) to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) Web. Your Dot can delegate tasks in parallel, retrieve full results and hand them off to another session.

## 🚀 Quick start

Use DSH Web `0.2.2-rc.5`, Node.js ≥ 24.22.0 and pnpm on Linux or macOS (x64 or arm64). Prepare a test workspace.

Add `dot-use-dsh@0.8.2` under **Plugins** in DSH Web, or run this command in the [target instance environment](docs/operation.en.md#install).

```sh
dsh plugin --profile web add dot-use-dsh@0.8.2
```

After a CLI install, restart DSH Web. Open **Dot connections** from the sidebar or **More**.

1. **OpenAI Platform**  [Create a tunnel](docs/openai/create-tunnel.en.md), link the ChatGPT workspace your Dot belongs to and prepare a [runtime key](docs/openai/create-runtime-key.en.md) with Tunnels Read and Use permissions.
2. **DSH Web**  In [Dot connections](docs/getting-started.en.md#dsh), enter the Tunnel ID and credentials, select only the test workspace and check **Connect immediately after creation**. Choose **Create connection** and wait for **Connected**.
3. **ChatGPT web**  In [Plugins → ＋ → Add custom MCP server](docs/openai/configure-chatgpt.en.md), select the same tunnel, create the plugin and install it.

Type `@` in a conversation, select the plugin and ask “Which workspaces can you access? Don’t start a task yet.”

People sharing the connection can read authorized files and sessions and delegate edits. Tasks may send content to external services and incur model charges. [Manage access](SECURITY.en.md)

## 💬 Try a task

> Prepare three sets of 30 exercises in parallel, one each for Git, SQL and API testing. As each set is ready, send me the last question verbatim.

Your Dot can send the three sets to separate DSH sessions. Track them together in **Work**. If one task fails, you can address it separately.

![Track three sessions in one work record](docs/screenshots/work.en.png)

- **Continue a session** — “Switch the SQL set to PostgreSQL. Keep the other two as they are.”
- **Hand off a result** — “Ask a fresh session in the same workspace to check the short answer key.”
- **Check the original** — Open **Artifacts** by task ID. Read long answers in sections.

[Direct handoff](specs/03-mcp.en.md#inputs) within the same connection and workspace accepts up to four items totaling 32 KiB. Each item must fit in one read.

Proactive updates require a client that subscribes to completion events. Check platform receipts in **Notifications** and the actual reply in the original conversation. [Using ChatGPT Dots and Codex](docs/openai/clients.en.md)

<details>
<summary>View artifacts, notifications and tool calls</summary>

![Read a full answer by task ID](docs/screenshots/artifact.en.png)
![Check completion events and receipts](docs/screenshots/delivery.en.png)
![Inspect a failed tool call](docs/screenshots/calls.en.png)

</details>

## 🔗 How it works

![ChatGPT Dots reaches the plugin in DSH Web through OpenAI Tunnel. The DSH agent works in the selected workspace.](docs/images/architecture.en.svg)

The plugin uses your DSH models and workspaces. The Tunnel Client connects outbound to OpenAI, so the DSH sign-in page and MCP port can stay private.

## 📚 Documentation

| Topic | Guides |
| --- | --- |
| Usage | [Delivery checklist](docs/openai/clients.en.md#apps) · [Verify proactive reports](docs/openai/clients.en.md#delivery) |
| Deployment | [Install and upgrade](docs/operation.en.md#install) · [Proxy settings](docs/tunnel.en.md#proxy) · [Troubleshooting](docs/tunnel.en.md) |
| Development | [Specifications](specs/README.en.md) · [MCP tools](specs/03-mcp.en.md) · [Parallel tasks](specs/03-mcp.en.md#parallel) · [Contributing](CONTRIBUTING.en.md) |
