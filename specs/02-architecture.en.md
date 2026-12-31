# 02　Runtime architecture

[中文](02-architecture.md) · English

[Specifications](README.en.md) · [MCP contract](03-mcp.en.md) · [Execution and evidence](04-execution.en.md) · [Operations](06-operations.en.md)

The plugin runs in the Cordis host inside DSH Web. The server holds the work records and calls DSH session services. The web UI manages connections and displays results. Accepted jobs can continue after the page closes.

<a id="tunnels"></a>

## Multiple connections, one host

The diagram shows request flow. The official client on the DSH side establishes each tunnel outbound.

```mermaid
flowchart LR
  A["ChatGPT connection A"] --> TA["Tunnel A"]
  B["ChatGPT connection B"] --> TB["Tunnel B"]
  subgraph Host["DSH Web"]
    TA --> CA["tunnel-client A"]
    TB --> CB["tunnel-client B"]
    CA --> M["Local MCP endpoint"]
    CB --> M
    M --> P["Authorize and schedule by connection"]
    P --> D["DSH sessions and workspaces"]
    P --> J[("Work and delivery records")]
    UI["Management UI"] --> P
  end
  J -.->|Active subscription| E["Platform callback endpoint"]
```

Each running managed connection has its own process, loopback credentials and workspace scope. The MCP server identifies the connection from authentication. The management UI uses the DSH owner interface. Both paths validate the current scope on the server.

Suppose A and B can access the same directory and B can also access a second one. Both can read permitted files and native sessions in the shared directory. Only the originating connection can retrieve its jobs, artifact references, notifications and audit trail by work ID. Expanding B’s scope does not grant access to A’s work records. One scheduler handles conflicting executions in shared directories.

Concurrent bindings for the same workspace ID must match both the actual directory identity and the `excludedNames` set. A mismatch returns `BINDING_CHANGED`. File tools, snapshots, diffs and isolated engineering copies share the same root and exclusion rules.

## From request to DSH

1. **Register.** The MCP endpoint identifies the connection and validates arguments, workspace and grants. The scheduler commits work, jobs, a request receipt and dispatch intent. The client can go offline after it receives the IDs.
2. **Create or continue.** For a new session, `sessionController.create` takes a proposed session ID, workspace and preset. The plugin verifies the returned identity and directory. A follow-up reuses the original session after checking its context. Session model selection preserves host defaults.
3. **Send.** Observation starts before `sessionController.prompt`. Native `mode=queue` places input in the DSH inbox. The plugin’s [queued follow-up](04-execution.en.md#lifecycle) determines when to send that input.
4. **Reconcile.** Match the native `requestId` to the message’s `source.rpcId`. Follow the turn to its tool results and answer. A receipt still requires execution evidence. After an interruption, apply the [recovery rules](04-execution.en.md#recovery).
5. **Retrieve.** The plugin stores references so it can read the source on demand. A matching subscription triggers a separate [HTTPS callback](03-mcp.en.md#events). Clients can always query by ID within their authorized scope.

## Ownership and source map

| Owner | Data or responsibility | Entry points |
|---|---|---|
| DSH | Workspace membership, native sessions, models, tools, approvals and events | `src/host/`, `src/dsh/` |
| Connection management | Configuration, credential references, tunnel processes and owner UI | `src/admin/`, `src/tunnel/`, `src/web/`, `client/` |
| MCP server | Tools, resources, prompts, delivery card, error guidance and call audit | `src/mcp/`, `src/guidance/`, `src/audit/` |
| Work store | Receipts, jobs, revisions, subscriptions and outbox | `src/work/`, `src/storage/`, `src/events/` |
| Execution and artifacts | Authorization, directory protection, change evidence, paginated source and views | `src/policy/`, `src/guard/`, `src/files/`, `src/artifacts/`, `src/results/`, `src/views/` |

## Design decisions

- **Reuse native sessions.** [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) handles dispatch. [Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) can inspect inactive sessions. A host plugin shares web sessions and approvals directly. That requires checking service interfaces on upgrades and enforcing connection grants on in-process calls.
- **Persist receipts before execution.** DSH [scheduling](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md) and its [webhook example](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md) inform this flow. The plugin request ID covers retries before session creation. The native input ID supports reconciliation after dispatch.
- **Separate work from execution.** [OpenWorker's work records](https://github.com/andrewyng/openworker/blob/5cc16c23c8dd9f196f26d341b825fac956fc9e7a/workerbots/README.md) informed this design. Each execution toward a goal has its own evidence. Clients can inspect an overview before fetching original content, keeping long responses and detailed logs out of routine requests.
