# 通道、通知与故障排查

中文 · [English](tunnel.en.md)

[图文接入](getting-started.md) · [创建 Tunnel](openai/create-tunnel.md) · [运行密钥](openai/create-runtime-key.md) · [连接 ChatGPT](openai/configure-chatgpt.md)

选定连接，进入「诊断」，展开「技术详情与诊断摘要」。这里能核对版本、工作区范围、客户端校验时间、手动检查和订阅。展开工具清单可对照工具原名。遇到失败先看「调用记录」里的错误和下一步，再按需复制摘要。共享前请检查连接名和其他环境信息。

![在连接诊断中展开技术详情和工具清单](screenshots/diagnostics.png)

在「设置 → 编辑连接」选择「刷新工作区列表」会保留草稿。新发现的工作区不会自动加入手选范围。列表超限时核对原范围，缩小选择后再保存。

## 托管连接怎样运行

创建时选择立即连接、手动连接或启动时自动连接，都会让插件在 **DSH 所在主机** 准备官方 [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23)。首次自动获取需要访问 GitHub Releases，并有 `/usr/bin/curl`、`/usr/bin/unzip`。插件按系统和 CPU 选择 ZIP，分别校验压缩包和可执行文件的固定 SHA-256，后续连接可复用已校验的程序。

不能从 GitHub 下载时，可在「高级选项 → 已安装的客户端路径」填写该版本对应平台的官方可执行文件绝对路径。文件及父目录须由运行用户或 root 持有，不允许组或其他人写入。不要使用链接、重打包程序或未核验的其他版本。安装路径须在 DSH 列出的所有合格工作区之外，包括本次未勾选的工作区。即使已从本地安装，使用通道仍需连接 OpenAI。

客户端运行时的密钥和内部令牌临时文件保存在 `$DSH_HOME/dot-use-dsh/run/` 的私有子目录，按进程清理。该目录限运行账号访问，不应纳入备份、版本控制或工作区。

- **一条连接一个客户端**。DSH 通过 `ctx.subprocess` 分别托管进程。各进程持有独立的临时配置、运行凭据引用和内部认证材料。客户端主动连接 OpenAI，把对应通道请求转给同一个回环 MCP 入口。内部令牌用于确认连接身份，独立于 DSH 登录和模型 Key。
- **每个 Tunnel 只使用一个管理方**。切换到托管方式前，停用原先独立启动的同一 Tunnel 客户端。可以同时启用多个不同 Tunnel。断开其中一条连接时，只回收对应客户端。不要用进程名批量停止。

<a id="proxy"></a>
## 直连和代理怎么选

在 **Dot 连接 → 选定连接 → 设置** 核对「隧道出口配置」和「通知回调配置」。这里显示配置来源。是否真实连通，还要按下节发起一次调用。

- **可以直连**。保持连接代理为空，不设置 `DOT_USE_DSH_TUNNEL_PROXY`。使用站点配置时也省略 `events.proxy`。清除环境变量用 `unset`，不要赋空字符串。
- **统一使用代理**。在启动 DSH Web 的同一环境中设置以下变量。端口仅为示例，代理须运行在 DSH 主机上并支持 HTTP CONNECT。

```bash
export DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:8080
dsh web
```

- **由 systemd 管理**。在对应服务的 `[Service]` 段配置 `Environment=DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:8080`，重载单元并在没有在途任务时重启 DSH。只修改终端环境不能改变已运行的服务。
- **某条连接单独配置**。在「编辑连接 → 高级选项 → 隧道 HTTP 代理」填写并保存。清空会恢复部署默认值。只接受 `http://127.0.0.1:端口`，与 MCP 监听端口分开。已配置代理失败时不会自动绕过代理。

| 请求 | 生效规则 |
|---|---|
| 隧道客户端与隧道信息查询 | 连接设置优先，其次是 `DOT_USE_DSH_TUNNEL_PROXY`，都没有则直连。普通 `HTTP_PROXY` 和 `HTTPS_PROXY` 不代替这个变量 |
| 首次下载官方客户端 | 优先使用上述代理。两处都省略时，下载程序还会读取常规代理和 `NO_PROXY` 环境变量。使用已校验的本地客户端可跳过下载 |
| 通知回调 | 未指定 `DOT_USE_DSH_CONFIG` 时继承部署默认值。指定站点文件后，`events.mode` 为 `probe` 时只按 `events.proxy` 出站，省略就直连。内部模式或未启用事件时没有外部回调 |
| 模型请求 | 由 DSH 提供方和运行环境配置。连接设置不修改模型出口 |

站点配置启用了外部回调时，可在已有 `events` 对象中设置 `"proxy": "http://127.0.0.1:8080"`。保留原有密钥引用和回调域名限制。修改后重新加载服务。

## 按顺序定位失败位置

在 DSH 的 **Dot 连接** 选中目标连接，查看「诊断」的连接状态、最近实际调用和可处理的错误。手动检查按需下载并校验客户端，运行本机自检，再读取隧道信息。要确认能否调用，请从 ChatGPT Dots 发起 `harness_list_workspaces`，核对返回范围及调用时间。

| 观察点 | 可以确认什么 | 失败时先查 |
|---|---|---|
| 连接页显示已有 Key 来源 | DSH 检测到凭据来源 | 确认所选来源能解析。建议使用同组织的连接专用 Key，授予 Tunnels Read 和 Use。明确选择复用时才解析 DSH 的 `OPENAI_API_KEY` |
| 远端读取目标 Tunnel | 指定凭据具有读取目标元数据的能力 | 401 查密钥，403 查权限，404 查组织及 ID，429 查限流。可读不保证已获 Use |
| 客户端 `ready` | 受管客户端的本地 `/readyz` 返回 HTTP 200 | 核对出站代理、通道运行授权、同 ID 的旧进程和诊断错误码 |
| 你的 Dot 能列出授权工作区 | 真实工具发现、请求转发及认证生效 | 核对 ChatGPT 工作区、插件安装授权、Tunnel 与 `main` 通道、所选工作区及调用记录 |
| 委派正常结束 | DSH 能在目标工作区使用对应模型 | 核对委派受理状态、可用模型、提供方凭据和原生会话回执。检查通道不会自动调用模型 |
| 你的 Dot 主动汇报 | 指定会话收到实际结果 | 核对下节的订阅、投递和会话证据 |

托管客户端持续探测就绪状态。连续约 60 秒未就绪或进程意外退出时，尝试回收并重连，重试等待从 1 秒递增至最多 60 秒。配置、凭据、子进程能力或健康文件不符合要求时，先排除具体故障。出现 `TUNNEL_STOP_UNCONFIRMED` 时应核实原进程已退出，避免另起实例竞争。连接重试不会重新委派任务。

官方参考见 [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)、[客户端权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)和[配置](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md)。

## 完成通知

通知默认列出可订阅事件。「执行过程」只列内部进度。逐条核对事件、投递、回执，使用「返回上页」保留原筛选。订阅可能晚于任务完成，补发时以入队时的订阅为准。未保存当时的证据时，不能从当前订阅倒推。

工具请求通过 Tunnel 进入 DSH。主动通知还需要调用方订阅事件，由 DSH 主机向平台发起独立的 [HTTPS 回调](https://developers.openai.com/plugins/build/mcp-events)。插件默认托管模式仅允许 `connectors.api.openai.com`。工作区政策、客户端能力和网络都可能影响结果。

![DSH 的通知页按委派列出订阅、投递、平台接收和处理回执](screenshots/delivery.png)

1. **没有投递记录**。在「通知」中找到原委派，或用 `harness_get_task` 查看 `notifications`。核对是否通过 `events/subscribe` 订阅了实际发生的事件。完成、失败、取消分别是 `work.completed`、`work.failed`、`work.cancelled`。订阅需指定 `workspace_id` 和 `work_id`。多项任务要逐项收到通知时，分别指定 `job_id`。省略它时，晚到的终态订阅只核对最近受理的委派。
2. **待处理或失败**。核对申请、回调验证、生效时间和订阅有效期，再查出站 DNS、HTTPS、代理及错误码。正常投递标记为 `live`，订阅晚于任务结束时可补发匹配的终态，标记为 `catch_up`。不要把回调 URL 或签名材料发进聊天。
3. **OpenAI 已接收但聊天没有显示**。`received` 表示平台接收了回调，只显示实际记录的时间。有客户端回执才列出处理结果，回执不能证明对话显示或用户已读。只有在原对话看到未经追问的消息，才能确认主动汇报成功。需要立即取回时，在同一连接按原委派号读结果，避免重新派发。

## 本机隔离试用

下列步骤供源码开发和诊断使用。**正常接入无需运行这些脚本。** 在独立的源码副本中执行，避免 `npm ci` 重建正在使用的依赖目录。使用非敏感数据，并确认依赖可从受控来源获取。

```bash
npm ci --include=dev --ignore-scripts
npm run build
npm run fixture
```

脚本启动独立的 DSH Web、临时计算器工作区和合成模型，输出本机 MCP 地址与令牌文件路径。本机 MCP 客户端选择 Streamable HTTP，用文件内容作 Bearer 令牌，调用 `harness_status` 和 `harness_list_workspaces`。无需 Tunnel、ChatGPT Dots 或真实模型。Ctrl+C 或一小时后退出。不要将令牌写入命令行或报告。

如需验证官方客户端对本机 MCP 的转发，保持示例运行，在同一源码目录另开 Bash 终端。按提示输入上一步 `mcp` 地址中的端口数字和 `tokenFile` 路径，切勿输入文件内容。下例从 GitHub 下载测试副本，已有核验过的客户端时可直接设置 `CLIENT` 并略过下载。

```bash
read -r -p 'MCP 端口数字：' PORT
read -r -p 'tokenFile 绝对路径：' MCP_TOKEN_FILE
CLIENT_DIR="$(cd "$(mktemp -d)" && pwd -P)/client"
node scripts/tunnel-download.mjs "$CLIENT_DIR"
CLIENT="$CLIENT_DIR/tunnel-client"
DOT_USE_DSH_TEST_TUNNEL_CLIENT="$CLIENT" node --test test/integration/{tunnel,installer,managed-tunnel}.test.ts
node scripts/tunnel.mjs probe "$CLIENT" "$PORT" "$MCP_TOKEN_FILE"
```

`probe` 使用客户端 `dev proxy` 和本机 Unix socket 验证 `initialize`、`tools/list`、`harness_status`，可用时检查 `events/list`。返回 `harness_status: ok` 和 `hosted: false` 表示本机转发成功。结束后清理本次下载的测试副本。未提供 `DOT_USE_DSH_TEST_TUNNEL_CLIENT` 时涉及真实客户端的测试可能跳过。安装器的联网下载测试须额外设置 `DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD=1`。本机测试不能代替对 ChatGPT Dots、真实模型或主动通知的实际验收。
