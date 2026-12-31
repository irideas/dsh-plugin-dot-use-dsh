# 05 · DSH Web management interface

[中文](05-management.md) · English

[Specifications](README.en.md) · [Execution and evidence](04-execution.en.md) · [Operations](06-operations.en.md) · [Verification](07-verification.en.md)

The DSH Web owner opens **Dot connections** from the sidebar. The plugin configuration card shows the ready count and links to the same panel. The server checks the owner's identity and live peer on `dotUseDshAdmin.call`. Tunnel callers cannot use [MCP tools](03-mcp.en.md#tools) to edit connections, manage credentials or read administrative diagnostics.

<a id="navigation"></a>

## Choose a connection, then a section

| Location | Behavior |
|---|---|
| First visit | With no connections, show the add action and setup guide. Otherwise restore the last selected connection if present, or select the first. The initial view defaults to Work when no previous position is available |
| Connection bar | Tabs show the name, status and count awaiting action. Duplicate names get distinct ID prefixes. A dash indicates an unknown count. Search by name or scope text. The selected tab scrolls into view |
| Within a connection | Work, Artifacts, Notifications, Diagnostics and Settings share the selection. Following a work or job link carries the query and offers a return to the previous view. The separate User guide restores the reading position on return |
| Switching or removing | In memory, the panel keeps each connection's section, list query, selection, pagination and scroll position by revision. Local storage holds only the last selected connection ID. Removing the current connection prompts a new choice without automatically opening another connection's records |

Creating a connection hides the previous connection's sections. Editing keeps the connection tabs and selects Settings. Leaving a modified form offers a choice to keep editing or discard changes. The page asks the browser to warn before unloading an unsaved draft. Refreshing workspaces inside the editor updates only the choices and observation time, preserving the selection and other fields. Drafts do not survive a page reload.

<a id="scope"></a>

## Settings and access

- **Connection identity.** Up to 32 connections are supported. The name is editable. A Tunnel ID is unique and read-only after creation. DSH's credential service stores dedicated keys. Leaving the field empty during editing can retain an existing dedicated key. Reuse is available only for a configured shared DSH reference. Sources are selected explicitly. A missing dedicated key never falls back to the shared one. The editor never preloads a stored key and clears the field on source change or submission.
- **Workspaces.** Choose 1–32 eligible registered DSH workspaces per connection. Individual selection is the default. **All current workspaces** fixes the selection at that moment. After refreshing, the owner can include new entries manually. Automatic expansion requires **Automatically include future workspaces**. The form shows additions, removals, missing entries, execution access and the impact on active jobs and subscriptions. Expansion waits for active jobs. Exceeding the limit retains the previous scope and displays a warning.
- **Execution and network.** Connection users share access to sessions and files, and delegated jobs can write files. Isolated engineering commands default to off and the switch is available only on Linux x64. Advanced settings accept an absolute client path and a loopback HTTP proxy. The tunnel and callback routes show separate configuration sources. A connection proxy applies to client downloads, tunnel lookups and connections. It leaves callback and model routes unchanged. See [Operations](06-operations.en.md).
- **Connection lifecycle.** On creation, **Connect immediately after creation** and **Connect automatically when DSH starts** govern the current and next startup independently. Manual disconnection preserves the startup preference. Edits preserve the current connection state. Changing only the name or startup preference keeps the runtime. Active jobs prevent credential replacement, scope changes and deletion. Disconnect and delete require confirmation. Disconnect stops the tunnel while accepted jobs continue and subscriptions may still deliver. Deleting removes the entry and dedicated credential and revokes subscriptions. Native sessions and files remain.

### First query after saving

`connection.save` returns a connection ID and a new summary snapshot. The panel adopts that snapshot and returns to Settings. The **connection revision** identifies the scope for queries. The **work revision** tracks changes to a work record. They serve different purposes.

1. A changed connection revision invalidates that connection's previous view, selection, details and cursors. Work, Artifacts, Notifications and the call history in Diagnostics start on page one. Other connections with unchanged revisions keep their positions.
2. For example, expand from one workspace with no records to four workspaces containing five existing visible work records. On opening Work, the first `works.page` uses the returned ID and revision, with no previous cursor. The list goes **from 0 to 5 records** without a second refresh. Replacing one workspace with another also requires a fresh query even though the count stays at one.
3. Work, artifacts and events are restricted to the connection and current workspace membership. Audit records additionally require the entire recorded set of workspace IDs to match the current set. Management list cursors bind the action, query, revision and scope. They expire after an hour. Return to page one after expiry. Saving a stale revision is rejected and the draft remains for review.

Same-origin tabs broadcast only save or deletion signals and fetch their own summaries. Returning to the foreground, window focus and checks roughly every six seconds help synchronize views. Background synchronization avoids overwriting edits. Changing queries cancels earlier requests and isolates late results by query identity. Background list refresh pauses while the page is hidden, the panel is busy, a dialog is open or the user is reading Artifacts. Closing the panel does not stop host execution.

## Reviewing records

The panel queries existing records by connection ID and revision. Each section uses the following internal operations.

| Section | Queries | Changes or checks |
|---|---|---|
| Connections and Settings | `connections.summary`, `connection.detail` | `connection.save`, `connection.connect`, `connection.disconnect`, `connection.delete` |
| Work | `works.page`, `work.detail` | `session.check`, `question.answer`, `task.archive` |
| Artifacts | `artifacts.page`, `artifact.read`, `changes.page`, `change.read` | Read-only |
| Notifications | `events.page` | Read-only |
| Diagnostics | `connection.detail`, `audit.page` | `connection.check` |

### Work

Search by title, objective, work ID, job ID or session ID. Work and job lists page independently. Filters distinguish attention, incomplete plans, pending or queued jobs, running work and outcomes. Archived work has its own filter and retains the [execution phase and counts](04-execution.en.md#lifecycle). Mixed outcomes show failure or cancellation counts.

- Expand a job to inspect the chain, current job, preview and tool results. Objectives and decisions retain their sources. The panel indicates excerpts and shows up to 20 recent decisions and the last 20 tool checks per job.
- Opening a native session rechecks the job, workspace and session ID, then verifies current host membership and session archive status. Pending checks, archived or missing sessions and mismatched membership prevent opening. Native session archiving is separate from archiving and restoring terminal jobs in the plugin.
- Answer ordinary questions individually. If acceptance is unclear, the open form retains answers and the request ID. Retry unchanged to check the receipt. Editing an answer generates a new request ID. Approvals and Web-only questions go to DSH. The panel offers no controls for starting, continuing or cancelling jobs. See [Interaction and recovery](04-execution.en.md#recovery).

### Artifacts

Expand a work record and choose a job. Page through replies and files separately from the list of changes. The reader shows source, revision and either byte range or starting diff line. It flags summary-only entries, stale historical diffs and incomplete records. Test status and exit code are shown separately from the [delivery version match](04-execution.en.md#evidence).

Copy the current page of text or a diff. For multi-page text up to 1 MiB, full copy can read up to 160 pages. It checks artifact ID, revision, total length and consecutive UTF-8 byte ranges on every page. A gap or version change prevents writing to the clipboard. Clipboard denial has a separate message.

### Notifications

Switch between **Subscribable events** and **Execution history**. Search by work, job or event ID. Expand an event to compare matching and current subscriptions by destination, then check queueing, catch-up, retries, HTTP responses and multiple [client receipts](03-mcp.en.md#receipts). No matching subscription, unknown evidence, no queue entry and failed delivery are distinct. Each event shows up to 16 deliveries and 16 receipts, with omissions indicated. Return to the job, or open the original result for completion and artifact events. Check the original conversation for a user-visible report.

### Diagnostics

A manual check may download and install the client. It runs a self-test and verifies that the credential can read tunnel details. Tunnel readiness, manual checks and successful tool calls are recorded separately. The default view shows failures and the latest successful tool call. Search or filter for HTTP, RPC and tool errors, duration, related objects and read ranges. Disabled audit logging, unavailable audit data and an empty history have distinct messages.

Technical details show tool capabilities and a diagnostic summary that can be previewed and copied. The summary excludes connection names, object IDs, paths, proxy addresses, credentials and arbitrary error text. Settings and call details expose more information and require separate review before sharing.

## Empty states, errors and accessibility

- Reset filters when no records match. A scope with no work records directs the owner to submit work, review settings or diagnose the connection according to its state. Read errors offer a retry. `BINDING_CHANGED` blocks Work, Artifacts and Notifications while retaining Settings and Diagnostics.
- The panel, sidebar, configuration card, dates and help links follow the DSH Chinese or English locale. Workspace content stays in its original language. Narrow layouts stack work lists and details.
- Connection tabs support Left, Right, Home and End. Use Up, Down and Enter in the finder. Dialogs have accessible titles and support Escape when unlocked. Text labels, focus outlines, expansion state and alerts supplement color and icons.

Panel `client/view.ts` · Editor `client/settings.ts` · Loading and interaction `client/ui.ts` · Management service `src/admin/manager.ts` · History queries `src/admin/history.ts` · Scope change scenario `test/host/records-ui.ts`
