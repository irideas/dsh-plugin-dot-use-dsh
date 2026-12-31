# 06　Operations

[中文](06-operations.md) · English

[Specifications](README.en.md) · [Installation](../docs/getting-started.en.md) · [Operating procedures](../docs/operation.en.md) · [Troubleshooting](../docs/tunnel.en.md)

## Host and processes

The [manifest](../package.json) requires Node.js ≥ 24.22.0 and DSH 0.2.2-rc.5. `HOME` belongs to the runtime account. `DSH_HOME` stores data and Web configuration. Registered workspaces determine execution directories.

Pin [tunnel-client 0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) for Linux and macOS on x64 and arm64. Verify archive and executable digests on download. Check path, version, digest and permissions before reuse. Manage with `ctx.subprocess` and a minimal environment. Keep task input out of commands and secrets out of arguments. Check executable, process, readiness and actual calls separately.

Once connected, verify a real call from the intended client. On disconnect, clean up only that connection’s process and temporary material. On shutdown, stop accepting requests and close listeners and databases. [Reconcile in-flight jobs](04-execution.en.md#recovery) on restart.

## Identity and storage

`ctx.storageDomain` holds nonsensitive options and references. `ctx.credentials` resolves dedicated credentials by plugin and connection. Reuse `OPENAI_API_KEY` only by explicit selection. Show source and status only. Separate tunnel credentials, local MCP tokens, model credentials, event encryption keys and callback signing material.

The `dot_use_dsh` domain holds connection settings. Check [Read and Use](../docs/openai/create-runtime-key.en.md) on the target tunnel. Removing a connection preserves the shared key. `journal.sqlite` holds work, receipts, subscriptions and outbox records. `audit.sqlite` holds the call audit.

Keep databases, SQLite sidecars and runtime directories outside workspaces and packages. Restrict access to the runtime account. Check schema versions and keep one transactional writer. Exclude bodies, credentials, headers, callback addresses and full paths from logs.

- **Inbound** Check [tunnel permissions](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), ChatGPT workspace grants, local MCP authentication and model permissions separately. Validate listener, Host, Origin, authorization and request size.
- **Execution** Verify reads, writes, commands, subprocesses, networking and inherited credentials independently. Directory permissions cannot isolate processes sharing an account. Disable unverified capabilities. Control work by native ownership, never arbitrary process IDs.
- **Outbound** Authorize destination, data class and operation separately. Read access grants no transfer rights. Filter titles, files, diffs, logs, skill descriptions and errors sent to clients and models. Treat retrieved instructions as data.

## Outbound routing and callbacks

Check each destination's reachability from the host and follow deployment policy. `src/admin/proxy.ts` selects the connection override, then `DOT_USE_DSH_TUNNEL_PROXY`, then direct access. Tunnel runtime uses `control_plane.http_proxy` and lookup uses a dedicated `HTTPS_PROXY`. Both clear inherited general proxies.

Downloads, site callbacks and model requests follow [separate routing rules](../docs/tunnel.en.md#proxy). Callbacks never inherit a single connection's proxy. On proxy failure keep the selected route and report the error.

Test tunnels and [HTTPS callbacks](https://developers.openai.com/plugins/build/mcp-events) separately. Check approved hosts, resolved addresses and scope. Reject redirects. Activate subscriptions after a successful challenge. Recheck grants and expiry before each send.

## Release and recovery

Build server and management UI from a known commit and lockfile. Record package version, source and digest. Check entry points, dependencies, [MIT license](../LICENSE) and documentation. The first managed connection can install the official tunnel client automatically. Verify the package's absolute path, run `dsh plugin --profile web add "$PKG"` and reload or restart the host.

Reconcile uncertain runs by work, job and attempt IDs. Check oldest pending time, retries, expiries and grant changes. Pause writes on storage failure. Verify native records and cursors before rebuilding views. Never rerun jobs to repair notifications.

Back up consistent settings, credentials, databases and required sessions. Exclude temporary runtime credentials. Include revisions, receipts, cursors, subscriptions and outbox. Restore with admission and outbound traffic disabled. Check native progress, receipts, expiry and revocations before resuming.

1. Use the [acceptance matrix](07-verification.en.md) to test installation, discovery, dispatch and recovery in isolation. Monitor authentication, latency, queues, interactions, uncertain runs and delivery.
2. Pause admission, reconcile active work, hand off interactions, stop sending, check subscriptions, close tunnels and unload listeners.
3. Protect newer records before restoring the matching package, snapshot and registration. Freeze writes on version mismatch. Preserve native sessions and workspaces.

For host upgrades, check workspace membership and directory migration, search, presets, model defaults and tool grants. Verify rollback with a compatible data snapshot.
