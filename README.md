# dot-use-dsh

[![CI](https://github.com/irideas/dsh-plugin-dot-use-dsh/actions/workflows/ci.yml/badge.svg)](https://github.com/irideas/dsh-plugin-dot-use-dsh/actions/workflows/ci.yml) · [MIT](LICENSE) · [安装](docs/getting-started.md) · [客户端差异](docs/openai/clients.md) · [排障](docs/tunnel.md) · [更新日志](CHANGELOG.md) · [贡献](CONTRIBUTING.md)

**让 ChatGPT Dots 把工作交给你自己的 DeepSeek Harness（DSH），完成后回到原对话汇报。** 插件装在 DSH Web 上。你的 Dot 负责理解和分工，DSH 用已经配置好的模型在指定工作区执行。你随时可以打开 DSH，查看每项任务的会话、文件变化和结果原文。

> 帮我在培训工作区同时准备 Git、SQL 和接口测试三套题，每科 30 题。不改文件，做好一科就告诉我，附上最后一道题的原文。

一次并行交办可以产生一个工作号、三个委派号和三个独立会话。即使中途离开对话，也能凭工作号找回进度。如果 SQL 已正常完成，第二天说「SQL 改用 PostgreSQL，另外两科不动」，你的 Dot 可以沿用 SQL 会话继续做，第一版仍能按原委派号查回。

![工作页中，三条连接各有独立标签。培训工作包含三个会话，两个完成，一个失败](docs/screenshots/work.png)

*0.6.0 实拍，使用示例数据。这里三项都已结束，SQL 执行失败。先查失败原因，再决定是否单独重派。*

## 我能直接用吗？

- **团队已经接好**　在 ChatGPT Dots 中打开已启用这条连接的 Dot，先问「你能看到哪些 DSH 工作区？只列名称」。核对后选择一个工作区，试试上面的交办。需要主动汇报时请明确说出来。
- **自己部署**　准备能正常对话的 DSH Web、可使用 OpenAI Tunnel 的组织和允许安装自定义 MCP 插件的 ChatGPT 工作区。主机需要出站 HTTPS，无需公开 DSH 登录地址或 MCP 端口。
- **使用普通 ChatGPT 或 Codex**　能调用工具时可以交办、查进度和取回结果。能否订阅、能否自动回复取决于客户端。参见[实测与限制](docs/openai/clients.md)。

## 首次接入

0.6.0 的目标环境为 Linux 或 macOS、Node.js ≥ 24.22.0、DSH `0.2.2-rc.5` 和官方 Tunnel Client `v0.0.23`。从源码构建安装包，无需发布到 npm。

| 步骤 | 操作 | 怎样确认 |
|---|---|---|
| 1 · DSH Web | [安装并启用插件](docs/getting-started.md)，先用空工作区 | 左侧出现 **Dot 连接** |
| 2 · OpenAI Platform | [创建通道](docs/openai/create-tunnel.md)，准备 [Read + Use 运行密钥](docs/openai/create-runtime-key.md) | 取得 Tunnel ID 和该通道的使用权限 |
| 3 · DSH Web | [添加连接](docs/getting-started.md#dsh)，选择凭据和工作区 | 当前连接标签显示「已连接」 |
| 4 · ChatGPT | [为同一条通道配置 MCP 插件](docs/openai/configure-chatgpt.md)，让你的 Dot 试读 | 返回的工作区与第 3 步一致 |

**授权前请确认范围。** 连接可读取所选工作区的会话和文件，也能委派修改。两个连接选中同一工作区时，文件和原生会话可能共享。工作记录、控制权和订阅按连接区分。通道凭据与模型凭据用途不同，模型调用可能产生费用。详见[运行边界与安全报告](SECURITY.md)。

## 工作完成了，消息在哪里？

在 **Dot 连接** 先选派发任务时的标签。**工作** 显示执行进度，**成果** 可核对原文和版本。**通知** 记录订阅与平台回执，**诊断** 显示客户端何时调用了哪个工具。

**已完成** 表示 DSH 正常结束了执行。比如 SQL 会话只给了 28 题，工作仍可能显示已完成。请你的 Dot 对照每科 30 题的要求，指出还缺哪两题或按你的要求继续做。已结束的委派可以直接归档，恢复后还能查阅原结果。

![完成通知的时间线。平台接收、客户端处理与用户看到汇报分别显示](docs/screenshots/delivery.png)

平台接收回调后，你的 Dot 还需要处理事件、读取结果并发送消息。若没收到汇报，可以说「只查刚才那项工作，给我结果原文，不要重做」。[怎样判断到底卡在哪一步](docs/openai/clients.md#delivery)

<details><summary>查看成果与诊断截图</summary>

![按委派查阅成果原文和版本](docs/screenshots/artifact.png)
![诊断页区分 HTTP 请求成功与工具执行出错](docs/screenshots/calls.png)

</details>

## 能把第一版成果交给下一项工作吗？

可以说「按第一次的 SQL 答复复核，不要用后来改写的版本」。插件为工作、答复、文件和差异返回 `dot-use-dsh://` 资源地址。客户端可按地址取回原文，或把指定版本的答复和文件交给下一项任务。若文件被覆盖，旧引用会失效。要保留旧文件仍需版本管理。

**这些地址由 MCP 客户端读取。** 人在 DSH 里从「成果」查看。想了解地址从哪里来、怎样调用 `resources/read`，见[计算器示例与代码](specs/v0.6/protocol.md#resources)。

## 深入了解

- **使用和维护** · [安装与升级前检查](docs/operation.md) · [连接与通知排障](docs/tunnel.md) · [长结果及调用审计](docs/operation.md#管理员查证)
- **接入其他客户端** · [并行交办请求示例](specs/v0.6/README.md) · [工具参数](specs/03-contracts.md) · [资源、提示、事件和交付卡](specs/v0.6/protocol.md)
- **开发** · [产品定义](specs/01-product.md) · [架构](specs/02-architecture.md) · [测试与验收](docs/acceptance.md) · [后续计划](specs/backlog.md)
