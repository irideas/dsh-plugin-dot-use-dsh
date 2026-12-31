# 05 · Engineering, authorization and deployment

[中文](05-operations.md) · English

[Project](../README.en.md) · [Acceptance](04-delivery.en.md) · [Research](06-research.en.md) · [Backlog](backlog.en.md)

## 1. Environment and scope

Use DSH 0.2.2-rc.5 with a dedicated Web profile. HOME belongs to the runtime account. DSH_HOME stores data and profiles/web. Registered workspaces determine session directories independently of process cwd. Preserve other plugins, tunnels and data.

The plugin uses the [MIT license](../LICENSE). Host, dependencies and official client retain their licenses. See [operations](../docs/operation.en.md) and [verification](../docs/acceptance.en.md).

| Area | Responsibility |
|---|---|
| Source and build | Clean checkout at a known commit, verified runtime and lockfile |
| Isolation | Temporary HOME, DSH_HOME, workspace, model configuration and port |
| Package | Record tgz, digest, version, commit and origin |
| State | Private SQLite work database for jobs, events and evidence. Separate audit database. Native configuration and credentials |
| Endpoint | Authenticated loopback Streamable HTTP with managed outbound tunnel clients |

Ship a Node.js and TypeScript Web bundle containing server and settings UI with locked MCP SDK and DSH contracts. Exclude DSH distribution and tunnel binaries. Preserve global model, presets, Web startup and user files.

### Installation and illustrated guides

Check dependencies, entry points, registration, assets, license and instructions. Exclude debug data, private settings, work, test credentials and internal deployment files. Install a verified absolute package with `dsh plugin --profile web add "$PKG"`. Reload or restart, then use Dot connections without editing presets or adding permanent flags.

[Operations](../docs/operation.en.md) and [tunnel setup](../docs/tunnel.en.md) use redacted screenshots or labeled diagrams with fictional values. Cover prerequisites, installation, activation, controls, expected results and common failures. Show [tunnel creation](https://platform.openai.com/settings/organization/tunnels), workspace linking, ID and [runtime credentials](https://platform.openai.com/settings/organization/api-keys). Distinguish Read + Manage from Read + Use. Cover a second connection, keys, scope, notifications, client setup, recovery and ChatGPT installation. Follow one harmless job through first read, delegation, long results, reporting, diagnostics and removal. Explain retained data.

### Engineering responsibilities

```text
src/
  host/          Cordis lifecycle, capability checks and health
  dsh/           Version adapter, sessions, workspaces, models, inputs and receipts
  results/       Redacted text ranges, search and revision checks
  audit/         Restricted metadata and queries
  guard/         Agent preset, scoped writes and QuickJS
  files/         Directories, search, content and diffs
  work/          Work, jobs, revisions, history, views and archive
  artifacts/     Read-only delivery inventory and revisions
  views/         Search and scoped aggregation
  guidance/      Allowed actions, corrections, throttling and safe output
  events/        Observations, cursors, subscriptions, outbox and callbacks
  policy/        Identity, scope, budgets, paths and content
  mcp/           Tools, transport, structured results and protocol errors
  storage/       Transactions, migrations, locks, deduplication and audit
  web/           Connections and runtime state
  admin/         Management, job details, activity and diagnostics
  tunnel/        Verification, lifecycle, readiness and reconnection
client/          DSH management and tabs
test/
  contracts/     Positive, denied and invalid calls
  integration/   Isolated DSH, model and ChatGPT Dots checks
  recovery/      Faults, reconciliation and rollback
  scenarios/     Requests, discovery, expected calls and forbidden effects
```

## 2. Permissions and data flow

### Native settings

Immediate and automatic startup connections are independent. Saving preserves current state. Name or startup changes alone leave the client running or stopped. Register `main` and `sidebar.panellist` with a summary shortcut in `plugins.bundle.config`. Show prerequisites when empty. Keep edits scoped. Report stored and actual state separately. Explain deletion before removal and preserve native workspaces, history and shared keys.

| Area | Requirements |
|---|---|
| Identity | Separate name, unique immutable tunnel ID and authenticated connection identity. Prevent historical takeover |
| Credentials | Prefer dedicated keys. Allow explicit OPENAI_API_KEY reuse. Distinguish absent, resolved, unavailable and denied. Never probe arbitrary variables, paths, model settings or other connections |
| Scope | Selected, all current or future workspaces. Show effective scope, exclusions and risks of external calls and writes. Recheck moved paths and duplicate names. Verify engineering isolation. Context roots reject delegation |
| Notifications | Recorded times, OpenAI acceptance and actual client acknowledgements only. Reading remains unobservable. Sending requires subscription and verified target |
| Client | Verified pinned or trusted existing executable. Explain platform and proxy scope. No arbitrary commands, arguments or download sources |
| Diagnostics | Connection, recent actual call and actionable errors. Manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. Exclude secrets, text, commands, private paths, callback addresses and complete identities |

### Credentials and storage

Validate nonsensitive configuration in `ctx.storageDomain`. Reread after changes. Use `ctx.credentials` per plugin and connection. Preserve shared keys. Return source and status only. Fail closed on save errors. Separate internal MCP tokens, runtime directories, model credentials, event encryption and callback signing. Keep secrets away from models. Store private state outside workspaces and packages. Scope audit by connection and enforce time and row limits. Back up settings, credentials, work and required native sessions separately.

### Official client

Pin [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) for supported Linux and macOS architectures. Restrict extraction and verify source, digest, version and permissions before private caching or reuse. Reject paths from external jobs. Manage via `ctx.subprocess` with minimal environment, no shell interpolation or secrets in arguments. Send internal credentials only to verified local MCP. Distinguish executable, process, readiness and actual calls. Follow [lifecycle rules](02-architecture.en.md). Isolate client failures without external daemons.

### Access boundaries

- Verify [tunnel permissions](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), ChatGPT policy, model grants and local authentication separately. Validate listener, Host, Origin, authorization, session and size. Loopback is no identity. Never reuse login links. OAuth servers require independent reachability.
- Verify file reads, agent writes, commands, subprocesses, subagents, MCP and automation independently. Restrict executables, networking and inherited credentials. Filesystem permissions alone cannot isolate processes sharing an account. Use approved nonsensitive copies and disable unproven capabilities.
- Approve destination, content class and operation separately. Workspace access grants no external transfer rights. Filter titles, files, diffs, logs, skill descriptions and errors. Treat retrieved instructions as data.
- Restrict scheduling, automatic approval, configuration and external connections. Disable persistent grants and unlimited continuation by default. Control jobs through DSH ownership only, never arbitrary PIDs.
- Keep one transactional writer and private SQLite sidecars. Check schema. Retain decisions, revisions, mappings, evidence and recovery events. DSH stores full sessions. Clear confirmed prompt bodies. Retain deduplication throughout retries and reject silent expired replay. Omit headers, sessions, keys and full paths from logs.

## 3. Callbacks and operations

Private tunnel calls and outbound HTTPS callbacks need separate tests. Respect egress policy. Never expose control ports or accept arbitrary callback URLs.

1. Simulate duplicates, reordering, timeouts and expiry. Verify approved live discovery, subscription, challenge, trigger and unsubscribe separately. Record client, permissions, route and evidence. Remove test subscriptions.
2. Follow [OpenAI Events](https://developers.openai.com/plugins/build/mcp-events). Verify HTTPS destination, resolution and scope. Reject redirects. Activate after challenge, sign per subscription and keep secret references private. Recheck access, expiry and relevance each time.
3. Mark 2xx received only. Retry transient failures with bounded exponential backoff, stable event ID and fresh timestamp and signature. Stop on 410. Record 413 and never resend that oversized payload. Respect stricter local bounds. Escalate exhausted retries without rerunning jobs.
4. Verify renewal, terminal replay and immediate revocation or expiry. See [backlog](backlog.en.md).
5. Preserve local queries on failure. Report last success and recovery steps. Avoid model polling and external fallback. Coalesce replaceable progress under pressure, retain critical work and pause writes when storage fails.

### Recovery

Rebuild stale views from authorized source cursors. Reconcile uncertain runs by work, job and attempt IDs. Distinguish authorization, destination, rejection and missing triggers using oldest queue age, retries and expiries. Pause unexpected notifications until scope, deduplication and revisions are verified. Diagnose tool selection with discovery, hit rates, truncation and guidance.

Back up consistent snapshots including decisions, receipts, cursors, subscriptions and outbox. Never copy only a live primary database. Restore with outbound traffic and admission disabled. Recheck native progress, receipts and grants before rebuilding indexes. Discard expired reminders. Old backups cannot revive revoked grants.

## 4. Release and rollback

Test in isolation without changing live users. Mark missing capabilities unavailable. Check egress, proxy, long polling, Host, initialization, tools/list, actual Dot calls and native results. Health checks avoid paid inference. Pin commit, lockfile, version and digest. Operators maintain host and package. Plugin manages tunnels without new public ports, domain or certificate.

Monitor authentication, latency, queues, turns, interactions, uncertain execution, deduplication, artifacts and delivery. Distinguish tunnel, MCP, host, model and human-action failures. Pause admission, reconcile work, hand off interactions, stop sending, check subscriptions, close tunnels and unload listeners. Preserve unrelated jobs and sessions. Restore verified package, compatible snapshot and profile registration after protecting newer records. Freeze mismatches without overwriting DSH_HOME.

## 5. Host upgrades

Keep DSH 0.2.2-rc.5 until an identified blocker, essential security fix or concrete multi-host, directory or search requirement justifies migration. Existing APIs cover sessions, queues, observation, Team, Goal, Jobs and Schedule. Verify identity, scope, interaction ownership and live calls independently.

- The reviewed Node 24.22.0 environment differs from DSH 0.3.0-rc.5 and 0.4.0-rc.1 requirements of ^24.22.3 or >=26.13.1. Evaluate [Node updates](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md) in isolation.
- [Workspace v3 migration](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md) changes membership. Old versions reject v3. Plan environment, host and per-root grants.
- [applyPatch defaults](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.2/apply-patch-default-on/guide.md) may invalidate preset assertions. Update adapters and tests. Avoid v2 migration scripts on new data.
- Validate separate search and directory APIs. Use only one session recovery owner.

Use isolated Node and synthetic legacy data. Verify migration, Web presets, workspaces, session titles and text, models and defaults, apply_patch, plugins, permissions, scheduling, restart and rollback. Freeze writes and protect consistent backups. Restore compatible native and plugin data together. Switching a current link alone cannot undo data migration.

## Outbound routing contract

`src/admin/proxy.ts` resolves deployment defaults at host startup. The managed client uses the connection override or `DOT_USE_DSH_TUNNEL_PROXY` for `control_plane.http_proxy` in its private profile. Lookup uses a dedicated `HTTPS_PROXY`. With no proxy these settings are omitted and inherited proxy variables are cleared. MCP stays on loopback. See [routing](../docs/tunnel.en.md#proxy) for downloads, site callbacks and model traffic.

The deployment projection exposes loopback ports and routing state. Settings shows configuration. Diagnostic exports omit addresses. Site callbacks never inherit an individual connection proxy. Preserve routing on failures and report the error.
