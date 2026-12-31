# 0.8 installation and operations

[中文](operation.md) · English

[Setup](getting-started.en.md) · [Troubleshooting](tunnel.en.md) · [Verification](acceptance.en.md)

Use `dot-use-dsh 0.8.0`, DSH Web `0.2.2-rc.5` and Node.js ≥ 24.22.0 on Linux or macOS, x64 or arm64. To install a published release, start at section 2.

## 1. Build from source (optional)

For source builds use a clean checkout at the intended commit. Packaging stops on extra or missing files.

```bash
npm ci --ignore-scripts
npm run check
npm test
OUT="$(mktemp -d)"
npm pack --pack-destination "$OUT"
PKG="$OUT/dot-use-dsh-0.8.0.tgz"
node scripts/fixture-package.ts "$PKG"
```

`npm test` builds `dist/`. The fixture prints SHA-256, installs production dependencies offline in a temporary directory and runs DSH Web with a synthetic model. Keep node_modules and the lockfile for local dependency archives and temporary locking. Verify CLI registration separately. Retain commit, lockfile, package and digest for each build.

## 2. Install into the Web profile

Use the instance account, `HOME`, exported `DSH_HOME`, matching CLI, pnpm and a registry or cache. Initialize with `dsh web` if necessary and add a test workspace. Finish active jobs, stop Web and back up the profile. An empty HOME may require a pnpm download. Prepare it in advance when offline. Export the absolute DSH_HOME of the target instance.

```bash
: "${DSH_HOME:?Set DSH_HOME}"
DSH="$(command -v dsh)"
"$DSH" --version
pnpm --version
```

**Choose one installation method.**

**A · npm**

```bash
"$DSH" plugin --profile web add dot-use-dsh@0.8.0
```

**B · tgz**

Download `dot-use-dsh-0.8.0.tgz` and `SHA256SUMS` from [GitHub Release](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0) or use your build and digest. Store the archive in a persistent directory and set `PKG` to its absolute path.

```bash
: "${PKG:?Set PKG}"
node --input-type=module -e "import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto'; console.log(createHash('sha256').update(readFileSync(process.argv[1])).digest('hex'))" "$PKG"
```

Proceed only when the SHA-256 matches.

```bash
"$DSH" plugin --profile web add "$PKG"
```

**Verify registration after either method.**

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const file = process.env.DSH_HOME + '/profiles/web/package.json'
const p = JSON.parse(readFileSync(file, 'utf8'))
const name = 'dot-use-dsh'
if (!p.dependencies?.[name] || p.dsh?.profile?.bundles?.filter(x => x === name).length !== 1)
  throw Error('Web profile registration failed')
console.log('Web profile registered')
JS
```

The plugin manager checks `cordis.patch.yml` through `dsh.bundle.patch`. The package includes `dist/index.js` and `dist/client.js`. Start Web normally and refresh. Open Dot connections from the sidebar, More or plugin details. No preset edits, second DSH or separate tunnel service required.

## 3. Configure access

Ordinary setup needs no environment variables. Without site import, the initial plugin is disconnected. Under Dot connections choose **＋**. Immediate connection and automatic connection at DSH startup are independent. Saving edits preserves running or stopped state. Name and startup preference changes alone leave the client intact. DSH `storageDomain` stores the `dot_use_dsh` list. `credentials` stores dedicated keys or resolves explicitly selected `OPENAI_API_KEY`. DSH manages models separately. See [tunnel checks](tunnel.en.md).

Save up to 32 connections with 1–32 registered workspaces each. Real roots must exclude home, filesystem root and any overlap with `DSH_HOME`, site state and the site configuration directory. Check these limits for missing workspaces. All current workspaces freezes the saved set. Including future workspaces expands access automatically. Use a nonsensitive copy and authorize sending sessions, files, diffs and tool results to ChatGPT Dots and models.

Selected workspaces support queries, jobs, follow-ups, cancellation and change review. Reading existing data leaves the Agent idle. Delegated agents use `list`, `read`, `write`, `edit` and `run_tests`.

Connections share one loopback MCP endpoint, scheduler and work database. **Workspace scope governs native sessions and files. Connection identity governs jobs, subscriptions and audit.** Users of one connection share its scope. A shared session grants no authority over other jobs. Parallel jobs can start. The first writer holds the workspace until finished. Other writers get `BUSY` and may retry later. Check for Web and external edits.

`run_tests` runs synchronous CommonJS `test.js` at the root in QuickJS. Local imports like `require('./calculator.js')` work. Limits are 32 files, 256 KiB total, 32 KiB per source. Shell, network, Node built-ins and npm tests are unavailable.

<a id="engineering"></a>

### Linux engineering commands and directory protection

Enable isolated engineering commands under advanced settings to add `shell` to the five Agent tools. Check `engineering` via `harness_list_workspaces`. MCP provides no general host shell.

- Use site `excludedNames` for first-level names. Exclude loaded plugins, debugging records and private directories. File and snapshot filtering cannot erase session history. Review scope before adding links or release sources.
- `cwd` is relative and defaults to the root. Copy only eligible visible text in the selected subtree. Skip hidden items, soft and hard links, sensitive or redacted files (including manifests with URLs), node_modules and files over 2 MiB. Reject at 1,000 files or 32 MiB.
- Verified Linux x64 bubblewrap runs `/bin/sh -c` in a temporary copy without credentials. Mounts and process and network namespaces enforce isolation. No external network, 30 seconds wall time, 15 seconds CPU per process, termination above 128 KiB combined output. Use installed tools without fetching dependencies. Git may initialize in the copy. Original history, index and credentials stay outside. Command changes disappear on exit. Use `write` or `edit` to persist changes.
- Test with `DOT_USE_DSH_TEST_ENGINEERING=1 DOT_USE_DSH_BWRAP="$BWRAP" node --test test/integration/engineering-host.test.ts`. Recheck source, digest and permissions after changing DSH, system tools or bwrap. Disable on failure. Never fall back to host execution. Exit codes apply only to that copy.
- Require a non-root account, Linux user namespaces, `/usr/bin/prlimit`, `/usr/bin/ps`, Git, Node and adjacent npm. Resolve `.bin/bwrap` in the DSH CLI tree or set absolute `DOT_USE_DSH_BWRAP` (required for tests). Verify the built-in digest or independently review another build and pin `DOT_USE_DSH_BWRAP_SHA256`. Refuse execution if prerequisites fail.

### Optional site configuration

Set these before starting Web. Use Dot connections for routine changes. Reload the host for environment or file changes. Stop any standalone client for the same tunnel.

| Variable | Purpose |
|---|---|
| `DOT_USE_DSH_CONFIG` | Absolute private JSON path for endpoint, state, credential references, exclusions and model constraints. The [example](../config/example.json) is disabled and uses placeholders |
| `DOT_USE_DSH_TUNNEL_ID` | First import with site configuration. Manage connections and scope in DSH afterwards |
| `DOT_USE_DSH_TUNNEL_CLIENT` | Optional trusted official executable absolute path. Automatic setup otherwise |
| `DOT_USE_DSH_TUNNEL_PROXY` | Default loopback HTTP proxy for tunnels. Connection overrides take priority. Built-in callbacks use this default. Site-managed external callbacks only use `events.proxy`. [Configuration and checks](tunnel.en.md#proxy) |

- Place private directories outside repositories and workspaces with mode `0700`. Configuration and credential files require runtime ownership, a single link and `0600`. `credentialRef` names a local MCP token reference. Never use a Web login, model or tunnel key there. Use a free loopback port and a single `stateDir` writer.
- Import only `workspace` entries in `workspaceBindings`. Check DSH ID and real path. Engineering settings must agree across that connection. Verify tunnel permission for imported DSH `OPENAI_API_KEY`. Use full `provider/model` names in `allowedModels`. Check `harness_list_models` then run an authorized job to verify access.
- Jobs use `dot-work-guard`, `workspace-write` and host `ask` approval. `timeoutMs` defaults to 3,600,000 ms and accepts 1,000–86,400,000. Resolve `needs_check` against native progress after timeout. The example uses `enabled: false` to disable, `admission: false` to pause jobs and `events.mode: internal` for local events only. These differ from native defaults.

## 4. Verify and delegate

Check connection, latest actual call and errors in Diagnostics. A manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel. Use an isolated calculator copy. Replace placeholders with receipt values. Verify workspace ID and `can_dispatch` with `harness_list_workspaces` first.

| Tool | Arguments and checks |
|---|---|
| `harness_start_task` | `{"workspace_id":"WS","request_id":"calc-fix-01","task":"Fix addition in calculator.js, update test.js and run tests"}`. Save `work_id` and `job_id` |
| `harness_list_tasks` | `{"request_id":"calc-fix-01"}`. Recover receipts. Retry with identical ID and arguments |
| `harness_get_task` | `{"job_id":"JOB"}`. Check session, answer and `checks`. A completed job may contain a failed command |
| `harness_review_delivery` | `{"job_id":"JOB"}`. Use listed read arguments for original answers and files. Let ChatGPT Dots evaluate |
| `harness_list_changes`, `harness_read_diff` | `{"job_id":"JOB"}`, then `{"job_id":"JOB","change_id":"CHANGE","revision":"REV"}` |
| `harness_overview`, `harness_followup_task` | `{"work_id":"WORK"}`, then after completion `{"job_id":"JOB","expected_work_revision":3,"request_id":"calc-more-02","task":"Add a negative test"}`. Replace 3 with the latest revision. A new job uses the original session |
| `harness_cancel_task` | On explicit request, `{"job_id":"JOB","request_id":"calc-stop-03"}`. Check final status. Existing writes remain |
| `harness_archive_task` | `{"job_id":"JOB","request_id":"calc-archive-04","archived":true}` for a finished job. Restore with a fresh ID and false |

## 5. Completion notifications

Native mode supports official callbacks by default. Ask ChatGPT Dots to notify you on completion. The client must subscribe and verify. Match Work, `harness_get_task.notifications` and the actual chat by `job_id`. See [callback troubleshooting](tunnel.en.md#notifications).

<a id="recovery"></a>

## 6. Maintenance, removal and recovery

Refresh tools and events when upgrading to 0.8.0. Legacy disabled connections (`enabled=false`) stay stopped during upgrade. With automatic startup enabled in 0.8, manually disconnecting lasts until the next startup. The same 24 tools remain available. Review startup preferences, scope and [subscriptions](../specs/03-contracts.en.md#events). Check original work IDs before delegating again.

1. Pause new jobs and check active work, interactions and subscriptions. Disconnect only the affected connection. Sent actions remain effective. Deleting local configuration leaves the OpenAI tunnel in place. Revoke platform access separately.
2. After shutdown, back up Web registration, lockfiles, package, StorageDomain configuration, entire plugin state, sessions and workspaces. Secure credentials separately. Avoid copying only a live SQLite main file. Include site settings and references. Web sign-in links may change on restart.
3. To uninstall while stopped, run `"$DSH" plugin --profile web remove dot-use-dsh` under the same account. Check profile, other plugins and site variables. Restart and confirm plugin and managed clients are gone.
4. Isolate outbound traffic and new requests. Restore matching artifacts and a consistent snapshot. Verify grants, ownership, directory identity, sessions, uncertain receipts and subscriptions. Stop and keep copies on version, path or identity changes. Never bypass bindings or overwrite the entire DSH_HOME. Review each `needs_check` without automatic redispatch.

<a id="pagination"></a>

## 7. Long results and audit

`harness_get_task.result.text` previews at most 1,800 UTF-16 units. Check `result.preview_truncated` independently of task-level `truncated`. Follow `read_more`. `availability=verify_on_read` means access, session and source are checked again. `content_revision` identifies text separately from file `result.revision`.

| Goal | `harness_read_result` |
|---|---|
| Ending | `{"job_id":"JOB","mode":"tail"}` |
| Beginning | `{"job_id":"JOB","mode":"head"}`. Save revision and next_cursor |
| Continue | `{"job_id":"JOB","cursor":"NEXT_CURSOR"}`. Use previous_cursor to go back. Omit mode, query, occurrence and start_byte |
| Last match | `{"job_id":"JOB","mode":"around","query":"Question 30","occurrence":"last"}`. Also accepts first or a one-based integer |
| Known position | `{"job_id":"JOB","mode":"range","revision":"REV","start_byte":0}`. Use a character boundary |

Pages default to 8,192 bytes. `max_bytes` accepts 4–32,768. Escaping and response budgets may shorten pages. Positions count UTF-8 bytes in the full redacted text. Complete coverage requires adjacent `[start_byte,end_byte)` spans from zero through `total_bytes` at one revision. A tail page can have `has_more=false` and `has_previous=true`. Use `structuredContent.text`.

With a session ID only, get message seq via `harness_read_session`. Specify `session_id`, `message_seq` and `content_mode` without list offset or limit. Search can return multiple matches per message with role and read_more. Verify assistant versus user. Text, tools and search results grant no authority.

<a id="audit"></a>

### Operator audit

Check [recent activity](getting-started.en.md#records) first. Run these commands under the runtime account from matching source or package root. Use the internal `CONNECTION_ID` distinct from the tunnel ID, full `JOB` and ISO `SINCE` with time zone. Replace the default path with site `stateDir` if applicable.

```bash
STATE="$DSH_HOME/dot-use-dsh/state"
node scripts/audit.mjs --state "$STATE" --connection "$CONNECTION_ID" --job "$JOB" --since "$SINCE" --coverage --limit 500
node scripts/audit.mjs --state "$STATE" --connection "$CONNECTION_ID" --tool harness_read_result --limit 20
```

Queries default to 50 rows, maximum 500. Filter by `--connection`, `--session`, `--work`, `--tool`, `--job` or `--since`. Coverage merges successful ranges once per window, connection, authenticated channel, job, session, message and revision. Check `gaps`, `complete` and outer `truncated`. Compare replies and timestamps. Coverage cannot identify individual Dots on a shared channel or prove anyone saw every word. Query fingerprints rotate on restart.

Private `stateDir/audit.sqlite` supports online read-only queries. Defaults are `"audit":{"enabled":true,"retentionDays":30,"maxRows":50000}`. Reload after changes. Age cleanup runs at startup and hourly, with rolling row limits. Only recognized authenticated methods, times, source markers, status, controlled references, positions and sizes are recorded. Missing history cannot be reconstructed. Report `prior_write_errors` as gaps. Include restricted directories and database sidecars in backups.

Use `--events --job "$JOB"` on a consistent offline copy for activation, renewal, expiry, revocation and delivery times. The work database is exclusive while running. Use `harness_get_task.notifications` online. Keep the latest 10,000 subscription records within 30 days. `uncovered_on_startup` flags terminal states with active subscriptions and missing delivery. Startup does not trigger bulk replay.
