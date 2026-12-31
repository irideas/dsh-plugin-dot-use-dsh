# 0.8 installation and operations

[中文](operation.md) · English

Use `dot-use-dsh 0.8.2` with DSH Web `0.2.2-rc.5` and Node.js ≥ 24.22.0 on Linux or macOS, x64 or arm64. See [first-time setup](getting-started.en.md) or [install a release](#install) into an existing instance.

## 1. Build from source (optional)

Use a clean checkout at the intended commit. Set `OUT` to the absolute path of the archive directory.

```bash
npm ci --include=dev --ignore-scripts
npm run check
npm test
npm pack --pack-destination "${OUT:?Set OUT}"
PKG="$OUT/dot-use-dsh-0.8.2.tgz"
node scripts/fixture-package.ts "$PKG"
```

The package fixture uses the lockfile and installed dependencies to install offline and run DSH Web in a temporary directory. Retain the commit, lockfile, archive and printed SHA-256 digest.

<a id="install"></a>

## 2. Install into the Web profile

Use the instance account, `HOME` and CLI. Export the absolute `DSH_HOME` path. Prepare pnpm and a registry or cache. Finish active jobs, stop Web and [back up the instance](#recovery).

```bash
: "${DSH_HOME:?Set DSH_HOME}"
dsh --version
pnpm --version
```

**From npm**, run `dsh plugin --profile web add dot-use-dsh@0.8.2`.

**From a tgz**, use your build or the [release archive and SHA256SUMS](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.2). Set `PKG` to the absolute archive path in persistent storage and `SHA256` to the expected digest. This command installs only on a match.

```bash
node --input-type=module - "${PKG:?Set PKG}" "${SHA256:?Set SHA256}" <<'JS' &&
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const [, , file, expected] = process.argv
if (createHash('sha256').update(readFileSync(file)).digest('hex') !== expected)
  throw Error('SHA-256 mismatch')
JS
dsh plugin --profile web add "$PKG"
```

After either method, check the dependency and confirm the Web profile lists the bundle exactly once.

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const p = JSON.parse(readFileSync(process.env.DSH_HOME + '/profiles/web/package.json', 'utf8'))
const name = 'dot-use-dsh'
if (!p.dependencies?.[name] || p.dsh?.profile?.bundles?.filter(x => x === name).length !== 1)
  throw Error('Check Web profile registration')
JS
```

Start DSH Web normally, refresh and open **Dot connections** from the sidebar or **More**.

## 3. Configure access

Add connections under **Dot connections → ＋**. DSH stores the list in `storageDomain`. Its `credentials` service stores dedicated keys or resolves an explicitly selected `OPENAI_API_KEY`. DSH manages models and model credentials separately.

- **Lifecycle.** Immediate connection applies now. Auto-start applies at each DSH startup. Saving preserves the running or stopped state. Changing only the name or startup preference keeps the running client connected.
- **Scope.** Configure up to 32 connections with 1–32 registered workspaces each. Selecting **All current workspaces** saves a fixed set. Including future workspaces expands access automatically. Share only workspaces approved for sending sessions, files, diffs and tool results to clients and models.
- **History.** Work, results and notifications follow the current workspace selection. Restore the original workspace to see its history again. Diagnostic calls appear only when the set of workspaces matches the set at the time of the call.
- **Directories.** Use real paths. Exclude the filesystem root and the home directory themselves. Keep roots separate from one another, `DSH_HOME`, the site state directory and the site configuration directory. Set `excludedNames` in the site configuration to hide top-level names such as plugin and debug directories. Check historical session references separately.
- **Concurrency.** Native sessions and files follow workspace access. Job control, subscriptions and audit follow connection identity. The first writer holds the workspace until its job ends. After `BUSY`, wait for that job and recheck current files before retrying.

Jobs use `dot-work-guard`, `workspace-write` and the host’s `ask` approval policy. The DSH agent uses `list`, `read`, `write`, `edit` and `run_tests`. The latter runs synchronous CommonJS `test.js` at the root in QuickJS. Local imports such as `require('./calculator.js')` are supported. Limits are 32 files, 32 KiB each and 256 KiB total.

<a id="engineering"></a>

### Linux engineering commands and directory protection

Enable isolated `shell` under advanced settings on Linux x64. It requires a non-root account, user namespaces, `/usr/bin/prlimit`, `/usr/bin/ps`, Git, Node and npm next to Node.

1. Use `.bin/bwrap` from the DSH CLI installation or set an absolute `DOT_USE_DSH_BWRAP`. The plugin checks a built-in digest by default. Independently review alternate builds and pin `DOT_USE_DSH_BWRAP_SHA256`.
2. Verify isolation below. Repeat after changing DSH, system tools or bubblewrap. Keep the feature off if verification fails.

```bash
DOT_USE_DSH_TEST_ENGINEERING=1 DOT_USE_DSH_BWRAP="${BWRAP:?Set BWRAP}" node --test test/integration/engineering-host.test.ts
```

`cwd` is relative to the workspace root. The temporary copy includes eligible text in that subtree. Hidden entries, links, `node_modules`, files needing redaction and files over 2 MiB are skipped. Reaching 1,000 files or 32 MiB prevents execution.

Commands run via `/bin/sh -c` in a copy without external networking or host credentials. Limits are 30 seconds elapsed, 15 CPU seconds per process and 128 KiB combined output. Exit codes apply only to that copy, which is discarded on exit. Use `write` and `edit` for persistent changes.

### Optional site configuration

| Host environment at startup | Behavior |
|---|---|
| Both variables below unset | Manage connections in Web |
| Both `DOT_USE_DSH_CONFIG` and `DOT_USE_DSH_TUNNEL_ID` set | Web manages the tunnel. Import the site connection only if there is no saved list. Keep both variables set and edit the list in Web |
| Only `DOT_USE_DSH_CONFIG` set | Standalone MCP service with file configuration and the Web connection management API disabled |

Set `DOT_USE_DSH_CONFIG` to an absolute path to private JSON. The [example](../config/example.json) starts disabled. Supply actual settings, set `enabled: true` and set `admission: true` to accept jobs. Restart the host after changing the site file or startup environment.

- Keep configuration and credentials outside repositories and workspaces. The runtime account owns directories (0700) and single-link files (0600). Set `credentialRef` to the name of a dedicated local MCP token variable. The variable can reference `file:/absolute/path`. Give each host its own `stateDir` and free loopback port.
- Imported `workspaceBindings` require `kind: workspace`, matching DSH IDs and real paths, and consistent `engineering` settings. Import uses the DSH `OPENAI_API_KEY`. Verify tunnel permissions first. Prefer full `provider/model` names for `allowedModels`.
- The scheduler defaults `timeoutMs` to 3,600,000 and accepts 1,000–86,400,000 milliseconds. On timeout, check native progress for jobs marked `needs_check`.

## 4. Verify and delegate

List workspaces from the target client and verify the ID, `can_dispatch` and `engineering`. With permission, submit a short job to a test workspace. Keep `request_id`, `work_id` and `job_id`. After a disconnect, recover the receipt by the original request ID. Check deliverable versions and test exit codes on completion. See [tool and request contracts](../specs/03-contracts.en.md).

## 5. Completion notifications

Match the job ID across subscriptions, delivery and the original conversation. See [proxy configuration](tunnel.en.md#proxy) and [notification troubleshooting](tunnel.en.md#notifications).

<a id="recovery"></a>

## 6. Maintenance, removal and recovery

- **Back up.** Pause new work and review active jobs, interactions and subscriptions. Stop the host and save the Web profile, lockfile, package, connection settings, complete state directory, native sessions and workspaces. Store credentials separately and exclude temporary runtime files.
- **Upgrade.** Rediscover tools and events after installation. Check scope and automatic startup. Previously disabled connections stay stopped. Manual disconnect affects only the current run.
- **Disable.** Disconnect the target in Web. Active jobs and existing subscriptions may continue. Revoke platform access separately when retiring a connection. To uninstall, stop Web, run `dsh plugin --profile web remove dot-use-dsh`, restart and check other plugins.
- **Restore.** Isolate new requests and outbound traffic. Restore matching packages and a consistent snapshot. Check directory identity, authorization, sessions and subscriptions. Preserve copies with binding errors and review each `needs_check` before resubmitting.

<a id="pagination"></a>

## 7. Long results and audit

`harness_get_task` previews up to 1,800 UTF-16 code units in `result.text`. Check `result.preview_truncated` and `result.read_more`. Read the original with `harness_read_result` and verify the text version against `result.content_revision`.

| Goal | Parameters in addition to `job_id` |
|---|---|
| Read all | Start with `mode: head`. For each next page, supply only `cursor` using the preceding `next_cursor` |
| Read the end or an earlier page | Use `mode: tail` or pass `previous_cursor` as `cursor` |
| Find a passage | Use `mode: around` with `query` and `occurrence` (`first`, `last` or a positive integer) |
| Read by position | Use `mode: range`, `revision` and a `start_byte` at a character boundary |

The default page size is 8,192 bytes. Set `max_bytes` to 4–32,768. Verify contiguous `[start_byte,end_byte)` ranges from 0 to `total_bytes` for one `revision` of the redacted UTF-8 text. A tail-only read also returns `has_more=false`. With only a session ID, use `harness_read_session` to find the message’s `seq`. Pass it as `message_seq` and page with `content_mode`.

<a id="audit"></a>

### Operator audit

Run from the matching source or package root as the instance account. Set `CONNECTION_ID` to the internal plugin connection ID, `JOB` to the full job ID and `SINCE` to an ISO timestamp with a time zone. For a site configuration use its `stateDir`.

```bash
STATE="$DSH_HOME/dot-use-dsh/state"
node scripts/audit.mjs --state "$STATE" --connection "$CONNECTION_ID" --job "$JOB" --since "$SINCE" --coverage --limit 500
```

`audit.sqlite` supports online read-only queries. The default is 50 rows, maximum 500. Additional filters include `--session`, `--work` and `--tool`. The `coverage` report merges successful response ranges by connection, authentication channel, job, session, message and revision. Check `gaps`, `complete`, `truncated` and `prior_write_errors`. Verify what a particular client received against its reply.

Auditing defaults to enabled with `audit.retentionDays` of 30 and `audit.maxRows` of 50,000. Subscription history keeps the latest 10,000 entries within 30 days. Check `harness_get_task` for live `notifications`. Add `--events` to the command above for a consistent offline snapshot.
