# 0.8 verification guide

[中文](acceptance.md) · English

Record environment, time, package digest and outcomes separately. Keep real work IDs, private paths and chats out of public examples.

## Basic checks

Use a clean checkout, Node.js ≥ 24.22.0, npm, OpenSSL and tar. The first five steps match GitHub CI without live accounts or tunnels. The long test is optional locally.

```bash
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
npm run test:long
```

CI also builds the website, installs Chromium and runs the isolated DSH Web workflow. The ordinary question test simulates an unconfirmed reply and checks that a retry preserves the exact request. The notification refresh test changes an isolated response to check that polling retains the selection.

`npm test` builds first. Isolated tests cover HTTP MCP, sessions, scope, jobs, restart, events and audit. TLS uses a local endpoint. Check package inventory, links, tools and events. The package fixture prepares locked local dependencies, installs offline with an empty cache and runs DSH Web with the bundle. Long jobs cover client disconnection for over two minutes.

With compatible Chromium, run `npm run test:ui -- --package /absolute/plugin.tgz --output /absolute/new-directory` and optionally `--chromium /absolute/browser`. Use an isolated profile to verify installation, sidebar, More, plugin details, workspace selection, save, reload, disable, restore, removal and credential masking. Seed fictional history. Check three connections, twelve tabs, late replies, long text, narrow screens, tool errors inside HTTP 200 and notifications.

Separately read the same sample history from ordinary Codex and an independent client using different authorized connections. Compare work, audit ranges, native titles and bodies. Sharing native history grants no control over another connection's jobs.

## 0.8 management regression

Switch DSH between Chinese and English. Test all four combinations of immediate and startup connection, then restart. Save changes while running and stopped. Verify a name or startup preference change leaves a running client in place and a stopped client stopped. Distinguish manual tunnel reads from actual calls. Show recorded notification times and acknowledgements only when present. Omit unknown chat status and any inference of reading.

| Scenario | Expected result |
|---|---|
| Create, edit and switch | Refresh preserves the draft, selection and pending key. Save selects the correct connection. Late responses cannot cross connections |
| Work and follow-ups | Distinguish missing, pending, queued and terminal tasks. Withdrawn follow-ups cannot displace the current task. Preserve the answer and request ID on timeout so retries cannot duplicate work |
| Paginated artifacts | Check version and byte count. Full copy matches joined pages. Incomplete reads and text above 1 MiB cannot claim complete copy. Copy diffs by page |
| Notifications | Separate internal events. Check catch-up, expiry and multiple receipt times. Preserve filters and expanded state through refresh and linked work |
| Diagnostics | Expand technical details and tool list. Compare preview and copy. Check redaction, cause and recovery guidance |
| Distribution | Install, exercise and remove the same archive in a separate Web profile. Verify both languages, mobile, light and dark themes, package, site and document links |

### Proxy verification

Follow [routing](tunnel.en.md#proxy) in isolation. Check direct, default, overridden and cleared settings, native callbacks, proxied and direct site callbacks and internal-only events. Export the summary and check that it omits proxy addresses. Use a denying CONNECT proxy to observe lookup and polling without credential headers. On a real deployment, check client sockets, a workspace request and a separate callback acknowledgement. Verify model access separately.

## Additional environments

- Set `DOT_USE_DSH_TEST_TUNNEL_CLIENT` as in the [tunnel guide](tunnel.en.md) for offline official-client tests.
- On [eligible Linux hosts](operation.en.md#engineering), set `DOT_USE_DSH_TEST_ENGINEERING=1` and `DOT_USE_DSH_BWRAP`. Keep commands disabled if isolation fails.
- Record skipped cases. Distinguish controlled models, independent clients, actual ChatGPT Dots calls and visible notifications. Confirm data and spending authorization first.

## Long results and calls

1. Generate three independent subjects with 30 headings each, middle markers, final questions and multibyte characters. See `test/integration/long-result.test.ts`. Record native assistant message sequences and redacted byte counts.
2. Read only the ending. Check job identity and a gap at the start in audit. Page through all text, verify ranges and revisions, then compare reconstructed bytes with the redacted native message. Test follow-up, restart, cross-job cursors and revocation.
3. In connected Codex or ChatGPT Dots request one complete original, quoting beginning, middle and end, plus only the final question of the other two. Avoid redispatch. Match time window, channel, job, sequence and revision to [audit](operation.en.md#audit). Compare originals with replies. Operator calls cannot fill client gaps.
4. For proactive updates use an authorized nonsensitive job. Wait without prompting. Compare subscription activation, completion, callback receipt and visible reply times. Restart must avoid bulk replay.

See [acceptance criteria](../specs/04-delivery.en.md) and [evaluation](evaluation.en.md).

## Resource reads

Run in a built checkout with real MCP clients, temporary directories and a synthetic model. No tunnel required.

```sh
node --test test/contracts/mcp-tools.test.ts test/host/multi-runtime.test.ts test/host/web.test.ts test/integration/long-result.test.ts
```

- Test templates, URIs, read-only delivery card, links and revocation with both SDK generations. Check pagination and cross-connection rejection on one host.
- Modify a calculator and add tests in DSH. After cold restart check work, old answers, file invalidation and saved diffs.
- Read a first page as a resource and continue with tools. Compare revision, byte ranges and text. A link alone proves no read.

See [URI examples](../specs/v0.8/protocol.en.md#resources). Verify third-party card rendering, clickable links and automatic resource use separately.
