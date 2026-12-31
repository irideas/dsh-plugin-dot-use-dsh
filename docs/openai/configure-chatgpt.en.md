# Install the ChatGPT MCP plugin and test with ChatGPT Dots or Codex

[中文](configure-chatgpt.md) · English

[Setup](../getting-started.en.md) · [Tunnel](create-tunnel.en.md) → [Runtime key](create-runtime-key.en.md) → [DSH connection](../getting-started.en.md#dsh) → **ChatGPT plugin**

Check **Dot connections → Training demo** in DSH Web for a connected state. The DSH plugin provides tools. The ChatGPT plugin selects the route. Give each tunnel its own clearly named plugin.

![Select the tunnel, install the plugin and check execution, notification delivery and the original chat independently](../images/configure-chatgpt.en.svg)

## 1. Add a custom MCP plugin

1. Switch to the target workspace in ChatGPT Web. Open [Plugins](https://chatgpt.com/plugins) and choose **＋ → Add custom MCP server**. For central management, ask an admin to select the workspace in [Admin Console](https://admin.openai.com/) and open **Plugins → Add → Create MCP plugin**. Availability depends on the account and workspace.
2. Name it `DSH Training` and describe it as “Query Training or start practice jobs.”
3. Under **Connection**, choose **Tunnel**, select `dsh-training` and match the ID to DSH. Use channel `main` if prompted. Omit DSH login links, host addresses and keys. See the [tunnel selector](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/chatgpt-connector-tunnel-select.png).
4. For the default managed private tunnel, choose **Authentication → No authentication**. Platform controls tunnel access. The client supplies authentication to local MCP. Everyone with access shares this connection's DSH scope. Check with your admin if individual OAuth is required.
5. Review sharing and warnings, then choose **I understand and want to continue → Create as a plugin**. Install and enable the plugin. Start with testers only and keep action confirmations. See [custom MCP servers](https://developers.openai.com/api/docs/guides/custom-mcp-server).

## 2. Check scope without starting work

- In [ChatGPT Dots](https://learn.chatgpt.com/docs/dots), open your Dot and select DSH Training with `@`.
- In Codex, verify the account, workspace and installed plugins in the active session. Try `/plugins` in the CLI. A Web installation may leave the CLI or IDE without these tools. See [Codex plugins](https://developers.openai.com/codex/plugins).

> Use DSH Training to call harness_list_workspaces. List only accessible DSH workspaces and whether they accept jobs. Start nothing.

Expect Training only. In **Diagnostics** for Training demo, check tool name, time and outcome. Ask the operator to check audit settings if disabled. Disconnect if scope differs. For missing tools, check workspace, plugin enablement and tunnel association. Refresh tool discovery after upgrades and verify the current session loaded the tools.

<a id="verify"></a>

## 3. Delegate and check the answer

This creates a DSH session and consumes model quota. Test a native chat first. For proactive reporting use a Dot with subscriptions. Keep DSH and the connection online. See [client differences](clients.en.md).

> Use DSH Training to start a new session in Training. Write three Git branching exercises with answers using fictional examples only. Do not read or write files. Send me the work and job IDs first. When done, post the third question and answer here verbatim without waiting for me to ask.

| Where | Expected evidence |
|---|---|
| Work | Matching work and job IDs, plus a native session ID once started |
| DSH Web → Training or Artifacts | Full questions and answers, including the original third question |
| Notifications | Matching `work.completed` subscription and delivery accepted by OpenAI |
| Original ChatGPT Dots chat | Complete matching third question and answer without another prompt |

For manual retrieval, ask on the same connection “Read the result for that job ID. Quote the final question and answer without rerunning it.” Use `harness_read_result` with `mode=tail` for the ending. For full text start at `mode=head`, pass `next_cursor` as `cursor` and verify complete byte coverage at one revision. Previews can be short.

If reading works but delegation fails, check Work for an existing record before reviewing action approval, workspace bindings and model access. For a missing report, [trace notifications](../tunnel.en.md#notifications) without repeating the job.

After testing, handle running jobs and subscriptions. Disconnect in Settings and remove unused ChatGPT permissions. For permanent removal ask the Platform admin to retire dedicated keys and tunnels separately.
