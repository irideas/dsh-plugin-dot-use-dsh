# dot-use-dsh

[中文](README.md) · English　|　[Website](https://dot-use-dsh.irideas.pro/en/) · [npm](https://www.npmjs.com/package/dot-use-dsh) · [Downloads](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/latest) · [Changelog](CHANGELOG.en.md) · [MIT](LICENSE)

**Delegate from ChatGPT Dots and run work in your own DeepSeek Harness workspaces.** Leave the conversation, come back to the original answers, file changes and tool calls, or ask your Dot to pick up where it left off.

**0.8.0** links notifications to work, adds full answer copying and explains failed calls in expandable diagnostics.

> Prepare three sets of training exercises in parallel, covering Git, SQL and API testing. Write 30 questions per topic. Leave files alone. As each set is ready, send me its last question verbatim.

One request can start three independent DSH sessions. Tomorrow, ask “Switch just the SQL exercises to PostgreSQL.” Your Dot can find the right session by task ID. A different session can review an exact copy of the first answer.

![Three tasks, two completed and one failed](docs/screenshots/work.en.png)

*Version 0.8.0 with synthetic training data and disconnected test tunnels. The interface follows the DSH language setting. User content stays in its original language.*

## How it works

![ChatGPT Dots connects through OpenAI Tunnel to the plugin inside DSH Web. The DSH agent runs tasks in authorized workspaces.](docs/images/architecture.en.svg)

Install the plugin on **DSH Web**. Its managed Tunnel Client connects outbound. DSH uses its own models and workspaces. You can keep the Web login and MCP port private. Session content, files and results may travel to external services. Start with a test workspace.

## Install and connect

Use DSH Web `0.2.2-rc.5`, Node.js ≥ 24.22.0 and pnpm on Linux or macOS (x64 or arm64). Isolated engineering commands require Linux x64.

If the host can connect directly, leave proxy settings blank. For a restricted network, check [tunnel, callback and model routes](docs/tunnel.en.md#proxy).

1. Add `dot-use-dsh@0.8.0` in DSH Web under Plugins or run the command below with the same account and environment as your instance. You can also download the [GitHub package and checksum](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0). See [installation and upgrades](docs/operation.en.md). Dependencies and the initial Tunnel Client download may need network access.
2. [Create an OpenAI tunnel](docs/openai/create-tunnel.en.md), associate your ChatGPT workspace and prepare a [runtime key with Tunnels Read and Use](docs/openai/create-runtime-key.en.md).
3. Open **Dot connections** in the DSH sidebar. Enter the Tunnel ID, select credentials and workspaces, then choose **Create connection**. Once connected, [configure an MCP plugin for the same tunnel](docs/openai/configure-chatgpt.en.md) in ChatGPT.
4. Ask your Dot “Just list the workspaces available through this connection.” Check scope before delegating. Model calls may incur charges. See [Getting started](docs/getting-started.en.md).

```sh
dsh plugin --profile web add dot-use-dsh@0.8.0
```

**Access** · A connection can read sessions and files in selected workspaces and delegate changes. Connections sharing a workspace may see the same native sessions and files. Work records, subscriptions and task control are separate per connection. [Security](SECURITY.en.md)

## Where is my update?

Open Work for execution progress, Artifacts for original results and Notifications for OpenAI acceptance and any client acknowledgement. Check the original conversation to see the actual reply. Other ChatGPT and Codex clients with tool access can request results directly. Background delivery depends on the client. [Observed behavior](docs/openai/clients.en.md#delivery)

![Completion, OpenAI acceptance and client acknowledgement](docs/screenshots/delivery.en.png)

<details><summary>Artifacts and diagnostics</summary>

![Open the original artifact](docs/screenshots/artifact.en.png)
![Inspect a failed tool call and the suggested action](docs/screenshots/calls.en.png)

</details>

## Learn more

- [Troubleshooting](docs/tunnel.en.md) · [Operations](docs/operation.en.md) · [Contributing](CONTRIBUTING.en.md)
- [Architecture](specs/02-architecture.en.md) · [Tool reference](specs/03-contracts.en.md) · [Parallel work](specs/v0.8/README.en.md) · [Verification](docs/acceptance.en.md)
- Clients can read `dot-use-dsh://` MCP resource URIs with `resources/read` or pass a specific version to another task through `inputs`. Open Artifacts to inspect results yourself. [Example](specs/v0.8/protocol.en.md#resources)
