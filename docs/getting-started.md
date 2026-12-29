# 让 Codex 和 Dot 访问 DeepSeek Harness 工作区

适用版本为 `dot-work-with-dsh 0.2.0`、DeepSeek Harness（DSH）Web `0.2.2-rc.5` 和 OpenAI `tunnel-client v0.0.23`。本文从一个空白的「培训样例」工作区开始，先让 Dot 列出可见工作区，再派一项只读任务，最后核对主动汇报。

**只用 Codex？** 配置好一条连接后，按[接入说明](openai/configure-chatgpt.md)在 ChatGPT 网站为该 Tunnel 创建独立的 MCP 插件，直接在支持插件的 Codex 会话中使用。无需专门创建 Dot。

**已经打开插件配置页？** 先[创建通道](openai/create-tunnel.md)，再[准备运行密钥](openai/create-runtime-key.md)。两者都有了就[添加连接](#dsh)。状态显示「已连接」后，在 [ChatGPT 创建并安装 MCP 插件](openai/configure-chatgpt.md)。

## 你需要操作哪三个地方

| 在哪里操作 | 你要完成的事 | 完成标志 |
|---|---|---|
| OpenAI Platform | 把一条私有通道关联到 Dot 所在的 ChatGPT 空间，准备有权运行它的密钥 | 拿到 Tunnel ID，确定凭据来源 |
| DSH Web | 在已安装的插件里添加连接，选择允许访问的工作区和权限 | 连接卡片显示「已连接」 |
| ChatGPT 网页和 Dot | 选择同一条通道，安装自定义 MCP 插件，让 Dot 实际调用、委派和订阅 | DSH 有调用及工作记录，Dot 对话收到对应结果 |

```mermaid
sequenceDiagram
    participant D as Dot
    participant T as OpenAI 私有通道
    participant P as DSH 主机上的托管客户端
    participant H as DSH 插件与原生会话
    P->>T: 主动连出，等待工具请求
    D->>T: 查询或委派
    T-->>P: 通过已有连接交付请求
    P->>H: 本机认证，检查工作区权限
    H-->>P: 工作号和委派号
    P-->>T: 返回回执
    T-->>D: 已受理
    D->>T: 订阅这项工作的完成事件
    T-->>P: 转交订阅
    P->>H: 登记并验证回调
    H->>D: 任务结束后通过平台 HTTPS 回调触发汇报
```

DSH 插件在本机管理官方客户端、内部认证和工作记录。它不会替你在 OpenAI 创建通道或密钥，也不会替你在 ChatGPT 安装、共享插件或放宽权限。连接由 DSH 主机主动发起，无须把本机 MCP 端口或 DSH 登录链接暴露到公网。[通道原理及适用范围](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

## 先准备 DSH Web

已有可用的 DSH Web 和此插件时，直接进入「插件 → 已安装」，核对版本并启用。请使用有管理权限的 DSH 所有者身份。先在 DSH 左侧建立一个用于验证的独立工作区，本文称为「培训样例」。只放入允许发给 Dot 和模型的资料。首次委派前，在这个工作区验证一次 DSH 原生对话，确认模型已配置且能使用。

### 从源码安装插件

以下操作供实例维护者使用。准备 Linux 或 macOS 主机、Node.js ≥ 24.22.0、npm、pnpm 和已安装的 `dsh` 命令。使用该实例的运行账号和服务环境，核对 `HOME`、`DSH_HOME` 及 Web profile。首次使用 DSH 时可以先运行 `dsh web` 完成初始化。已有实例请确认无在途任务，停止目标 Web 进程并备份后再安装。

在本项目 `0.2.0` 的干净源码根目录执行。示例将制品保存在运行账号的私有目录，安装后需要保留。`DSH_HOME` 应已由目标实例环境设置。

```bash
(
  set -eu
  : "${DSH_HOME:?请先加载目标 DSH Web 的运行环境}"
  umask 077
  ARTIFACT_DIR="$HOME/.local/share/dot-work-with-dsh/packages"
  dsh --version
  pnpm --version
  node -e "if (require('./package.json').version !== '0.2.0') throw Error('请核对源码版本')"
  mkdir -p "$ARTIFACT_DIR"
  npm ci --ignore-scripts
  npm run check
  npm pack --pack-destination "$ARTIFACT_DIR"
  dsh plugin --profile web add "$ARTIFACT_DIR/dot-work-with-dsh-0.2.0.tgz"
)
```

`npm pack` 会触发本项目的构建和包内容检查。按原有方式启动 Web 服务，刷新网页。进入 **插件 → 已安装 → dot-work-with-dsh**，在插件详情的配置区应看到「连接」「工作记录」「诊断」和「使用指南」。未看到时，先检查安装目标是否是正在使用的 `web` profile，确认插件已启用。[安装检查与维护](operation.md)

<a id="dsh"></a>

## 添加第一条 DSH 连接

准备好 [Tunnel ID](openai/create-tunnel.md) 和[运行密钥](openai/create-runtime-key.md)，打开插件配置的 **连接 → 添加连接**。按照以下示例逐项填写。

| 表单字段 | 第一次怎么选 | 会影响什么 |
|---|---|---|
| 连接名称 | `培训联调` | 本机连接、工作记录和诊断中的显示名 |
| Tunnel ID | 从 Platform 复制的完整编号 | 选定唯一通道。不要输入 ChatGPT 工作区编号或服务地址 |
| 通道凭据 | 首选「独立 Key」，粘贴只允许 Tunnels Read 和 Use 的运行密钥 | 也可以显式选择「复用 DSH 的 OPENAI_API_KEY」，前提是此实例已配置并获准复用，且确有通道权限 |
| 默认权限 | 查阅 | 第一次只核对 Dot 能看到的范围。委派前再调整为分析 |
| 工作区权限 | 指定工作区，仅勾选「培训样例」 | 同名时核对路径或编号。每个已选项可单独调整权限 |
| DSH 启动时自动连接 | 首次可不勾选 | 若希望 DSH 重启后恢复连接，验证通过后勾选并保存 |
| 高级选项 | 先保留默认 | 只有需要工程命令、已有客户端或出站代理时再改 |

点击 **保存并连接**。若点了「保存连接」而未启动，请回到卡片点「连接」。首次可能先显示正在安装客户端。点「检查」可分别看客户端诊断和通道读取结果。等到「已连接」，再去 [ChatGPT 添加插件并验证](openai/configure-chatgpt.md)。关闭设置页不会结束已运行的连接。

### 如果主机不能直接下载客户端

自动安装支持 Linux、macOS 的 x64 和 arm64，需有 `/usr/bin/curl` 和 `/usr/bin/unzip`，能访问 [OpenAI 的 v0.0.23 发布页及下载资源](https://github.com/openai/tunnel-client/releases/tag/v0.0.23)。插件校验下载包与可执行文件的 SHA-256。已有受信安装时在「高级选项 → 已安装的客户端路径」填 **运行 DSH 的主机上**那份 `tunnel-client` 可执行文件的绝对路径。保持版本、平台和完整性匹配，避免软链接和其他用户可写的目录。

通道运行时需要出站 HTTPS 访问 OpenAI。若部署需要代理，「隧道 HTTP 代理」填 DSH 主机上获准的回环代理，例如 `http://127.0.0.1:8080`。代理必须实际存在于 DSH 所在网络环境。这个设置只针对相应连接的通道相关流量，模型和事件回调的可达性要另行验证。使用托管连接时不要再手工为同一 Tunnel ID 启动另一个客户端。

## 要开放多大的范围

**工作区选择**决定可访问哪些资料。「指定工作区」选择若干项。「全部当前工作区」固定保存当时的集合。只有再勾选「自动包含未来新增的工作区」，以后登记的合格工作区才会自动按默认权限纳入。涉及客户资料或不同团队时，优先使用明确选择的独立工作区。

**权限**决定在这些资料上能做什么。对每个已选工作区都可以单独指定权限，实际操作仍受宿主限制。

| 权限 | Dot 可以让 DSH 做什么 | 需要注意 |
|---|---|---|
| 查阅 | 查看授权范围内的会话、文件和工作记录 | 不会为查询启动 DSH Agent。查看结果可能传到外部服务 |
| 分析 | 额外允许委派只读分析 | 会新增工作和会话记录、调用 DSH 模型，不能修改工作区文件 |
| 开发 | 允许受控修改和测试 | 高级工程命令另行开启，限满足隔离条件的 Linux x64 主机，在受限副本中离线运行 |

同一连接的使用者共享上述权限。需要给两组人不同能力时，再建一条独立 Tunnel，在 DSH 点「添加连接」，为第二条连接单独选择范围和密钥，并在 ChatGPT 创建对应入口。两条连接若都能读同一个工作区的原生历史，可能看到相同的对话。要隔离资料，请分开工作区。

## 怎样判断已经可用

1. **能查阅**。在 Dot 里选择新插件，请它列出可见工作区。核对 DSH 的「诊断 → 近期调用」和返回的名称。
2. **能委派**。把样例工作区调整为「分析」，让 Dot 派一道小任务。核对「工作记录」中的委派号和原生会话的答案。
3. **能主动汇报**。让 Dot 在完成后主动通知。核对「诊断 → 通知投递」以及原 Dot 对话中未经追问就收到的消息。平台接收回调与用户实际收到汇报要分别验收。

[打开分步联调示例和故障排查](openai/configure-chatgpt.md) · [运行密钥和连接错误排查](openai/create-runtime-key.md) · [维护、审计与恢复](operation.md)
