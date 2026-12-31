# 01 · DSH keeps the work and ChatGPT Dots evaluates it

[中文](01-product.md) · English

Users delegate work in ChatGPT Dots and inspect sessions and artifacts in DSH Web. A Dot splits the request, checks the originals and reports back. DSH runs the jobs. The plugin records each job and its evidence under the originating connection.

## One request, three traceable results

A user requests exercises for three subjects. The Dot [submits three assignments together](v0.8/README.en.md) and receives one work ID and three job IDs. DSH opens one session per subject. Two completions and one failure show a partial failure. If all three finish but a subject is one question short, the Dot can continue that session. The new job ID identifies the supplement. The old ID still identifies the original answer.

| Object | Owner | Record |
|---|---|---|
| Connection | Plugin configuration | One tunnel, credential reference, workspace scope and startup settings |
| Workspace | DSH | Directory and member sessions |
| Work | Plugin ledger | Objective, constraints, sources, revisions and assignments |
| Job | Plugin ledger | One run, receipt, parent, status, evidence and session ID |
| Session | DSH | Messages, tool history and context for follow-ups |
| Artifact | Plugin tracks source and revision. DSH or the workspace keeps the text | Verifiable answer or file revision |

A queued follow-up runs after its predecessor succeeds. The Dot can relay ordinary answers. Users approve actions in DSH. Archiving preserves [job history and execution status](03-contracts.en.md#work).

## Management page

![Switch connections and work](../docs/screenshots/tabs.en.png)

**Dot connections** follows the DSH language. Select a connection, then use **Work** for progress, **Artifacts** for originals, **Notifications** for deliveries and receipts, **Diagnostics** for calls and **Settings** for scope. The connection identifies the record owner. Individual callers share that identity.

Each connection retains its section and scroll position. Switching isolates forms and late responses. Narrow screens offer a connection list. Editing keeps the tabs and selects Settings. Creation hides other connections’ sections. Confirm before discarding edits. Leaving the separate guide restores the previous location.

## Distribution

Install one DSH Web plugin and configure each tunnel separately in ChatGPT. Clients can subscribe to events or query by work ID. Verify proactive replies in the [original chat](../docs/openai/clients.en.md#delivery).

[Setup](../docs/getting-started.en.md) · [Architecture](02-architecture.en.md) · [Tool contracts](03-contracts.en.md)
