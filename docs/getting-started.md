# 将 DSH 工作区接入 ChatGPT Dots 或 Codex

中文 · [English](getting-started.en.md)

以下以 ChatGPT Dots 为例。已在客户端安装插件时，直接[验证访问范围](openai/configure-chatgpt.md#scope)。只想在本机试用工具，可运行[隔离示例](tunnel.md#本机隔离试用)。

<a id="install"></a>

## 1. 安装 DSH 插件

使用 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web `0.2.2-rc.5`、Node.js ≥ 24.22.0 和 pnpm。支持 Linux 和 macOS 的 x64、arm64。

1. 在 DSH 数据目录和现有工作区之外新建空目录「练习」。首次启动时在该目录运行 `dsh web`，在本机打开终端给出的所有者登录链接。链接含令牌，请保密。
2. 在 DSH Web 的「插件」中添加 `dot-use-dsh@0.8.2`。使用命令行或安装包时，按[安装与升级说明](operation.md#install)操作。
3. 点「选择工作区」，添加并选中「练习」目录，从侧栏或「更多」打开 **Dot 连接**。

<a id="dsh"></a>

## 2. 创建连接

在 OpenAI Platform [创建 Tunnel 并关联 ChatGPT 工作区](openai/create-tunnel.md)，再[准备运行密钥](openai/create-runtime-key.md)。以 DSH 所有者身份打开 **Dot 连接 → 添加连接**（＋）。

| 选项 | 首次设置 |
|---|---|
| 连接名称和 Tunnel ID | 名称填 `DSH Demo`，粘贴完整的 `tunnel_…` 编号。更换编号需新建连接 |
| 通道凭据 | 选「独立 Key」，在密码框输入受限运行密钥 |
| 工作区范围 | 选「指定工作区」，按路径只勾选「练习」。新加的目录可点「刷新工作区列表」查看 |
| 连接时机 | 勾选「创建后立即连接」。按需选择「DSH 启动时自动连接」，启用后即使手动断开，下次启动也会重连 |

**保存前核对权限。** 即使关闭隔离工程命令，使用者仍能读取所选工作区的会话和文件，也能委派修改文件。内容可能发往外部服务。勾选「自动包含未来新增的工作区」会扩大授权。

首次自动安装客户端需要 DSH 主机具备 `/usr/bin/curl`、`/usr/bin/unzip` 并可访问 GitHub Releases，运行时需能访问 OpenAI。「高级选项」中的「隧道 HTTP 代理」留空时沿用默认设置。通知回调和模型请求分别配置。[核对网络配置](tunnel.md#proxy)

点击 **创建连接**。显示「已连接」后，[在 ChatGPT 选择同一条通道并验证首次调用](openai/configure-chatgpt.md)。

<a id="records"></a>

## 3. 查看工作和结果

在 **Dot 连接** 选择发起委派时的连接。

![在 DSH Web 顶部切换连接](screenshots/tabs.png)

- **诊断**　核对工具名称、调用时间和执行结果。
- **工作**　按工作号或委派号查进度。执行状态未知时，先查原会话，避免重复派发。
- **成果**　打开对应委派，核对原文和文件版本。
- **通知**　查看平台接收和客户端处理回执。[主动汇报在原对话确认](openai/clients.md#delivery)。
