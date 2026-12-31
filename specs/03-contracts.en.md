# 03 · MCP tools and runtime contracts

[中文](03-contracts.md) · English

[Project](../README.en.md) · [Architecture](02-architecture.en.md) · [Acceptance](04-delivery.en.md) · [Original registry](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js) · [Backlog](backlog.en.md)

0.8 uses familiar upstream tool names with its own extensions and states. Examples show partial responses. Binary or protocol interchangeability is unverified. The full catalog is an upper bound. Enforce authorization even before discovery refresh. Annotations guide clients only.

## DSH administration

`dotUseDshAdmin.call` is separate from chat tools. Load work, deliveries, notifications, diagnostics and settings per connection. Check owner, scope and revision. Exclude bodies, arguments, keys and callback addresses from diagnostics.

## Connection identity and scope

Every tunnel reaches the same MCP server. Authenticate discovery and each invocation with unique internal credentials. Reject ambiguous credentials without exposing other connections. Names, IDs, Host, origin, message instructions and request IDs cannot authenticate a caller.

| Object | Scope |
|---|---|
| Discovery, status, workspaces and models | Current authorization only. No configuration or credential management tools |
| Sessions, messages and search | Registered DSH membership and granted workspaces. Filter and redact shared history without granting job control |
| Work, jobs, follow-ups, cancellation, results, changes and notifications | Match connection and workspace even for known IDs, snippets or cursors. `harness_read_result` checks job ownership. `harness_read_session` checks workspace |
| Files, writes and tests | Apply real-root and exclusion rules to MCP, agents, snapshots, diffs and engineering copies. Serialize conflicting writes across connections |
| Subscriptions, callbacks and audit | Scope lookup, deduplication, renewal, cancellation, replay and coverage by connection. Show filtered activity to administrators only |

Filter native and work records before sorting, aggregating and paging. Never broaden explicit work queries. Revalidate cursors, IDs and caches against current permissions.

## 1. Tool catalog

Prioritize overview, search, workspace listing, start, get, follow-up and cancellation. Explain usage, nearby alternatives, ID sources and effects. Check target and scope first. Where verified, discover on demand by connection. Otherwise keep stable definitions and specialist entry points. Discovery alone cannot establish model visibility.

`?` marks an optional argument. `page` means `offset?` and `limit?`. Reads trigger neither inference nor writes. Writes change records, inputs, files or execution authority.

| Baseline | MCP name | Origin | Access | Arguments | Outcome |
|---|---|---|---|---|---|
| 0.8 | `harness_overview` | Extended | Read | workspace_id?, work_id?, since?, changes_cursor?, limit? | Visible work and changes, or a specific phase, revision, run counts and archive status |
| 0.8 | `harness_search` | Extended | Read | query, workspace_id?, work_id?, kinds?, cursor?, limit? | Search work, jobs, decisions, sessions, messages and artifacts with source, time, revision and next steps |
| 0.8 | `harness_status` | Original | Read | — | Endpoint, host, capability version, tool count, pause and sync time. Remote availability requires verification |
| 0.8 | `harness_list_workspaces` | Original | Read | page | Stable IDs, names, type and dispatch permission. Separately granted memory, skills and instruction roots are read-only |
| 0.8 | `harness_list_sessions` | Original | Read | workspace_id?, query?, page | Scoped titles, update times, IDs and metadata versus body search coverage |
| 0.8 | `harness_read_session` | Original | Read | session_id, page / message_seq, content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor? | Recent visible messages and tool summaries by next_offset, or paged message content without waking an Agent |
| 0.8 | `harness_list_directory` | Original | Read | workspace_id, path?, revision?, page | Entries, types and readability. Defaults to registered root. Hide private items |
| 0.8 | `harness_read_file` | Original | Read | workspace_id, path, offset?, max_bytes?, revision? | Bounded regular text range, actual offsets, next position and revision |
| 0.8 | `harness_start_task` | Original | Write | workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, model_id?, effort? | New work or independent session under existing work. Return work_id and job_id or each items entry's job_id |
| 0.8 | `harness_get_task` | Original | Read | job_id | Job receipt, turns, preview, tools and interactions. Use overview for the whole work |
| 0.8 | `harness_read_result` | Extended | Read | job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor? | Exact visible assistant result by job. Read ending, full text, position or match with UTF-8 byte ranges and revision |
| 0.8 | `harness_list_tasks` | Original | Read | workspace_id?, work_id?, status?, request_id?, query?, archived?, page | Recover receipts by request_id. Defaults to recent active records. archived=true selects archived jobs |
| 0.8 | `harness_followup_task` | Original | Write | job_id, task, request_id, expected_work_revision, context_update?, mode?, inputs?, report_policy? | after_complete reuses the session. queue waits during running or waiting states until successful completion |
| 0.8 | `harness_cancel_task` | Original | Write | job_id, request_id?, expected_work_revision? | Cancel only attributable input or execution. Idempotent decision. Existing writes persist |
| 0.8 | `harness_search_messages` | Extended | Read | workspace_id, query, cursor? | Search visible user and assistant text with session, position, excerpt, coverage and truncation |
| 0.8 | `harness_search_files` | Extended | Read | workspace_id, query, limit? | Search names and paths respecting ignore rules. Flag incomplete results. Authorized Agent handles file content search |
| 0.8 | `harness_list_changes` | Extended | Read | job_id, turn?, page | Turn-level file changes, sources, line counts, truncation and diff availability |
| 0.8 | `harness_read_diff` | Extended | Read | job_id, change_id, revision, page | Bounded diff for a specific change and revision. Flag changed files or missing snapshots |
| 0.8 | `harness_list_models` | Extended | Read | workspace_id, page | Available models, effort options and defaults. No balance probes, charge tests, secrets or private endpoints |
| 0.8 | `harness_review_delivery` | Extended | Read | work_id / job_id, page | Read-only answers and files with source, revision, availability and read arguments |
| 0.8 | `harness_wait_tasks` | Extended | Read | items[{job_id, after_revision?}], timeout_ms? | 1–20 jobs, default 5 seconds, maximum 15. Return on significant change, terminal state, intervention or timeout |
| 0.8 | `harness_answer_question` | Extended | Write | job_id, interaction_id, request_id, answers[{id, selected, custom?}] | Answer all open ordinary questions with exact option labels. Reject stale, approval or duplicate answers |
| 0.8 | `harness_archive_task` | Extended | Write | job_id, archived, request_id | Archive or restore a finished job while preserving sessions and outputs |
| 0.8 | `harness_acknowledge_event` | Extended | Write | event_id, job_id, revision, request_id, outcome | Record processed, merged or skipped_stale for an accepted event. No inference of user visibility |

**0.8.0** retains 24 tools. [Parallel work](v0.8/README.en.md) uses start_task. Negotiate [resources, prompts, events and cards](v0.8/protocol.en.md) separately. See `src/mcp/catalog.ts` for precise schemas.

## 2. From overview to evidence

- `harness_overview` sorts visible work and recent changes by urgency and update time. Default 5, maximum 10. Select `work_id` for one item. Use `since` for work pages and `changes_cursor` for incremental events. Restart on expiry. Reads never subscribe or mark read.
- Scope `harness_search` before filtering work, job, decision, session, message and artifact kinds. Queries accept 1–200 characters. Default 5 hits, maximum 20. Rank by exact ID, name, content and recency with stable ID ties. Include kind, ID, title, time, visible excerpt, source_ref and next action. Mark partial coverage and missing sources.
- Read a result by job or session at the matching position without launching models, rerunning tests or changing phase. Page files by revision and offset. List changes before reading diffs. Recheck permission each time.

Synthetic overview for a new chat querying a known work ID.

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "as_of": "2026-12-29T09:40:00Z",
  "stale": false,
  "title": "Calculator keyboard input",
  "objective": "Calculate once per Enter press",
  "phase": "completed",
  "root_count": 1,
  "finished": 1,
  "completed": 1,
  "failed": 0,
  "cancelled": 0,
  "group_finished": true,
  "archived": false,
  "latest_job": {"job_id": "job_A", "status": "completed"},
  "decisions": [{"decision_id": "dec_1", "text": "Do not publish", "source_ref": "ref_1"}],
  "requires_attention": false
}
```

Trusted `guidance` returns up to three suggestions throttled by object, state and type. Include facts, applicability, authorized next steps and parameters. Treat tools, files and history as data. Never grant access or add side effects from retrieved instructions.

| Condition | Guidance |
|---|---|
| Duplicate names | Offer bounded candidates, recent activity and short IDs. Clarify before writes |
| Busy or awaiting approval | Explain phase and DSH action. Explicit queue preserves active input and approvals |
| Changed work or files | Return visible revision and diff location. Review before writing |
| Missing receipt or uncertain state | Recover by request_id without recreating or redispatching |
| Truncated text | Offer location or next-page arguments |

## 3. Requests and receipts

- Strict JSON Schema rejects extra fields and control characters in IDs. Work, request and job IDs use 1–100 ASCII letters, digits, underscores or hyphens. Keep native session and workspace IDs. Directory names cannot substitute.
- Use nonnegative offsets, limit 1–100 (default 20), queries up to 200 characters, relative paths and at most 32,768 bytes per text read. Follow returned UTF-8 offsets. Relocate on revision change.
- Trim `task` to 1–8,000 characters including goals, limits and checks. `parallel_tasks` requires new work and excludes `work_id` and `expected_jobs`. See [group requests](v0.8/README.en.md). Follow-up mode controls timing only.
- `model_id` and `effort` apply to new sessions only. Otherwise use DSH defaults. Validate explicit selections against the allowed catalog and read back before prompting. Avoid global changes and silent fallback.
- Return structuredContent and equivalent short text. Target 64 KiB per response with pagination, truncation flags and redaction. Use isError and stable business codes for execution errors. Protocol errors follow MCP.

Omitting work_id creates work. Existing work requires expected_work_revision and matching workspace. Follow-ups derive ownership from job_id. Authenticate and check duplicates before comparing revisions. Identical retries recover receipts. Stale new writes return REVISION_CHANGED. Cancel only the specified job. Work identity alone grants no session write access.

`context_update` can add objective, constraints, rationale and verifiable sources. Only add context or tighten constraints. Enforce restrictions through tools and permissions. Decline automatic execution if constraints cannot be enforced. Model claims cannot establish consent.

A synthetic `harness_start_task` request from ChatGPT Dots follows.

```json
{
  "workspace_id": "ws-demo",
  "request_id": "dot-enter-01",
  "context_update": {"objective": "Calculate once per Enter press", "constraints": ["Do not publish"]},
  "task": "Fix duplicate calculations on Enter, add and run tests, report browser verification and do not publish."
}
```

Durable receipt before a session ID is available.

```json
{"work_id":"work_enter","work_revision":1,"job_id":"job_A","request_id":"dot-enter-01","status":"accepted","duplicate":false}
```

A later `harness_get_task` supports reporting a passed unit test. Check the original answer and operation records for real browser input.

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "job_id": "job_A",
  "root_job_id": "job_A",
  "status": "completed",
  "attempt_id": "try_A1",
  "session_id": "session-demo",
  "turns": [1],
  "result": {"changed": ["src/input.js", "test/enter.js"], "revision": "rev_a"},
  "checks": [
    {"source": "tool", "tool": "run_tests", "turn": 1, "seq": 12, "exit_code": 0, "status": "passed", "revision": "rev_a"}
  ],
  "interactions": []
}
```

Use the observed revision and a new request ID for `harness_followup_task`. Read the new job from its receipt. Keep the prior ID for history.

```json
{"job_id":"job_A","expected_work_revision":5,"request_id":"dot-enter-02","task":"Test holding Enter under the same restrictions","mode":"after_complete"}
```

```json
{"work_id":"work_enter","work_revision":6,"job_id":"job_B","parent_job_id":"job_A","root_job_id":"job_A","session_id":"session-demo","request_id":"dot-enter-02","status":"accepted","duplicate":false}
```

Earlier checks remain tied to earlier files. `work_revision` tracks work. `revision` identifies an artifact or diff.

## 4. State, ownership and recovery

<a id="work"></a>

### Work and jobs

Record execution facts. ChatGPT Dots evaluates replies, changes and commands against requirements in the task. Reading, subscribing and verbal acceptance leave execution unchanged. There is no acceptance field, event, automatic milestone or manual closeout.

Use the current effective job in each independent chain. Running jobs outrank queued ones. Withdrawing a queue entry preserves the prior result. Follow-ups supersede results while history remains readable. First matching phase wins.

| Condition | Phase | Display |
|---|---|---|
| Uncertain outcome | needs_check | Unknown execution status |
| Awaiting answer or approval | waiting_input | Needs attention |
| Starting, executing or cancelling | running | In progress |
| Accepted or below planned count | pending | Queued follow-up, awaiting start or plan incomplete |
| Finished with failures | failed | Failed or partial failure count |
| Finished with cancellations and no failures | cancelled | Cancelled or partial cancellation count |
| All completed | completed | Completed |

`root_count` counts registered independent jobs. `finished` sums completed, failed and cancelled. `group_finished` requires all effective jobs ended and any expected_jobs met. Additional roots expand the count. Only needs_check and waiting_input require attention.

Archive finished jobs only. All archived jobs move the work into the archive without changing phase. Restoring or adding a job shows current state. Archiving, restoring and rebuilding on restart must preserve native sessions without redispatch or new terminal events. Track connection, delivery and execution separately.

### Job evidence

| State | Evidence | Action |
|---|---|---|
| accepted | Local commit | Queue pending native receipt |
| starting | Creation or dispatch intent | Check session and stage from creation through sent, inbox and readable input |
| running | Matching user input and activity | Follow sequence numbers. Idle alone proves nothing |
| waiting_input | Live interaction for this work | Give channel, handler and known expiry |
| cancel_requested | Durable cancellation request | Check removal, termination or natural completion |
| completed | Matching input, terminal turn, answer or verified result and completed reason | Report original, exit code and version |
| failed / cancelled | Confirmed failure, length limit or successful cancellation | Describe effects and possible manual follow-up |
| needs_check | Interruption, timeout, missing events or unclear input or answer | Read only, retain lock, reconcile or refer for review |

**Registration.** Authenticate server-side. Uniquely bind connection_id and request_id to action, target and normalized argument digest. Check access before replay. Mismatches return ID_CONFLICT. Deduplicate cancellations by work and native execution. Without request ID, verify current revision. Transport IDs cannot identify work.

**Dispatch.** Atomically save job, attempt, candidate session_id, independent prompt_request_id, workspace binding, policy revision and pending prompt. Observe before prompting. Correlate user/message source.rpcId or verified equivalent. Persist cursor, turns, reason and evidence. Stop before sending on session, path or permission mismatch. Remove pending text upon durable native receipt.

**Recovery.** SQLite and DSH share no distributed transaction. Reconcile sessions, inbox, inputs, events and turns. Send only provably unsent prompts. Resume observation for sent inputs. Never blindly repeat after migration, Web takeover, disk failure or unknown versions. Timeouts and disconnection do not cancel jobs.

**Concurrency.** Start independent sessions in parallel. First write or edit reserves the workspace until completion or reconciliation. Other writers receive BUSY. Detect overlapping directories, aliases, shared checkouts and external changes. Cancel locally before dispatch, remove exact queued input or request native cancellation only for uniquely attributable active work. DSH retains inbox entries. Check queue and processes. Never stop an unrelated turn.

## 5. Interactions, deliveries and errors

1. Answer active ordinary questions only on `channel: dot`. DSH owns approval.
2. `checks` lists observed `run_tests` and isolated `shell` results only. Separate exit codes, DSH status and Dot assessment.
3. Include code, action and safe retry guidance. NOT_FOUND covers missing and invisible objects. Wait on BUSY, PAUSED, HOST_UNAVAILABLE or STORE_UNAVAILABLE. Refresh on SCOPE_DENIED, BINDING_CHANGED or REVISION_CHANGED. Never repeat effects automatically after EXECUTION_UNKNOWN or SHARED_TURN.

## 6. Long results and audit

Verify RPC, completed turn, visible input, assistant message, sequence and revision. The latest answer or truncated preview alone cannot identify a result. Use `preview_truncated` and `harness_read_result`. Session offsets page messages. `message_seq` with `content_mode` reads one body. Search gives role, multiple byte positions and `read_more`.

Use head by default, tail, range at a UTF-8 boundary or around with case-insensitive literal nonoverlapping query matches. Occurrence accepts first (default), last or a positive one-based index. Default 8,192 bytes, `max_bytes` 4–32,768, shortened at code point boundaries as needed.

Redact before versioning and measuring. Return text, revision, total_bytes, inclusive start_byte, exclusive end_byte, has_more, has_previous and truncated. Send next_cursor or previous_cursor as cursor with the same object, optional revision and max_bytes, without positioning options. Only gapless successful ranges at one revision prove full coverage.

Restrict audit to tool, time, source, object, outcome, size and ranges. Exclude arguments, bodies, keys and callback addresses. Flag unknown origins. Success alone cannot prove visible delivery.

<a id="events"></a>

## 7. Events and subscriptions

Check `kind=question` and `channel=dot` before answering. Verify application via native `question_receipts`. Seven event types are published and four are internal. Completion refers to one job. Query overview for totals.

| Scope | Event | Trigger | Policy |
|---|---|---|---|
| Internal | `work.accepted` | Durable acceptance | Silent |
| Internal | `work.started` | Matched input and run | Silent |
| Internal | `work.progress` | Phase or count change | Coalesce in overview |
| Published | `work.input_required` | Active question | Critical |
| Published | `work.approval_required` | Approval in DSH | Critical |
| Published | `work.blocked` | New block or changed cause | Critical |
| Published | `work.failed` | Confirmed failure | Critical |
| Published | `work.completed` | Verified normal completion | Critical |
| Published | `work.cancelled` | Confirmed cancellation | Optional |
| Published | `artifact.ready` | Retrievable answer or file revision once per job | Optional |
| Internal | `connection.recovered` | Recovered availability | Diagnostics |

Critical events still require subscriptions. Preserve facts and prioritize actionable blockers, failures and decisions. Prefer questions and approvals over generic blocks. Suppress heartbeats and unchanged causes.

Sample platform event with scoped IDs.

```json
{
  "eventId": "evt_208",
  "timestamp": "2026-12-29T09:47:00Z",
  "name": "work.input_required",
  "cursor": null,
  "data": {
    "work_id": "work_enter",
    "work_revision": 8,
    "job_id": "job_B",
    "reason": "Check the job for the current question and response channel",
    "requires_user_decision": true
  }
}
```

1. `events/list` gives schemas and filters. Intersect `events/subscribe` with connection, workspace, work_id, job_id, type and expiry. `events/unsubscribe` stops immediately. Protocol operations add no tools.
2. Validate official target, owner, permissions, expiry and revision. Include minimal reasons and references without logs, paths, secrets or private bodies. Recheck live interactions before responding.
3. Retry with the original eventId. Deduplicate by connection, subscription and eventId. Use work_revision against regression. On gaps, uncertain order or missing replay, query overview and get_task before reporting. Never replay user requests from old events.
4. Plugin work and job IDs are independent of generic MCP Tasks.
5. Subscription states are unavailable, not_subscribed, active, finishing, expired and revoked. Delivery states are pending, received, failed and suppressed. Received establishes only callback acceptance.
6. Late completed, failed and cancelled subscriptions replay matching terminal events after authorization and verification. Other branches end silently without disrupting the batch. Match the latest accepted job for work subscriptions or the exact job_id. Preserve event ID, revision and time. Suppress pending or acknowledged duplicates per connection, target and event. Different targets are independent. Restore pending deliveries at startup without bulk replay.
7. `harness_get_task`, single-work overview and list_tasks by request_id expose terminal event, time and up to three related subscription and delivery records in notifications. Empty deliveries means no match. waiting means no terminal event. not_queued means a matching subscription lacks delivery. Reasons are live or catch_up. Exclude callback URLs, signing material and raw errors.
