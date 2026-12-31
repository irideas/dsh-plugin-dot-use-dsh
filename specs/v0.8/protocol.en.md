# MCP capabilities beyond tools

[中文](protocol.md) · English

| Goal | Interface | Behavior |
|---|---|---|
| Start, follow up, answer, cancel and inspect | `tools/list`, `tools/call` | [24 tools](../03-contracts.en.md). Context-only directories expose applicable read operations |
| Reference originals | `resources/list`, `resources/templates/list`, `resources/read` | Visible work, four templates and a read-only delivery card. Resources cannot start jobs |
| Reuse common workflows | `prompts/list`, `prompts/get` | `parallel_work(goal)` and `review_delivery(work_id)` return messages for review. They neither run jobs nor subscribe |
| Receive important changes | `events/list`, `events/subscribe`, `events/unsubscribe` | The client subscribes. The plugin validates callbacks and sends webhooks. Client support determines whether an event wakes a task |
| Review a delivery | `ui://dot-use-dsh/delivery.html` | Only `harness_review_delivery` declares this read-only MCP Apps card. Hosts choose whether to render it. Text and structured data remain available |

<a id="resources"></a>

## Using resource URIs

**People using ChatGPT Dots can ask their Dot to read a job or open the delivery in DSH.** Clients, plugins and later jobs use URIs to exchange references. A URI carries no access rights.

| Where | How to read |
|---|---|
| DSH Web | Select a job in the delivery view. The page uses the management API directly |
| Chat with tools only | Ask the assistant to read a specific job with a tool such as `harness_read_result`. It may lack a generic resource reader |
| Client with MCP Resources | Select a resource. The client sends the URI to the connected service. Clickable links depend on the client |
| Browser address bar | No site or registered system handler. The URI contains neither a server location nor credentials |

Select the connection first. The client sends the URI unchanged over that connection. The plugin resolves the path, checks access and returns the content. Sharing the URI alone cannot connect or authorize anyone.

Suppose DSH fixes a calculator and later adds a negative-number test. What happens when you revisit the first delivery?

| Reference | Source | After the second change |
|---|---|---|
| Work | `uri` from `harness_start_task` or `harness_overview` | Current progress, including the second job |
| First answer | `harness_read_result.uri` or a delivery item with `kind=result` | The original answer, provided the text and revision can still be verified |
| First test file | `uri` in `harness_review_delivery.items[]` with `kind=file` | A changed file invalidates the old reference. Use Git or a copy for snapshots. Archiving a job does not preserve file contents |
| First diff | Readable diff URI in `harness_list_changes.items[]` | A saved historical diff remains readable, marked `stale` if the file changed |

Use `harness_read_result` for a single answer. URIs help combine different item types in a delivery or pin a specific revision for later work.

### Read an original from a tool response

On the same connection, `resources/list` pages through visible work and lists the delivery card on the first page. `resources/templates/list` describes URI formats. Obtain file, result and diff URIs from tool responses. Tool `content` may include a `resource_link`. Page through `structuredContent.items` for the full inventory.

This example uses a connected TypeScript MCP client and a real receipt's `jobId`. It creates no jobs.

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

The JSON-RPC request below uses a fictional URI. In practice, pass `item.uri` unchanged.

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

`dot-use-dsh://` identifies the plugin. The `c-…` digest of the connection ID helps detect a mismatched connection. The server checks permissions again. Paths are `works/{work_id}`, `jobs/{job_id}/results/{revision}`, `artifacts/{artifact_id}/revisions/{revision}` and `jobs/{job_id}/changes/{change_id}/revisions/{revision}`. Editing the connection prefix cannot share data.

<a id="references"></a>

### Pagination, inputs and expired references

- Each resource read returns one bounded page. When `has_more` is true, continue with `harness_read_result` and `next_cursor`. Read files at the listed revision with `read.arguments` and `harness_read_file`, and diffs with `harness_read_diff`. See [paginated reads](../../docs/operation.en.md#pagination).
- To check the first answer, set `inputs` to `[{uri: item.uri, purpose: 'Check the original conclusions'}]`. Only complete answers or files from the same connection and workspace qualify. Limit inputs to four and their combined text to 32 KiB. Work and diff URIs are ineligible. The plugin verifies the originals before supplying them as reference material.
- If a URI fails, reopen the inventory on the original connection. Check workspace, revision and availability. Never silently substitute a newer version. The tested SDK can return `-32602` for both missing resources and invalid parameters.
- Tools-only clients can use `read.tool` and `read.arguments`. The delivery card is a separate HTML resource. Reading JSON resources does not imply the host can render the card.

## Notifications and acknowledgements

Work changes and event records commit together. Multiple retrievable outputs from one job produce a single `artifact.ready`. Clients choose subscriptions. Completion, failure and requests for attention usually suffice. A terminal callback establishes only that the run ended. Work and job subscriptions have different replay scopes. Subscribe by `job_id` for individual checks.

For parallel work, subscribe to each `items[].job_id`. On receipt, call `harness_overview` and inspect `group_finished`, `completed`, `failed` and `cancelled`. See [the seven published events](../03-contracts.en.md#events).

A batch can subscribe to completion, failure and cancellation together. If job A already succeeded, its failure subscription ends normally without a false alert. Its completion replays with the original event ID. Job B subscriptions can continue.

The first `harness_overview` returns a `changes_cursor`. Pass it back in the same scope for incremental events. `changes_truncated` signals another page. Cursors expire in seven days. With `since`, page through work using `next_cursor`. The two cursors are distinct. Refresh the overview after expiry or a permission change. `harness_wait_tasks` waits briefly. A timeout leaves the jobs running.

Clients may acknowledge processing, merging or ignoring a stale event with its original `eventId`, `job_id` and `work_revision`. `harness_acknowledge_event` requires recorded platform acceptance and must arrive within seven days of the event. Callback and acknowledgement timing may differ. The management page shows recorded times and OpenAI acceptance. A client acknowledgement appears only if received. The plugin cannot observe chat display or establish that anyone read the message. [Trace a reply](../../docs/openai/clients.en.md#delivery)

## Interoperability

The plugin maintains its own durable records. It does not advertise generic MCP Tasks, resource change notifications or subscription secrets to the model. Ordinary answers use the DSH question flow and cannot grant approval. Tools work independently of resource and prompt discovery. See [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources), [Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts), [ChatGPT UI](https://developers.openai.com/plugins/build/chatgpt-ui) and [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events).

### Subscription timing

`deliveries[].at_match` reports subscription state and times at enqueue, or at the event time when there was no enqueue. Top-level subscription fields describe current state. New deliveries store a snapshot in the enqueue transaction. Missing historical evidence is `unknown` or `null`. Platform acceptance requires HTTP 2xx and an acknowledgement time. Multiple client receipts retain their separate outcomes.
