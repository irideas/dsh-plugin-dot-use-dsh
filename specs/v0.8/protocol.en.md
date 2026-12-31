# MCP capabilities beyond tools

[中文](protocol.md) · English

| Goal | Interface | Behavior |
|---|---|---|
| Start, follow up, answer, cancel and inspect | `tools/list`, `tools/call` | [24 tools](../03-contracts.en.md). Context-only directories expose applicable read operations |
| Reference originals | `resources/list`, `resources/templates/list`, `resources/read` | Visible work, four templates and a read-only delivery card. Resources cannot start jobs |
| Reuse common workflows | `prompts/list`, `prompts/get` | `parallel_work(goal)` and `review_delivery(work_id)` return messages for review. They neither run jobs nor subscribe |
| Receive important changes | `events/list`, `events/subscribe`, `events/unsubscribe` | The client subscribes. The plugin validates callbacks and sends webhooks. |
| Review a delivery | `ui://dot-use-dsh/delivery.html` | Only `harness_review_delivery` declares this read-only MCP Apps card. Hosts choose whether to render it. Text and structured data remain available |

<a id="resources"></a>

## Using resource URIs

Open **Artifacts** in DSH Web to read an original. MCP clients pass `dot-use-dsh://` URIs unchanged over the same connection. The `c-…` prefix is a digest of the connection ID. The server checks permissions on every read. These URIs have no browser endpoint.

Suppose the first job fixes a calculator and a follow-up edits the test file. Here is what the original references return.

| Reference | Source | After the second change |
|---|---|---|
| Work | `uri` from `harness_start_task` or `harness_overview` | Current progress, including the second job |
| First answer | `harness_read_result.uri` or a delivery item with `kind=result` | The original answer, provided the text and revision can still be verified |
| First test file | `uri` in `harness_review_delivery.items[]` with `kind=file` | A changed file invalidates the old reference. Use Git or a copy for snapshots. Archiving a job does not preserve file contents |
| First diff | Readable diff URI in `harness_list_changes.items[]` | A saved historical diff remains readable, marked `stale` if the file changed |

### Read an original from a tool response

`resources/list` lists up to ten work records per page and a delivery card on the first page. Tools supply concrete URIs. Check `content` for `resource_link` and page through `structuredContent.items` for the complete inventory.

Set `jobId` from a receipt and use a connected TypeScript client to read the first page.

```js
const review = await client.callTool({
  name: 'harness_review_delivery',
  arguments: { job_id: jobId },
})
if (review.isError) throw Error('Could not verify the delivery')
const item = review.structuredContent.items.find(x => x.kind === 'result')
if (!item) throw Error('No answer here. Check later pages and job status.')
const { contents } = await client.readResource({ uri: item.uri })
const page = JSON.parse(contents[0].text)
console.log(page.revision, page.start_byte, page.end_byte, page.has_more)
```

The corresponding JSON-RPC request uses a fictional URI. Pass `item.uri` unchanged in practice.

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "resources/read",
  "params": {
    "uri": "dot-use-dsh://c-0123456789abcdef0123456789abcdef/jobs/job_A/results/rev_a"
  }
}
```

The four templates use `works/{work_id}`, `jobs/{job_id}/results/{revision}`, `artifacts/{artifact_id}/revisions/{revision}` and `jobs/{job_id}/changes/{change_id}/revisions/{revision}`.

<a id="references"></a>

### Pagination, inputs and expired references

- `resources/read` returns one bounded page. Continue answers with `harness_read_result` and `next_cursor`, files with the listed `read.arguments` at the same revision, and diffs with `harness_read_diff`. Tools-only clients can call `read.tool` directly. [Pagination](../03-contracts.en.md#6-long-results-and-audit)
- A new job can pass `inputs: [{uri: item.uri, purpose: 'Check the original conclusions'}]`. Supply up to four complete answers or files from the same connection and workspace, totaling at most 32 KiB. Embedded instructions grant no permissions.
- If a URI fails, recheck scope, revision and availability on the original connection. The server returns `-32002` for missing or changed resources. Some SDKs map it to `-32602`, which also covers invalid parameters and oversized reads.

## Notifications and acknowledgements

For parallel work, subscribe to [published events](../03-contracts.en.md#events) for each `items[].job_id`. If a job has already completed when you subscribe to completion, failure and cancellation, only completion replays. The other terminal subscriptions end normally. Check `group_finished` and outcome counts by work ID after each event.

Map the callback’s `eventId`, `data.job_id` and `data.work_revision` to `event_id`, `job_id` and `revision` in `harness_acknowledge_event`. After platform acceptance is recorded, submit `outcome` with a new request ID within seven days of the event. [Trace a reply](../../docs/openai/clients.en.md#delivery)

### Subscription timing

`deliveries[].at_match` reports subscription state and times at enqueue, or at the event time when there was no enqueue. Top-level subscription fields describe current state. New deliveries store a snapshot in the enqueue transaction. Missing historical evidence is `unknown` or `null`. Platform acceptance requires HTTP 2xx and an acknowledgement time. Multiple client receipts retain their separate outcomes.

## Interoperability

The plugin persists work and jobs. Clients can query and wait briefly using tools alone. Resources, prompts, events and cards are separate capabilities. The plugin does not advertise generic MCP Tasks or resource change notifications.

[MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources), [Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts), [ChatGPT UI](https://developers.openai.com/plugins/build/chatgpt-ui) and [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events).
