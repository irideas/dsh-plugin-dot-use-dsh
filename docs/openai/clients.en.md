# Choosing a client and finding results

[中文](clients.md) · English

[Project](../../README.en.md) · [Setup](../getting-started.en.md) · [Permissions](configure-chatgpt.en.md) · [Troubleshooting](../tunnel.en.md#notifications)

## Choose by outcome

**Prefer ChatGPT Dots for follow-up while away.** Any connected client with the relevant tools can query, delegate, inspect changes and retrieve originals. These earlier observations depend on account, workspace, client and runtime. Test each new connection.

| Client | Observed | Practical advice |
|---|---|---|
| ChatGPT Dots | 0.5 combined two jobs into one visible update. 0.3 reported one job and three separate jobs | Specify triggers and combined or individual reports. Start with a harmless test |
| ChatGPT Web cloud work session | A 0.3 session subscribed, resumed automatically, read results and generated answers. Two automatic replies were absent from the page | Save job IDs. Check the original jobs or DSH sessions when you return |
| Local Codex and ordinary subagents | Tested 0.3 sessions delegated, ran parallel jobs and queried results without a native subscription interface. 0.5 added short waits | Ask for retrieval explicitly. Keep IDs. An authorized Dot using the same connection can track the work |
| Local Codex viewed remotely | Opening Web left execution on the original host | Check capabilities where the session actually runs |

### Three requests to try

**Check access.** “List the names of the DSH workspaces available through this connection. Start nothing.” Check the selected plugin. Request IDs for duplicate names.

**Test a proactive reply.** “Start a Training session for a 12-question quiz ending with a random verification code. Leave files alone. Send the job ID first. When finished, send the last question and code automatically.” Wait without prompting and compare the second reply to DSH.

**Retrieve a missing update.** “Check only that job. Give me the final status and exact ending without rerunning it.” Include the workspace, original connection and job ID in a new chat. Request all pages at one revision for complete text.

Under Dot connections select the original connection. Find the title or ID in Work and check the original in Artifacts. Check callbacks in Notifications and recent tool calls in Diagnostics.

### Pass a delivery to another session

Ask “Give the full original table to another DSH session for review. Select two entries and quote each exactly.” No manual copying is needed.

In a 0.5 test, ChatGPT Dots obtained a URI from `harness_read_result` and supplied its revision and purpose via `harness_start_task.inputs`. The verified text matched byte for byte without a separate `resources/read` call. Other chats may summarize. Check the first message's references for source, revision and exact text. See [input limits](../../specs/v0.8/protocol.en.md#references).

<a id="delivery"></a>

## Trace what triggered a reply

```mermaid
sequenceDiagram
    participant A as Original session
    participant C as DSH plugin
    participant P as Platform event task
    participant U as Visible chat
    A->>C: Delegate and obtain work and job IDs
    P->>C: Subscribe to the job
    C->>P: Send HTTPS event on completion
    P-->>C: HTTP 2xx receipt
    opt Platform wakes session
      P->>A: Deliver event
      A->>C: Request result
      C-->>A: Return original revision
      A->>A: Generate reply
    end
    opt Platform displays the reply
      A-->>U: Unsolicited update
    end
```

Tools and jobs travel through the tunnel. Background updates require a client subscription and an HTTPS callback to a verified platform endpoint. Test connectivity, delegation, subscription and visible delivery separately. The plugin sees only its own steps. Cloud evidence below came from a separate test-account review. The plugin cannot access your ChatGPT account or history.

### ChatGPT Dots · Two jobs, one report

In a 0.5 trial a Dot submitted two parallel questions, returned a work ID, then read and combined both answers. Each completion event was delivered once. Times are relative to the first completion.

| Elapsed | Observation |
|---|---|
| 0 and 1.153 s | DSH recorded completion. Events carried job IDs and revisions without answers |
| 1.268 and 2.771 s | Platform returned HTTP 200 |
| 139.554 s | First overview request. No intervening polling |
| About 145 s | Original answers requested by separate job IDs |
| Finally | One unsolicited reply matched both answers and verification codes |

Without further queries, the Dot later supplied matching event IDs, revisions, occurrence times and platform receipt times unavailable from plugin queries. It reported recording the first event and checking the overview after the second. Evidence from both ends supports an event trigger. Tool logs alone cannot establish the trigger.

The roughly 137 seconds between the last receipt and first query is a single observation. The plugin cannot see actual turn start times, infer queue duration or promise a deadline. Avoid duplicate submissions while waiting.

### Cloud work session · Background results absent from Web

Two 0.3 observations on 2026-12-30 used the same cloud session and training connection. Times use UTC+8.

| Record | T84 subscribed after completion | T85 subscribed while running |
|---|---|---|
| Subscription effective / DSH finished | 19:39:35 / 19:38:17 | 19:44:22 / 19:44:58 |
| Platform receipt | 19:39:37 replay | 19:45:01 live |
| Automatic start / `harness_read_result` | 19:40:30 / 19:40:38 | 19:45:10 / 19:45:17 |
| Final answer generated | 19:40:44 result 389 | 19:45:22 final question title and random code |
| Automatic display | Unobserved. An earlier query ran during delegation | Unobserved. Delegation ended before reading the answer |

In T85 DSH generated a six-digit code after the initial turn. The cloud execution thread showed a trigger, successful tool call and final answer. Refreshing and reopening the chat from task details showed only the subscription confirmation. About eight minutes later a context-only request reproduced the answer ID, title and code correctly without new audited calls. That prompted response appeared on Web.

Background context persisted. Both automatic answers were absent from normal history. The cause could lie in recording, synchronization or display. Another cloud thread failed validation before subscribing. Verify each connection independently.

### Diagnose from evidence

| Symptom | Next step |
|---|---|
| Missing workspace or stale tools | Check tunnel, workspace and plugin. Refresh tools in the target session |
| Accepted without subscription | Check native subscription support. Subscribe to the exact finished job or read it directly |
| Verification failure or timeout | Check outbound HTTPS, proxy and authorization. Verify completion separately |
| OpenAI accepted, no visible reply | Keep IDs and times. Retrieve the original. Check the automation and chat if authorized |
| Automation still enabled | After testing, disable only the corresponding scheduled task if needed. DSH subscription expiry is independent |

See [MCP Events](https://developers.openai.com/plugins/build/mcp-events), [scheduled tasks](https://learn.chatgpt.com/docs/automations) and [Dots tasks and memory](https://learn.chatgpt.com/docs/dots/tasks-and-memory). Verify built-in app events, remote plugin events and local tools separately.
