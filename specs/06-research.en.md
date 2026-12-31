# 06 · Technical references and design decisions

[中文](06-research.md) · English

[Project](../README.en.md) · [Architecture](02-architecture.en.md) · [Tools](03-contracts.en.md) · [Deployment](05-operations.en.md) · [Backlog](backlog.en.md)

## 1. Original connector

The [reference registry](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js) registers [readers](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/harness-read-usage.md), [native execution](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/native-execution-usage.md) and fixture tools separately. This plugin reuses common read and execution names and scopes discovery by connection. [Remote interaction](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/remote-interactions.md) handles ordinary questions. Approvals stay in DSH.

## 2. DSH documentation and installed source

[Host dependencies](../package.json) pin DSH 0.2.2-rc.5. Paths are relative to `node_modules/@deepseek-ai/` and line numbers refer to that release. Upstream documentation explains each subsystem.

| Reference | Package source | Implication |
|---|---|---|
| [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) | dsh-api-session-controller/src/index.ts 296–344, 437–631, types.ts 257–362, commands.ts | Verify session identity and model after creation. Correlate input and turns using `prompt`, `events` and `follow`. |
| [Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) | dsh-session-query/src/index.ts 140–367 | Locate history with `searchSessions`, `searchEvents` and `readSurface`. Return only visible text. |
| [Workspace Files](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/workspace-files/README.md), [Workspace](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/workspace.md) | dsh-api-workspace-files/src/index.ts 247–400, dsh-api-workspace-controller/src/index.ts 91–206 | Scope `readBytes`, `list` and path search separately. Path search depends on ripgrep. Flag gaps. |
| [Schedule](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md) | dsh-schedule/src/runtime.ts 309–360, 470–489, src/index.ts 363–555, types.ts 353–399, 478–562 | Separate session resumption, dispatch and flush. Detect edits with `expectedUpdatedAt`. |
| [Webhook example](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md) | `@deepseek-ai/dsh-webhook` 0.2.2-rc.5 | Reference for event-driven creation, tool restrictions and cleanup. |
| [API Gateway](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/api-gateway.md), [Remote Access](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/remote-access/README.md) | dsh-api-remote-access/src/index.ts 231 | Non-Remote calls can pass native Remote checks. Check MCP origin and resource grants independently. |
| [SDK](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/README.md) | dsh-sdk-jsonrpc-server/src/server.ts 123–140, user-questions.ts | The SDK server owns a separate agent and interactions. Use the host controller for Web execution. |
| [Agent Team](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md), [Subagent](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md) | dsh-agent-team/src/index.ts 94–159, dsh-subagent/src/index.ts 300–504 | Members can take multiple tasks. `listDescendants` finds child sessions. Shared directories still require write locks. |
| [Goal](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/goal.md), [Plan](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/plan.md) | dsh-goal/src/index.ts 279–435, types.ts 20–98, dsh-plan-mode/src/index.ts 409–431 | Track objective revisions, blockers and pending plans separately. Ordinary answers cannot approve plans. |
| [Jobs](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/jobs.md) | dsh-jobs/src/index.ts 114–164, dsh-api-job-controller/src/index.ts 76–110 | `read` advances the model cursor, `readAt` preserves it and `kill` requests termination. |
| [Skills](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md), [Tools](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md) | dsh-skill/src/index.ts 470–500, dsh-web-app/presets/standard.patch.yml | Check effective tool and skill grants against the active preset. |
| [Approval](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md), [Sandbox](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/sandbox.md) | dsh-user-approval/src/index.ts 293, types.ts, dsh-user-questions/src/index.ts 169 | Ordered interactions may lack reusable tool IDs. Verify native denials and network, process and file isolation. |
| Changes and deliveries | dsh-workspace-changes/src/types.ts, dsh-tool-present/src/index.ts 89–108 | Locate diffs by session, event sequence and file index. Summaries can expire. Check artifact revisions and content. |
| Native termination | dsh-session/src/types.ts 198–238 and dsh-api-session-controller/src/commands.ts | Distinguish completion, interruption and length exhaustion. Cancellation preserves the inbox. Recheck input ownership. |

### Native configuration and runtime

| Capability | Source and use |
|---|---|
| Entry | [Sidebar](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-sidebar/README.zh.md) and [schedule UI](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-schedule/src/client/index.ts). Register matching sidebar.panellist and main IDs for native layout, pinning and navigation |
| Settings | `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`, `dsh-cordis-client-runner/src/client/slot-catalog.ts`, `dsh-cua/src/client/mount.ts`. Package-keyed plugins.bundle.config shows summary and shortcut |
| Configuration | `dsh-storage-domain/src/index.ts`, `dsh-schedule/src/index.ts`. Open one routed domain through ctx.storageDomain.open |
| Credentials | `dsh-credentials/src/index.ts`. describe checks reference status, resolve retrieves on demand by plugin and ID. Verify tunnel grants separately |
| Processes | `dsh-subprocess/src/index.ts`. Use ctx.subprocess.spawn, host termination, waits and actual exits. Probe readiness independently |
| Tunnel | [0.0.23 release](https://github.com/openai/tunnel-client/releases/tag/v0.0.23), [permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md), [configuration](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md). Separate creation, linking, runtime and endpoint authentication |

### Two tool layers

[Caller tools](03-contracts.en.md#1-tool-catalog) coordinate work and read evidence. The [DSH preset](02-architecture.en.md) limits each execution. Each layer checks permissions independently.

## 3. Lessons from OpenWorker

[WorkerBots](https://github.com/andrewyng/openworker/blob/5cc16c23c8dd9f196f26d341b825fac956fc9e7a/workerbots/README.md) illustrates work boards, attempt records and artifact references. The cases below refer to [acceptance](04-delivery.en.md).

| Source | Adoption | Cases |
|---|---|---|
| dist/work-board.js | Pin outcomes and versions. ChatGPT Dots evaluates requirements | A03, A09 |
| dist/attempt-journal.js | Preserve intent, attempts and recoverable observations without redoing work on retries | A07, A08 |
| dist/ticket-artifacts.js | Keep original job and file revisions. Rework creates a new job | A05, A15 |

## 4. Agent interaction

[Atlassian's Jira MCP case](https://www.atlassian.com/blog/how-we-build/jira-depth-on-demand) informed the split between common and specialist tools. [Custom MCP](https://developers.openai.com/api/docs/guides/custom-mcp-server) and [prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) informed stable definitions and shared prefixes. Check actual discovery and selection in A01.

| Design goal | Choice | Verification |
|---|---|---|
| Current context | harness_overview, harness_search and versioned harness_review_delivery | A14, A16 |
| Durable facts | DSH, Git and artifact stores retain originals. Keep limited evidence | A14, A15 |
| Intent | Programmatic updates plus sourced explanations without end-of-turn hooks | A15 |
| Error recovery | Generate authorized guidance independently of external text. Read before conflicting writes | A16, A17 |
| Notifications | Separate internal events, callback, trigger and actual handling | A18–20 |

## 5. Connectivity and asynchronous work

- The [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) 120-second budget includes queueing and final transmission. Progress does not reset it. Envelopes allow 10 MiB. Return early receipts for long jobs and page their results.
- [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools) and [OpenAI tool design](https://developers.openai.com/plugins/plan/tools) guide schemas, annotations and structured output. The server enforces permissions.
- [MCP Tasks](https://modelcontextprotocol.io/extensions/tasks/overview) requires separate negotiation. Durable work IDs allow recovery after disconnection. [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) informs [subscriptions and acknowledgements](v0.8/protocol.en.md#notifications-and-acknowledgements).

## 6. Version evidence and open checks

Before [upgrading](05-operations.en.md), check the target release's [workspace migration](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md), [search changes](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.md) and [Node requirements](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md). Verify injection, presets, storage and denial paths.
