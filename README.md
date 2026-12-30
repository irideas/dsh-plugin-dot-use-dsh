# dot-use-dsh

**把一件工作交给 Dot，让 DeepSeek Harness 在你的工作区执行。** 你可以离开对话，回来查看结果、核对原文，或只让它重做有问题的那一项。

[安装与接入](docs/getting-started.md) · [选择客户端](docs/openai/clients.md) · [工具与协议](specs/03-contracts.md) · [排障](docs/tunnel.md) · [开发与验收](docs/acceptance.md)

## 试一次并行交办

> 在培训工作区，分别出一套 Git、SQL 和接口测试题，每科 30 题。三科一起开始，做好一科就告诉我，带上最后一道题的原文。别改文件。

Dot 决定怎样分工。插件把三项任务登记为同一件工作，DSH 给每项任务单独开会话。重发相同请求可以取回原回执。第二天，你可以接着说「SQL 改用 PostgreSQL，另外两科不动」。

![DSH Web 的工作页。三条连接各有自己的标签，当前工作有两项完成，一项需要处理](docs/screenshots/work.png)

*0.5.0 界面实拍。图中使用离线示例数据。SQL 任务失败，所以整组已结束，只有两项成功。*

## 怎样开始

1. 在已有模型可用的 DSH Web 上[安装插件](docs/getting-started.md)。当前验证组合为 Node.js 24.22+、DSH `0.2.2-rc.5` 和官方 Tunnel Client `v0.0.23`。
2. 在 OpenAI Platform [创建通道](docs/openai/create-tunnel.md)并准备[运行凭据](docs/openai/create-runtime-key.md)。通道权限和 DSH 模型调用权限分别检查。
3. 在 DSH 左侧 **Dot 连接** 点 **＋**，填 Tunnel ID，选择凭据来源和工作区，保存并连接。可以并行使用多条连接。
4. 在 ChatGPT 中[为这条通道配置 MCP 插件](docs/openai/configure-chatgpt.md)。先问「能看到哪些工作区？」再交办。每条通道独立配置，无需另写 ChatGPT 插件。

**希望离开后收到汇报，优先使用 Dot。** 在普通 Codex 或 ChatGPT 会话中也能交办和查结果，取决于该会话已加载的工具。平台是否能唤起会话、把回复显示出来，需在目标客户端分别验证。[实测差异](docs/openai/clients.md)

## 任务做完了，怎样核对

| 你关心的事 | 在当前连接查看 |
|---|---|
| 哪项没做完，卡在哪里？ | **工作** · 查委派、待答问题、原生会话和验收证据 |
| 长答复有没有读到最后？ | **成果** · 回看完整原文、文件版本和变更。版本不匹配会明确提示 |
| 已经执行，为什么没收到回复？ | **通知** · 核对订阅、完成、投递、平台接收和客户端处理 |
| 工具调用有没有成功？ | **诊断** · 分开看 HTTP 状态、工具错误与处理耗时 |

![通知时间线，平台接收、调用方处理与对话显示分别标记](docs/screenshots/delivery.png)

<details><summary>查看原文与诊断示例</summary>

![按委派核对成果原文](docs/screenshots/artifact.png)
![HTTP 请求成功，工具仍可能因权限不足而失败](docs/screenshots/calls.png)

</details>

## 运行边界

DSH Web 托管官方通道客户端。主机主动建立出站连接，MCP 入口只监听回环地址。选中的工作区允许查阅原生会话、读取和修改文件。不同连接选中同一工作区时，会话和文件可能共享。委派控制、订阅和审计按连接区分。可选的 Linux 工程命令在临时副本中运行，退出后清理。

[产品设计](specs/01-product.md) · [系统实现](specs/02-architecture.md) · [协议与示例](specs/v0.5/README.md) · [部署维护](docs/operation.md) · [设计依据](specs/06-research.md) · [后续规划](specs/backlog.md)

[MIT](LICENSE)
