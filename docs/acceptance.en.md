# 0.8 verification guide

[中文](acceptance.md) · English

[Acceptance matrix](../specs/04-delivery.en.md) · [Interaction and reliability evaluation](evaluation.en.md)

## Basic checks

Use a clean checkout with Node.js ≥ 24.22.0, npm, OpenSSL and tar. Record the commit, package SHA-256, environment, outcomes and skipped checks.

```bash
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
```

`npm test` builds first, then checks MCP, sessions, access, jobs, restarts, events and audit in isolation. `test:tls` uses a local TLS endpoint. `test:package` checks the manifest and documentation links, installs offline with locked dependencies and an empty cache, then runs DSH Web.

CI also runs `node site/build.mjs` and `npm run test:ui`. Prepare matching Chromium locally. For a specific package set `PKG` to its absolute path and `OUTPUT` to a new directory. Optionally append `--chromium` and the absolute browser path.

```bash
npm run test:ui -- --package "${PKG:?Set PKG}" --output "${OUTPUT:?Set OUTPUT}"
```

## 0.8 management regression

Install the same package in an isolated Web profile. Check Chinese and English, light and dark themes, and narrow screens. Then disable, restore and uninstall the plugin.

| Scenario | Pass criteria |
|---|---|
| Installation and navigation | The sidebar, More and plugin details open the panel. Reload preserves settings and hides stored credentials |
| Creation and restart | All four immediate and startup combinations work. Changing only the name or startup preference preserves process and running state |
| Selection and refresh | Duplicate names are distinguishable. Refresh keeps drafts and unsaved keys. Scope overflow preserves access while other connections update. Late responses leave the new selection intact |
| Workspace changes | Start with five items on the first page. Remove their workspace, verify zero, then restore it and verify all five without reloading. Swap workspaces without changing the count. Check page resets across all four history views, a second tab and an unrelated connection. |
| Jobs and follow-ups | Pending registration, waiting, queued and terminal states are distinct. Withdrawing a follow-up preserves the effective job. Retrying an unconfirmed answer with identical content and request ID executes once |
| Deliverables | Full copies match all pages of the same revision. Missing pages and the 1 MiB limit are surfaced. Diffs copy by page |
| Notifications | Internal progress appears separately. Catch-up, expiry and multiple receipts have their own times. Refresh and navigation to related work preserve filters and expanded rows |
| Diagnostics | Verify manual checks and actual calls separately. Tool errors inside HTTP 200 show causes and next steps. Original tool names remain visible. Copied text matches the redacted preview |

### Proxy verification

Follow the [routing rules](tunnel.en.md#proxy) to check direct access, the deployment default, a connection override and clearing it. Cover default callbacks, direct and proxied site callbacks, and internal events. Use a local proxy that rejects CONNECT to observe tunnel lookup and polling. Check that proxy request headers and diagnostic summaries exclude credentials and that summaries omit proxy addresses.

## Additional environments

- **Client.** Set `DOT_USE_DSH_TEST_TUNNEL_CLIENT` as in the [local trial](tunnel.en.md#local) and verify forwarding.
- **Engineering commands.** Verify bubblewrap on a Linux host meeting the [isolation requirements](operation.en.md#engineering).
- **Long jobs.** Run `npm run test:long` to check recovery by original request ID and single execution after disconnect during a job lasting over two minutes.
- **External testing.** Obtain approval for data and costs. Verify the target client’s workspace query, model execution, callback acceptance and proactive chat response separately. Record times using the [notification checks](tunnel.en.md#notifications).

## Long results and calls

1. Create three sessions, each with a 30-question document containing multibyte characters and a middle marker. Each must exceed 100 KiB after redaction. Record message sequence, revision and redacted byte count.
2. Read the last question first and check the leading gap in [audit](operation.en.md#audit). Read from the start and compare the pages byte for byte with the redacted native message. Check restart, follow-up, cross-job cursors and revoked access.
3. Ask the target client to read one full result and quote its beginning, middle and end. Request only the final question from the others. Match replies by time, authentication channel, job, sequence and revision. Count operator queries separately to preserve client gaps.

## Resource reads

After building, rerun the relevant tests independently.

```bash
node --test test/contracts/mcp-tools.test.ts test/host/multi-runtime.test.ts test/host/web.test.ts test/integration/long-result.test.ts
```

- With both MCP SDK generations check [resource URIs](../specs/v0.8/protocol.en.md#resources), delivery cards, tool links and revocation. Use different connections to the same authorized workspace to verify shared native history and isolated jobs, subscriptions and audits.
- After a cold restart verify earlier answers, files and diffs by revision. Read the first page as a resource and finish with tool calls.
- Test handoff between two independent sessions in one connection and workspace. Have the first generate data with a random marker. Reference its versioned URI only through `inputs` in the second. Compare the marker, calculation and source revision.
