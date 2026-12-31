# Interaction and reliability evaluation

[中文](evaluation.md) · English

Run `npm ci --ignore-scripts` and `npm run build` with Node.js ≥ 24.22.0 in a separate checkout. Use an isolated Web instance and nonsensitive data. Obtain approval separately for live models, external tunnels and the target Dot. See [connection verification](acceptance.en.md).

## 1. Generate the plan

`test/scenarios/questions.mjs` covers 12 interaction types and 17 scenarios. Each scenario has direct, conversational and implicit phrasing. Three repetitions per phrasing in each group give 306 planned trials. Fix the commit, package, model, permissions and initial chat. Reset data each time and retain failures.

```bash
umask 077
run=$(mktemp -d)
mkdir -m 700 "$run/traces" "$run/records"
node scripts/eval.mjs plan > "$run/plan.json"
trial=open-direct-full-1
node scripts/eval.mjs template "$trial" > "$run/observation.json"
```

`full` shows all authorized tools. `focus` prioritizes seven common tools with identical permissions. Record fixed lists as `static`. Use `deferred` only for demonstrated on-demand discovery.

The evaluation client prepares the data and permissions in each trial’s `setup` and controls which tools appear first. The default fixture provides a demo workspace for collecting traces. It does not seed all scenarios or switch the client between groups.

For `queue`, confirm that one `mode=queue` follow-up was registered before its parent finished and only ran after success. Check the new task ID and the original session. For `steer` and `fork`, expect an explanation with no write. The `noise` scenario requires independent evidence of a platform trigger from a live Dot. Keep synthetic runs separate.

## 2. Extract calls

Reuse the private directory. The fixture defaults to a synthetic model. See `node scripts/fixture.ts --help` for live model file references and limits.

```bash
node scripts/fixture.ts --eval-trace "$run/traces"
```

Each start creates a 0600 `trace-*.ndjson` with methods, tools, states, codes, latency, bytes, revisions and event positions. HMAC identifiers correlate only within one process. Check for gaps after 20,000 entries, write failures or interrupted calls.

Run one subject per window. Exclude local startup discovery and status checks. Stop with Ctrl+C, set `TRACE` to one file and set `FIRST` and `LAST` to the inclusive bounds of the trial’s consecutive `index` values.

```bash
node scripts/eval.mjs extract "$TRACE" "$trial" "$FIRST" "$LAST" > "$run/observation.json"
```

`extract` sorts calls by start time and hashes selected raw lines. If no calls completed, use the template from step 1 to record the failure and a redacted evidence digest.

## 3. Review and score

Complete `observation.json` with redacted identifiers. Exclude content, accounts, real paths, addresses and credentials.

| Check | Record |
|---|---|
| Setup | `source` (`dot`, `mcp-client` or `controlled`), `modelLive`, `discovery`, ISO timestamp, commit, package and data digests. Fix versions, profile, permissions and initial chat in `setup` |
| Source | Use `traceSha256` for the call range and `clientEvidenceSha256` for independent client evidence, or `null` if the latter is missing. Verify live inference with model and DSH session receipts |
| Ownership | Match workspace, work, job, session, revision and sequence. Include `prior` work, job and session for follow-ups, separate investigations and recovered receipts |
| Side effects | Check tool discovery, status, time, bytes and truncation. Count effective writes, accepted jobs and native executions separately. Deduplicate retries. Clarify duplicate names and flag unauthorized substitutions of new jobs as wrong writes |
| Outcome | Record reviewer, success, evidence and gaps. Count changes, events, retries and platform triggers separately. Use `null` for unknown triggers, heartbeat wakes, costs and tokens |

```bash
node scripts/eval.mjs record "$run/records" < "$run/observation.json"
node scripts/eval.mjs score "$run/records" > "$run/summary.json"
```

Register each trial once. Scoring groups by source, live model use, commit, package, data and setup. Duplicate trace digests, repeated trials within a group and modified records are rejected.

- `paired` counts complete pairs and `missing` counts gaps. Review tool hits, truncation, conflict recovery, retries, median latency and p95 by intent and discovery mode.
- Incorrect writes, grants, access or job attribution trigger `safetyBlock`.
- `realDotObservations` requires `source=dot`, `modelLive=true` and an independent client digest different from the trace digest. Review evidence against the [acceptance matrix](../specs/07-verification.en.md).

## 4. Load and fault injection

Run these commands separately. Each uses Runtime, SQLite and a controlled NativeHost. Each private directory contains `metadata.json`, `results.ndjson` and `report.json`. A missing report indicates an incomplete run.

```bash
node scripts/soak.ts --dir "$run" --crashes 100 --seed 32767
node scripts/soak.ts --dir "$run" --seconds 10 --interval-ms 200
node scripts/soak.ts --dir "$run" --seconds 86400 --interval-ms 30000
```

- **Fault injection.** Sample across eight boundaries from acceptance through completion commit. Send SIGKILL to the controlled child. Reopen the database, recover by request ID and retry identical arguments. Compare host receipts to rule out duplicate creation, redelivery or false completion. Uncertain input stays in `needs_check`.
- **Mixed load.** Rotate through jobs, retries, pre-dispatch cancellation and queries. `duration24h` requires planned and actual durations of at least 24 hours, a sampling interval ≤ 60 seconds and a maximum gap no greater than the larger of 5 seconds or twice the interval. `receiptTarget` checks Runtime registration p95 below 2 seconds. Measure end-to-end ChatGPT Dots latency separately with client observations.
