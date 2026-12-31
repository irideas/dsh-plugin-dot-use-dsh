# 0.8 · Parallel dispatch and follow-up

[中文](README.md) · English

[Product model](../01-product.en.md) · [Tools and states](../03-contracts.en.md) · [Resources, prompts and events](protocol.en.md)

## Verification priorities

- Refresh workspaces while editing and confirm the draft survives. Check recent calls and outbound routes in Diagnostics.
- Distinguish pending jobs, queued follow-ups and missing assignments. Keep answers and request IDs until submission is confirmed.
- Compare execution history, subscription state at enqueue, platform acceptance and client receipts in Notifications.

## Workspace scope and history

A successful save returns the new connection revision. Opening Work must issue a fresh `works.page` request with that revision, even if the previous list was empty. Work, results, notifications and calls restart at page one. Selections, details and cursors from the old revision expire. Other connections keep their own position.

Tabs on the same origin signal changes without sharing data. Each tab reads its own authorized view, checks again on focus and polls as a fallback. Editors retain drafts. The server rejects stale saves.

## Connect

Follow [setup](../../docs/getting-started.en.md), then call `harness_list_workspaces` from ChatGPT Dots. Choose a workspace with `can_dispatch=true` and copy its ID.

## Delegate work

Replace the workspace and request IDs in these `tools/call` arguments. Use `task` for shared instructions and `parallel_tasks` for 2–10 distinct assignments of 1–4,000 trimmed characters each. Group dispatch creates new work. Omit `work_id`, `expected_work_revision` and `expected_jobs`.

```json
{
  "name": "harness_start_task",
  "arguments": {
    "workspace_id": "workspace-id",
    "request_id": "quiz-01",
    "task": "Write 30 questions for your assigned subject using fictional examples. Leave files unchanged.",
    "parallel_tasks": ["Git collaboration", "SQL queries", "API testing"],
    "report_policy": "each"
  }
}
```

The plugin registers all three assignments atomically. The receipt contains one `work_id` and three `items[].job_id` values in input order. A failed registration starts no sessions. Registered sessions run independently. Retry with the same request ID and arguments.

## Inspect the outcome

1. Subscribe by job ID for individual notifications. `report_policy` expresses a reporting preference of `each`, `all` or `exceptions`.
2. Call `harness_get_task` per job. For completed subjects, read the last question with `harness_read_result` in `tail` mode or follow [byte cursors](../03-contracts.en.md#6-long-results-and-audit) for the full answer.
3. Query `harness_overview` by work ID. In the example below, all three jobs ended and one failed.

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

## Resume in a new chat

Use `harness_search` with a keyword or `harness_list_tasks` with the original request ID. For a completed subject, check `current_job_id` and use `harness_followup_task` with the current work revision and a new request ID. Use a [versioned input](protocol.en.md#references) to reuse an answer in a new session.

[Tests](../../docs/acceptance.en.md) · [Acceptance criteria](../04-delivery.en.md) · [Architecture](../02-architecture.en.md) · [Backlog](../backlog.en.md)
