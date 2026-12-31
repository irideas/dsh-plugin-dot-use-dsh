# Choose a client and retrieve results

[中文](clients.md) · English · [Verify the first call](configure-chatgpt.en.md#scope)

| Goal | How to proceed |
|---|---|
| Get updates while away | Use a [ChatGPT Dot](https://learn.chatgpt.com/docs/dots/tasks-and-memory) that supports event subscriptions. Specify when to report and whether to combine updates |
| Wait in ChatGPT or Codex | If the active session has tool access, use `harness_wait_tasks` for a short wait. Save work and task IDs for longer jobs |
| Read the original in DSH | Select the original connection in **Dot connections**. Find the task ID in [Work and Artifacts](../getting-started.en.md#records) |

<a id="delivery"></a>

## Verify a proactive update

[Try one task](configure-chatgpt.en.md#verify) in the client you plan to use. Tool calls travel through the tunnel. Proactive updates also require a client subscription and an HTTPS callback from DSH to the platform.

1. In **Notifications**, look up the event by task ID. **Received by OpenAI** confirms the platform accepted the callback.
2. Client receipts, when available, show which events the client processed, merged or skipped.
3. Check that a reply matching the original DSH answer appears in the original chat without a follow-up prompt.

If an update is missing, [check subscriptions and delivery](../tunnel.en.md#notifications). Support for [MCP Events](https://developers.openai.com/plugins/build/mcp-events) depends on the client and workspace.

## Retrieve a result by task ID

> Use the original connection to look up task [task ID]. Report its status and quote the last paragraph exactly. Do not rerun it.

The work ID covers the group. A task ID identifies one run. For a long answer, use `harness_read_result` in `tail` mode for the ending. For the full text, start with `head` and read every page at the same revision.

For a second opinion, ask “Open another session in the same workspace. Reference the complete first answer and check each calculation.” A client can pass a specific revision through `inputs` within the same connection and workspace. See [input scope and limits](../../specs/v0.8/protocol.en.md#references).
