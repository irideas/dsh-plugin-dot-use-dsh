# 第一次把 DSH 工作区接到 ChatGPT Dots 或 Codex

中文 · [English](getting-started.en.md)

[项目网站](https://dot-use-dsh.irideas.pro/) · [安装与运维](operation.md)

本例只开放一个空的「培训样例」工作区。先用一次查询确认权限范围，再决定是否让 DeepSeek Harness（DSH）调用模型。想在离开后收到汇报，先看[不同客户端的通知能力](openai/clients.md)。

| 你现在有什么 | 从哪里开始 |
|---|---|
| 一台本机和源码，尚未安装 DSH | [安装并启动 DSH Web](#install) |
| DSH Web 已出现「Dot 连接」 | [准备通道并创建连接](#dsh) |
| 已有一条「已连接」的通道 | [在 ChatGPT 安装 MCP 插件，验证首次调用](openai/configure-chatgpt.md) |
| 只想在本机试工具，没有 OpenAI 通道 | [运行隔离示例](tunnel.md#本机隔离试用)，使用合成模型 |

<a id="install"></a>

## 1. 安装并启动 DSH Web

使用 Linux 或 macOS（x64、arm64），准备 Git、Node.js ≥ 24.22.0、npm 和可用的依赖源。接入前还要确认 OpenAI Platform 组织能创建 Tunnel、目标 ChatGPT 工作区允许安装自定义 MCP 插件。DSH 主机需要向外连接 OpenAI，无需开放公网入站端口。

**已有 DSH Web 的维护者**请按[安装与维护](operation.md)使用原实例的账号和环境，核对版本、备份并安装到 `web` profile。已安装时在「插件 → 已安装」确认启用。下面的命令只用于首次本机试用。

### 已有 DSH Web

停稳宿主并备份后，使用目标实例的运行账号和环境执行 `dsh plugin --profile web add dot-use-dsh@0.8.0`。也可从 [GitHub Release v0.8.0](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0) 获取 `dot-use-dsh-0.8.0.tgz` 和 `SHA256SUMS`，核对摘要后按[离线包安装步骤](operation.md)登记。启动 Web 后，插件随 DSH 的语言设置显示中文或英文。

### 从空目录构建源码

用普通用户在 Bash 中运行。示例新建 `~/dot-dsh-demo`，把源码、安装包、DSH 数据和练习文件分开。若该目录已存在，先核对内容，不要覆盖。依赖由源码锁文件提供，包括 DSH `0.2.2-rc.5` 和 pnpm，无需全局安装。

```bash
(
  set -eu
  umask 077
  DEMO="$HOME/dot-dsh-demo"
  mkdir "$DEMO"
  cd "$DEMO"
  git clone --branch v0.8.0 https://github.com/irideas/dsh-plugin-dot-use-dsh.git source
  cd source
  node -e "if (require('./package.json').version !== '0.8.0') throw Error('请使用与源码版本匹配的文档')"
  npm ci --include=dev --ignore-scripts
  npm run check
  npm pack --pack-destination "$DEMO"
  export PATH="$DEMO/source/node_modules/.bin:$PATH"
  export DSH_HOME="$DEMO/dsh-home"
  mkdir "$DSH_HOME" "$DEMO/培训样例"
  cd "$DEMO/培训样例"
  test "$(dsh --version)" = "0.2.2-rc.5"
  pnpm --version
  dsh plugin --profile web add "$DEMO/dot-use-dsh-0.8.0.tgz"
)
```

`npm pack` 会构建并检查包内容。确认上一步成功后运行下面的命令，今后重启也只需这一段。保留源码依赖和安装包，前者提供本例的运行程序，后者可能被 profile 引用。

```bash
(
  set -eu
  DEMO="$HOME/dot-dsh-demo"
  export PATH="$DEMO/source/node_modules/.bin:$PATH"
  export DSH_HOME="$DEMO/dsh-home"
  cd "$DEMO/培训样例"
  unset DOT_USE_DSH_CONFIG DOT_USE_DSH_TUNNEL_ID
  "$DEMO/source/node_modules/.bin/dsh" --profile web --host 127.0.0.1 --port 0 --no-open
)
```

在本机浏览器打开终端打印的登录链接，保持进程运行。结束试用时按 Ctrl+C 停止。**链接含登录令牌，请勿分享或截图。** 在 DSH 左侧核对「培训样例」的路径，未列出时手动添加刚创建的目录。打开 **Dot 连接**，也可从「更多」或插件配置区的「打开 Dot 连接管理」进入。

首次查询工作区无需调用 DSH 模型。准备委派时，在 DSH **设置 → 模型** 配置获准的提供商，先在练习工作区试一次原生对话。模型和通道的权限分别管理。

<a id="dsh"></a>

## 2. 准备通道并创建连接

先看 DSH 主机能否直连。需要代理时，在「高级选项」填写本机回环 HTTP 代理，或使用部署默认值。保存后到「设置」分别核对隧道和通知回调的来源。[配置优先级与验证](tunnel.md#proxy)

在 OpenAI Platform [创建 Tunnel 并关联 ChatGPT 工作区](openai/create-tunnel.md)，为客户端[准备运行密钥](openai/create-runtime-key.md)。回到 DSH Web，在 **Dot 连接** 点 **添加连接** 或 **＋**。

| 表单字段 | 第一次怎么填 |
|---|---|
| 连接名称 | `培训联调`，供 DSH 本机辨认 |
| Tunnel ID | 复制 Platform 的完整 `tunnel_…` 编号。保存后不可更换，另一条通道需另建连接 |
| 通道凭据 | 选「独立 Key」，仅在密码框输入拥有 Tunnels Read 和 Use 权限的运行密钥 |
| 工作区范围 | 选「指定工作区」，只勾选「培训样例」。同名时核对路径 |
| 创建后立即连接 | 本次要测试就打开，关闭时只创建记录 |
| DSH 启动时自动连接 | 下次启动是否连接。与上一个开关相互独立。启用后，即使手动断开，下次启动也会重连 |
| 高级选项 | 保持隔离工程命令关闭。首次自动安装官方客户端需能下载 GitHub Releases，并有 `/usr/bin/curl`、`/usr/bin/unzip`。如需代理或已有客户端，见[通道配置](tunnel.md) |

**保存前核对授权。** 使用者可以读取所选工作区的会话、文件并修改文件，即使关闭工程命令也能写入。资料可能发送至外部服务。两条连接选中同一工作区时，会话和文件可能共享。「全部当前工作区」固定保存时的集合，勾选「自动包含未来新增的工作区」会扩大授权。

若找不到工作区，请确认已在 DSH 登记真实目录，避开文件系统根目录、用户主目录，以及与 DSH 数据、站点状态或配置目录重叠的路径。[范围限制](operation.md)

点击 **创建连接**。未选立即连接时，可从设置手动连接。编辑后点 **保存更改**，保留当前启停状态。只改名称或自动连接选项不会重连。在线时修改凭据、工作区范围或高级选项会重连。遇到异常时，在「诊断」核对连接、最近实际调用和错误。手动检查按需下载并校验客户端，运行本机自检，再读取隧道信息，仍需[验证实际调用](tunnel.md)。

<a id="records"></a>

## 3. 安装 ChatGPT 入口并核对首次调用

按[ChatGPT 接入步骤](openai/configure-chatgpt.md)为同一条通道安装 MCP 插件。选中它后，先问「请列出这条连接能访问的 DSH 工作区，先别派任务」。只用 Codex 时，确认该会话实际加载了插件即可，无需另建 Dot。

点击「使用指南」可单独阅读配置步骤。点「返回管理页」可回到之前的连接和栏目。

![在 DSH Web 的连接标签间切换，选择本次测试的连接](screenshots/tabs.png)

在 DSH 选中「培训联调」，到 **诊断** 核对 `harness_list_workspaces` 的时间和结果。应只返回「培训样例」。范围不符时先断开，复查绑定和插件共享范围。HTTP 200 仍可能包含工具错误。

范围正确后，按[委派示例](openai/configure-chatgpt.md#verify)继续。在 **工作** 查委派号，在 **成果** 核对原文，在 **通知** 看平台是否接收了事件。主动汇报还需在原对话确认。

工作显示「已完成」时，DSH 已正常结束执行。请你的 Dot 对照原要求检查答复，例如「逐科数一数题目，只列还缺的题，先别重做」。若显示「执行状态未知」，说明还无法确认执行结果，先查原委派和会话，避免重复派发。已结束的委派可归档，归档不删除会话。
