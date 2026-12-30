# 06　技术依据与核查记录

[总览](../README.md) · [架构](02-architecture.md) · [工具表](03-contracts.md) · [部署与升级](05-operations.md) · [Backlog](backlog.md)

核查日期 2026-12-29。以下把上游文档、当前已安装包源码、历史实验和拟实现能力分开。GitHub 的 master 与 main 会变，实际开发以精确发布包、锁文件和独立联调为准。找到方法签名只证明存在接入点，尚不能证明 Web profile 注入成功、权限正确或 ChatGPT Dots 已可调用。文中 A 编号对应[基线验收](04-delivery.md)，B、C 编号分别对应 [Backlog](backlog.md) 的 `base minor + 1` 与 `base minor + 2`。

## 一、原版对标范围

原项目 [oxmumu3/dot-dsh-connector 的 MCP 注册表](https://github.com/oxmumu3/dot-dsh-connector/blob/d4b0ddcef02a7a6544f31cadc2bc40f3fd107983/src/mcp.js) 已与 DSH 工作区的源码提交 d4b0ddcef02a7a6544f31cadc2bc40f3fd107983 对照。该文件声明 MCP 服务版本 0.6.0-preview.25。第 6–12 行是五个受限示例工具，第 17–22 行是六个 Harness 读取工具，第 25–32 行是八个原生任务工具。注册时依据 fixtureTasks、harnessRead、harnessExecution 分组装配。源码所有定义的数量、某连接暴露的数量和生产可用的数量是三个口径。

- [读取说明](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/harness-read-usage.md)对应连接、工作区、会话与文件。新设计额外提供按消息内容检索、按路径找文件、回看变更。
- [原生执行说明](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/native-execution-usage.md)对应使用 DSH 模型、工具、权限、执行状态和同会话继续。本版只在完成后续做，另两种追加语义列入 Backlog。
- [远程交互说明](https://github.com/oxmumu3/dot-dsh-connector/blob/main/docs/remote-interactions.md)对应问题和操作批准。迁移到 Linux Web 需要确认哪个组件持有答复权。
- 本项目从空白插件实现。Linux 服务器以驻留 Host 工作，桌面账户引导、Mac 辅助程序、旧连接复用与示例项目的重复入口不在本次对齐范围。

## 二、DSH 官方路线与安装包代码

包路径相对于 `node_modules/@deepseek-ai/`，运行基线为 DSH 0.2.2-rc.5。上游链接用于查原理，右列限定本设计的使用范围。

| 官方资料 | 当前实现位置 | 对项目有直接影响的事实 |
|---|---|---|
| [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) | dsh-api-session-controller/src/index.ts 296–344、437–631，types.ts 257–362，commands.ts | 提供 search、create、selectModel、modelCatalog、rename、fork、prompt、updateQueue、cancel、state、events 与 follow。需要核实内部调用身份，尤其是创建后投递 |
| [Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) | dsh-session-query/src/index.ts 140–367 | searchSessions、searchEvents、readSurface、traceSession、readEvent 等可用于过去消息与定位。当前控制器搜索聚焦用户及助手消息的当前可见面。不得承诺全文覆盖所有原始日志 |
| [Workspace Files](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/workspace-files/README.md)、[Workspace](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/workspace.md) | dsh-api-workspace-files/src/index.ts 247–400，dsh-api-workspace-controller/src/index.ts 91–206 | read、readBytes、list、search 使用文件作用域。路径搜索依赖随包提供的 ripgrep 和子进程服务，结果可能不全。真实 API 的目录权限与文件权限需另核 |
| [Schedule](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md) | dsh-schedule/src/runtime.ts 309–360、470–489，src/index.ts 363–555，types.ts 353–399、478–562 | 创建或恢复会话、传递输入与 flush 的官方范例。定时服务有 list、history、create、edit，支持既有会话等目标，以 expectedUpdatedAt 检测编辑冲突。送达回执独立于模型结果 |
| [Webhook 官方样例](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md) | 单独核对同版 @deepseek-ai/dsh-webhook 发布包，当前 DSH 依赖目录未见此包 | 适合参考外部事件创建会话、应用工具权限及处理失败。没有提供本产品全部恢复、去重和后续控制能力 |
| [API Gateway](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/api-gateway.md)、[Remote Access](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/remote-access/README.md) | dsh-api-remote-access/src/index.ts 231 附近 | 非 Remote 调用可以通过原授权判断，进程内插件一定要验证可信来源和每项资源。若改用 Gateway，应验证非 owner 主体和方法策略 |
| [SDK](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/README.md) | dsh-sdk-jsonrpc-server/src/server.ts 123–140、user-questions.ts | 独立 SDK Server 有自己的 Agent 所有权和交互生命周期，同一路径不能保证网页共享同一活动执行 |
| [Agent Team](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/team/agent-team/README.md)、[Subagent](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md) | dsh-agent-team/src/index.ts 94–159，dsh-subagent/src/index.ts 300–504 | 原生团队有任务、依赖、修订和受限操作，listDescendants 看子会话。一个成员可能执行多个任务。共享目录提示不提供写入互斥 |
| [Goal](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/goal.md)、[Plan](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/plan.md) | dsh-goal/src/index.ts 279–435，types.ts 20–98，dsh-plan-mode/src/index.ts 409–431 | Goal 有 objective、revision、maxGoalRounds、阶段和阻塞状态。计划模式另有 pending。仅观察既有计划，不为普通追问代批计划 |
| [Jobs](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/jobs.md) | dsh-jobs/src/index.ts 114–164，dsh-api-job-controller/src/index.ts 76–110 | list 可能含无主作业。read 消费模型游标，readAt 不消费，kill 是请求。外部查询必须显式排除无主和其他会话的作业 |
| [技能](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md)、[工具](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md) | dsh-skill/src/index.ts 470–500，dsh-web-app/presets/standard.patch.yml | list、snapshot、get 与 Agent 预设提供不同作用域。读取实际名称和描述即可，无需导出全局技能文件 |
| [审批](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md)、[沙箱](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/sandbox.md) | dsh-user-approval/src/index.ts 293 附近、types.ts，dsh-user-questions/src/index.ts 169 附近 | 交互处理有顺序，不能假定每个请求都有可直接复用的工具调用 ID。原生拒绝策略仍有效。文件沙箱不自动提供网络、身份和进程隔离 |
| 变更与交付物 | dsh-workspace-changes/src/types.ts，dsh-tool-present/src/index.ts 89–108 | summary 和 diff 以会话、事件序号和文件索引定位。原生摘要只保留到会话释放，差异可能为粗略替换、二进制或超限。插件应在授权允许时及时固定必要版本，越界路径一律过滤。deliverables/presented 是声明，文件内容、来源和版本须另验 |
| 原生结束语义 | dsh-session/src/types.ts 198–238 与 dsh-api-session-controller/src/commands.ts | 要区分 completed、interrupted、长度耗尽等情况。取消会保留收件箱，按实际队列和执行归属处理 |

### 原生插件设置与运行管理的依据

下表列出目标版本安装包内可检查的接入点。它们提供实现机制，完整安装、工具可见性、通道在线与收件人收到汇报须独立验收。

| 能力 | 目标版本源码 | 本项目采用的边界 |
|---|---|---|
| 管理入口 | [官方侧栏](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-sidebar/README.zh.md)、[定时任务客户端](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-schedule/src/client/index.ts) | 在 `sidebar.panellist` 注册入口，在 `main` 注册同标识页面，复用宿主布局、固定和会话导航 |
| 配置页 | `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`、`dsh-cordis-client-runner/src/client/slot-catalog.ts`、`dsh-cua/src/client/mount.ts` | `plugins.bundle.config` 是以包名为键的配置区，在 bundle 详情页展示连接摘要和进入管理页的快捷操作 |
| 配置持久化 | `dsh-storage-domain/src/index.ts`、`dsh-schedule/src/index.ts` | 宿主按 domain 名路由存储后端，`ctx.storageDomain.open` 打开结构化配置。避免按每条连接重复打开同一 domain |
| 秘密材料 | `dsh-credentials/src/index.ts` | `describe` 查询引用状态，`resolve` 用于按需解析。凭据记录按所属插件与标识寻址。取到值不证明有权连接指定 Tunnel |
| 子进程 | `dsh-subprocess/src/index.ts` | `ctx.subprocess.spawn` 提供受管进程句柄。用实际退出状态及宿主的终止、等待机制管理生命周期。就绪须独立探测 |
| 通道 | [官方发行物](https://github.com/openai/tunnel-client/releases/tag/v0.0.23)、[权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)、[配置](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md) | 0.5 固定官方客户端 0.0.23。创建、关联、运行和入口认证分别核验，不将管理权限作为客户端常驻运行要求 |

### 复用的两层工具

**面向 ChatGPT Dots 的 24 项工具**用于跨入口协调和查证，按连接绑定的工作区提供。将这些动作放在 MCP 层，让使用者能指定对象、查进度、纠正方向和判断是否验收。查询类操作尽量不产生模型调用。

**在 DSH 内部执行**的委派通过受控预设使用 list、read、edit、write、run_tests、ask_user_question，Linux 的隔离工程命令由连接显式开启。DSH 宿主的其他工具不自动成为这组委派的能力。

## 三、从 OpenWorker 采纳什么

历史实验展示了 TeamCalc 团队任务全部完成与真实浏览器验收仍缺失的案例。可复查 [OpenWorker 的 WorkerBots](https://github.com/andrewyng/openworker/blob/main/workerbots/README.md)。对照源码提交 5cc16c23c8dd9f196f26d341b825fac956fc9e7a，workerbots 为 0.1.0-beta.7。对照的已安装发行物为 @openworkerai/agent-teams-cli 0.1.0-beta.10。两个版本分开取证。

| 已观察的代码 | 采纳规则 | 对应验收 |
|---|---|---|
| 云端 dist/work-board.js 的待核验、审阅和版本证据 | 工作执行完、证据成立、验收通过分别表示 | C03、C04 |
| dist/attempt-journal.js 记录尝试与观察 | 保留投递意图、尝试和可恢复的外部事实。网络重试不能等价于重做 | A07、A08 |
| dist/ticket-artifacts.js 及工作修订 | 文件版本和验收绑定，返工保留原结果 | B05、C04 |

本设计不调用 bots 服务，不复制它的身份、工作板或整套运行时。DSH 保存原生会话与团队任务，插件只保留跨入口工作、关联与核验所需的记录。

## 四、Agent 交互设计依据与取舍

yan5xu 的[《从 CLI 回到 MCP》原文](https://x.com/yan5xu/article/2134976432480944478)及[同编号全文镜像](https://teapaw.org/yan5xu/article/2134976432480944478)提出由工具侧负责业务动作、长期记录、动态引导和主动事件。0.5 用一次培训交办检验这套设计。

- **做**　一个 Dot 拆分工作，插件在一次调用中登记整组。失败不留半组，重试不重复执行。只在遇到具体问题时给出带可用参数的下一步。
- **存**　用工作号保留目标和委派关系，保留原生会话和可回查的版本。换一个对话也能恢复，读末题不必把整套题塞入上下文。
- **推**　按需订阅重要变化。工具提供证据和漏报补查，该 Dot 决定何时解释、合并或追问。对话是否显示不能由平台回执推断。

这些是结合 DSH 做出的工程取舍。

| 参考观点 | 本插件的选择 | 如何证实 |
|---|---|---|
| 使用者希望直接知道当前情况 | `harness_overview` 聚合工作、决定和待办，`harness_search` 统一定位，用 `harness_review_delivery` 对照指定成果版本 | A14、A16 与交付回归 |
| 长期记录可以跨对话使用 | 保留工作事实及权威来源。DSH、Git 和制品存储各管其原件，插件记录必要的有限证据 | A14、A15 |
| 状态概览应包含意图 | 程序刷新客观事实，有来源的说明补足业务意图。没有调用方的回合结束钩子也能恢复 | A15 |
| 操作失败应帮助下一步决策 | guidance 依据当前状态和授权生成，外部文本不进入控制字段，冲突时先读后写 | A16、A17 |
| 关键变化主动通知 | 内部事件从基线交付。回调接收、真实触发和用户实际处理分别核验 | A18–A20 |

[Atlassian 的 Jira MCP 工程案例](https://www.atlassian.com/blog/how-we-build/jira-depth-on-demand)将高频工作与专业能力分开，服务端协调多项 API。本项目采用七个基线高频入口，交付复核用清单与固定版本引用。实际加载方式取决于目标客户端。通过 A01 和[问法对照评测](04-delivery.md)校验效果，不把第三方的性能收益当作本项目结果。

[OpenAI 自定义 MCP 说明](https://developers.openai.com/api/docs/guides/custom-mcp-server)描述了连接级发现与工具设置。[提示缓存说明](https://developers.openai.com/api/docs/guides/prompt-caching)解释了共享前缀的作用。保持工具结构稳定，避免用工具定义反复传入变化状态。不得从服务端清单直接推算模型实际加载工具的数量、缓存命中和费用。

## 五、外部连接与异步策略

- [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)支持私有 HTTP MCP 与 stdio。官方给出的单请求总预算为 120 秒，包含排队和最终传送，进度消息不会重置。单个序列化信封上限为 10 MiB。由此采用先登记、短回执、分段查询和按需读取。
- [MCP 工具规范](https://modelcontextprotocol.io/specification/latest/server/tools)和 [OpenAI 工具设计](https://developers.openai.com/plugins/plan/tools)指导参数约束、工具说明、注解和结构化输出。让模型在相近意图中选对工具属于独立质量要求。工具注解不执行访问控制。
- [MCP Tasks](https://modelcontextprotocol.io/extensions/tasks/overview)在实际协商成功时可映射长任务接口。本产品的可检索工作号及历史按连接保存并跨客户端重连保留，不能依赖某个客户端实现了异步扩展。
- [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)列明符合条件的 ChatGPT Dots 场景、事件发现、订阅与 HTTPS 回调。该接入使用 Webhook，不能假设通用 MCP 的每种投递方式均可用。基线核对账号、通道支持及真实触发，长期恢复试验见 Backlog。订阅限制、真实触发和可见的回执均须现场取证。

## 六、版本证据与尚待验证

2026-12-29 查询 [DSH npm 注册表](https://registry.npmjs.org/@deepseek-ai/dsh)时 latest 与 next 指向 [0.4.0-rc.1](https://registry.npmjs.org/@deepseek-ai/dsh/0.4.0-rc.1)。只读核对发行包与官方[工作区迁移](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md)、[搜索服务变动](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.md)和[Node 要求](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md)。部署时须复核宿主单元、预设、迁移及会话存储。详见[升级评估](05-operations.md)。

仍需隔离实例证明实际可注入接口、真实连接身份、消息关联、工具有效范围、同会话双端交互、外部审批确认、计划停用与撤权、模型选项和 ChatGPT Dots 的工具发现。每一项须有成功和拒绝证据。本文记录设计依据，实际完成范围以相应制品的验收证据为准。
