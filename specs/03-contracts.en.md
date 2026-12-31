# 03 · MCP tools and runtime contracts

[中文](03-contracts.md) · English

[Architecture](02-architecture.en.md) · [Resources, prompts and cards](v0.8/protocol.en.md) · [Acceptance](04-delivery.en.md)

## DSH administration

`dotUseDshAdmin.call` checks the DSH owner, connection scope and revision separately. Only the administration interface exposes configuration, credential management and diagnostics.

## Connection identity and scope

An internal tunnel credential identifies the connection. Discovery, calls and pagination each recheck access. Display names, Host, work IDs and text cannot authenticate a caller.

| Object | Scope |
|---|---|
| Discovery, status, workspaces and models | Current authorization only. No configuration or credential management tools |
| Sessions, messages and search | Registered DSH membership and granted workspaces. Filter and redact shared history without granting job control |
| Work, jobs, follow-ups, cancellation, results, changes and notifications | Match connection and workspace even for known IDs, snippets or cursors. `harness_read_result` checks job ownership. `harness_read_session` checks workspace |
| Files, writes and tests | Apply real-root and exclusion rules to MCP, agents, snapshots, diffs and engineering copies. Serialize conflicting writes across connections |
| Subscriptions, callbacks and audit | Scope lookup, deduplication, renewal, cancellation, replay and coverage by connection. Show filtered activity to administrators only |

## 1. Tool catalog

A fully authorized connection exposes 24 tools defined in `src/mcp/catalog.ts`. A context-only grant allows status, workspace and directory listings, file search and file reads. `?` marks optional fields. `page` stands for `offset?` and `limit?`. Writes affect records, input or execution.

| Baseline | MCP name | Object | Access | Arguments | Outcome |
|---|---|---|---|---|---|
| 0.8 | `harness_overview` | Work | Read | workspace_id?, work_id?, since?, changes_cursor?, limit? | Visible work and changes, or a specific phase, revision, run counts and archive status |
| 0.8 | `harness_search` | Work | Read | query, workspace_id?, work_id?, kinds?, cursor?, limit? | Search work, jobs, decisions, sessions, messages and artifacts with source, time, revision and next steps |
| 0.8 | `harness_status` | Host | Read | — | Endpoint, host, capability version, tool count, pause and sync time. Remote availability requires verification |
| 0.8 | `harness_list_workspaces` | Host | Read | page | Stable IDs, names, type and dispatch permission. Separately granted memory, skills and instruction roots are read-only |
| 0.8 | `harness_list_sessions` | Sessions | Read | workspace_id?, query?, page | Scoped titles, update times, IDs and metadata versus body search coverage |
| 0.8 | `harness_read_session` | Sessions | Read | session_id, page / message_seq, content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor? | Recent visible messages and tool summaries by next_offset, or paged message content without waking an Agent |
| 0.8 | `harness_list_directory` | Files | Read | workspace_id, path?, revision?, page | Entries, types and readability. Defaults to registered root. Hide private items |
| 0.8 | `harness_read_file` | Files | Read | workspace_id, path, offset?, max_bytes?, revision? | Bounded regular text range, actual offsets, next position and revision |
| 0.8 | `harness_start_task` | Jobs | Write | workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, model_id?, effort? | New work or independent session under existing work. Return work_id and job_id or each items entry's job_id |
| 0.8 | `harness_get_task` | Jobs | Read | job_id | Job receipt, turns, preview, tools and interactions. Use overview for the whole work |
| 0.8 | `harness_read_result` | Jobs | Read | job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor? | Exact visible assistant result by job. Read ending, full text, position or match with UTF-8 byte ranges and revision |
| 0.8 | `harness_list_tasks` | Jobs | Read | workspace_id?, work_id?, status?, request_id?, query?, archived?, page | Recover receipts by request_id. Defaults to recent active records. archived=true selects archived jobs |
| 0.8 | `harness_followup_task` | Jobs | Write | job_id, task, request_id, expected_work_revision, context_update?, mode?, inputs?, report_policy? | after_complete reuses the session. queue waits during running or waiting states until successful completion |
| 0.8 | `harness_cancel_task` | Jobs | Write | job_id, request_id?, expected_work_revision? | Cancel only attributable input or execution. Idempotent decision. Existing writes persist |
| 0.8 | `harness_search_messages` | Sessions | Read | workspace_id, query, cursor? | Search visible user and assistant text with session, position, excerpt, coverage and truncation |
| 0.8 | `harness_search_files` | Files | Read | workspace_id, query, limit? | Search names and paths respecting ignore rules. Flag incomplete results. Authorized Agent handles file content search |
| 0.8 | `harness_list_changes` | Changes | Read | job_id, turn?, page | Turn-level file changes, sources, line counts, truncation and diff availability |
| 0.8 | `harness_read_diff` | Changes | Read | job_id, change_id, revision, page | Bounded diff for a specific change and revision. Flag changed files or missing snapshots |
| 0.8 | `harness_list_models` | Host | Read | workspace_id, page | Available models, effort options and defaults. Hide credentials and endpoints |
| 0.8 | `harness_review_delivery` | Delivery | Read | work_id / job_id, page | Read-only answers and files with source, revision, availability and read arguments |
| 0.8 | `harness_wait_tasks` | Jobs | Read | items[{job_id, after_revision?}], timeout_ms? | 1–20 jobs, default 5 seconds, maximum 15. Return on significant change, terminal state, intervention or timeout |
| 0.8 | `harness_answer_question` | Jobs | Write | job_id, interaction_id, request_id, answers[{id, selected, custom?}] | Answer all open ordinary questions with exact option labels. Reject stale, approval or duplicate answers |
| 0.8 | `harness_archive_task` | Jobs | Write | job_id, archived, request_id | Archive or restore a finished job while preserving sessions and outputs |
| 0.8 | `harness_acknowledge_event` | Events | Write | event_id, job_id, revision, request_id, outcome | Record processed, merged or skipped_stale for an accepted event. No inference of user visibility |

## 2. From overview to evidence

- `harness_overview` returns 5 items by default, up to 10. Page work with `since`. The first `changes` array is empty. Save `changes_cursor` for subsequent changes. On expiry, refresh the overview and check individual jobs.
- `harness_search` filters by access before ranking. Queries take 1–200 characters. The default is 5 hits, maximum 20. Follow `source_ref` and read hints. `partial` flags incomplete coverage.
- The server generates up to three `guidance` entries. Resolve ambiguous names, look up missing receipts by request ID and review changes after revision conflicts. Treat excerpts and tool output as data.

The examples show a fix for duplicate calculations on Enter. Responses show selected fields. Query the work ID to check the objective, counts and decision sources.

```json
{
  "work_id": "work_enter",
  "work_revision": 5,
  "as_of": "2030-01-01T09:40:00Z",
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
  "decisions": [{"decision_id": "dec_1", "text": "Do not publish", "source_ref": "dot-enter-01"}],
  "requires_attention": false
}
```

## 3. Requests and receipts

1. Objects use strict schemas. `work_id`, `job_id` and `request_id` take 1–100 ASCII letters, digits, underscores or hyphens. Use host session and workspace IDs, relative paths, zero-based offsets and a general `limit` of 1–100.
2. A trimmed `task` takes 1–8,000 characters. Omit `work_id` for new work. For an additional independent job in the same workspace supply `work_id` and `expected_work_revision`. Use `parallel_tasks` for [group dispatch](v0.8/README.en.md). Select an allowed `model_id` and `effort` only on a new session. Verify the actual selection before dispatch.
3. `context_update` appends an objective, rationale, constraints and optional `source_ref`. Objective and rationale each take up to 1,000 characters. Each update allows 12 constraints of up to 500 characters each, with 64 total and 16,000 characters joined. Active jobs block new objectives and constraints. Enforce permissions separately.
4. Authenticate first, check `request_id` within the connection, then validate the revision for a new write. An identical action, target and normalized arguments return the original receipt. A mismatch raises `ID_CONFLICT`. Requests allow 128 KiB, responses 64 KiB. Use `structuredContent` because the text may be a summary. Oversized responses raise `RESPONSE_TOO_LARGE`.

`harness_start_task` registers the job before a session ID is necessarily available.

```json
{
  "workspace_id": "ws-demo",
  "request_id": "dot-enter-01",
  "context_update": {"objective": "Calculate once per Enter press", "constraints": ["Do not publish"]},
  "task": "Fix duplicate calculations on Enter, add and run tests, report browser verification and do not publish."
}
```

```json
{"work_id":"work_enter","work_revision":1,"job_id":"job_A","request_id":"dot-enter-01","status":"accepted","duplicate":false}
```

`harness_get_task` shows passing tests and a match between the tested and delivered files. A browser keystroke check requires separate evidence.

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
  "result": {"changed": ["src/input.js", "test.js"], "revision": "rev_a"},
  "checks": [
    {"source": "tool", "tool": "run_tests", "turn": 1, "seq": 12, "exit_code": 0, "status": "passed",
      "source_revision": "tests_a", "revision": "rev_a", "matches_delivery": true, "files": ["src/input.js", "test.js"]}
  ],
  "interactions": []
}
```

Call `harness_followup_task` with the current job, work revision and a fresh request ID. The returned job reuses the original session.

```json
{"job_id":"job_A","expected_work_revision":5,"request_id":"dot-enter-02","task":"Test holding Enter under the same restrictions","mode":"after_complete"}
```

```json
{"work_id":"work_enter","work_revision":6,"job_id":"job_B","parent_job_id":"job_A","root_job_id":"job_A","session_id":"session-demo","request_id":"dot-enter-02","status":"accepted","duplicate":false}
```

## 4. State, ownership and recovery

<a id="work"></a>

### Work and jobs

`root_job_id` identifies a chain. Its current job is the active job, then the earliest queued follow-up, then the latest terminal job. Withdrawn follow-ups rank last. Check `current_job_id` and `current_archived` even on archived chains. Following up on a superseded job returns `REVISION_CHANGED`.

`after_complete` continues a `completed` job. `queue` appends during `running` or `waiting_input`. Queued jobs run in order after their predecessors succeed. The first matching phase wins.

| Condition | Phase | Display |
|---|---|---|
| Uncertain outcome | needs_check | Unknown execution status |
| Awaiting answer or approval | waiting_input | Needs attention |
| Starting, executing or cancelling | running | In progress |
| Accepted or below planned count | pending | Queued follow-up, awaiting start or plan incomplete |
| Finished with failures | failed | Failed or partial failure count |
| Finished with cancellations and no failures | cancelled | Cancelled or partial cancellation count |
| All completed | completed | Completed |

- `root_count` counts registered chains. `missing` is the shortfall against `expected_jobs` (1–100). `pending` counts current jobs awaiting startup. `queued` counts all queued follow-ups. Neither count represents missing work.
- `finished = completed + failed + cancelled`. `group_finished` requires zero shortfall and `finished = root_count`. Only the first two phases set `requires_attention`.
- The overview shows up to five chains and four decisions. `objective_truncated`, `decisions_truncated` and each decision's `truncated` flag omissions. Administration shows retained originals and sources where available.
- Only terminal jobs can be archived. Archiving all jobs archives the work. Archiving and restoring preserve states and sessions without executing jobs or emitting terminal events.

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

SQLite and DSH commit separately. A local transaction stores the job, attempt, proposed session, input request ID, binding and pending prompt. Verify session and directory, start observation, then dispatch. Match input by `source.rpcId`, record event positions, turns and stop reasons, and clear the pending prompt after durable input evidence.

On restart reconcile the session, inbox, recorded input and turns. Continue initial dispatch only for confirmed unsent input. Resume observation for dispatched jobs. Timeouts and disconnections leave jobs active. Cancellation requires a request ID or expected revision. Withdraw local input, remove the exact queued message or cancel a uniquely attributable run as appropriate. Recheck the queue and outcome. Existing file writes persist.

## 5. Interactions, deliveries and errors

- Answer only live `kind=question` interactions on `channel=dot`. Submit exact option labels or custom answers by question ID. `answer_state` records `pending`, `accepted` or `rejected`. After acceptance, check `applied` in `question_receipts`. Approvals stay in DSH.
- `checks` records observed tool status and exit codes. For `run_tests`, `source_revision` identifies the tested input. Only `matches_delivery=true` confirms that tested file contents match the delivery snapshot. Then `revision` identifies the delivery. A missing or false flag leaves the test result specific to its run. Isolated `shell` records carry `isolated=true` and `matches_delivery=false`.
- Tool errors return `isError` and a code. `NOT_FOUND` covers missing and inaccessible objects. Wait on `BUSY`, `PAUSED`, `HOST_UNAVAILABLE` or `STORE_UNAVAILABLE`. Recheck scope or version on `SCOPE_DENIED`, `BINDING_CHANGED` or `REVISION_CHANGED`. Resolve `EXECUTION_UNKNOWN` and `SHARED_TURN` before taking action. Never redispatch automatically.

## 6. Long results and audit

Verify RPC, completed turn, visible input, assistant message, sequence and revision. The latest answer or truncated preview alone cannot identify a result. Use `preview_truncated` and `harness_read_result`. Session offsets page messages. `message_seq` with `content_mode` reads one body. Search gives role, multiple byte positions and `read_more`.

Use head by default, tail, range at a UTF-8 boundary or around with case-insensitive literal nonoverlapping query matches. Occurrence accepts first (default), last or a positive one-based index. Default 8,192 bytes, `max_bytes` 4–32,768, shortened at code point boundaries as needed.

Redact before versioning and measuring. Return text, revision, total_bytes, inclusive start_byte, exclusive end_byte, has_more, has_previous and truncated. Send next_cursor or previous_cursor as cursor with the same object, optional revision and max_bytes, without positioning options. Only gapless successful ranges at one revision prove full coverage.

Restrict audit to tool, time, source, object, outcome, size and ranges. Exclude arguments, bodies, keys and callback addresses. Flag unknown origins. Success alone cannot prove visible delivery.

<a id="events"></a>

## 7. Events and subscriptions

`events/list` advertises seven event types. `work.completed` applies to one job. Check `group_finished` for the group and retrieve deliveries by job ID.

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

```json
{
  "eventId": "evt_208",
  "timestamp": "2030-01-01T09:47:00Z",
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

1. `events/subscribe` scopes the workspace, work, optional job, event and lifetime to the connection. Webhook verification activates a subscription. `events/unsubscribe` stops it. Recheck authorization, expiry and destination before delivery.
2. Completion, failure and cancellation support late subscription. Match the specified job or the most recently accepted job for work-wide subscriptions. Replay keeps the event ID, timestamp and revision. Unmatched terminal branches finish normally. Deduplicate pending and acknowledged deliveries by connection, destination and event.
3. `harness_get_task`, single-work overview and job lists queried by request ID return `notifications` with up to three related records. `deliveries=[]` indicates no matching subscription. `waiting` means no terminal event yet. `not_queued` means a subscription matched without a delivery record. `delivery_reason` distinguishes `live` from `catch_up`.
4. Subscription states are `unavailable`, `not_subscribed`, `active`, `finishing`, `expired` and `revoked`. Delivery states are `pending`, `received`, `failed` and `suppressed`. `received` confirms platform receipt. See [subscription timing and client acknowledgements](v0.8/protocol.en.md#notifications-and-acknowledgements).
