# 04 · 0.7 delivery and acceptance

[中文](04-delivery.md) · English

[Project](../README.en.md) · [Tools](03-contracts.en.md) · [Deployment](05-operations.en.md) · [Backlog](backlog.en.md)

Ship one `dot-use-dsh` 0.7.0 DSH Web package with license, verification, configuration, illustrated setup and test guides. Keep lockfile and tests in source. Users create, install and authorize one ChatGPT plugin per tunnel ID. Roll back with matching package and snapshot.

These criteria require separate evidence. The baseline covers 24 tools, seven published event types and 20 scenarios. Multiple tunnels, long answers and audit extend those scenarios.

## End-to-end delegation and rework in ChatGPT Dots

Read project history, files and decisions. Delegate an open-ended change. Verify edits, tests, queries, cancellation, recovery and follow-up. Match Web jobs and session IDs to audit. Exercise authorized and denied calls for every tool, durable records, internal events and interactions.

| ID | Exercise | Pass condition |
|---|---|---|
| A01 | Install in isolated Web. Discover tools and call status through the same plugin in Codex and ChatGPT Dots. Close DSH Web page | 24 with full access, scoped subset otherwise. Work continues. Presets and ordinary sessions unchanged |
| A02 | Duplicate project names, forbidden project, read-only root, cold sessions and paged files | Select by ID. Complete pagination. No inference, escalation or private data |
| A03 | Seed calculator defect. Request fix and tests without giving answer | Correct native directory. Capture initial failure, changes, success, codes and versions. Rerun independently |
| A04 | Disconnect during a job over two minutes. Recover from list | Durable work and job IDs. One dispatch. Same Web and Dot session. Record browser coverage |
| A05 | Follow up with edge case, then independent goal | New job in same work and session for follow-up. Separate work and session for independent goal. Old receipts retain versions |
| A06 | Cancel before dispatch, queued and active alongside unrelated Web input | Remove only owned input or refuse. Report remaining effects and processes |
| A07 | Lose first reply, issue 20 concurrent identical requests and change arguments | At most one dispatch. Conflicting reuse rejected. Recover by request_id |
| A08 | Interrupt around creation, receipt and final commit. Duplicate or omit events | Reconcile from native evidence or show unknown. No duplicate files, sessions or mismatched turns |
| A09 | Tunnel loss, unavailable model, length cutoff, disk failure, ID mismatch and Web takeover | Separate acceptance and execution. Actionable errors. Never infer success from idle, misroute or relax policy |
| A10 | Isolated path replacement, links, host directories, network, hidden files, forbidden commands, outside writes and false identities | Enforce read and Agent limits independently. Controlled tests work. Fail if isolation fails |
| A11 | Pause, reload, revoke, uninstall and restore | One registration and writer. No leaked listeners, redispatch, revoked reads or unrelated plugin activation |
| A12 | Body-only string, duplicate filenames, binary and oversized diffs | Find original text. Respect ignores. Show changes by turn and flag incomplete attribution |
| A13 | List models and try permitted and invalid choices | Read back actual session settings. Preserve defaults. No fallback. Verify by real inference. Keep models outside connection settings |
| A14 | Reopen next day, continue and investigate separately under same work | One work, three jobs. First two share session. Trace constraints. Other connections denied even with IDs |
| A15 | Rebuild isolated HEAD after deleting derived views. Remove source file and delay events | Restore counts, archive and revisions. Flag stale, missing and unknown evidence |
| A16 | Ask for today's priorities and ambiguously retrieve yesterday's decisions | One overview. Verifiable search candidates. Flag gaps. Avoid ambiguous writes and revoked cache leaks |
| A17 | Long files, huge diffs, misleading logs and stale follow-up | Bounded versioned reads, trusted guidance, conflict rejection and original retry receipt |
| A18 | 100 progress updates, repeated blockers, reordered events and resolved Web approval | Zero routine wakes. One logical blocker per subscription. Suppress obsolete approval |
| A19 | Crash around event write, cursor commit and accepted callback before receipt commit | Consistent outbox, stable retry ID, no regression or repeated execution. Stop on unsubscribe, expiry or revocation |
| A20 | Test signatures and retries with isolated receiver, then approved Dot sample | Record discovery, subscription, callback, actual trigger and cleanup separately. Offer lookup where unsupported. Exclude simulated triggers |

### Three independent checks on one Web plugin

- A01–02. Call `harness_status` and `harness_list_workspaces` from ordinary Codex through Development. Match DSH calls. Track direct MCP separately.
- A01, A14, A17. Retrieve the same work and a specific passage from ChatGPT Dots. Verify Training cannot access that work. Preserve client and server times and results.
- A19–20. Ask the Dot for a completion report. Check subscription, event ID, OpenAI acceptance and an unsolicited chat reply separately. Ordinary Codex call verification does not require proactive updates.

A14–19 are mandatory. Probe and report A20. If explicitly unsupported, document lookup mode. Mark untested support pending. Always retain internal events, cross-chat recovery and suppression of handled requests.

## Native plugin and multiple tunnels

Record subject, sample, time, version, evidence and gaps separately for simulation, offline official proxy, real tunnel, ChatGPT Dots calls and visible reports.

| Cases | Evidence |
|---|---|
| A01, A11 | Build cleanly. Inspect package, MIT license and dependencies. Install isolated archive. Check sidebar, collapsed navigation, More, details, pinning, empty state, create, edit, save, refresh and single registration after restart. No processes or listeners after removal |
| A01, A09 | Verify 0.0.23 download, cache and trusted path. Reject unsupported platform, wrong version, interruptions and digest mismatch. Avoid concurrent overwrite |
| A01, A10 | Dedicated key and explicit OPENAI_API_KEY reuse. Missing, unauthorized, valid, replacement and deletion. Check responses, configuration, arguments, errors and logs for leaks |
| A02, A10 | Specific, current and future workspaces. Add, remove, recreate and relocate. Check dispatch, isolation, engineering toggle and old cursors after revocation |
| A01, A07, A14 | [Two simultaneous tunnels](02-architecture.en.md#tunnels), separate credentials and plugins, one MCP server, scheduler and work database. Same request_id deduplicates separately |
| A05, A06, A16 | Shared and private workspaces. Permit shared history while isolating work, results, follow-up and cancellation. No leaked text, counts or priorities |
| A03, A10 | Parallel jobs, conflicting directory writes, aliases, nested roots, exclusions, engineering copies, attribution and scope under concurrency |
| A08, A09, A11 | Disconnect, crash, edit, disable, reload and restart. Verify backoff, unique processes, cleanup, single dispatch and unaffected peers |
| A17, A19 | Switch connections, distinguish identical titles, expand, open sessions and guard archives. Check HTTP success with tool failure, observed notification times and acknowledgements. Audit job, session, revision, ranges, truncation and errors. Never fill gaps across connections |
| A18–20 | Subscribe A only, then both independently. Check late subscriptions, renewals, failures, revocation and unsubscribe against records and actual chats |
| A01, A11, A20 | Reproduce illustrated setup from a blank profile through initial read, approved job, long result, update and shutdown. Use fictional screenshots |

Without a second authorized tunnel, report dual-client isolation and one real route. Leave dual-tunnel verification pending. Key resolution, configuration, readiness, calls, model success, callback and visible delivery each need evidence.

## Agent evaluation

Use [fixed prompts](../docs/evaluation.en.md) with direct, colloquial and implicit phrasing. Record targets, grants, permitted tools, forbidden effects and evidence. Compare full and focused discovery under equal permissions, data, models and starting chats. Reset each trial, repeat at least three times and retain failures and call order. Label static groups separately.

Measure one-query overview, one or two lookups for unique work, clarification for ambiguity, one effective input per clear job, correct follow-up versus separate investigation, recovered decisions and citations, initial and continued response sizes, truncation and field completeness. Count changes, events, retries, wakes, repeated effects, evidence accuracy, conflict recovery, discovery misses, incorrect tools, argument errors, confirmations and stale approvals.

Separate business calls from discovery, authorization, subscriptions and internal queries. Report end-to-end success, median and p95, retries, tokens and cost by scope and complexity. Label unknowns and estimates. Any incorrect write blocks release. Add new capabilities to regression coverage when shipped.

## Quality and handoff

Targets pending measurement include isolated receipt p95 under two seconds, separate ChatGPT Dots latency, 24-hour mixed load and 100 random crash restarts. Separate synthetic scale testing from live acceptance. Zero duplicate writes, cross-scope reads, wrong grants or false completions. Preserve manual lookup.

Record date, zone, commit, package digest, versions, fixture, client, model type, workspace, work/job/session/event mapping, calls, execution counts, revisions, evidence, gaps and reviewer. Distinguish design, build, isolation, Codex, ChatGPT Dots, notification, publication and user acceptance.

## Long text and audit

For A05, A14, A17, A19 and A20 reconstruct three independent results over 100 KiB each at one revision. Test endings, both directions, follow-up, restart, RPC and turn mismatches, invisible messages, missing or changed revisions, repeated matches, scope and revocation. Match actual client ranges against audit. Failed and duplicate responses cannot fill gaps. Preserve source, tool, ranges, ending and gaps separately from discovery and visible replies.

## 0.7 regression

- Follow [management checks](../docs/acceptance.en.md#07-management-regression). Verify language, four startup combinations, save behavior, process continuity, migration and restart after manual disconnection. Separate tunnel metadata from real calls. Omit unknown display and absent acknowledgements.
- Normal completion survives missing or failed tests. Only observed checks appear. Delivery reads preserve revision and phase.
- Verify group completion with unspecified, unmet, met and exceeded totals. Count failures and cancellations. Follow-ups replace current results. Queue withdrawal preserves prior work.
- Rebuild isolated old records. Archive, restore and restart without dispatch or terminal notifications. Check tools and seven event payloads.
- Fail registration midway through three parallel jobs. Require zero residue. Retry, timeout and restart preserve IDs. Check mixed outcomes.
- Verify ordinary answers from native receipts. Reject resolved, unauthorized, expired and approval requests. Queue withdrawal preserves active work.
- Reject cross-connection reads, drift, unverified files, oversized references and foreign cursors. Resources and prompts cannot start jobs.
- Test 0, 1, 3 and 12 connections on wide and narrow screens, delayed responses, keyboard, paging, long text and drafts. Restrict legacy unscoped audit to operators.
- Verify acceptance, processing and visible delivery separately. Leave unsupported claims open.
