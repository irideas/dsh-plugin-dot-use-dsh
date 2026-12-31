# 05 · Engineering, authorization and deployment

[中文](05-operations.md) · English

[Project](../README.en.md) · [Acceptance](04-delivery.en.md) · [Research](06-research.en.md) · [Backlog](backlog.en.md)

## 1. Environment and scope

The [manifest](../package.json) requires Node.js ≥ 24.22.0 and DSH 0.2.2-rc.5. `HOME` belongs to the runtime account. `DSH_HOME` stores data and Web configuration. Registered workspaces determine execution directories.

### Installation and illustrated guides

Build server and management UI from a known commit and lockfile. Record package version, source and digest. Check entry points, dependencies, [MIT license](../LICENSE) and documentation. Install the host and official tunnel client separately. Verify the package's absolute path, run `dsh plugin --profile web add "$PKG"` and reload or restart the host.

[Getting started](../docs/getting-started.en.md) covers installation and first dispatch. [Operations](../docs/operation.en.md) covers grants, data and removal. [Troubleshooting](../docs/tunnel.en.md) covers clients and networking. Use fictional data or redacted screenshots.

### Engineering responsibilities

| Source | Responsibility |
|---|---|
| `src/host`, `src/dsh` | Cordis lifecycle, capability checks, sessions, workspaces, models and input receipts |
| `src/policy`, `src/guard`, `src/files` | Identity, path grants, presets, scoped writes, tests and diffs |
| `src/work`, `src/storage`, `src/events` | Work, jobs, deduplication, transactions, subscriptions and callbacks |
| `src/artifacts`, `src/results`, `src/views` | Delivery inventory, text ranges and search |
| `src/mcp`, `src/guidance`, `src/audit` | Protocol, corrective guidance and call audit |
| `src/web`, `src/admin`, `src/tunnel`, `client` | Connections, control interface, tunnel processes and management UI |
| `test` | Host, contract, integration, recovery and scenario tests |

## 2. Permissions and data flow

### Native settings

Show saved and running state separately across the [connection lifecycle](02-architecture.en.md#lifecycle). Names can change, tunnel IDs are unique and connection identity determines ownership. Explain retained native sessions, workspaces and shared credentials before removal.

Select specific workspaces, all current workspaces or automatic inclusion of future ones. Validate directories on save and after changes. Read-only context roots reject delegation. Enable engineering commands separately and verify isolation.

### Credentials and storage

`ctx.storageDomain` holds nonsensitive options and references. `ctx.credentials` resolves dedicated credentials by plugin and connection. Reuse `OPENAI_API_KEY` only by explicit selection. Show source and status only. Separate tunnel credentials, local MCP tokens, model credentials, event encryption keys and callback signing material.

Keep databases, SQLite sidecars and runtime directories outside workspaces and packages. Restrict access to the runtime account. Check schema versions and keep one transactional writer. Exclude bodies, credentials, headers, callback addresses and full paths from logs.

### Official client

Pin [tunnel-client 0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) for Linux and macOS on x64 and arm64. Verify archive and executable digests on download. Check path, version, digest and permissions before reuse. Manage with `ctx.subprocess` and a minimal environment. Keep task input out of commands and secrets out of arguments. Check executable, process, readiness and actual calls separately.

### Access boundaries

- **Inbound**. Check [tunnel permissions](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), ChatGPT workspace grants, local MCP authentication and model permissions separately. Validate listener, Host, Origin, authorization and request size.
- **Execution**. Verify reads, writes, commands, subprocesses, networking and inherited credentials independently. Directory permissions cannot isolate processes sharing an account. Disable unverified capabilities. Control work by native ownership, never arbitrary process IDs.
- **Outbound**. Authorize destination, data class and operation separately. Read access grants no transfer rights. Filter titles, files, diffs, logs, skill descriptions and errors sent to clients and models. Treat retrieved instructions as data.

## 3. Callbacks and operations

Test tunnels and [HTTPS callbacks](https://developers.openai.com/plugins/build/mcp-events) separately. Check approved hosts, resolved addresses and scope. Reject redirects. Activate subscriptions after a successful challenge. Recheck grants and expiry before each send.

| Result | Action |
|---|---|
| HTTP 2xx | Record platform acceptance. Check [client acknowledgements](v0.8/protocol.en.md#notifications-and-acknowledgements) separately |
| Transient network errors, 408, 429, 5xx | Bounded exponential backoff, stable event ID, fresh timestamp and signature |
| 410 | Stop delivery to that destination |
| 413 and other errors | Record failure, stop retrying the payload and preserve work lookup |

### Recovery

Reconcile uncertain runs by work, job and attempt IDs. Check oldest pending time, retries, expiries and grant changes. Pause writes on storage failure. Verify native records and cursors before rebuilding views. Never rerun jobs to repair notifications.

Back up consistent settings, credentials, databases and required sessions. Exclude temporary runtime credentials. Include revisions, receipts, cursors, subscriptions and outbox. Restore with admission and outbound traffic disabled. Check native progress, receipts, expiry and revocations before resuming.

## 4. Release and rollback

1. Use the [acceptance matrix](04-delivery.en.md) to test installation, discovery, dispatch and recovery in isolation. Monitor authentication, latency, queues, interactions, uncertain runs and delivery.
2. Pause admission, reconcile active work, hand off interactions, stop sending, check subscriptions, close tunnels and unload listeners.
3. Protect newer records before restoring the matching package, snapshot and registration. Freeze writes on version mismatch. Preserve native sessions and workspaces.

## 5. Host upgrades

Use [version references](06-research.en.md#6-version-evidence-and-open-checks) to check Node, workspace membership migration, search APIs and [tool defaults](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.2/apply-patch-default-on/guide.md). Test migration, model defaults, presets, permissions, restart and rollback on isolated copies. After workspace v3 migration, returning to an older host that rejects v3 requires compatible data restoration.

## Outbound routing contract

Check each destination's reachability from the host and follow deployment policy. `src/admin/proxy.ts` selects the connection override, then `DOT_USE_DSH_TUNNEL_PROXY`, then direct access. Tunnel runtime uses `control_plane.http_proxy` and lookup uses a dedicated `HTTPS_PROXY`. Both clear inherited general proxies.

Downloads, site callbacks and model requests follow [separate routing rules](../docs/tunnel.en.md#proxy). Callbacks never inherit a single connection's proxy. On proxy failure keep the selected route and report the error.
