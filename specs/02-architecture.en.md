# 02 · Integrating with DSH

[中文](02-architecture.md) · English

[Project](../README.en.md) · [Research](06-research.en.md) · [MCP contracts](03-contracts.en.md) · [Backlog](backlog.en.md)

Register a Cordis server plugin in the running DSH Web host, targeting `0.2.2-rc.5`. Dispatch through Session Controller. Read through Session Query. Reuse native agents, tools, workspaces and permissions. The plugin keeps durable work, decisions, jobs and notifications with verifiable references.

## 1. Compare five approaches

Evaluate unattended operation, native session and workspace continuity, follow-up, cancellation, ownership, interaction and recovery in that order.

| Approach | Benefits | Decision |
|---|---|---|
| A. Host plugin | Resident in the same host with native events, workspaces and interactions | Selected. Requires version binding, authorization and idempotency |
| B. Persistent API Gateway Remote client | Same host with explicit identity, method policies and Web contracts | Fallback if in-process context fails. Verify supported non-owner issuance, subscriptions, reconnection and permissions. Never copy login cookies |
| C. Official Webhook rules | Create Web root sessions with preset, scope, source and failure cleanup | Reference only. Returns after submission and lacks durable queue, deduplication and arbitrary follow-up |
| D. Separate SDK JSON-RPC or ACP | Controlled independent agent and structured events | Shared paths cannot ensure Web execution, approvals or a single writer |
| E. Browser or desktop renderer | Can see existing sessions | Requires persistent client. Freezing, offline operation, loopback routing and competing clients prevent unattended guarantees |

In-process code is trusted. `remoteAccess.allows` can return true outside Remote calls. Validate identity, action, resource and expiry independently. Stop rollout if isolation fails and evaluate B without impersonation.

<a id="tunnels"></a>

## 2. Two tunnels on one host

Create Development and Training separately in ChatGPT with distinct tunnel IDs. Arrows trace requests. DSH initiates network connections outward.

```mermaid
flowchart TB
  C["Codex session"] --> A["ChatGPT plugin · Development"]
  D["ChatGPT Dots"] --> A
  D --> B["ChatGPT plugin · Training"]
  A --> TA["Tunnel A"]
  B --> TBX["Tunnel B"]
  subgraph Host["One DSH Web host and dot-use-dsh bundle"]
    TA --> CA["Official client A"]
    TBX --> CB["Official client B"]
    CA -->|Internal token A| M["Loopback MCP"]
    CB -->|Internal token B| M
    M --> P["Per-connection authorization and shared write scheduling"]
    P -->|A and B| W1["Calculator sessions and files"]
    P -->|B only| W2["Manual sessions and files"]
    P --> J["Shared database with scoped jobs and subscriptions"]
  end
  J -.->|Valid subscription| E["Platform HTTPS callback"]
  E -.->|Verify in original chat| D
```

Codex and ChatGPT Dots using Development both appear as A. Logs alone cannot identify users or clients. Training requires separate authorization. Callbacks require subscriptions independent of tool calls.

### Configuration and runtime

Register once per Web profile. Share the package panel ID across `sidebar.panellist` and `main`. DSH manages pinning, collapse and navigation. `plugins.bundle.config` provides a summary and `layout.selectPanel` shortcut. Release slots on unload.

Use authorized `dotUseDshAdmin.call`. Refresh every six seconds while visible or manually. Clear timers and unsaved keys on unload. Ignore stale responses. Check `sessions.list` and `workspaces.list` for availability and archive state before `uiWorkspace.openSession`. Keep configuration, keys and diagnostics outside MCP. Closing the page leaves jobs and callbacks running.

| Owner | Responsibilities |
|---|---|
| `ctx.storageDomain` | Validate and persist identity, name, tunnel ID, references, workspace selection and options by connection. Renames preserve ownership. Reject duplicate tunnels |
| `ctx.credentials` | Resolve dedicated keys or explicitly selected OPENAI_API_KEY on host only. Keep internal tokens separate and preserve shared provider keys on deletion |
| `ctx.subprocess` | Monitor verified official 0.0.23 clients. Share executable only. Isolate process, configuration, directory, health and credentials. Never kill by name |
| Streamable HTTP MCP | One loopback endpoint. Reject missing, ambiguous, expired and disabled credentials. Never trust self-reported identity or select a fallback connection |
| Scheduler and storage | One scheduler. `journal.sqlite` for work, events and outbox. `audit.sqlite` for scoped calls. Native history stays in DSH |

### Lifecycle

1. Check versions and capabilities, open storage, acquire sole writer and reconcile pending work. Allow empty setup without inheriting grants.
2. Validate scope and secure MCP before preparing pinned downloads or trusted installed clients. Verify before launch. Connect outward with per-connection credentials.
3. Observe per-process readiness. Use bounded backoff for exits, avoid duplicate clients and isolate failures. Report configuration, verification and credential actions.
4. Separate immediate and startup connection. Save preserves current state. Name or preference changes alone avoid reconnection. Manual disconnection preserves startup preference. Stop the client and revoke its internal route. Check accepted jobs and subscriptions separately. Block revoked deliveries and stale reconnects. Never replay work on disconnect.
5. On reload or shutdown pause admission, checkpoint, detach listeners, stop retries and reclaim clients before closing MCP and storage. Preserve sessions and workspaces.

## 3. Durable work records

One plugin and SQLite ledger share transactions and authorization. No extra model executor. Logical records may share tables if constraints remain intact.

| Records | Constraints |
|---|---|
| works, work_revisions, decisions | Bind scope and workspace. Append monotonic revisions with source, reason, time and confirmation. Compare expected versions |
| jobs, attempts, receipts | One work per job. Parents stay within work. Record session, input, turns, attempts and unique connection/request pair |
| artifacts, checks | Pin job, version, native turn and actual command outcome. Git, files and build records own originals |
| observations, checkpoints | Deduplicate source, session, generation and position. Advance only continuous ranges. Retain gaps |
| work_heads, search_index | Rebuild from confirmed facts with work_revision, as_of, missing and stale markers. Filter before ranking, counting or excerpts. Invalidate revoked access |
| events, subscriptions, outbox | Persist facts, grants and pending sends separately. One delivery per subscription and event. Keep unsubscribed changes internal |
| Audit and subscription history | Record tool, time, origin, object, ranges, errors and changes separately from delivery receipts |

Atomically create or validate work and store attempts, receipts, constraints, initial facts and intent before contacting DSH. Independent investigations may add roots. Follow-ups reuse sessions. Cancellation affects one job.

Deduplicate native changes and verify turn and version. Commit observation, progress, [chain counts](03-contracts.en.md#work), archive state, cursor and notifications together. Increment revision for material changes only. Keep inference, network and slow reads outside transactions. Never authorize writes from stale views. Preserve explicit objectives and sourced constraints. Summaries, guesses and unattributed Web inputs cannot become confirmation. Recheck native access without copying complete sessions.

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

Prefer native events. Check missing sources incrementally only for pending work. Separate observation, work and subscription cursors. Coalesce progress and suppress duplicate blockers or resolved interactions. Preserve terminal facts and required decisions.

Send after commit. Deduplicate by event ID and revision. Distinguish acceptance, platform triggers and actual user action. Recover observation and native inputs before retrying valid deliveries. Flag gaps without replaying jobs. Freeze temporary subscriptions on completion while preserving pending final delivery until success, expiry or abandonment. Stop immediately on revocation or unsubscribe. Authorize longer subscriptions separately.

After callback verification, atomically register and match late subscriptions by exact job or latest accepted job. Dispatch never waits for subscription. See [seven published events and four internal records](03-contracts.en.md#events) and [acceptance](04-delivery.en.md).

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
| `deliverables/presented` and `workspace/changes` | Verify type, boundary, version, digest and source. Changes can be truncated |
| Questions and approval | Relay eligible questions only. Keep approvals in DSH |

## 5. Official examples

Schedule creates or restores sessions, manages inboxes and calls `sessions.flush` after delivery. Receipts can precede answers. Recovery handles idle agents with queued input. Preserve source and implement independent retry rules. Webhook creates root sessions and applies presets under trusted code without durable replay. Restrict natural-language requests by resource, action and concurrency. Use registered IDs instead of path-based workspace creation.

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

`principalOf` in `dsh-typert-protocol/src/principal.ts` returns undefined for owner and in-process calls outside Remote context. Audit trusted endpoint, grant, request and native input separately without claiming a Web identity.

Creation accepts either workspaceId or cwd. Use the registered ID and verify the result. Skip creation on follow-up. Prompt takes sessionId, requestId, mode, content and optional clientTimeZone. Nonempty input stores source.rpcId. Reject blank prompts that could resume failure. Native queue calls agent.followup and steer calls agent.steer. Plugin queue waits locally until success.

`hasPromptRequest` in commands.ts checks agent/inbox/spliced and user/message excluding inherited fork events. Plugin receipts also cover pre-creation, lost acknowledgements, duplicate decisions and cross-session lookup.

## 8. Verification boundaries

Test headless prompt context and deduplication without impersonation. Require equivalent source, IDs, durable receipts, workspace and grants before using lower-level followup. Otherwise evaluate authorized Remote. Verify actual file, tool, proxy and approval isolation. Disable team members until equal or narrower permissions are proven. Crash-test database, queue and persistence windows. Leave unreconciled outcomes unknown. Verify question receipts, competing answers, cancellation and reload. Verify private MCP and callbacks separately with actual Dot discovery, writes, identity, receipts and refresh.

## 9. Long results

Freeze session, request, turn, assistant sequence, revision, length and preview at completion. Keep original text in DSH. Recheck RPC, unique completed turn, visible user and assistant messages, sequence, role, length and revision on each read. Report unavailable or changed content without reconstructing from previews or using newer answers.

Redact before UTF-8 paging. Bind revisions to workspace, session, sequence and full redacted text. Reauthorize cursors. Work, audit and native sessions have separate lifetimes. Audit stores metadata only. See [operations](../docs/operation.en.md#pagination).
