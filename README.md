# dot-work-with-dsh

让 Dot 或已连接此 MCP 服务的 Codex 在已有的 **DeepSeek Harness Web** 工作区里查资料、交办任务、追问和取回完整结果。DSH 负责原生会话、模型和工具。插件保存工作进度、委派回执与通知记录。关闭网页后，仍在运行的 DSH Web 宿主可以继续处理任务。

> **0.3.0** · DSH Web `0.2.2-rc.5` · Node.js ≥ 24.22.0 · Linux / macOS（x64、ARM64）· MIT

## 接入 Dot 或 Codex

**[查看图文教程](docs/getting-started.md)**。连接和客户端生命周期由 DSH Web 插件管理，无需另建隧道服务或开放公网入站端口。

从 DSH 左侧或「更多」打开 **Dot 连接**。在「工作记录」按委派号找任务，展开即可回到原会话。在「诊断」核对工具调用与通知投递。[查看管理页使用说明](docs/getting-started.md#records)

1. [构建或安装插件包](docs/operation.md#2-安装到-web-profile)，在 DSH Web 登记一个不含敏感信息的测试工作区。
2. 在 OpenAI 平台[创建 Tunnel](docs/openai/create-tunnel.md) 并关联目标 ChatGPT 工作区。[配置运行密钥](docs/openai/create-runtime-key.md)，建议仅授予 Tunnels Read 和 Use。
3. 在 DSH 左侧打开 **Dot 连接 → 连接 → 添加连接**，填写名称和 Tunnel ID，先选一个工作区和「查阅」权限。点「保存并连接」。插件会准备、校验和管理官方客户端。只点「保存连接」不会发起连接。
4. 在相应 ChatGPT 工作区[添加并授权 MCP 插件，查看 Codex 与 Dot 使用示例](docs/openai/configure-chatgpt.md)，让 Dot「列出我能查阅的 DSH 工作区」。确认范围正确后，再按需开启分析或开发。

本仓库交付一个 DSH 插件。ChatGPT 端在网页选择通道并授权即可，无需编译或部署第二个包。普通 Codex 会话在能看到这组 MCP 工具时也能调用。主动汇报还需调用方支持并实际订阅事件。

| 对 Dot 说 | 所需权限与结果 |
|---|---|
| 上次那套 SQL 题，把最后一题的完整 SQL 找给我。 | **查阅**。从已有会话或委派结果定位原文，无需重新运行 DSH 模型。 |
| 分析计算器里的边界条件，完成后通知我。 | **分析**。新建只读委派，使用 DSH 配置的模型。主动通知还需 Dot 订阅并接收回调。 |
| 接着刚才的任务修复加法，补一条负数测试。 | **开发**。在授权目录受控修改和测试，保留原生会话与变更记录。高级工程命令需额外的 Linux x64 隔离环境。 |

可以同时连接多个 Tunnel。**同一连接的调用者共享授权**。不同连接获准访问同一工作区时，可能读到彼此的原生会话和文件。工作控制、订阅及调用审计按连接区分。会话和文件内容可能发往外部服务，请先核对外发权限。为保持对话隔离，请使用独立工作区。

## 开发与运维

- [安装、权限与维护](docs/operation.md) · [隧道、通知与排障](docs/tunnel.md) · [长结果读取和审计](docs/operation.md#7-长结果与调用审计)
- [本机隔离试用](docs/tunnel.md#本机隔离试用)无需真实模型、Dot 或 Tunnel。[验收方法](docs/acceptance.md)和[交互评测](docs/evaluation.md)分别说明如何验证制品与真实交互。
- [产品](specs/01-product.md) · [架构](specs/02-architecture.md) · [19 项工具与事件](specs/03-contracts.md) · [交付](specs/04-delivery.md) · [工程边界](specs/05-operations.md) · [参考资料](specs/06-research.md) · [后续计划](specs/backlog.md)

## 许可证

本项目采用 [MIT License](LICENSE)。DSH、官方隧道客户端及其他第三方依赖各自遵循原许可证。插件安装包不包含 DSH 发行版或隧道客户端二进制文件。
