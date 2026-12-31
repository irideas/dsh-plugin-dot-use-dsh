# 07　Verification matrix

[中文](07-verification.md) · English

[Specifications](README.en.md) · [Run the checks](../docs/acceptance.en.md) · [Execution](04-execution.en.md) · [Operations](06-operations.en.md)

Record the environment, evidence and result of each check. Use an isolated Web profile, workspace copies and test credentials. Only run client checks on authorized connections.

## End-to-end scenarios

| ID | Exercise | Pass condition |
|---|---|---|
| A01 | Install in isolated Web. Discover tools and call status through the same plugin in Codex and ChatGPT Dots. Close DSH Web page | 24 with full access, scoped subset otherwise. Work continues. Presets and ordinary sessions unchanged |
| A02 | Duplicate project names, forbidden project, read-only root in standalone MCP mode, cold sessions and paged files | Select by ID. Complete pagination. No inference, escalation or private data |
| A03 | Seed a calculator defect. Request fix and tests without giving answer | Correct native directory. Capture initial failure, changes, success, codes and versions. Rerun independently |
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
| A15 | Rebuild the work overview after deleting derived views. Remove source file and delay events | Restore counts, archive and revisions. Flag stale, missing and unknown evidence |
| A16 | Ask for today's priorities and ambiguously retrieve yesterday's decisions | One overview. Verifiable search candidates. Flag gaps. Avoid ambiguous writes and revoked cache leaks |
| A17 | Long files, huge diffs, misleading logs and stale follow-up | Bounded versioned reads, trusted guidance, conflict rejection and original retry receipt |
| A18 | 100 progress updates, repeated blockers, reordered events and resolved Web approval | Zero routine wakes. One logical blocker per subscription. Suppress obsolete approval |
| A19 | Crash around event write, cursor commit and accepted callback before receipt commit | Consistent outbox, stable retry ID, no regression or repeated execution. Stop on unsubscribe, expiry or revocation |
| A20 | Test signatures and retries with isolated receiver, then approved Dot sample | Record discovery, subscription, callback, actual trigger and cleanup separately. Offer lookup where unsupported. |
| A21 | [Delivery checklist](../docs/acceptance.en.md#apps) with an answer alone, an answer and two files, and a tools-only client | Verify the visible card, job IDs and item names against the tool response. The records remain readable without a card. No writes or automatic acceptance |

### Independent checks with the same ChatGPT connection

- **Access**　Discover tools and call `harness_status` and `harness_list_workspaces` from both Codex and ChatGPT Dots. Compare DSH call records.
- **Context**　Retrieve the same work and a passage in a new chat. Check denial from another connection even with the work ID.
- **Proactive report**　[Verify](../docs/openai/clients.en.md#delivery) subscription, event ID, platform acceptance and an unsolicited reply in the original chat separately.
- **Card rendering**  Verify the [visible checklist](../docs/openai/clients.en.md#apps) independently of tool discovery or event support.

## Native plugin and multiple tunnels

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

## Agent evaluation

Use [fixed prompts](../docs/evaluation.en.md) with direct, colloquial and implicit phrasing. Keep data, permissions, models and starting chats equal. Reset each trial and repeat at least three times. Retain failures and call order. Count business calls, discovery, authorization, subscriptions and internal queries separately.

Check one-query overview, one or two lookups for a unique target, clarification, follow-up versus independent investigation, citations and conflict recovery. Report success, median and p95 latency, retries, argument errors, truncation, wakes, tokens and cost by complexity.

## Quality and handoff

Load targets are isolated receipt p95 below two seconds, a 24-hour mixed load and 100 random crash recoveries. Measure ChatGPT Dots end-to-end latency separately. Incorrect writes, duplicate execution, access violations and false completions block release.

Record time and zone, commit, package digest, versions, fixture, client, model type, object mapping, execution counts, revisions, evidence, gaps and reviewer. Distinguish offline tests, live tunnels, client calls and visible replies.

## Long text and audit

For A05, A14, A17, A19 and A20 reconstruct three independent results over 100 KiB each at one revision. Test endings, both directions, follow-up, restart, RPC and turn mismatches, invisible messages, missing or changed revisions, repeated matches, scope and revocation. Match actual client ranges against audit. Failed and duplicate responses cannot fill gaps. Preserve source, tool, ranges, ending and gaps separately from discovery and visible replies.

## Regression checks

- Follow [management checks](../docs/acceptance.en.md#management) for language, four startup combinations, saving, migration and restart after manual disconnection. Test 0, 1, 3 and 12 connections on wide and narrow screens, keyboard, late responses, paging, long text copying and drafts.
- Compare normal answers with missing tests, failed tests and files changed after tests. Check revisions, exit codes, `matches_delivery` and isolation flags. Reading the delivery list preserves the work revision.
- Cover unspecified, unmet, met and exceeded counts. Distinguish missing, pending and queued jobs. Check current jobs after archive, queue withdrawal, partial failure, cancellation and `group_finished`.
- Rebuild legacy views and check truncation and decision sources. Archive, restore and restart without redispatch or new terminal notifications. Inspect seven published event payloads.
- Require zero residue on failure during three-job registration. Retries and restarts retain IDs. After answer timeouts, check receipts first and preserve answers and request IDs. Reject resolved, unauthorized, expired and approval requests.
- Reject cross-connection reads, version drift, unverified files, oversized references and foreign cursors. Reading resources and prompts leaves jobs untouched.
