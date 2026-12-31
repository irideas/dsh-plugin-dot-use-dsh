# 04 · Job execution, recovery and evidence

[中文](04-execution.md) · English

[Specifications](README.en.md) · [Runtime architecture](02-architecture.en.md) · [MCP contract](03-mcp.en.md) · [Management UI](05-management.en.md)

A work record can group several independent jobs. Check the current job in each chain for progress, a specific job ID for its delivery, and the notification records and original conversation for a report to the user.

<a id="lifecycle"></a>

## From a work record to a native turn

Suppose Dot requests exercises for three subjects in parallel, then asks for more in the original SQL session. This gives **one work record, three chains and four jobs**. DSH still has three sessions. Each SQL job identifies its own input and reply, so the first answer remains distinguishable from the supplement.

| Object | Ownership and identity |
|---|---|
| Work | A `work_id` binds one connection, workspace and directory identity. Registration, material changes and archiving advance `work_revision`. Objectives, reasons and constraints retain their sources. Later jobs carry the accumulated constraints |
| Chain | An independent assignment uses its first `job_id` as `root_job_id`. A follow-up gets a new `job_id`, records the job it was requested against as `parent_job_id`, and uses the same session and model selection |
| Dispatch | Each job has its own `attempt_id` and native `rpc_id`. The client's `request_id` retrieves the receipt. One parallel batch shares one request ID |
| Session and turn | DSH owns the `session_id`, turns and event sequence. Match the input by `source.rpcId`, then locate calls and the reply by turn and message sequence. Read access to a workspace's sessions does not grant control over those sessions |

### Job states

The diagram shows common paths. An observer may miss intermediate states. Only `completed`, `failed` and `cancelled` are terminal.

```mermaid
flowchart LR
  A[accepted] --> S[starting]
  S --> R[running]
  R --> W[waiting_input]
  W --> R
  R --> C[completed]
  R --> F[failed]
  A -->|local withdrawal| X[cancelled]
  S -->|withdraw before sending| X
  R --> Q[cancel_requested]
  W --> Q
  Q -->|removal or abort confirmed| X
  Q -->|finished first| C
  S --> U[needs_check]
  R --> U
  Q --> U
  U -->|running confirmed| R
  U -->|completion confirmed| C
```

- `accepted` confirms local registration. A new chain may have no session ID yet. `starting` covers session creation or resumption, sending, queuing in the native inbox and claiming the input. Check `stage` for detail.
- `running` requires a matching user message in an active turn. Outstanding interactions produce `waiting_input`. Once sending has begun, a cancellation request first records `cancel_requested`.
- Completion requires an unambiguous input, a nonempty uninterrupted reply and a `turn/end` reason of `completed` in the same turn. Native reasons `blocked`, `max-tokens` and `error` indicate failure. An `aborted` turn or confirmed removal of the target input indicates cancellation.
- Event gaps, replaced input, shared turns, unverifiable results and timeouts can produce `needs_check`. New native evidence can establish the outcome, including failure or cancellation. An idle Agent alone establishes no outcome.

### Parallel jobs, follow-ups and write access

[Parallel submission](03-mcp.en.md#parallel) registers all assignments in one transaction. Any registration failure rolls back the batch. After commit each chain runs independently. Adding an independent job to existing work starts a new chain. An active job prevents adding objectives or constraints. A job in `needs_check` blocks both new chains and follow-ups on that work.

- `after_complete` continues from the current completed job. `queue` appends while the current job is running or waiting for input. `queued` is a stage of `accepted`, and `queued_after` identifies the predecessor. At most one nonterminal job per session can be outside the waiting queue.
- Dispatch follows registration order and skips withdrawn entries. A successor runs only after success. Failure or cancellation withdraws successors, and an unknown outcome holds the queue. Withdrawing one queued job leaves the active turn intact. Before resuming, the host checks the latest native turn, empty inbox, directory, permissions and model to detect intervening input.
- Before the first persistent `write` or `edit`, the plugin claims exclusive write access. A matching workspace ID or directory binding conflicts even across connections and returns `BUSY`. A claim lasts until a terminal state, including time spent in `needs_check`. The lock does not cover external writers.

### How work is summarized

For each chain, prefer a nonterminal job outside the queue, then the earliest queued job, then the most recently registered terminal job. Withdrawn follow-ups rank last. Check `current_job_id` and `current_archived`. The last registered job may still be queued. Continuing a superseded job returns `REVISION_CHANGED`.

| First matching condition | Work `phase` |
|---|---|
| Any unresolved outcome | `needs_check` |
| Any pending interaction | `waiting_input` |
| Any job starting, running or awaiting cancellation | `running` |
| A current job awaits dispatch, is queued, or a planned slot is missing | `pending` |
| All chains ended, with at least one failure | `failed` |
| All chains ended, no failures and at least one cancellation | `cancelled` |
| All chains completed successfully | `completed` |

`root_count` counts registered chains. `missing` is the shortfall against `expected_jobs`, or zero when the plan is absent or filled. The `pending` count includes only accepted current jobs outside the queue. `queued` counts every queued follow-up. Only the first two phases set `requires_attention`. With `finished = completed + failed + cancelled`, `group_finished` is true when no slots are missing and `finished = root_count`, even for mixed outcomes.

The overview shows up to five chains and four decisions. Check `objective_truncated`, `decisions_truncated` and each decision's `truncated` flag. Only terminal jobs can be archived. Work is archived when every job is archived. Archiving and restoring retain outcomes, sessions and evidence without rerunning jobs or emitting terminal events again.

<a id="recovery"></a>

## Disconnection, restart and interaction

1. **Register.** The plugin opens `journal.sqlite` exclusively. After authorization it compares the action and arguments for the connection and request ID. A match returns the original receipt. A conflict returns `ID_CONFLICT`. Replay precedes the expected work revision check for a new submission. The job, attempt, native input ID, pending text and receipt commit together.
2. **Dispatch.** The scheduler allocates a candidate session ID for a new chain when claiming an `accepted` job. It records `starting`, then `sending` before the DSH `prompt` call. DSH and SQLite commit separately. The plugin tracks observations by attempt and event sequence, ignores older observations and clears pending text once the input is durable or the job ends. Advancing only the observation position does not increment the work revision.
3. **Recover.** The journal can rebuild summaries from stored facts. Jobs still in `accepted` follow normal scheduling. For claimed jobs, check the session header, inbox, input and turn. Missing evidence calls for investigation without automatic resubmission. After disconnection or a short wait timeout, find the jobs by original request ID and check their actual states.
4. **Cancel.** Unsent jobs can be withdrawn locally. After dispatch, persist the cancellation request and attempt marker before removing the matching inbox item or stopping a uniquely owned current turn. Preserve the actual outcome if the turn finished first. Stop if ownership is uncertain. File changes survive cancellation.

The plugin can answer only live ordinary questions with `kind=question` and `channel=dot`. Supply the original option labels or a custom answer for each question. DSH Web and Dot respond to the same interaction. The first valid answer wins. Handle approvals and Web-only interactions in DSH.

The journal reserves `answer_state=pending` before submission. Confirmed acceptance or rejection records `accepted` or `rejected`. Keep the request ID and answers if the outcome is unclear. A duplicate request checks the receipt without another host submission. After acceptance, check `applied` for the matching interaction in `result.question_receipts` to confirm that the tool received the answer.

<a id="evidence"></a>

## Delivery versions and invalidation

`completed` establishes a normal end to one job. For acceptance, check the [delivery list and resources](03-mcp.en.md#resources) and tool evidence against the user's requirements. Before registering a job that [uses an artifact as input](03-mcp.en.md#inputs), the plugin verifies the same connection and workspace and reads the full pinned version. The material itself grants no permissions.

| Subject | Evidence | When stale or incomplete |
|---|---|---|
| Original reply | `result.text` is a preview. Read from DSH by native input, unique completed turn, currently visible messages and content revision. A complete read covers all [byte ranges](03-mcp.en.md#pagination) at one revision without gaps | A listing marked `unverified` requires a read to verify. A preview cannot replace a hidden or changed message |
| File | Only attributed additions and modifications with a revision and digest qualify as file artifacts on completion. Reads recheck the actual file | Old versions become unreadable if the file changes or disappears. Archiving stores no file copy |
| Change and diff | Compare the in-memory snapshot before the first write with the final snapshot. Mark a change `attributed` only if the last guarded write matches the path and content digest. Store historical diffs separately | A readable historical diff is `stale` if the file changed or disappeared. A change is hidden if the file cannot be checked. For missing snapshots or budget limits, check `partial`, `change_gap`, `diff_available` and truncation |
| Tests and commands | Check the tool status, exit code and `source_revision`. Only a file-by-file match against the delivery snapshot gives `run_tests` a `matches_delivery=true` result | Unknown or mismatched versions support claims about that run alone. An isolated `shell` has `isolated=true` and `matches_delivery=false`, so it cannot verify the delivered version |

## How notifications are recorded

- **Events and queueing.** `dw_events` records facts. `dw_signals` tracks the current blocking reason and terminal state. Internal mode only records events. Callback mode also matches [active subscriptions](03-mcp.en.md#events). The work update, event, matching `dw_outbox` entries and `dw_delivery_context` subscription snapshots commit together. Sending follows commit.
- **Subscriptions and catch-up.** `dw_subscriptions` stores subscriptions and encrypted callback targets. After verification, activation or renewal commits with any matching terminal catch-up. Catch-up reuses the original event. Job subscriptions wind down at termination and can still match an `artifact.ready` immediately following completion. They end once pending entries clear.
- **Restart and retry.** Pending entries survive restart and are rechecked for authorization, expiry and relevance. Missing deliveries discovered at startup count toward diagnostics only. A matching subscription or renewal triggers catch-up. Transient failures have bounded retries with exponential backoff. A lost acknowledgement can cause duplicate delivery, so receivers can deduplicate by event ID.
- **History and receipts.** Prefer the enqueue snapshot for `at_match`. When legacy entries lack a snapshot, consult only subscription history up to enqueue time, or event time if never queued. Subscription history is bounded to 30 days and 10,000 changes. Missing evidence stays unknown. Platform receipt requires HTTP 2xx and a confirmation time. `dw_receipts` retains individual [client receipts](03-mcp.en.md#receipts). Check the original conversation for a user-visible report.

Journal `src/work/index.ts` · Turn evaluation `src/dsh/observation.ts` · Dispatch and snapshots `src/host/dispatch.ts` · Artifacts `src/artifacts/index.ts` · Event store `src/events/store.ts` · [Verification](07-verification.en.md)
