# 02 · Integrating with DSH

[中文](02-architecture.md) · English

[Project](../README.en.md) · [Research](06-research.en.md) · [MCP contracts](03-contracts.en.md) · [Backlog](backlog.en.md)

Register a Cordis server plugin in the running DSH Web host, targeting `0.2.2-rc.5`. Dispatch through Session Controller. Read through Session Query. Reuse native agents, tools, workspaces and permissions. The plugin keeps durable work, decisions, jobs and notifications with verifiable references.

## 1. Compare five approaches

| Approach | Benefits | Decision |
|---|---|---|
| A. Host plugin | Resident in the same host with native events, workspaces and interactions | Selected. Requires version binding, authorization and idempotency |
| B. Persistent API Gateway Remote client | Same host with explicit identity, method policies and Web contracts | Alternative. Verify supported non-owner issuance, subscriptions, reconnection and permissions. |
| C. Official Webhook rules | Create Web root sessions with preset, scope, source and failure cleanup | Creation reference. Requires separate durable queue, deduplication and follow-up |
| D. Separate SDK JSON-RPC or ACP | Controlled independent agent and structured events | Shared paths cannot ensure Web execution, approvals or a single writer |
| E. Browser or desktop renderer | Can see existing sessions | Requires persistent client. Freezing, offline operation, loopback routing and competing clients prevent unattended guarantees |

In-process calls may pass the non-Remote branch of `remoteAccess.allows`. The MCP endpoint checks identity, action, resource and expiry independently.

<a id="tunnels"></a>

## 2. Two tunnels on one host

Both connections grant access to X. Only B grants access to Y. Arrows trace requests. The host opens outbound connections.

```mermaid
flowchart TB
  D["ChatGPT Dots"] --> A["ChatGPT · A"]
  D --> B["ChatGPT · B"]
  A --> TA["Tunnel A"]
  B --> TBX["Tunnel B"]
  subgraph Host["One DSH Web host and dot-use-dsh bundle"]
    TA --> CA["Official client A"]
    TBX --> CB["Official client B"]
    CA -->|Internal token A| M["Loopback MCP"]
    CB -->|Internal token B| M
    M --> P["Per-connection authorization and shared write scheduling"]
    P -->|A and B| W1["Workspace X"]
    P -->|B only| W2["Workspace Y"]
    P --> J["Shared database with scoped jobs and subscriptions"]
  end
  J -.->|Valid subscription| E["Platform HTTPS callback"]
  E -.->|Verify in original chat| D
```

Calls on one connection share its grants. Audit identifies the connection only. Subscriptions require separate registration.

### Configuration and runtime

| Owner | Responsibilities |
|---|---|
| `ctx.storageDomain` | Validate and persist identity, name, tunnel ID, references, workspace selection and options by connection. Renames preserve ownership. Reject duplicate tunnels |
| `ctx.credentials` | Resolve dedicated keys or explicitly selected OPENAI_API_KEY on host only. Keep internal tokens separate and preserve shared provider keys on deletion |
| `ctx.subprocess` | Monitor verified official 0.0.23 clients. Share executable only. Isolate process, configuration, directory, health and credentials. Never kill by name |
| Streamable HTTP MCP | One loopback endpoint. Reject missing, ambiguous, expired and disabled credentials. Never trust self-reported identity or select a fallback connection |
| Scheduler and storage | One scheduler. `journal.sqlite` for work, events and outbox. `audit.sqlite` for scoped calls. Native history stays in DSH |

Register the same panel ID in `sidebar.panellist` and `main`. The panel calls `dotUseDshAdmin.call`. While visible, it checks for updates every six seconds, pausing for editing and open dialogs. Recheck membership and archive status before opening native sessions. Jobs and notifications continue when the page closes.

### Lifecycle

1. Verify capabilities, open storage, acquire the writer lock and reconcile pending work. Check scope and executable before starting clients.
2. Check readiness and back off on exits per connection. Immediate connection and automatic startup are separate. Renaming keeps the connection. Manual disconnection preserves the startup preference.
3. Disconnect by revoking the route and stopping its client. Recheck accepted work and subscriptions separately. On unload pause admission, stop retries and listeners, reclaim clients, then close MCP and storage.

## 3. Durable work records

### Storage and consistency

| Records | Invariant |
|---|---|
| `works`, `revisions`, `decisions` | Bind connection and workspace. Append sources and constraints by revision |
| `jobs`, `receipts` | Commit jobs, input IDs, pending prompts and receipts together. Keep parent and child in one work item |
| `observations`, `work_heads` | Check event order and ownership. Update [chain counts](03-contracts.en.md#work) and overview. Flag gaps |
| `artifacts`, `deliveries` | Bind jobs to output versions. Sessions and files retain originals |
| `dw_events`, `dw_subscriptions`, `dw_outbox` | Separate facts, grants and queued sends. Send after commit |
| `mcp_calls` | Record objects, outcomes and ranges separately |

Keep inference, network calls and slow reads outside transactions. The first `write` or `edit` claims a writer by workspace and directory binding. Conflicts return `BUSY`. Terminal states release the lock. `needs_check` retains it. Detect external writes by checking content and revision.

### Events and delivery

```mermaid
flowchart LR
  N[Native event or reconciliation] --> C[Verify ownership and sequence]
  C --> F[Commit facts, overview and cursor]
  F --> H[Overview and search]
  F --> K{Important change and subscription?}
  K -->|No| L[Record silently]
  L --> M{Verified late match?}
  M -->|Yes| O
  K -->|Yes| O[(Transactional outbox)]
  O --> P[Recheck scope, expiry and revision]
  P -->|Invalid| Z[Stop and record reason]
  P -->|Valid| W[Signed callback]
  W -->|Temporary failure| O
  W -->|Accepted| R[Persist receipt]
```

Recheck subscriptions and grants before sending. Retry temporary failures and stop on revocation or unsubscribe. After callback verification, match late subscriptions to recorded terminal events. See [matching, deduplication and receipts](03-contracts.en.md#events).

## 4. Reuse DSH

| Native capability | Plugin boundary |
|---|---|
| Workspace Registry and session environment | Authorize IDs, membership, environment and canonical roots independently of display names |
| `sessionController.create` | Reserve candidate ID. Verify actual ID, workspace, directory, blank state and preset before dispatch |
| Agent and permission presets | Fix tool, sandbox and approval boundaries. Reject arbitrary global models, directories or permissions |
| `sessionController.prompt` | Listen first. Track unique requestId/rpcId, queue, persistence, start and finish |
| Session Query and Projection | Filter and redact active and cold sessions. Page without waking agents. Recover gaps by sequence |
| Resume | Continue after completion or queue locally. Preserve parent and input IDs. Reject ordinary prompts to subagent-only sessions |
| `updateQueue` and `cancel` | Remove only owned input. Check active ownership and remaining queue |
| Goal | Keep requirements in prompts and work records. Preserve long-term goals independently of execution |
| Tool results and workspace snapshots | Compare write receipts and file digests to report attribution, gaps and readable versions |
| Questions and approval | Relay eligible questions only. Keep approvals in DSH |

## 5. Official examples

[Schedule and Webhook](06-research.en.md#2-dsh-documentation-and-installed-source) illustrate session resumption and restricted root creation. Register input intent before observing native events. `sessions.flush` confirms persistence. An answer still requires a matching completed turn.

## 6. First job

```mermaid
sequenceDiagram
  actor U as User
  participant D as ChatGPT Dots
  participant P as Plugin
  participant J as Ledger
  participant H as DSH
  participant W as DSH Web
  U->>D: Find project, fix and verify
  D->>P: harness_start_task
  P->>J: Register scope, job, retry key and intent
  P-->>D: accepted, work_id and job_id
  P->>H: Create and verify session, directory and preset
  P->>H: Observe then prompt with stable requestId
  H-->>P: Inbox receipt
  P->>J: Match durable input and turn
  H->>H: Edit and test
  H-->>P: Tools, answer and terminal event
  P->>J: Update evidence, overview and events
  opt Verified subscription
    P-->>D: Platform callback
  end
  D->>P: harness_overview or harness_get_task
  P-->>D: Results, evidence, gaps and session
  opt Long text
    D->>P: harness_read_result by job_id
    P->>H: Verify RPC, turn, visible messages and revision
    P-->>D: Redacted range, length and cursors
  end
  U->>W: Open session
  W->>H: Native workspace and history
  D->>U: Report results and gaps
  opt Authorized follow-up
    D->>P: harness_followup_task
    P->>H: New input in original session
  end
```

## 7. Follow-up and deduplication

The session adapter supplies a registered workspace and proposed session ID. `agent.model.select` preserves the host default. Follow-ups skip creation. Before restoring a cold session, check prior events, directory, agent and permission presets.

Plugin `queue` waits for predecessor success. At dispatch, `sessionController.prompt` uses native `mode=queue` and links `requestId` to `source.rpcId`. Native deduplication checks inbox and user messages. Plugin receipts also cover retries before creation and lookup across sessions.

## 8. Verification boundaries

Use the [acceptance matrix](04-delivery.en.md) for headless operation, denied access, interrupted dispatch, competing answers, cancellation and recovery. Cover the interval after local commit when native acceptance is uncertain.

## 9. Long results

At completion record the session, input ID, turn, assistant sequence, revision, length and preview. Recheck visible messages and version on each read. Redact before [UTF-8 pagination](03-contracts.en.md#6-long-results-and-audit). Report missing or changed originals without substituting previews or newer answers.
