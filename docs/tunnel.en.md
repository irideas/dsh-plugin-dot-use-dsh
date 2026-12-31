# Tunnels, notifications and troubleshooting

[中文](tunnel.md) · English

[Create a tunnel](openai/create-tunnel.en.md) · [Runtime key](openai/create-runtime-key.en.md) · [Connect ChatGPT](openai/configure-chatgpt.en.md) · [Proxy settings](#proxy) · [Notifications](#notifications)

Select a connection in **Dot connections** and open **Diagnostics → Technical details and diagnostic summary**. Check versions, scope, client verification, the last manual check and actual calls. Expand a failed call for error codes, next steps and related work. Review the redacted summary before sharing.

![Diagnostic summary and available tools](screenshots/diagnostics.en.png)

## Managed connections

Each running connection uses one [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) to connect outward to OpenAI and forward requests to the DSH host’s loopback MCP endpoint. Each has a separate internal token. Stop any old client for the same tunnel ID before switching.

- **Automatic installation.** Connecting or running a manual check downloads the client from GitHub Releases as needed. The host needs `/usr/bin/curl` and `/usr/bin/unzip`. The plugin verifies separate SHA-256 digests for the ZIP and executable and reuses verified clients.
- **Installed client.** Enter the official executable’s absolute path under advanced settings or set the deployment default `DOT_USE_DSH_TUNNEL_CLIENT`. Match the platform and version. Use a real path outside all eligible workspaces and a single-link file. The runtime account or root must own the file and its parent directory. Neither may be writable by group or others.
- **Temporary credentials.** Restrict process directories under `$DSH_HOME/dot-use-dsh/run/` to the runtime account. Exclude them from backups, version control and workspaces.

<a id="proxy"></a>

## Choosing direct access or a proxy

Check reachability for each destination **from the DSH host** and follow deployment policy. Under **Settings**, inspect the sources of **Tunnel route** and **Notification route**, then verify each with a request.

| Request | Precedence |
|---|---|
| Tunnel operation and lookup | Connection override → `DOT_USE_DSH_TUNNEL_PROXY` → direct. General `HTTP_PROXY` and `HTTPS_PROXY` settings do not enter this selection |
| First automatic download | Use the connection or deployment proxy first. With both unset, the downloader reads standard proxy and `NO_PROXY` variables |
| Notification callback | Without a site file, use the deployment default or connect directly. With a site file and `events.mode: probe`, use only `events.proxy` or connect directly if omitted. Internal mode or omitted events keep local records only |
| Model requests | Configured by the DSH provider and runtime environment |

Use an HTTP CONNECT proxy on the DSH host in the form `http://127.0.0.1:PORT`. Replace `PORT` with the proxy port, distinct from the MCP listener. Proxy failures do not trigger direct fallback.

- **One connection.** Save the address under **Edit connection → Advanced options → Tunnel HTTP proxy**. Clear it to inherit the deployment default. This affects only the tunnel and client download.
- **Deployment default.** Set `DOT_USE_DSH_TUNNEL_PROXY` in the environment that starts DSH Web. This example starts a stopped, manually managed instance. Set `PROXY_PORT` first. For a supervised instance, configure the service instead of launching another host. Remove the default with `unset DOT_USE_DSH_TUNNEL_PROXY`. An empty string is invalid.

```bash
export DOT_USE_DSH_TUNNEL_PROXY="http://127.0.0.1:${PROXY_PORT:?Set PROXY_PORT}"
dsh web
```

- **systemd.** Set `Environment=DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:PORT` under `[Service]` in the target unit. Replace the port, run `systemctl daemon-reload` and have an administrator restart the target service once active jobs finish.
- **Site callbacks.** Choose the [site startup mode](operation.en.md#optional-site-configuration). Keep `mode: probe`, a dedicated `keyRef` and `callbackHosts` in `events`. Add or remove `proxy` as needed and restart the host. The key reference must resolve to 32 bytes encoded as hex. If policy allows, set `events.dns: google-doh` to query Google through the proxy. This requires `events.proxy` and a `callbackHosts` list containing only `connectors.api.openai.com`.

## Locate failures

| Symptom | Next check |
|---|---|
| Client installation fails | Verify download access, platform, permissions and digest. Retry the download after connectivity returns or select an installed client |
| Tunnel lookup fails | For 401 check the selected key, 403 the organization, project and permissions, 404 the organization and tunnel ID, and 429 retry later. Operation requires both Tunnels Read and Use |
| Client stays offline | Check outbound access, Use permission and other processes for the same ID. Local `/readyz` must return HTTP 200 for `ready` |
| Manual check passes but tools are missing | The check can install the client as needed, run its self-test and look up the tunnel. Check ChatGPT workspace authorization, the tunnel and the `main` channel. Call `harness_list_workspaces` from the target client and match the returned scope and time |
| Workspace missing or scope limit reached | Refresh the workspace list while editing and check [directory and scope rules](operation.en.md#3-configure-access). Refresh preserves drafts. Add new items to manual selections explicitly. Failed automatic expansion keeps the original scope |
| HTTP 200 with a tool error | Expand the record and check RPC or tool errors, parameters and permissions. Find jobs by the original request ID with `harness_list_tasks`, then check `harness_get_task` by job ID before resubmitting |
| Queries work but delegation fails | Check `can_dispatch`, the model catalog, provider credentials and native session. Confirm model access with an authorized short job |

After about 60 seconds without readiness or an unexpected exit, the plugin attempts to stop and reconnect the client. Retry delays double from 1 second up to 60 seconds. For `TUNNEL_STOP_UNCONFIRMED`, first verify that the previous process exited.

[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [Permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md) · [Configuration](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md)

<a id="notifications"></a>

## Completion notifications

Once a client subscribes, DSH sends events via a separate [HTTPS callback](https://developers.openai.com/plugins/build/mcp-events). Default managed mode allows only `connectors.api.openai.com`. Look up [subscriptions, deliveries and receipts](../specs/03-mcp.en.md#receipts) by job ID in **Notifications** or check `notifications` in `harness_get_task`. The execution view lists internal progress.

![Subscription activation, deliveries and receipts](screenshots/delivery.en.png)

1. **No delivery.** Check the event, `workspace_id` and `work_id` in `events/subscribe`. Subscribe separately to `work.completed`, `work.failed` and `work.cancelled`. Supply `job_id` for each job. Late terminal subscriptions without it check only the latest accepted job.
2. **Verification or delivery fails.** Compare request, verification, activation, expiry and retry times. For `dns_failed` check DNS, `invalid_address` check that every resolved IP is public, `proxy_failed` check CONNECT, and `challenge_failed` check the receiver’s challenge response. The DSH host resolves callback names by default even with a proxy. Keep callback URLs and signing material private.
3. **Platform accepted the callback but no report appeared.** Check `at_match` for the subscription at enqueue time and review current status separately. `live` indicates normal delivery and `catch_up` a late subscription. `received` records OpenAI acceptance. Client receipts record subsequent handling. Verify proactive reporting in the original chat.

<a id="local"></a>

## Local isolated trial

In a separate source checkout, start a temporary DSH Web instance, test workspace and synthetic model.

```bash
npm ci --include=dev --ignore-scripts && npm run build && npm run fixture
```

Use Streamable HTTP in a local MCP client with the printed `mcp` address. Read the Bearer token from `tokenFile`. Call `harness_status` and `harness_list_workspaces`. Stop with Ctrl+C or let the fixture expire after one hour.

To test local forwarding, leave the fixture running and open another Bash terminal in the same directory. Set `CLIENT` to an existing verified executable’s absolute path or the example will download it over the network. Enter the port and token file path at the prompts. Keep the token in the file.

```bash
if [ -z "${CLIENT:-}" ]; then
  CLIENT_DIR="$(cd "$(mktemp -d)" && pwd -P)/client"
  node scripts/tunnel-download.mjs "$CLIENT_DIR" && CLIENT="$CLIENT_DIR/tunnel-client"
fi
read -r -p 'MCP port number: ' PORT
read -r -p 'Absolute tokenFile path: ' MCP_TOKEN_FILE
DOT_USE_DSH_TEST_TUNNEL_CLIENT="${CLIENT:?Set CLIENT}" \
  node --test test/integration/{tunnel,installer,managed-tunnel}.test.ts &&
  node scripts/tunnel.mjs probe "$CLIENT" "$PORT" "$MCP_TOKEN_FILE"
```

`probe` checks local forwarding via the client’s `dev proxy` and a Unix socket. Success returns `harness_status: ok` and `hosted: false`. Verify the hosted tunnel and event callbacks separately. Enable the separate online download test with `DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD=1`. Remove the temporary test copy when finished.
