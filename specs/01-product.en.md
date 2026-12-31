# 01 · DSH keeps the work and ChatGPT Dots evaluates it

[中文](01-product.md) · English

One person can use a development connection and a separate training connection. Select the connection before looking up work. It determines scope, credential references, state and record ownership. It cannot identify the caller.

## One request, three traceable results

Ask a Dot for exercises in three subjects. It decides what to split and run concurrently. The plugin returns one work ID and three job IDs. DSH manages three native sessions. Events can wake a subscribed client. The Dot reads each original and decides how to report. Without subscriptions, work still runs and remains retrievable.

| Object | Owner | Purpose |
|---|---|---|
| Connection | DSH plugin configuration | Tunnel, credential reference, workspaces and status |
| Workspace | DSH | Actual directory and native sessions |
| Work | Plugin ledger | Persistent objective, constraints, evidence, revisions and assignments |
| Job | Plugin ledger | One run, status, receipt, parent, evidence and native session ID |
| Session | DSH | Native messages, tool history and follow-up context |
| Delivery | Plugin records revision and source. DSH or workspace keeps text | Retrieve a specific answer or verified file revision without substituting the latest file |

A follow-up uses the completed job's session with a new job ID. Use the old ID for the old answer. Queued follow-ups stop on predecessor failure. The Dot can relay clarification while approvals stay in DSH. Archiving changes list visibility only.

## Management page

![Switch connections and work](../docs/screenshots/tabs.en.png)

Dot connections follows DSH language. Immediate connection and automatic startup are independent. Saving preserves current state. Renaming or changing startup alone does not restart clients. Diagnostics show status, latest actual call and actionable errors. Manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. Notifications show recorded times and OpenAI acceptance, plus a client acknowledgement only when present. It cannot prove display or reading.

Only management shows connection tabs. The separate guide hides count, refresh, creation and switching controls. Return restores connection, section and scroll position. Work, Artifacts, Notifications, Diagnostics and Settings share the selected scope. Editing preserves tabs with Settings selected. Creation hides other connections' sections. Confirm before discarding edits. Isolate late queries and forms. Use a tab list on narrow screens. Creation and deletion are explicit.

Work aggregates the [current state](03-contracts.en.md#work) of each chain. Two completions and one failure show partial failure. Three normal completions still show completed if an exercise is missing. ChatGPT Dots compares originals to requirements. Viewing, reading and archiving preserve outcomes. Chats and files grant no permissions.

## Distribution

One DSH Web package and a separate ChatGPT configuration per tunnel. No additional execution service. Verify proactive display by [client](../docs/openai/clients.en.md). See [setup](../docs/getting-started.en.md).
