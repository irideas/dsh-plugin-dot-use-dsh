# 06 · Technical references and review notes

[中文](06-research.md) · English

[Project](../README.en.md) · [Architecture](02-architecture.en.md) · [Tools](03-contracts.en.md) · [Deployment](05-operations.en.md) · [Backlog](backlog.en.md)

Review date 2026-12-29. Upstream branches can change. Pin release packages and lockfiles for independent tests. Method signatures alone cannot establish Web injection, permission enforcement or ChatGPT Dots access. Case IDs refer to [acceptance](04-delivery.en.md).

## 1. Original connector

The [original MCP registry](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js) at commit d4b0ddcef02a7a6544f31cadc2bc40f3fd107983 declares 0.6.0-preview.25. Lines 6–12 define five fixture tools, 17–22 six Harness readers and 25–32 eight native job tools. Registration uses fixtureTasks, harnessRead and harnessExecution. Distinguish definitions, discovery and production availability.

- [Reading](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/harness-read-usage.md) covers connection, workspaces, sessions and files. This plugin adds message and path search and change review.
- [Native execution](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/native-execution-usage.md) covers DSH models, tools, permissions, status and continuation. Continue after completion or queue while running for later delivery.
- [Remote interaction](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/remote-interactions.md) covers questions and approvals. Verify answer ownership on Linux Web.
- This independent resident host plugin excludes desktop onboarding, Mac helpers, legacy connection reuse and duplicate sample entry points.

## 2. DSH documentation and installed source

Paths are relative to `node_modules/@deepseek-ai/` at DSH 0.2.2-rc.5. Upstream links explain concepts.

| Reference | Package source | Implication |
|---|---|---|
| [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) | dsh-api-session-controller/src/index.ts 296–344, 437–631, types.ts 257–362, commands.ts | Search, create, selectModel, modelCatalog, rename, fork, prompt, updateQueue, cancel, state, events and follow. Verify internal identity especially when dispatching after creation. |
| [Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) | dsh-session-query/src/index.ts 140–367 | searchSessions, searchEvents, readSurface, traceSession and readEvent locate history. Current visible user and assistant text has narrower coverage than raw logs. |
| [Workspace Files](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/workspace-files/README.md), [Workspace](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/workspace.md) | dsh-api-workspace-files/src/index.ts 247–400, dsh-api-workspace-controller/src/index.ts 91–206 | Scoped read, readBytes, list and search. Path search depends on packaged ripgrep and subprocesses. Check incomplete results and directory versus file grants. |
| [Schedule](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md) | dsh-schedule/src/runtime.ts 309–360, 470–489, src/index.ts 363–555, types.ts 353–399, 478–562 | Reference for creation, resumption, input and flush. List, history, create and edit support existing sessions. expectedUpdatedAt detects conflicts. Delivery precedes model results. |
| [Webhook example](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md) | @deepseek-ai/dsh-webhook reviewed separately at the same version, absent in local dependencies | Reference for event-driven creation, tool permissions and cleanup. Add recovery, deduplication and control independently. |
| [API Gateway](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/api-gateway.md), [Remote Access](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/remote-access/README.md) | dsh-api-remote-access/src/index.ts 231 | Non-Remote calls can pass native checks. Verify trusted origin and every resource. For Gateway, verify non-owner identity and method policies. |
| [SDK](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/README.md) | dsh-sdk-jsonrpc-server/src/server.ts 123–140, user-questions.ts | The separate SDK server owns its agent and interactions. Matching paths cannot establish shared Web execution. |
| [Agent Team](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md), [Subagent](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md) | dsh-agent-team/src/index.ts 94–159, dsh-subagent/src/index.ts 300–504 | Teams expose tasks, dependencies, revisions and scoped operations. listDescendants finds child sessions. A member may handle several tasks. Shared directory hints provide no write lock. |
| [Goal](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/goal.md), [Plan](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/plan.md) | dsh-goal/src/index.ts 279–435, types.ts 20–98, dsh-plan-mode/src/index.ts 409–431 | Goal tracks objective, revision, maxGoalRounds, phase and blockers. Plan mode has separate pending state. Observe plans without approving them through ordinary answers. |
| [Jobs](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/jobs.md) | dsh-jobs/src/index.ts 114–164, dsh-api-job-controller/src/index.ts 76–110 | Exclude ownerless and foreign jobs. read advances the model cursor, readAt preserves it and kill requests termination. |
| [Skills](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md), [Tools](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md) | dsh-skill/src/index.ts 470–500, dsh-web-app/presets/standard.patch.yml | list, snapshot, get and presets have distinct scopes. Read effective names and descriptions without exporting global skill files. |
| [Approval](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md), [Sandbox](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/sandbox.md) | dsh-user-approval/src/index.ts 293, types.ts, dsh-user-questions/src/index.ts 169 | Interactions are ordered and may lack reusable tool IDs. Respect native denials. Verify network, identity and process isolation independently of files. |
| Changes and deliveries | dsh-workspace-changes/src/types.ts, dsh-tool-present/src/index.ts 89–108 | Summary and diff use session, event sequence and file index. Summaries may expire on release. Pin eligible versions and filter paths. Check binary, approximate and oversized diffs. Verify deliverables/presented against source, revision and bytes. |
| Native termination | dsh-session/src/types.ts 198–238 and dsh-api-session-controller/src/commands.ts | Distinguish completed, interrupted and exhausted length. Cancellation preserves inbox. Check queue and execution ownership. |

### Native configuration and runtime

Verify installation, discovery, tunnel connectivity and visible reporting independently.

| Capability | Source and use |
|---|---|
| Entry | [Sidebar](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-sidebar/README.zh.md) and [schedule UI](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-schedule/src/client/index.ts). Register matching sidebar.panellist and main IDs for native layout, pinning and navigation |
| Settings | `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`, `dsh-cordis-client-runner/src/client/slot-catalog.ts`, `dsh-cua/src/client/mount.ts`. Package-keyed plugins.bundle.config shows summary and shortcut |
| Configuration | `dsh-storage-domain/src/index.ts`, `dsh-schedule/src/index.ts`. Open one routed domain through ctx.storageDomain.open |
| Credentials | `dsh-credentials/src/index.ts`. describe checks reference status, resolve retrieves on demand by plugin and ID. Verify tunnel grants separately |
| Processes | `dsh-subprocess/src/index.ts`. Use ctx.subprocess.spawn, host termination, waits and actual exits. Probe readiness independently |
| Tunnel | [0.0.23 release](https://github.com/openai/tunnel-client/releases/tag/v0.0.23), [permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md), [configuration](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md). Separate creation, linking, runtime and endpoint authentication |

### Two tool layers

The 24 scoped MCP tools let ChatGPT Dots coordinate, find evidence, review progress and request follow-up. Queries avoid inference. DSH jobs use a restricted preset with list, read, edit, write, run_tests and ask_user_question. Isolated Linux commands require explicit activation. Other host tools remain outside this grant.

## 3. Lessons from OpenWorker

TeamCalc tasks finished without browser acceptance evidence. Compare [WorkerBots](https://github.com/andrewyng/openworker/blob/main/workerbots/README.md) source commit 5cc16c23c8dd9f196f26d341b825fac956fc9e7a at 0.1.0-beta.7 separately from installed @openworkerai/agent-teams-cli 0.1.0-beta.10.

| Source | Adoption | Cases |
|---|---|---|
| dist/work-board.js | Pin outcomes and versions. ChatGPT Dots evaluates requirements | A03, A09 |
| dist/attempt-journal.js | Preserve intent, attempts and recoverable observations without redoing work on retries | A07, A08 |
| dist/ticket-artifacts.js | Keep original job and file revisions. Rework creates a new job | A05, A15 |

DSH owns native sessions and team tasks. The plugin keeps coordination references without calling bots or copying identity, boards or runtime.

## 4. Agent interaction

[yan5xu's article](https://x.com/yan5xu/article/2134976432480944478) and its [mirror](https://teapaw.org/yan5xu/article/2134976432480944478) discuss actions, durable records, guidance and proactive events. A 0.5 training example tested these choices.

- Register the complete group atomically. Deduplicate retries and offer actionable parameters on specific errors.
- Retain objectives, jobs, native sessions and verified revisions across chats. Read just the ending when appropriate.
- Subscribe to important changes. The Dot decides whether to explain, merge or ask. Verify visible reporting separately.

| Design goal | Choice | Verification |
|---|---|---|
| Current context | harness_overview, harness_search and versioned harness_review_delivery | A14, A16 |
| Durable facts | DSH, Git and artifact stores retain originals. Keep limited evidence | A14, A15 |
| Intent | Programmatic updates plus sourced explanations without end-of-turn hooks | A15 |
| Error recovery | Generate authorized guidance independently of external text. Read before conflicting writes | A16, A17 |
| Notifications | Separate internal events, callback, trigger and actual handling | A18–20 |

[Atlassian's Jira MCP case](https://www.atlassian.com/blog/how-we-build/jira-depth-on-demand) informed seven common entry points and specialist discovery. Evaluate actual loading with A01 and [controlled prompts](04-delivery.en.md). External performance gains do not establish local outcomes.

[OpenAI custom MCP](https://developers.openai.com/api/docs/guides/custom-mcp-server) and [prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) inform stable definitions and shared prefixes. Measure actual model loading, cache hits and costs independently.

## 5. Connectivity and asynchronous work

- The reviewed [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) supports private HTTP MCP and stdio. Its 120-second budget includes queue and final transmission. Progress does not reset it. A 10 MiB envelope limit favors short receipts and paged reads.
- [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools) and [OpenAI tool design](https://developers.openai.com/plugins/plan/tools) guide schemas, descriptions, annotations and structured output. Evaluate selection separately. Annotations grant no access.
- Map [MCP Tasks](https://modelcontextprotocol.io/extensions/tasks/overview) only after successful negotiation. Persistent work IDs and records survive reconnects independently.
- [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) informs eligible ChatGPT Dots discovery, subscription and HTTPS webhooks. Verify account, tunnel, limits, actual trigger and visible receipt. Other delivery methods require separate support.

## 6. Version evidence and open checks

On 2026-12-29 the [DSH registry](https://registry.npmjs.org/@deepseek-ai/dsh) listed [0.4.0-rc.1](https://registry.npmjs.org/@deepseek-ai/dsh/0.4.0-rc.1) under latest and next. Review [workspace migration](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md), [search changes](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.md) and [Node requirements](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md). Recheck host unit, presets, migration and storage before [upgrading](05-operations.en.md).

Require isolated positive and denial evidence for injection, connection identity, message correlation, effective tool scope, shared-session interaction, approval, schedule revocation, model choices and ChatGPT Dots discovery. Assess each artifact against actual test results.
