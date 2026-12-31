# 03 · MCP interface contract

[中文](03-mcp.md) · English

[Tools](#tools) · [Parallel dispatch](#parallel) · [Pagination](#pagination) · [Resources](#resources) · [Inputs](#inputs) · [Prompts](#prompts) · [Apps](#apps) · [Events](#events) · [Receipts](#receipts) · [Errors](#errors)

Clients can delegate, wait and inspect results using MCP tools alone. Discover the other capabilities separately. The plugin defines work, jobs, versioned inputs and handling receipts. See [execution and recovery](04-execution.en.md) for internals and the [management API](05-management.en.md) for the DSH owner’s `dotUseDshAdmin.call`.

| Layer | Entry points | Scope |
|---|---|---|
| Standard MCP | `tools/list`, `tools/call`, [Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources) and [Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts) | Discover and call tools, read resources and generate prompt messages. Generic MCP Tasks and resource change notifications are unsupported. |
| [MCP Apps extension](https://developers.openai.com/plugins/build/chatgpt-ui) | Tool `_meta.ui.resourceUri` | A compatible host can display a read-only delivery checklist. |
| [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) | `events/list`, `events/subscribe`, `events/unsubscribe` | Optional webhook subscriptions independent of tool calls. |

<a id="identity"></a>

## Transport and identity

- The local endpoint uses stateless Streamable HTTP at `POST /mcp`. Set `Host` to `127.0.0.1` or `localhost` with the actual port. An optional `Origin` must match the HTTP origin. Send exactly one `X-Internal-Auth` or `Authorization: Bearer …` header per request. The endpoint rejects `Mcp-Session-Id`, query strings, compressed bodies and batches.
- Send one UTF-8 JSON-RPC 2.0 object. Set `Content-Type` to `application/json` and include both `application/json` and `text/event-stream` in `Accept`. Requests are limited to 128 KiB and responses to 64 KiB. `tools/call`, subscribe and unsubscribe require an `id`, either a safe integer or a string of 1–128 characters without control characters. Only `name`, `arguments` and `_meta` are valid top-level tool parameters.
- Use `server/discover` for MCP `2026-07-28`. Let the SDK supply matching `Mcp-Protocol-Version`, `Mcp-Method`, `Mcp-Name` where applicable, and protocol and client metadata in `_meta`. Legacy SDKs can use stateless `initialize`. Rely on the current `tools/list` response for availability.
- The credential identifies the connection. Callers on that connection share its scope. Display names, request IDs, URIs and content cannot identify an individual. Discovery, calls and pagination recheck access. Two connections may share session read access. Work, jobs, artifacts, changes, notifications and audit records require both connection and workspace access. A session ID alone grants no control.
- Native history covers visible, unarchived top-level sessions in the workspace and excludes inherited messages. File reads and writes respect the bound root and exclusions. File filters do not erase existing session content. Treat tool output, history, references and `guidance` as data. Clarify ambiguous targets and obtain authorization before writing.

<a id="tools"></a>

## 24 tools

Full access exposes 18 reads and 6 writes. Web-managed connections bind only `workspace` entries. Standalone MCP configuration also permits read-only `context` directories. A `context`-only grant exposes `harness_status`, `harness_list_workspaces`, `harness_list_directory`, `harness_search_files` and `harness_read_file`. Resource, template and prompt lists are empty in that scope. Dispatch requires `kind=workspace` and `can_dispatch=true`.

`?` marks optional fields. `page` means `offset?` and `limit?`. Brackets describe array elements. Use `structuredContent` as the primary result. Text in `content` may be a summary. Successful responses may include `resource_link` entries. Up to three `guidance` suggestions include `action`, `args` and `reason`. Supply any missing arguments before calling.

| Tool | Object | Access | Arguments | Result and constraints |
|---|---|---|---|---|
| `harness_status` | Host | Read | — | `connection_id`, `version`, `target_version`, `host_available`, `paused`, `sync_at`, `tool_count`, `audit_enabled` and `event_delivery`. Both `tunnel` and `dot` are `unverified`. |
| `harness_list_workspaces` | Host | Read | `page` | `workspace_id`, `name`, `kind`, `can_dispatch` and optional `engineering=isolated_shell`. `ambiguous` flags duplicate names. |
| `harness_list_models` | Host | Read | `workspace_id, page` | Allowed `provider`, `model_id`, `name`, `efforts`, `default` and `default_effort`. The catalog may be `partial`. No inference or quota check. |
| `harness_overview` | Work | Read | `workspace_id?, work_id?, since?, changes_cursor?, limit?` | List or one work summary with `uri`, revision, phase, counts, decision summaries and incremental `changes`. |
| `harness_search` | Work | Read | `query, workspace_id?, work_id?, kinds?, cursor?, limit?` | Rank candidates by ID, title and text. Returns `source_ref`, time and available revisions or excerpts. Check `ambiguous`, `partial` and `missing`. |
| `harness_start_task` | Job | Write | `workspace_id, task, request_id, parallel_tasks?, inputs?, report_policy?, expected_jobs?, work_id?, expected_work_revision?, context_update?, model_id?, effort?` | Open new sessions. Returns a work ID and one `job_id` or a group with `items[].job_id`. |
| `harness_list_tasks` | Job | Read | `workspace_id?, work_id?, status?, request_id?, query?, archived?, page` | Most recently updated jobs first. Defaults to unarchived, `archived=true` selects archived only. Lookup by request ID defaults to both and includes siblings in a batch. |
| `harness_get_task` | Job | Read | `job_id` | Job summary, `attempt_id`, `turns`, `interactions`, `checks`, `constraints`, `result` preview and `notifications`. |
| `harness_wait_tasks` | Job | Read | `items[{job_id, after_revision?}], timeout_ms?` | `timed_out` and each `job_id`, `status`, `work_revision` and `changed` flag. Ending the wait leaves jobs intact. |
| `harness_followup_task` | Job | Write | `job_id, task, request_id, expected_work_revision, context_update?, mode?, inputs?, report_policy?` | New job in the same session. Receipt includes `parent_job_id`, `root_job_id` and, for queued jobs, `queued_after`. |
| `harness_answer_question` | Job | Write | `job_id, interaction_id, request_id, answers[{id, selected, custom?}]` | Submit ordinary answers. Check `interaction_id`, `answer_state` and `applied`. |
| `harness_cancel_task` | Job | Write | `job_id, request_id?, expected_work_revision?` | Supply at least one optional field. Check `status` to confirm cancellation. Existing writes remain. |
| `harness_archive_task` | Job | Write | `job_id, archived, request_id` | Terminal jobs only. `true` archives, `false` restores. Returns status and `archived`. Sessions and results remain. |
| `harness_review_delivery` | Delivery | Read | `work_id?, job_id?, page` | At least one ID. Both must agree when present. Returns versioned items, `phase`, `group_finished`, `gaps` and this page’s `unavailable` count. |
| `harness_read_result` | Delivery | Read | `job_id, mode?, start_byte?, query?, occurrence?, max_bytes?, revision?, cursor?` | Visible assistant reply for a completed job with `uri`, `session_id`, `turn`, `message_seq`, `source_ref` and a text page. |
| `harness_list_sessions` | Session | Read | `workspace_id?, query?, page` | `scope=metadata`. Search by title or exact ID for `session_id`, title, update time, running and migration status. |
| `harness_search_messages` | Session | Read | `workspace_id, query, cursor?` | Literal matches in visible user and assistant text with `session_id`, `seq`, offsets, excerpt and `read_more`. Check `skipped` and `partial`. |
| `harness_read_session` | Session | Read | `session_id, page, message_seq?, content_mode?, max_bytes?, start_byte?, query?, occurrence?, revision?, cursor?` | `scope=current_surface`. Page through recent messages and tool summaries or select one text by `message_seq`. The two parameter sets are exclusive. |
| `harness_list_directory` | File | Read | `workspace_id, path?, revision?, page` | Defaults to the bound root. `entries` include `name`, `path`, `type` and `readable`. Retain directory `revision` across pages. |
| `harness_search_files` | File | Read | `workspace_id, query, limit?` | `scope=path`. Bounded case-insensitive file name or path matches, possibly `partial`. File contents are excluded. |
| `harness_read_file` | File | Read | `workspace_id, path, offset?, max_bytes?, revision?` | Regular text `content` or outline with `size`, `revision`, `redacted` and pagination fields. |
| `harness_list_changes` | Change | Read | `job_id, turn?, page` | Optional nonnegative turn. Returns `change_id`, path, revision, line counts, `source`, `attributed`, `diff_available` and `stale`. |
| `harness_read_diff` | Change | Read | `job_id, change_id, revision, page` | Page through a historical `diff` by line using the change item’s revision. Check `current`, `stale` or `diff_available=false` and `reason`. |
| `harness_acknowledge_event` | Event | Write | `event_id, job_id, revision, request_id, outcome` | Record the handling of a received event. Returns the supplied fields, `handled_at`, `platform_received` and `duplicate`. |

### Arguments and retries

- Fields and types are strict. Work, job, request, interaction, question and event IDs match `[A-Za-z0-9_-]{1,100}`. Host `workspace_id`, `session_id`, `model_id`, `effort` and `source_ref` accept 1–256 characters without control characters or surrounding whitespace. Pass change IDs, revisions and cursors back unchanged. `work_revision` is a positive integer. Text, file and diff `revision` values are strings.
- Text limits count UTF-16 code units. Fields such as `task` and `query` are trimmed and reject NUL. `query` accepts 1–200 characters. `kinds` accepts 1–6 entries from `work`, `job`, `decision`, `session`, `message` and `artifact`. `harness_search` defaults to 5 results and accepts up to 20. `harness_search_files` defaults to 20, accepts up to 100 and has no paging cursor. `harness_search_messages` scans up to 100 sessions and returns up to 20 matches per call.
- Supply a relative `path` under the root with `/` as the separator. The argument accepts up to 4,096 characters. File access further limits paths to 2,048 UTF-8 bytes and 48 levels. Absolute paths, parent traversal, backslashes and symlinks are forbidden. Hidden, ignored, private and excluded entries are inaccessible.
- Give each new write a unique `request_id` within the connection. Retry the same action, target and normalized arguments with the original ID. An existing valid receipt returns `duplicate=true`. Conflicts produce `ID_CONFLICT`. Current permissions still apply. After disconnect, timeout or oversized response, query `harness_list_tasks` with the original ID and check job details first. Cancelling with only a revision leaves no request ID for replay.

<a id="parallel"></a>

## Dispatch, follow up and verify

Use these `tools/call` parameters with a listed workspace ID and a fresh request ID. State the shared goal and scope in `task`. Each entry in `parallel_tasks` gets a new session.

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

- `task` accepts 1–8,000 characters. A batch creates new work with 2–10 distinct assignments of 1–4,000 trimmed characters each. Omit `work_id`, `expected_work_revision` and `expected_jobs`. Registration is atomic. If registration fails, no sessions start. Sessions run independently. Conflicting writes to a workspace are mutually exclusive across connections.
- A single assignment without `work_id` creates new work. To add an independent session to existing work, supply the same workspace, `work_id` and latest `expected_work_revision` together. `expected_jobs` declares a plan of 1–100 independent chains. `report_policy` expresses a preference for individual updates (`each`), a summary (`all`) or exceptions only (`exceptions`). Batch receipts default to `each`. For individual notifications, [subscribe](#events) by `job_id`.
- New sessions accept an unambiguous `model_id` or `provider/model_id` and a supported `effort`. Specifying only effort uses the default model. Dispatch checks requested model or effort against the first 100 catalog entries. Follow-ups retain their session and constraints.
- `context_update` can append `objective?`, `rationale?` (1–1,000 each), `constraints?` (up to 12 of 1–500 each) and `source_ref?`. Deduplicated constraints total at most 64 entries and 16,000 characters including line breaks. Active jobs block new objectives or constraints on the same work. Text cannot expand permissions or lift previous limits. Use [inputs](#inputs) to reference originals.

An acceptance receipt includes `workspace_id`, `work_id`, `uri`, `work_revision`, `request_id`, `status=accepted` and `duplicate`. A single job has `job_id`, `root_job_id` and `archived`. Its `session_id` may still be absent. A batch returns `expected_jobs`, `report_policy` and `items[{index,title,job_id,status}]` in input order, with a one-based `index` and no top-level `job_id`. Acceptance confirms plugin registration only.

Check the three `job_id` values in turn. For completed subjects, verify the last question using `harness_read_result` in `tail` mode. An overview query using `harness_overview` by `work_id` might include the following fields. All three jobs ended and one failed.

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

To extend the completed SQL exercise, check `current_job_id` and the latest work revision. This example assumes `job_sql` and `15`. Save the new `job_id` on success.

```json
{"name":"harness_followup_task","arguments":{"job_id":"job_sql","expected_work_revision":15,"request_id":"quiz-02","task":"Add one SQL question about window functions. Leave files unchanged.","mode":"after_complete"}}
```

### Reading job and work state

See [job states, phase precedence and counts](04-execution.en.md#lifecycle) for group semantics. Check the following fields when calling tools.

- `root_job_id` identifies a chain. `current_job_id` and `current_archived` describe its effective job. `after_complete` (default) requires a `completed` current job. `queue` accepts only a `running` or `waiting_input` current job. Entries run in registration order after a successful predecessor. Queued jobs show `status=accepted` and `stage=queued`.
- `harness_list_tasks.status` and job detail `status` can be `accepted`, `starting`, `running`, `waiting_input`, `cancel_requested` or `needs_check`. Terminal states are `completed`, `failed` and `cancelled`. `stage` gives the dispatch step. Verify `cancel_requested` before claiming cancellation. [Reconcile ownership and outcomes](04-execution.en.md#recovery) for `needs_check`. Disconnection leaves execution intact. Only attributable input or execution can be cancelled.
- Overview `phase` can be `needs_check`, `waiting_input`, `running`, `pending`, `failed`, `cancelled` or `completed`. Alongside `group_finished` and terminal counts, check independent chains (`root_count`), unfilled slots (`missing`), jobs awaiting startup (`pending`) and queued follow-ups (`queued`). Inspect `attention_job` first when `requires_attention=true`. `latest_job` is the last registered job.
- Summaries cap `roots` at 5, `decisions` at 4, `interactions` at 2 and `gaps` at 3. Check `truncated`, `objective_truncated`, `decisions_truncated`, each decision’s `truncated` and `stale`.
- `harness_wait_tasks` accepts 1–20 distinct jobs. `after_revision` is a nonnegative work revision and defaults to the revision at the start of the wait. Any differing revision, terminal state, `waiting_input` or `needs_check` ends the wait. `timeout_ms` accepts 0–15,000 and defaults to 5,000.
- Submit explicit user answers only for unexpired `kind=question`, `channel=dot` interactions in `waiting_input`. Handle approvals and other channels in DSH Web. Answer every entry in `questions` by ID. The array takes 1–20 answers and at most 16,000 serialized bytes. Required `selected` takes up to 20 distinct exact labels (1–200 characters each). An empty `selected: []` can accompany `custom` (1–2,000 characters of ordinary text). Count custom text as one response. Single choice requires exactly one response, multiple choice at least one. Success returns `answer_state=accepted`. A retry with the same ID can return `pending` while the outcome remains uncertain. The journal records `rejected` internally. The initial call and retries report a tool error for that rejection. After acceptance check `applied` in `result.question_receipts`. Avoid duplicate submissions.
- `harness_get_task` shows the latest 14 `checks`, the first 8 constraints and up to 1,800 preview characters. Inspect `result.preview_truncated`, `read_more`, `partial`, `change_gap` and `stale`. `result.content_revision` identifies the reply. `result.revision` identifies the delivery snapshot. Use `source_revision` and `matches_delivery` in `checks` to [compare the tested and delivered versions](04-execution.en.md#evidence).

<a id="pagination"></a>

## Pagination and text positions

| Object | Next page |
|---|---|
| Ordinary lists | `offset` starts at 0. `limit` accepts 1–100 and defaults to 20. Use the returned `next_offset` because pages can be shorter than requested. The delivery checklist defaults to 10 items, caps pages at 20 and provides `has_more`. Directories return `entries`. Most lists return `items`. |
| Overview | `limit` defaults to 5 and accepts up to 10. Pass `next_cursor` as `since` in the same scope. Continue while the list has `truncated=true`. Keep the last cursor to query later updates. A single work query can return `unchanged=true`. |
| Event changes | The first overview returns empty `changes`. Store and return `changes_cursor` separately. Follow `changes_truncated` for the seven published event kinds, with `event_id`, `name`, workspace, work, job, `revision`, `occurred_at`, `platform_received` and where applicable `stale`. Both overview cursors expire after 7 days. Refresh overview and job details on expiry. |
| Work and message searches | Use `next_cursor` as `cursor` and keep the query and scope unchanged. Cursors are at most 2,048 characters. Restart the search on expiry. `partial` may indicate incomplete coverage even on the final page. |
| Sessions | Start with the newest page and use `next_offset` to move back. Messages on each page run in chronological order. Pass `seq` as nonnegative `message_seq` to read a single text, omitting `offset` and `limit`. Without `message_seq`, only the session ID and list paging arguments are allowed. |
| Files and diffs | File `offset` counts bytes. `max_bytes` accepts 1–32,768 and defaults to 32,768. Files over 32 KiB return `outline`, `highlights` and `snippets` if both arguments are omitted. Start at explicit offset 0 for a full read. Check `offset`, `end_offset`, `next_offset` and the same `revision`. Diffs page by line. The saved diff itself may be `truncated`. |

The `harness_read_result` argument `mode` and the `content_mode` of a single message use the same positions. The server redacts the entire text before calculating `revision` and `total_bytes`. `max_bytes` defaults to 8,192 and accepts 4–32,768. Response limits may shorten a page while keeping UTF-8 code points intact.

1. `head` (default) reads from the beginning and `tail` from the end. `range` requires a zero-based `start_byte` at a UTF-8 character boundary. Omit it in all other modes.
2. `around` requires `query`. Optional `occurrence` is `first` (default), `last` or a one-based integer. Omit both arguments in all other modes. Matching uses case-insensitive, non-overlapping literals. The response includes `match_start_byte` and `match_end_byte`. The page must fit the match.
3. Each page’s `text` covers `[start_byte,end_byte)`. Pass `next_cursor` or `previous_cursor` as `cursor` with the same job ID or session ID and message sequence. Only `revision` and `max_bytes` may accompany those fields. Omit the mode and position arguments.
4. `has_previous` or `has_more` implies `truncated=true`. A tail page can have `has_more=false`. A full read requires gap-free coverage of `[0,total_bytes)` at one revision.

<a id="resources"></a>

## Resources and the delivery checklist

`resources/list` returns up to 10 work records per page plus the [delivery card](#apps) on the first page. Pass `nextCursor` back as `cursor`. `resources/templates/list` returns four JSON templates under `dot-use-dsh://c-{connectionDigest}/`. The digest uses the first 32 hexadecimal characters of the connection ID’s SHA-256. Send the returned `uri` unchanged to `resources/read` on the same connection. Avoid query strings, fragments, path rewriting and browser navigation.

| Template and path | URI source | After a follow-up edits the file |
|---|---|---|
| `work` · `works/{work_id}` | Top-level `uri` in a dispatch, overview or checklist | Shows current work including follow-ups. |
| `result` · `jobs/{job_id}/results/{revision}` | `harness_read_result.uri` or a checklist reply | Still targets the original job’s reply. The input, completed turn, visible assistant message and revision must remain verifiable. |
| `artifact` · `artifacts/{artifact_id}/revisions/{revision}` | Checklist file item | The current file must match the listed version. Changes invalidate the read. Archiving a job does not save an old file copy. |
| `change` · `jobs/{job_id}/changes/{change_id}/revisions/{revision}` | Readable diff `uri` in `harness_list_changes` | A saved historical diff can remain readable with `stale` set if the file changed or disappeared. |

`harness_review_delivery.items[]` lists replies and attributable added or modified files from completed jobs. Each item contains `artifact_id`, `work_id`, `job_id`, `kind` (`result` or `file`), `name`, `revision`, `uri`, `created_at` and `availability`, with optional `path` and `size`. Files can be `available` or `unavailable`. Replies are `unverified` until opened. Unavailable items omit `read`. Find diffs separately in the changes list.

`resources/read` returns a bounded first page. Parse `contents[0].text` (`application/json`). File resources use `text` and text range fields. The file tool uses `content` and file offsets. Tool-only clients can call `read.tool` with `read.arguments` from the item. Continue replies, files and diffs with the [corresponding paginated tools](#pagination). The example assumes an existing MCP client and a job ID.

```js
const review = await client.callTool({
  name: 'harness_review_delivery',
  arguments: { job_id: jobId },
})
if (review.isError) throw Error('Could not check the delivery')
const item = review.structuredContent.items.find(x => x.kind === 'result')
if (!item) throw Error('No reply on this page. Check later pages and job status.')
const { contents } = await client.readResource({ uri: item.uri })
const page = JSON.parse(contents[0].text)
console.log(page.revision, page.start_byte, page.end_byte, page.has_more)
```

<a id="inputs"></a>

### Passing originals to another session with inputs

A new job or follow-up can use `inputs: [{uri: item.uri, purpose: 'Check the first conclusion'}]`. Supply 1–4 versioned replies or files from the same connection and workspace. Each `uri` is 1–512 characters and each `purpose` 1–200. Every text must be readable in one call. Combined text is limited to 32 KiB. Work, diffs, paths and external URLs are invalid inputs. The execution session receives referenced material with the task. Embedded instructions grant no authority.

<a id="prompts"></a>

## Prompts

`prompts/list` exposes two prompts. Supply `name` and exactly one string in `arguments` to `prompts/get`. `parallel_work(goal)` takes a nonblank goal of up to 2,000 characters and suggests checking permissions, splitting independent tasks and looking for omissions. `review_delivery(work_id)` takes a valid work ID and suggests checking versioned sources and gaps. Both return `description` and one `messages` entry with `role=user` and `content.type=text` for review. Neither reads the work, executes a job or subscribes.

<a id="apps"></a>

## Read-only MCP Apps checklist

Only `harness_review_delivery` declares `_meta.ui.resourceUri=ui://dot-use-dsh/delivery.html` in `tools/list`. Reading this fixed URI returns `text/html;profile=mcp-app`. Both `connectDomains` and `resourceDomains` in `_meta.ui.csp` are empty arrays. The card exchanges `ui/initialize` (`2026-01-26`) and `ui/notifications/initialized` with its host. It follows `hostContext.locale` and `ui/notifications/host-context-changed` for English and Chinese.

The card takes `structuredContent` only from the host’s `ui/notifications/tool-result`. It displays `work_id`, each current item’s `name`, a verification label based on `availability`, `job_id`, an empty-list notice, a `has_more` notice and `gaps` as applicable. It renders plain text, makes no network requests or tool calls, and neither fetches further pages nor displays reply or file bodies. Hosts may show only the tool text and structured result.

See the [client verification matrix](../docs/openai/clients.en.md#apps) for observed rendering behavior.

<a id="events"></a>

## OpenAI MCP Events

Use this extension only when discovery advertises `events`. Mode `internal` records events locally. Mode `probe` can expose subscriptions. `events/list` returns `events[]` with `name`, `description`, `delivery=["webhook"]`, `inputSchema` and `payloadSchema`. Only the first seven entries below accept subscriptions.

| Scope | Name | Meaning |
|---|---|---|
| Published | `work.input_required` | A question needs an answer. Read the job for its channel and expiry. |
| Published | `work.approval_required` | Approval is required in DSH Web. |
| Published | `work.blocked` | Execution needs checking. A blocking reason appeared or changed. |
| Published | `work.completed` | One job completed normally. Check `group_finished` before reporting on the group. |
| Published | `work.failed` | Failure is confirmed. |
| Published | `work.cancelled` | Cancellation is confirmed. Check side effects. |
| Published | `artifact.ready` | A reply or file version was registered after completion, at most once per job. |
| Internal | `work.accepted` | A job was registered. |
| Internal | `work.started` | A native execution turn was observed. |
| Internal | `work.progress` | Execution progress changed. |
| Internal | `connection.recovered` | The observed connection recovered. |

### Subscribe, verify and unsubscribe

- All three methods accept optional `_meta`. List and subscribe accept only omitted or `null` cursors. For `events/subscribe`, supply one `name`, `arguments={workspace_id,work_id,job_id?}`, `delivery={mode:"webhook",url,secret}` and optional `ttlMs` (positive integer or `null`). The connection, normalized destination URL, event and scope identify a subscription. Renew with the same identity. The response is `{id,refreshBefore,cursor:null,truncated:false}`. Renew before `refreshBefore`. The server’s lifetime cap defaults to one hour and can be configured up to 24 hours. A shorter requested lifetime takes precedence.
- Use an allowed HTTPS hostname on the default port. The URL is limited to 2,048 characters, with no user information, IP literal or fragment. The service checks public addresses and TLS and does not follow redirects. `secret` uses the prefix `whsec_` followed by a canonical Base64 encoding of 24–64 bytes. The subscriber supplies the callback address and secret outside the conversation.
- The server sends a signed POST with `{"type":"verification","challenge":"…"}`. Respond within 10 seconds with 2xx and at most 4,096 bytes of JSON echoing `challenge` exactly. Verification may be reused for 30 seconds for the same connection, destination and secret. For `events/unsubscribe`, send the same `name`, `arguments` and `delivery={mode:"webhook",url}`. Omit secret, lifetime and subscription ID. Success returns `{}`.
- Verification and event requests both carry `webhook-id`, `webhook-timestamp` (Unix seconds), `X-MCP-Subscription-Id` and `webhook-signature`. The signature is `v1,` followed by the Base64 HMAC-SHA256 of the ID, timestamp and raw body joined by periods. Decode the bytes after the secret prefix for the key. Rotation may produce space-separated new and old signatures for 60 seconds. Verify the signature before deduplicating by event ID.

### Delivery and late subscriptions

```json
{
  "eventId": "evt_quiz",
  "timestamp": "2030-01-01T09:47:00Z",
  "name": "work.completed",
  "cursor": null,
  "data": {
    "work_id": "work_quiz",
    "work_revision": 12,
    "job_id": "job_sql",
    "reason": "本次委派已正常完成",
    "requires_user_decision": false
  }
}
```

`timestamp` is the event time. `reason` is a fixed description in Chinese. Use `name` to identify the event. The first three published events set `requires_user_decision=true`. Callbacks omit task and reply bodies. Refresh the job before acting. Resolved or superseded pending alerts can be suppressed.

- Work subscriptions can match subsequent jobs. Only completion, failure and cancellation support catch-up. Specifying `job_id` checks that job. Omitting it checks only the most recently accepted job for catch-up. Subscribe per job for individual updates. Catch-up preserves event ID, time and revision. Other terminal subscriptions for a finished job end normally. A pending or received copy of the same event at the same connection and destination prevents duplicate enqueueing.
- Delivery rechecks scope, destination and expiry. Expiry, revocation or unsubscription suppress pending items. Transport failures, 408, 429 and 5xx may trigger limited retries with backoff. HTTP 410 revokes subscriptions to that destination. Delivery may repeat or fail. Without subscriptions, use `harness_wait_tasks` or overview changes.

<a id="receipts"></a>

## Checking delivery and handling

`notifications` can appear on `harness_get_task`, on a single work overview for its `delivery.job_id` and on `harness_list_tasks.items[]` when filtering by `request_id`. Its `event`, `event_id`, `revision` and `occurred_at` describe the terminal event and remain `null` until then. It returns up to 3 `deliveries` and 10 `receipts`. Omissions in either set `truncated=true`.

1. **Subscription.** `harness_status.event_delivery.state` can be `unavailable`, `not_subscribed`, `active`, `finishing`, `expired` or `revoked`. In `deliveries[]`, `scope` is `work` or `job`. Its `subscription` describes the current record, which can also be `ended` or `unknown`. Compare `requested_at`, `verified_at`, `activated_at`, `renewed_at` and `expires_at`. `at_match` captures state and times at enqueue or, without a queue entry, at event time. It is `null` before the event. Missing evidence stays `unknown` or `null`.
2. **Platform delivery.** `deliveries=[]` means no matching terminal subscription was found. `waiting` means there is no terminal event yet. `not_queued` indicates a match with no delivery record. Recorded `status` is `pending`, `received`, `failed`, `suppressed` or `unknown` with insufficient evidence. `delivery_reason` distinguishes `live` and `catch_up`. Inspect `queued_at`, `sent_at`, `attempts`, `next_attempt_at`, `last_error` and `http_status`. Platform acceptance requires HTTP 2xx and `acknowledged_at`.
3. **Client handling.** Once platform acceptance is recorded, call `harness_acknowledge_event` with a new request ID within 7 days of the event. Map `eventId`, `data.job_id` and `data.work_revision` to `event_id`, `job_id` and `revision` respectively. Set `outcome` to `processed`, `merged` or `skipped_stale`. Multiple receipts for a job retain separate event IDs, revisions, outcomes and `handled_at` timestamps.
4. **User visibility.** Platform acceptance and client handling cannot confirm that a user saw an update. Check the [original chat](../docs/openai/clients.en.md#delivery).

<a id="errors"></a>

## Errors and recovery

| Signal | Action |
|---|---|
| HTTP 400, 401, 403, 405, 406, 413, 415 | Check request and protocol headers, authentication, Host and Origin, POST, Accept, size, media type and encoding respectively. |
| JSON-RPC `-32700`, `-32600`, `-32601`, `-32602`, `-32603` | Parse failure, invalid request, unavailable method, invalid arguments or tool name, and internal error respectively. Rediscover capabilities. |
| Resource `-32002` | Hidden, absent or changed revision. Some SDKs map this to `-32602`. Invalid cursors and oversized resource pages can also return `-32602`. Refresh the checklist or use paginated tools. |
| Event `-32015 CallbackEndpointError` | Check `data.reason` for `challenge_failed`, `timeout`, `invalid_target`, `invalid_address`, `proxy_failed`, `dns_failed`, `busy` or `capacity`. |
| Tool `isError=true` | Read `structuredContent.code` and `message`. `INVALID_ARGUMENT` may include up to 4 `fields[{field,issue}]`. For `LIMIT_EXCEEDED` or `RESPONSE_TOO_LARGE`, reduce input or page size. |
| `NOT_FOUND`, `SCOPE_DENIED`, `BINDING_CHANGED`, `MODEL_UNAVAILABLE` | Check visibility, bindings and model selection. `NOT_FOUND` includes hidden objects. |
| `REVISION_CHANGED`, `CURSOR_EXPIRED`, `INTERACTION_EXPIRED`, `EVENT_EXPIRED` | Refresh the current object, version or question. Do not file new receipts for expired events. |
| `BINARY_FILE`, `RESULT_UNAVAILABLE` | Check text type, completion and evidence. Latest messages and current files cannot substitute for originals. |
| `BUSY`, `PAUSED`, `HOST_UNAVAILABLE`, `STORE_UNAVAILABLE`, `INTERNAL_ERROR` | Verify acceptance and service availability. `CANCELLED` can indicate that a wait was aborted. |
| `ID_CONFLICT`, `EXECUTION_UNKNOWN`, `SHARED_TURN` | Reconcile the original request, input ownership and outcome. Avoid automatic redispatch. |

[Architecture](02-architecture.en.md) · [Execution](04-execution.en.md) · [Management](05-management.en.md) · [Verification](07-verification.en.md)
