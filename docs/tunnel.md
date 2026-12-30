# 通道、通知与故障排查

[图文接入](getting-started.md) · [创建 Tunnel](openai/create-tunnel.md) · [运行密钥](openai/create-runtime-key.md) · [连接 ChatGPT](openai/configure-chatgpt.md)

## 托管连接怎样运行

DSH Web 中的「保存并连接」会让插件在 **DSH 所在主机** 准备官方 [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23)。首次自动获取需要访问 GitHub Releases，并有 `/usr/bin/curl`、`/usr/bin/unzip`。插件按系统和 CPU 选择 ZIP，分别校验压缩包和可执行文件的固定 SHA-256，后续连接可复用已校验的程序。

离线部署可在「高级选项 → 已安装的客户端路径」填写该版本对应平台的官方可执行文件绝对路径。文件及父目录须由运行用户或 root 持有，不允许组或其他人写入。不要使用链接、重打包程序或未核验的其他版本。安装路径应在授权工作区之外。即使已从本地安装，使用通道仍需连接 OpenAI。

运行时临时材料保存在 `$DSH_HOME/dot-use-dsh/run/` 的私有子目录，按进程清理。该目录限运行账号访问，不应纳入备份、版本控制或工作区。

- **一条连接一个客户端**。DSH 通过 `ctx.subprocess` 分别托管进程。各进程持有独立的临时配置、运行凭据引用和内部认证材料。客户端主动连接 OpenAI，把对应通道请求转给同一个回环 MCP 入口。内部令牌用于确认连接身份，独立于 DSH 登录和模型 Key。
- **每个 Tunnel 只使用一个管理方**。切换到托管方式前，停用原先独立启动的同一 Tunnel 客户端。可以同时启用多个不同 Tunnel。断开其中一条连接时，只回收对应客户端。不要用进程名批量停止。
- **分别核对三条网络路径**。单条连接的「隧道 HTTP 代理」只处理客户端相关流量，支持 `http://127.0.0.1:端口`。站点可用 `DOT_USE_DSH_TUNNEL_PROXY` 设置默认代理和官方事件出站代理。模型流量由 DSH 自行配置。不要为联通测试暴露 MCP 端口或分享 DSH 登录链接。

## 按顺序定位失败位置

| 观察点 | 可以确认什么 | 失败时先查 |
|---|---|---|
| 连接页显示已有 Key 来源 | DSH 检测到凭据来源 | 确认所选来源能解析。建议使用同组织的连接专用 Key，授予 Tunnels Read 和 Use。明确选择复用时才解析 DSH 的 `OPENAI_API_KEY` |
| 本机检查 `doctor` | 配置和本机入口可达 | 核对客户端路径、文件权限及 DSH 运行环境。本机 HTTP 401 也可能表示端口可达，仍需核验工具调用 |
| 远端读取目标 Tunnel | 指定凭据具有读取目标元数据的能力 | 401 查密钥，403 查权限，404 查组织及 ID，429 查限流。可读不保证已获 Use |
| 客户端 `ready` | 受管客户端的本地 `/readyz` 返回 HTTP 200 | 核对出站代理、通道运行授权、同 ID 的旧进程和诊断错误码 |
| Dot 能列出授权工作区 | 真实工具发现、请求转发及认证生效 | 核对 ChatGPT 工作区、插件安装授权、Tunnel 与 `main` 通道、所选工作区及近期调用 |
| 委派正常结束 | DSH 能在目标工作区使用对应模型 | 核对委派受理状态、可用模型、提供方凭据和原生会话回执。检查通道不会自动调用模型 |
| Dot 主动汇报 | 指定会话收到实际结果 | 核对下节的订阅、投递和会话证据 |

托管客户端持续探测就绪状态。连续约 60 秒未就绪或进程意外退出时，尝试回收并重连，重试等待从 1 秒递增至最多 60 秒。配置、凭据、子进程能力或健康文件不符合要求时，先排除具体故障。出现 `TUNNEL_STOP_UNCONFIRMED` 时应核实原进程已退出，避免另起实例竞争。连接重试不会重新委派任务。

官方参考见 [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)、[客户端权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)和[配置](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md)。

## 完成通知

原生模式默认支持[官方事件回调](https://developers.openai.com/plugins/build/mcp-events)，仅允许 `connectors.api.openai.com`。通知由 DSH 主机另行发起 HTTPS 请求。**通道已连接也需要 Dot 为工作建立订阅**。多任务要求分别汇报时，应为每项委派指定 `job_id`。只按工作号订阅时，终态补发仅核对最近受理的一次委派。

1. **核对订阅**。完成、失败、取消分别对应 `work.completed`、`work.failed`、`work.cancelled`。通过通知投递诊断或 `harness_get_task` 返回的 `notifications` 查看实际记录。`requested_at`、`verified_at`、`activated_at` 和 `renewed_at` 分别记录申请、回调验证、生效和续订。短期内可复用已验证的回调。
2. **核对时序**。已有匹配订阅的正常投递标记为 `live`。订阅晚于任务完成时，可按原事件补发，标记为 `catch_up`。检查事件发生、入队、发送尝试与接收时间。重启不会批量补发历史事件。
3. **核对送达**。2xx 只证明平台已接收。按同一连接、任务号和事件编号核对 Dot 对话中的主动消息。收到重复回调时按事件编号去重。未看到消息时先查订阅、出站网络和平台处理情况，避免再次执行原操作。

## 本机隔离试用

下列步骤供源码开发和诊断使用。**正常接入无需运行这些脚本。** 使用非敏感数据，执行前确认 npm 依赖可从受控来源获取。

```bash
npm ci --ignore-scripts
npm run build
npm run fixture
```

脚本启动独立的 DSH Web、临时计算器工作区和合成模型，输出本机 MCP 地址与令牌文件路径。本机 MCP 客户端选择 Streamable HTTP，用文件内容作 Bearer 令牌，调用 `harness_status` 和 `harness_list_workspaces`。无需 Tunnel、Dot 或真实模型。Ctrl+C 或一小时后退出。不要将令牌写入命令行或报告。

如需复现官方客户端对本机 MCP 的转发，在源码目录另开终端。可将 `CLIENT` 指向已核验的官方可执行文件，或按下面前三行独立下载测试副本。`PORT` 与 `MCP_TOKEN_FILE` 取自当前 fixture 的 MCP 地址和令牌路径。

```bash
CLIENT_DIR="$(mktemp -d)/client"
node scripts/tunnel-download.mjs "$CLIENT_DIR"
CLIENT="$CLIENT_DIR/tunnel-client"
DOT_USE_DSH_TEST_TUNNEL_CLIENT="$CLIENT" node --test test/integration/{tunnel,installer,managed-tunnel}.test.ts
node scripts/tunnel.mjs probe "$CLIENT" "$PORT" "$MCP_TOKEN_FILE"
```

`probe` 使用客户端 `dev proxy` 和本机 Unix socket 验证 `initialize`、`tools/list`、`harness_status`，可用时检查 `events/list`。`hosted: false` 代表本机试验。未提供 `DOT_USE_DSH_TEST_TUNNEL_CLIENT` 时涉及真实客户端的测试可能跳过。安装器的联网下载测试须额外设置 `DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD=1`。本机测试不能代替真实 Dot、模型或主动通知验收。
