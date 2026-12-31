# 通道、通知与故障排查

中文 · [English](tunnel.en.md)

[创建 Tunnel](openai/create-tunnel.md) · [运行密钥](openai/create-runtime-key.md) · [连接 ChatGPT](openai/configure-chatgpt.md) · [代理配置](#proxy) · [完成通知](#完成通知)

在「Dot 连接」选定连接，打开「诊断 → 技术详情与诊断摘要」。对照版本、授权范围、客户端校验、上次手检与实际调用。展开失败记录可查看错误码、处理建议及关联工作。分享前核对页面显示的脱敏摘要。

![诊断摘要和工具清单](screenshots/diagnostics.png)

## 托管连接怎样运行

每条运行中的连接由一个 [tunnel-client v0.0.23](https://github.com/openai/tunnel-client/releases/tag/v0.0.23) 主动连接 OpenAI，把请求转发到 DSH 主机的回环 MCP 入口。连接各用独立的内部令牌。接管已有 Tunnel 前先停用同一 ID 的旧客户端。

- **自动安装**。连接或手动检查时按需从 GitHub Releases 下载。主机需有 `/usr/bin/curl` 和 `/usr/bin/unzip`。插件分别校验 ZIP 和可执行文件的 SHA-256，后续复用已校验的程序。
- **使用现有程序**。在「高级选项 → 已安装的客户端路径」填写对应平台和版本的官方程序绝对路径，或设置部署默认值 `DOT_USE_DSH_TUNNEL_CLIENT`。路径须位于所有合格工作区外。使用真实目录和单链接文件，文件及父目录由运行用户或 root 持有，禁止组或其他用户写入。
- **临时凭据**。`$DSH_HOME/dot-use-dsh/run/` 下的进程目录仅限运行账号访问。将其排除在备份、版本控制和工作区之外。

<a id="proxy"></a>

## 直连和代理怎么选

从 **DSH 主机** 分别判断各目标服务是否可达，并遵循部署策略。到「设置」核对「隧道出口配置」和「通知回调配置」的来源，再用实际请求验证。

| 请求 | 生效顺序 |
|---|---|
| 隧道运行和信息查询 | 单连接设置 → `DOT_USE_DSH_TUNNEL_PROXY` → 直连。通用 `HTTP_PROXY`、`HTTPS_PROXY` 不参与选择 |
| 首次自动下载 | 优先使用上述连接或部署代理。两者均未设置时，下载程序读取常规代理和 `NO_PROXY` 环境变量 |
| 通知回调 | 未配置站点文件时使用部署默认代理，未设置则直连。使用站点文件时，`events.mode: probe` 只读取 `events.proxy`，省略则直连。内部模式或未配置事件时只记录本地事件 |
| 模型请求 | 由 DSH 的模型提供方和运行环境配置 |

代理须在 DSH 主机上支持 HTTP CONNECT，格式为 `http://127.0.0.1:PORT`。将 `PORT` 替换为实际代理端口，和 MCP 监听端口分开。代理失败时不会自动切换为直连。

- **单条连接**。在「编辑连接 → 高级选项 → 隧道 HTTP 代理」填写地址并保存。清空后恢复部署默认值。该字段仅影响隧道和客户端下载。
- **部署默认值**。在启动 DSH Web 的环境设置 `DOT_USE_DSH_TUNNEL_PROXY`。下例适用于手动启动且已停止的实例，先将 `PROXY_PORT` 设为代理端口。服务管理器启动的实例在对应服务中配置，避免另起宿主。取消默认代理用 `unset DOT_USE_DSH_TUNNEL_PROXY`，不要赋空字符串。

```bash
export DOT_USE_DSH_TUNNEL_PROXY="http://127.0.0.1:${PROXY_PORT:?Set PROXY_PORT}"
dsh web
```

- **systemd**。在目标单元的 `[Service]` 设置 `Environment=DOT_USE_DSH_TUNNEL_PROXY=http://127.0.0.1:PORT`，替换端口后执行 `systemctl daemon-reload`，待工作结束再由管理员重启目标服务。
- **站点回调**。按[站点预配置](operation.md#可选的站点预配置)选择启动方式。在现有 `events` 中保留 `mode: probe`、独立的 `keyRef` 和 `callbackHosts`，按需增删 `proxy` 后重启宿主。密钥引用应解析为 32 字节的十六进制编码值。仅当启用 `events.proxy` 且 `callbackHosts` 只含 `connectors.api.openai.com` 时，可按策略设置 `events.dns: google-doh`，经代理向 Google 查询该域名。

## 按顺序定位失败位置

| 现象 | 下一步 |
|---|---|
| 客户端安装失败 | 核对下载路径、平台、文件权限和校验结果。网络恢复后重试下载，或指定已安装的客户端 |
| 读取 Tunnel 失败 | 401 查所选密钥，403 查组织、项目和 Tunnels 权限，404 查组织与 Tunnel ID，429 稍后重试。运行需 Read 和 Use 两项权限 |
| 客户端未就绪 | 检查运行出口、Use 权限和同 ID 的旧进程。`ready` 取自客户端本地 `/readyz` 的 HTTP 200 |
| 手检通过，客户端无工具 | 手检可按需安装客户端、执行本机自检并读取隧道信息。核对 ChatGPT 工作区授权、Tunnel 与 `main` 通道，再从目标客户端调用 `harness_list_workspaces`，对照返回范围与调用时间 |
| 工作区缺失或超限 | 在「编辑连接」刷新工作区列表，核对[目录与授权范围](operation.md#3-配置和授权)。刷新保留草稿，手选范围须主动添加新项。自动扩展超限保留原范围 |
| HTTP 200，工具失败 | 展开记录核对 RPC 或工具错误码、请求参数和权限。按原请求号查 `harness_list_tasks`，再按委派号查 `harness_get_task`，避免重复提交 |
| 可以查询，无法委派 | 查看 `can_dispatch`、模型目录、提供方凭据与原生会话。用获准的短任务核对模型调用 |

连续约 60 秒未就绪或意外退出时，插件会尝试回收客户端并重连，重试间隔从 1 秒加倍至最多 60 秒。遇到 `TUNNEL_STOP_UNCONFIRMED`，先确认旧进程已退出。

[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [客户端权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md) · [客户端配置](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md)

## 完成通知

客户端订阅后，DSH 通过独立的 [HTTPS 回调](https://developers.openai.com/plugins/build/mcp-events)发送事件。默认托管模式仅允许 `connectors.api.openai.com`。在「通知」按委派号查看[订阅、投递与回执](../specs/03-mcp.md#receipts)，或查 `harness_get_task` 的 `notifications`。「执行过程」列出内部进度。

![订阅生效、投递和回执](screenshots/delivery.png)

1. **没有投递记录**。核对 `events/subscribe` 的事件、`workspace_id` 和 `work_id`。完成、失败和取消分别订阅 `work.completed`、`work.failed`、`work.cancelled`。逐项通知需指定 `job_id`。晚到的终态订阅若省略它，只核对最近受理的委派。
2. **验证或投递失败**。按申请、验证、生效、到期和重试时间排查。`dns_failed` 查 DNS，`invalid_address` 查解析结果是否全为公网地址，`proxy_failed` 查 CONNECT，`challenge_failed` 查接收端验证响应。即使使用代理，默认仍由 DSH 主机解析回调域名。妥善保管回调 URL 和签名材料。
3. **平台已接收，未见汇报**。`live` 为正常投递，`catch_up` 为补发。用 `at_match` 核对入队时的订阅，另查当前状态。`received` 表示 OpenAI 已接收回调，客户端回执记录后续处理。主动汇报以原对话实际出现的消息为准。

## 本机隔离试用

在独立源码副本运行以下命令，启动临时 DSH Web、测试工作区和合成模型。

```bash
npm ci --include=dev --ignore-scripts && npm run build && npm run fixture
```

本机 MCP 客户端选择 Streamable HTTP，使用输出的 `mcp` 地址，从 `tokenFile` 读取 Bearer 令牌。调用 `harness_status` 和 `harness_list_workspaces`。按 Ctrl+C 退出，最长运行一小时。

若需验证官方客户端的本机转发，保持示例运行，在同一目录另开 Bash 终端。已有校验过的程序时将 `CLIENT` 设为程序绝对路径，否则下例会联网下载。按提示输入端口和令牌文件路径，保留令牌内容在文件内。

```bash
if [ -z "${CLIENT:-}" ]; then
  CLIENT_DIR="$(cd "$(mktemp -d)" && pwd -P)/client"
  node scripts/tunnel-download.mjs "$CLIENT_DIR" && CLIENT="$CLIENT_DIR/tunnel-client"
fi
read -r -p 'MCP 端口数字：' PORT
read -r -p 'tokenFile 绝对路径：' MCP_TOKEN_FILE
DOT_USE_DSH_TEST_TUNNEL_CLIENT="${CLIENT:?Set CLIENT}" \
  node --test test/integration/{tunnel,installer,managed-tunnel}.test.ts &&
  node scripts/tunnel.mjs probe "$CLIENT" "$PORT" "$MCP_TOKEN_FILE"
```

`probe` 通过客户端 `dev proxy` 和 Unix socket 验证本机转发。成功时返回 `harness_status: ok`、`hosted: false`，仍需另验托管通道和事件回调。独立的联网下载测试由 `DOT_USE_DSH_TEST_TUNNEL_DOWNLOAD=1` 启用。结束后清理本次下载的副本。
