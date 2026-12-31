# Connect a DSH workspace to ChatGPT Dots or Codex

[中文](getting-started.md) · English

This guide uses ChatGPT Dots. If the plugin is already installed in your client, [check access](openai/configure-chatgpt.en.md#scope). To try the tools locally without a tunnel, use the [isolated demo](tunnel.en.md#local).

<a id="install"></a>

## 1. Install the DSH plugin

Use [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web `0.2.2-rc.5`, Node.js ≥ 24.22.0 and pnpm on Linux or macOS (x64 or arm64).

1. Create an empty **Practice** directory outside the DSH data directory and existing workspaces. On first launch, run `dsh web` there and open the owner sign-in link from the terminal on the same machine. Keep the link private because it contains a token.
2. Add `dot-use-dsh@0.8.2` under **Plugins** in DSH Web. For CLI or archive installation, follow the [installation and upgrade guide](operation.en.md#install).
3. Click **Choose workspace**, add the **Practice** directory and select it. Open **Dot connections** in the sidebar or under **More**.

<a id="dsh"></a>

## 2. Create a connection

On OpenAI Platform, [create a tunnel and link your ChatGPT workspace](openai/create-tunnel.en.md), then [prepare a runtime key](openai/create-runtime-key.en.md). As the DSH owner, open **Dot connections → Add connection** (＋).

| Setting | First connection |
|---|---|
| Connection name and Tunnel ID | Enter `DSH Demo` and paste the full `tunnel_…` ID. A different ID requires a new connection |
| Tunnel credentials | Choose **Dedicated key** and enter the restricted runtime key in the password field |
| Workspace access | Choose **Selected workspaces**. Check the path and select only Practice. Use **Refresh workspace list** to see newly added directories |
| When to connect | Enable **Connect immediately after creation**. If you also enable **Connect automatically when DSH starts**, DSH will reconnect on restart even after a manual disconnect |

**Review access before saving.** Users can read sessions and files and delegate file changes even with isolated engineering commands off. Content may reach external services. **Automatically include future workspaces** extends access to new directories.

Automatic installation requires `/usr/bin/curl`, `/usr/bin/unzip` and access to GitHub Releases on the DSH host. Running the tunnel requires access to OpenAI. Leave **Advanced options → Tunnel HTTP proxy** blank to use the default. Notifications and model requests have separate settings. [Check network settings](tunnel.en.md#proxy).

Choose **Create connection**. Once the status is **Connected**, [select the same tunnel in ChatGPT and verify the first call](openai/configure-chatgpt.en.md).

<a id="records"></a>

## 3. Find work and results

In **Dot connections**, select the connection used to delegate the task.

![Switch connections at the top of DSH Web](screenshots/tabs.en.png)

- **Diagnostics** shows the tool name, call time and outcome.
- **Work** shows progress by work or task ID. If the outcome is unknown, inspect the original session before retrying.
- **Artifacts** lets you check the original answer and file versions for a task.
- **Notifications** shows platform and client receipts. [Confirm proactive updates in the original chat](openai/clients.en.md#delivery).
