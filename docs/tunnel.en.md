# Tunnels, notifications and troubleshooting

[中文](tunnel.md) · English

[Setup](getting-started.en.md) · [Tunnel](openai/create-tunnel.en.md) · [Runtime key](openai/create-runtime-key.en.md) · [ChatGPT](openai/configure-chatgpt.en.md)

Select a connection and open **Diagnostics → Technical details and diagnostic summary**. Check versions, scope, client verification time, manual checks and subscriptions. Expand the tool list for exact names. If a call failed, inspect its error and suggested action in the call history. Check connection names and environment details before sharing the summary.

![Technical details and available tools](screenshots/diagnostics.en.png)

Use **Settings → Edit connection → Refresh workspace list** to keep your draft. Newly discovered workspaces stay outside manual selections until you add them. If the limit is exceeded, review the original scope and narrow the selection before saving.

## Managed connections

Connecting immediately, manually or at startup prepares the official [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) on the DSH host. Initial download requires GitHub Releases, `/usr/bin/curl` and `/usr/bin/unzip`. The plugin selects the OS and CPU archive and verifies pinned ZIP and executable SHA-256 digests before reuse.

Without GitHub access, enter the same official executable's absolute path under advanced settings. The runtime user or root must own the file and parent directories. Group and other writes, links, repackaged clients and unverified versions are disallowed. Install outside all eligible DSH workspaces, including unselected ones. OpenAI access is still required.

Temporary keys and internal tokens live under private per-process directories in `$DSH_HOME/dot-use-dsh/run/`. Restrict access to the runtime account. Exclude them from backups, version control and workspaces.

- **One client per connection.** DSH uses `ctx.subprocess` with separate temporary configuration, credential references and authentication. Each connects outward to OpenAI and forwards requests to one loopback MCP endpoint. Internal tokens are separate from DSH sign-in and model keys.
- **One manager per tunnel.** Stop any standalone client for the same tunnel before switching. Different tunnels run concurrently. Disconnecting one reclaims its client only. Never stop clients in bulk by name.

<a id="proxy"></a>
## Choosing direct access or a proxy

Open **Dot connections → your connection → Settings** to inspect **Tunnel route** and **Notification route**. These are configured routes. Test real access with the next section.

- **Direct access**. Leave the connection override blank and unset `DOT_USE_DSH_TUNNEL_PROXY`. Omit `events.proxy` in a site file. Use `unset` instead of an empty string.
- **Deployment default**. Set the variable in the environment that starts DSH Web. The port is an example. Use an HTTP CONNECT proxy on the DSH host.

```bash
export DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:8080
dsh web
```

- **systemd**. Add `Environment=DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:8080` under the service's `[Service]` section. Reload the unit and restart DSH after active work finishes. Shell exports cannot change a running service.
- **One connection**. Save a value under **Edit connection → Advanced → Tunnel HTTP proxy**. Clear it to inherit the deployment default. Use `http://127.0.0.1:PORT` on a port distinct from MCP. Proxy failure does not trigger direct fallback.

| Request | Routing rule |
|---|---|
| Tunnel client and tunnel lookup | Connection override, then `DOT_USE_DSH_TUNNEL_PROXY`, then direct. Ordinary `HTTP_PROXY` and `HTTPS_PROXY` do not replace the dedicated variable |
| First client download | Uses the same proxy if configured. Without it, the downloader can also use standard proxy variables and `NO_PROXY`. A verified local client avoids the download |
| Event callbacks | Without `DOT_USE_DSH_CONFIG`, callbacks inherit the deployment default. With a site file and `events.mode` set to `probe`, only `events.proxy` applies. Omit it for direct access. Internal or disabled events have no external callbacks |
| Model traffic | Managed by the DSH provider and runtime, independently from the tunnel |

For site-managed external callbacks, add `"proxy": "http://127.0.0.1:8080"` to the existing `events` object. Preserve the key reference and allowed hosts. Reload the service after changes.

## Locate failures

Select the connection under **Dot connections**. Check Diagnostics for connection state, latest actual call and actionable errors. A manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. Call `harness_list_workspaces` from ChatGPT Dots and match time and scope.

| Observation | Establishes | Check next |
|---|---|---|
| Key source detected | Known source | Check resolution. Prefer a dedicated key in the same organization with Tunnels Read and Use. Reuse `OPENAI_API_KEY` only explicitly |
| Tunnel read | Access to metadata | 401 key, 403 permission, 404 organization and ID, 429 rate limits. Verify Use separately |
| Client ready | Local `/readyz` responds HTTP 200 | Outbound proxy, tunnel permission, competing process and error code |
| Dot lists authorized workspaces | Actual discovery, forwarding and authentication | Workspace, plugin grant, tunnel, `main` channel, selected workspaces and calls |
| Job completes | DSH ran the model | Acceptance, models, credentials and native receipts. Checking the tunnel never runs a model |
| Dot reports automatically | An unsolicited reply reached the chat | Check subscription, delivery and chat evidence |

After about 60 seconds of failed readiness checks or an unexpected exit, the manager attempts cleanup and reconnection. Retry delay increases from 1 to 60 seconds. Resolve configuration, credential, subprocess and health-file errors first. For `TUNNEL_STOP_UNCONFIRMED`, verify the old process exited before starting another. Reconnection never resubmits jobs.

See [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), [permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md) and [configuration](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md).

<a id="notifications"></a>

## Completion notifications

Notifications initially lists subscribable events. **Execution history** shows internal progress. Inspect each event, delivery and receipt. **Back to previous view** restores the filter. A subscription may start after completion. For catch-up, inspect the subscription at enqueue time. Current state cannot supply missing historical evidence.

Tool requests arrive through the tunnel. Notifications require client subscriptions and a separate [HTTPS callback](https://developers.openai.com/plugins/build/mcp-events) from DSH. Default managed mode allows only `connectors.api.openai.com`. Policy, client support and network access affect delivery.

![Job notifications including OpenAI acceptance and any acknowledgement](screenshots/delivery.en.png)

1. **No delivery.** Find the job in Notifications or inspect `harness_get_task.notifications`. Check `events/subscribe` for `work.completed`, `work.failed` or `work.cancelled` as applicable. Include `workspace_id` and `work_id`. Specify each `job_id` for individual updates. Without it a late terminal subscription checks only the last accepted job.
2. **Pending or failed.** Check request, verification, activation, expiry, DNS, HTTPS, proxy and error code. Regular delivery uses `live`. A late matching event uses `catch_up`. Keep URLs and signing material out of chats.
3. **Accepted without a visible update.** `received` means OpenAI accepted the callback. The page shows recorded times and a client acknowledgement only when present. Neither establishes display or read status. Verify an unsolicited message in the original chat. Retrieve by job ID on the same connection without resubmitting.

<a id="local"></a>

## Local isolated trial

Use a separate source checkout. `npm ci` rebuilds its dependency directory. Use nonsensitive data and a trusted registry.

```bash
npm ci --include=dev --ignore-scripts
npm run build
npm run fixture
```

The fixture starts isolated DSH Web, a temporary calculator workspace and a synthetic model. Configure a local Streamable HTTP client with the printed MCP address and token file contents as a Bearer token. Call `harness_status` and `harness_list_workspaces` without a tunnel, ChatGPT Dots or live model. Exit with Ctrl+C or wait one hour. Keep tokens out of commands and reports.

Leave the fixture running and open Bash in the same checkout. Provide only the port from `mcp` and the `tokenFile` path. Skip the GitHub download and set `CLIENT` directly if you have a verified client.

```bash
read -r -p 'MCP port: ' PORT
read -r -p 'Absolute tokenFile path: ' MCP_TOKEN_FILE
CLIENT_DIR="$(cd "$(mktemp -d)" && pwd -P)/client"
node scripts/tunnel-download.mjs "$CLIENT_DIR"
CLIENT="$CLIENT_DIR/tunnel-client"
DOT_USE_DSH_TEST_TUNNEL_CLIENT="$CLIENT" node --test test/integration/{tunnel,installer,managed-tunnel}.test.ts
node scripts/tunnel.mjs probe "$CLIENT" "$PORT" "$MCP_TOKEN_FILE"
```

`probe` uses `dev proxy` over a local Unix socket to verify `initialize`, `tools/list`, `harness_status` and, where available, `events/list`. Expect `harness_status: ok` and `hosted: false`. Remove the test copy afterwards. Real-client tests may skip without `DOT_USE_DSH_TEST_TUNNEL_CLIENT`. Network download tests also require `DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD=1`. Verify ChatGPT Dots, live models and proactive replies independently.
