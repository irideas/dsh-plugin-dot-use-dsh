# 0.8.0 development baseline

[中文](README.md) · English

The [product](../01-product.en.md) organizes work by connection. The [tool catalog](../03-contracts.en.md) and [protocol guide](protocol.en.md) describe the current contract. The package, DSH plugin ID and URI scheme all use `dot-use-dsh`.

## Verification priorities

- Expand diagnostics to inspect recent calls and copy a redacted summary. Refresh workspaces while editing without losing the draft.
- Distinguish pending, queued and incomplete work. Retry unconfirmed answers with the same request ID. Copy paginated text up to 1 MiB.
- Inspect execution history, deliveries and client receipts separately. Each new delivery preserves subscription details at enqueue time.

## Connect

The management page follows the DSH language setting for Chinese and English. **Connect immediately after creation** applies once. **Connect automatically when DSH starts** applies at startup. Saving edits preserves the current running or stopped state. Changing only the name or startup preference leaves the connection intact. Diagnostics show connection status, the last actual call and actionable errors. A manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. Verify access with a real call from ChatGPT Dots.

## Delegate work

Confirm the workspace first. In this `tools/call` example, each session receives only the shared instructions and its own assignment.

```json
{
  "name": "harness_start_task",
  "arguments": {
    "workspace_id": "workspace-id",
    "request_id": "training-2026-01",
    "task": "Write 30 questions using fictional examples. Leave files unchanged.",
    "parallel_tasks": ["Git collaboration", "SQL queries", "API testing"],
    "report_policy": "each"
  }
}
```

The plugin stores the assignments, work revision and receipt in one transaction. If registration fails, nothing starts. After registration, sessions run independently and external effects cannot be rolled back as a group. Retry with the same request ID and arguments. Changed arguments are rejected. The receipt lists job IDs in input order under `items` and has no single top-level job ID.

## Inspect the outcome

- For the last question, call `harness_read_result` with the job ID and `tail`. For the full text, start at the beginning and follow cursors to the last page. `harness_review_delivery` lists sources, revisions and ready-to-use read arguments.
- `parallel_tasks` registers 2–10 assignments and their count. For separate submissions, set `expected_jobs` (1–100) on the first request or let the plugin count registered assignments. `report_policy` accepts `each`, `all` or `exceptions`. This expresses a preference. The client still creates subscriptions.
- Check `harness_overview`. When the latest effective job in every independent chain has ended and the registered count meets any declared total, `group_finished` is true. Adding a new assignment increases the count. A follow-up updates its existing chain. Two successes and one failure look like this.

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

ChatGPT Dots uses the replies, command results and user instructions to decide what to report or continue. Archive a finished job with `harness_archive_task` and restore it with `archived: false`. Work moves to the archive when all its jobs are archived.

## Resume in a new chat

- To reuse a specific answer, include its versioned URI and purpose in `inputs`. The service checks scope and revision and supplies the complete content as reference material. Instructions inside it grant no authority.
- Use `harness_overview` or `harness_search` without the original chat. Find all receipts for a request ID with `harness_list_tasks`. Clients without subscriptions can wait briefly or reopen the same records later.

[Tests](../../docs/acceptance.en.md) · [Acceptance criteria](../04-delivery.en.md) · [Architecture](../02-architecture.en.md) · [Backlog](../backlog.en.md)
