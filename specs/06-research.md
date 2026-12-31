# 06　技术依据与设计取舍

中文 · [English](06-research.en.md)

[总览](../README.md) · [架构](02-architecture.md) · [工具表](03-contracts.md) · [部署与升级](05-operations.md) · [Backlog](backlog.md)

## 一、原版对标范围

[参考连接器的注册表](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js)分别注册[会话和文件读取](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/harness-read-usage.md)、[原生执行](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/native-execution-usage.md)及示例工具。本插件沿用读取和执行的常用名称，按连接授权发现工具。[远程交互](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/remote-interactions.md)限定为普通问题，审批留在 DSH。

## 二、DSH 官方路线与安装包代码

[宿主依赖](../package.json)固定在 DSH 0.2.2-rc.5。路径相对 `node_modules/@deepseek-ai/`，行号对应此版本。上游文档链接用于查阅各子系统的设计。

| 官方资料 | 包内源码 | 设计依据 |
|---|---|---|
| [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) | dsh-api-session-controller/src/index.ts 296–344、437–631，types.ts 257–362，commands.ts | 创建后校验会话身份和模型，再用 `prompt`、`events`、`follow` 关联输入与轮次。 |
| [Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) | dsh-session-query/src/index.ts 140–367 | 用 `searchSessions`、`searchEvents`、`readSurface` 定位历史，只返回可见正文。 |
| [Workspace Files](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/workspace-files/README.md)、[Workspace](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/workspace.md) | dsh-api-workspace-files/src/index.ts 247–400，dsh-api-workspace-controller/src/index.ts 91–206 | `readBytes`、`list` 和路径搜索各自校验授权。路径搜索依赖 ripgrep，须标明缺失范围。 |
| [Schedule](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md) | dsh-schedule/src/runtime.ts 309–360、470–489，src/index.ts 363–555，types.ts 353–399、478–562 | 恢复会话、发送和刷新分开处理。`expectedUpdatedAt` 用于检测编辑冲突。 |
| [Webhook 官方样例](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md) | `@deepseek-ai/dsh-webhook` 0.2.2-rc.5 | 参考按事件创建会话、限制工具和清理资源的做法。 |
| [API Gateway](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/api-gateway.md)、[Remote Access](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/remote-access/README.md) | dsh-api-remote-access/src/index.ts 231 附近 | 原生 Remote 检查可能放行非 Remote 调用。MCP 入口独立校验来源与资源范围。 |
| [SDK](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/README.md) | dsh-sdk-jsonrpc-server/src/server.ts 123–140、user-questions.ts | SDK 服务维护独立的 Agent 和交互。复用 Web 执行须接入宿主控制器。 |
| [Agent Team](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md)、[Subagent](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md) | dsh-agent-team/src/index.ts 94–159，dsh-subagent/src/index.ts 300–504 | 成员可承接多项任务。`listDescendants` 定位子会话，共享目录仍需写互斥。 |
| [Goal](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/goal.md)、[Plan](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/plan.md) | dsh-goal/src/index.ts 279–435，types.ts 20–98，dsh-plan-mode/src/index.ts 409–431 | 目标修订、阻塞与计划待批状态各自记录。普通问答不能代批。 |
| [Jobs](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/jobs.md) | dsh-jobs/src/index.ts 114–164，dsh-api-job-controller/src/index.ts 76–110 | `read` 推进模型游标，`readAt` 保留位置。`kill` 只发出终止请求。 |
| [技能](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md)、[工具](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md) | dsh-skill/src/index.ts 470–500，dsh-web-app/presets/standard.patch.yml | 按实际生效的预设判断工具和技能范围。 |
| [审批](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md)、[沙箱](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/sandbox.md) | dsh-user-approval/src/index.ts 293 附近、types.ts，dsh-user-questions/src/index.ts 169 附近 | 交互按顺序处理，工具号可能无法复用。分别验证原生拒绝、网络、进程和文件隔离。 |
| 变更与交付物 | dsh-workspace-changes/src/types.ts，dsh-tool-present/src/index.ts 89–108 | 用会话、事件序号和文件索引定位差异。摘要可能失效，成果须复核版本和内容。 |
| 原生结束语义 | dsh-session/src/types.ts 198–238 与 dsh-api-session-controller/src/commands.ts | 区分正常完成、中断和长度耗尽。取消保留收件箱，需复查输入归属。 |

### 原生插件设置与运行管理的依据

| 能力 | 目标版本源码 | 本项目采用的边界 |
|---|---|---|
| 管理入口 | [官方侧栏](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-sidebar/README.zh.md)、[定时任务客户端](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-schedule/src/client/index.ts) | 在 `sidebar.panellist` 注册入口，在 `main` 注册同标识页面，复用宿主布局、固定和会话导航 |
| 配置页 | `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`、`dsh-cordis-client-runner/src/client/slot-catalog.ts`、`dsh-cua/src/client/mount.ts` | `plugins.bundle.config` 是以包名为键的配置区，在 bundle 详情页展示连接摘要和进入管理页的快捷操作 |
| 配置持久化 | `dsh-storage-domain/src/index.ts`、`dsh-schedule/src/index.ts` | 宿主按 domain 名路由存储后端，`ctx.storageDomain.open` 打开结构化配置。多个连接共用一个 domain |
| 凭据 | `dsh-credentials/src/index.ts` | `describe` 查询引用状态，`resolve` 用于按需解析。凭据记录按所属插件与标识寻址。通道权限单独核验 |
| 子进程 | `dsh-subprocess/src/index.ts` | `ctx.subprocess.spawn` 提供受管进程句柄。用实际退出状态及宿主的终止、等待机制管理生命周期。就绪须独立探测 |
| 通道 | [官方发行物](https://github.com/openai/tunnel-client/releases/tag/v0.0.23)、[权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)、[配置](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md) | 基线固定官方客户端 0.0.23。创建、关联、运行和入口认证分别核验，不将管理权限作为客户端常驻运行要求 |

### 复用的两层工具

[对话端工具](03-contracts.md#一工具目录)协调工作与读取依据。[DSH 预设](02-architecture.md)限制单次执行可用的工具。两层分别鉴权。

## 三、从 OpenWorker 采纳什么

[WorkerBots](https://github.com/andrewyng/openworker/blob/5cc16c23c8dd9f196f26d341b825fac956fc9e7a/workerbots/README.md) 提供工作板、尝试记录和成果引用的设计参考。下表对应本插件的[验收场景](04-delivery.md)。

| 参考实现 | 采用的规则 | 场景 |
|---|---|---|
| dist/work-board.js 的版本证据 | 插件记录执行结果和版本，ChatGPT Dots 判断是否满足要求 | A03、A09 |
| dist/attempt-journal.js 记录尝试与观察 | 保留投递意图、尝试和可恢复的外部事实。网络重试不能等价于重做 | A07、A08 |
| dist/ticket-artifacts.js 及工作修订 | 保留原委派和文件版本引用，返工产生新委派 | A05、A15 |

## 四、Agent 交互设计依据与取舍

[Atlassian 的 Jira MCP 案例](https://www.atlassian.com/blog/how-we-build/jira-depth-on-demand)启发了常用入口与专业工具的分工。[自定义 MCP](https://developers.openai.com/api/docs/guides/custom-mcp-server) 和[提示缓存](https://developers.openai.com/api/docs/guides/prompt-caching)支持保持工具定义和公共前缀稳定。用 A01 检查实际发现和选择。

| 参考观点 | 本插件的选择 | 如何证实 |
|---|---|---|
| 使用者希望直接知道当前情况 | `harness_overview` 聚合工作、决定和待办，`harness_search` 统一定位，用 `harness_review_delivery` 对照指定成果版本 | A14、A16 与交付回归 |
| 长期记录可以跨对话使用 | 保留工作事实及权威来源。DSH、Git 和制品存储各管其原件，插件记录必要的有限证据 | A14、A15 |
| 状态概览应包含意图 | 程序刷新客观事实，有来源的说明补足业务意图。恢复时可追溯来源 | A15 |
| 操作失败应帮助下一步决策 | guidance 依据当前状态和授权生成，外部文本不进入控制字段，冲突时先读后写 | A16、A17 |
| 关键变化主动通知 | 回调接收、真实触发和用户实际处理分别核验 | A18–A20 |

## 五、外部连接与异步策略

- [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) 的 120 秒预算包括排队和最后传输，进度消息不能续时。单次封装上限为 10 MiB。长任务先返回回执，结果按页读取。
- [MCP 工具](https://modelcontextprotocol.io/specification/latest/server/tools)和 [OpenAI 工具设计](https://developers.openai.com/plugins/plan/tools)用于定义参数、注解和结构化输出。权限由服务端强制执行。
- [MCP Tasks](https://modelcontextprotocol.io/extensions/tasks/overview) 需另行协商。断线后用原连接和工作号找回进展。[OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) 对应[订阅与回执](v0.8/protocol.md#通知与回执)。

## 六、版本证据与尚待验证

[升级前](05-operations.md)按目标发行版核对[工作区迁移](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md)、[搜索服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.md)和 [Node 要求](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md)，再验证注入、预设、存储和权限拒绝路径。
