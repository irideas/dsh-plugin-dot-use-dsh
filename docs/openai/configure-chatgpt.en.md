# Add a custom MCP server in ChatGPT

[中文](configure-chatgpt.md) · English · [Setup guide](../getting-started.en.md)

Open [Plugins in ChatGPT on the web](https://chatgpt.com/plugins). Switch to the ChatGPT workspace linked to your tunnel. Already installed the plugin? [Check workspace access](#scope).

## 1. Find the Tunnel ID in DSH

Open **Dot connections → DSH Demo → Settings** and copy the full **Tunnel ID**. Use your own ID in place of the example below. For a new setup, [create a connection](../getting-started.en.md#dsh) and wait for **Connected**.

![The Tunnel ID below the connection name in DSH Web settings](../screenshots/tunnel-id.en.png)

## 2. Add and install the plugin in ChatGPT

From **Plugins**, select **＋ → Add custom MCP server**.

![Field guide. Choose Tunnel, select dsh-demo or paste the ID from DSH, then choose No authentication.](../images/configure-chatgpt.en.svg)

1. **Name** the plugin `DSH Practice`. The description is optional. Use this name to select the plugin in chat.
2. Under **Connection**, choose **Tunnel**. Select `dsh-demo` or paste the ID from DSH. Select `main` if a channel is requested. Leave the DSH Web and local MCP URLs out of the form.
3. For **Authentication**, choose **No authentication**. In the default managed setup, the Tunnel Client uses the runtime key to reach OpenAI and authenticates local MCP requests. Enter the key only in DSH.
4. Check who will have access. **Everyone who can use the plugin shares the workspaces granted to this connection.** Review the warning, acknowledge it and choose **Create as a plugin**. Inspect the tools, then install and enable the plugin from your personal or workspace list.

<details>
<summary>Missing menu, tunnel or tools?</summary>

- **No add option** — Ask an admin to check [MCP creation permissions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). For central distribution, use [Admin Console](https://admin.openai.com/) → Plugins → Add → Create MCP plugin.
- **Missing tunnel** — Check [workspace association and permissions](create-tunnel.en.md). The plugin creator also needs Read and Use on that tunnel.
- **Missing tools** — Check the DSH connection, review enabled tools and refresh the plugin details. Workspace admins can review [tool discovery settings](https://learn.chatgpt.com/docs/enterprise/apps-and-connectors#manage-dynamic-tools).

</details>

[OpenAI setup guide](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Tunnel setup](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels#connect-from-chatgpt)

<a id="scope"></a>

## 3. Check workspace access

In [ChatGPT Dots](https://learn.chatgpt.com/docs/dots), select **DSH Practice** with `@`. In [Codex](https://developers.openai.com/codex/plugins), check that the current session has loaded the plugin. Use `/plugins` in the CLI.

> Use DSH Practice to call harness_list_workspaces. List the available workspaces and whether they accept tasks. Do not start a task yet.

This query requires no DSH model call. Only Practice should appear in this example. Confirm `can_dispatch=true` before assigning work. Check the call time and tool outcome in DSH **Diagnostics**. If the scope differs, disconnect and review workspace selection and plugin sharing.

<a id="verify"></a>

## 4. Delegate one task and check the original

Configure a provider in DSH **Settings → Models** first. The next request creates a session and calls a model, which may incur charges.

> Use DSH Practice to open a new session in Practice. Write one mental math problem about percentages and give the answer. Do not read or write files or run commands. Send me the work and task IDs first. When finished, post the exact problem and answer here.

Use the task ID (`job_id`) to check the original in [Work and Artifacts](../getting-started.en.md#records). You can also give the client that ID in chat to retrieve the answer without rerunning the task.

`harness_review_delivery` returns a [delivery checklist](clients.en.md#apps) that compatible clients can display as a card. [Proactive updates](clients.en.md#delivery) require a client subscription and a separate HTTPS callback from DSH to the platform. Check the original chat for the reply.
