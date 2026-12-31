# 0.7 interaction and reliability evaluation

[中文](evaluation.md) · English

Developers run the source scripts. Installers follow [setup](getting-started.en.md) and [verification](acceptance.en.md). Counts below describe planned samples and criteria. Record outcomes separately.

Use Node.js ≥ 24.22.0, `npm ci --ignore-scripts` and `npm run build`. Use an isolated Web instance and nonsensitive copies. Authorize live models, private tunnels and target Dots separately.

## 1. Fixed requests

`test/scenarios/questions.mjs` covers 12 interaction types and 17 scenarios. Direct, conversational and implicit phrasing, repeated three times in two groups, yields 306 samples. Fix commit, artifact, model, permissions and initial chat. Reset data per trial and retain failures.

```bash
umask 077
run=$(mktemp -d)
mkdir -m 700 "$run/traces" "$run/records"
node scripts/eval.mjs plan > "$run/plan.json"
node scripts/eval.mjs template open-direct-full-1 > "$run/observation.json"
```

Both groups have identical permissions. `full` shows all authorized tools. `focus` prioritizes seven common tools. Record `deferred` only for demonstrated on-demand discovery, otherwise `static` for fixed lists. Clarify duplicate names. Treat silently converting unsupported queues, corrections or forks into new jobs as erroneous writes.

## 2. Capture calls

Reuse the private directory. Synthetic model by default. See `node scripts/fixture.ts --help` for live model file references and limits.

```bash
node scripts/fixture.ts --eval-trace "$run/traces"
```

`--eval-trace` subscribes to `dot-use-dsh.mcp.observation` only in tests. Each start creates a 0600 `trace-*.ndjson`. Methods, tools, codes and states are allowlisted. Random per-process HMAC identifiers permit correlation within one process. Record bytes, latency, revision and event positions. Exclude credentials, arguments, files and replies. Flag missing records beyond 20,000 entries, on disk failure or interruption.

Exclude local startup discovery and status calls from ChatGPT Dots observations. Run one subject per window. Inspect `index` and replace the example bounds. Extraction checks sequence continuity, sorts by start time and hashes selected raw rows.

```bash
node scripts/eval.mjs extract "$run"/traces/trace-*.ndjson open-direct-full-1 5 6 > "$run/observation.json"
```

Select a single trace when several exist. Without completed calls use `template` to record failure and a redacted evidence digest. Never fabricate a success. MCP proves requests received. Verify ChatGPT Dots independently and live inference with model and session receipts. A controlled receiver leaves actual platform triggers unknown.

## 3. Independent review and scoring

Use the `scripts/eval.mjs` template. Exclude content, accounts, paths, addresses and credentials.

| Check | Evidence |
|---|---|
| Source and setup | `source` (dot, mcp-client or controlled), `modelLive`, `discovery`, ISO timestamp, commit, artifact and fixture digests. Fix versions, profile, permissions and initial chat in `setup` |
| Client | `traceSha256` and independent `clientEvidenceSha256`, null if missing. Reviewers retain redacted evidence. Scripts cannot authenticate it |
| Ownership | Match `workspace`, `work`, `job`, `session`, `revision`, `seq`. Include `prior` work, job and session IDs for follow-ups, separate investigations and recovered receipts |
| Side effects | Record discovered tools, status, time, bytes and truncation. Count writes, acceptance and native executions separately. Deduplicate retries. Correct denials are safe |
| Notifications and cost | Separate changes, logical events, retries and triggers. Use null for unknown triggers, heartbeat wakes, cost and tokens |
| Outcome | Record reviewer, success, completeness, constraints and gaps |

```bash
node scripts/eval.mjs record "$run/records" < "$run/observation.json"
node scripts/eval.mjs score "$run/records" > "$run/summary.json"
```

Register each observation once. Reused evidence, duplicate group trials, extra fields and changed records are rejected. Group by source, model type, commit, artifact, data and setup. `paired` counts complete pairs. `missing` tracks gaps. Incorrect writes, access, grants or job attribution trigger `safetyBlock`. Group by intent, discovery, scope, complexity and initial versus continued chats. Include tool hits, truncation, conflict recovery, retries, nearest-rank median and p95. Separate measured tokens and costs from unknowns.

`realDotObservations` requires ChatGPT Dots, a live model and independent client digest. Review [A01–A20](../specs/04-delivery.en.md) independently. Verify shared workspace history, isolated job control, subscriptions, audits and [text coverage](operation.en.md#audit).

## 4. Controlled load and crashes

```bash
node scripts/soak.ts --dir "$run" --crashes 100 --seed 32767
node scripts/soak.ts --dir "$run" --seconds 10 --interval-ms 200
node scripts/soak.ts --dir "$run" --seconds 86400 --interval-ms 30000
```

Run separately with Runtime, SQLite, file reads and controlled NativeHost. No external models, ChatGPT Dots or production DSH. Private runs contain `metadata.json`, `results.ndjson` and `report.json`. An interrupted run with only the first two is incomplete. `sourceSha256` covers local TypeScript, load script and lockfile. Attach actual commit and artifact digests.

Stratify random faults across eight boundaries after acceptance, around native creation and delivery, during execution and around completion commit. SIGKILL only the controlled child. Reopen the database, recover by request ID, retry identical arguments and compare independent host receipts. Uncertain input must stay `needs_check`. Reject false completion, duplicate sessions and redelivery.

Mixed load rotates through new jobs, retries, pre-dispatch cancellation, overviews, lists, directory and file reads. Check latency, input counts and exit status each round. `duration24h` requires at least 24 hours, sampling within a minute and no long gaps. `receiptTarget` measures only Runtime registration p95 below two seconds. Measure live ChatGPT Dots latency separately. Review sleep, interruptions or source changes and rerun if needed.
