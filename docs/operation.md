# 安装与运维

中文 · [English](operation.en.md)

`dot-use-dsh 0.8.2` 适配 DSH Web `0.2.2-rc.5`，要求 Node.js ≥ 24.22.0，支持 Linux 和 macOS 的 x64、arm64。首次试用见[接入教程](getting-started.md)。已有 DSH Web 可直接[安装发布版](#install)。运行边界见[运行与维护](../specs/06-operations.md)。

## 1. 从源码构建（可选）

在 0.8.2 的干净源码副本中构建。将 `OUT` 设为仓库外的新目录绝对路径。

```bash
(
  set -e
  mkdir -p "${OUT:?Set OUT}"
  npm ci --include=dev --ignore-scripts
  npm run check
  npm test
  npm pack --pack-destination "$OUT"
  node scripts/fixture-package.ts "$OUT/dot-use-dsh-0.8.2.tgz"
)
```

验包脚本依据锁文件和已安装的依赖，在临时目录离线安装并运行 DSH Web。保存提交号、锁文件、安装包及脚本输出的 SHA-256。

<a id="install"></a>

## 2. 安装到 Web profile

使用目标实例的账号、`HOME` 和 CLI，导出 `DSH_HOME` 的绝对路径。准备好 pnpm 和依赖源或缓存。等在途委派结束，停止 Web 并[备份](#6-维护停用和恢复)。

```bash
export DSH_HOME="${DSH_HOME:?Set DSH_HOME}"
node --version
dsh --version
pnpm --version
```

**从 npm 安装**，执行 `dsh plugin --profile web add dot-use-dsh@0.8.2`。

**从 tgz 安装**，使用自建包或[发布包与 SHA256SUMS](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.2)。将 `PKG` 设为持久目录下的安装包绝对路径，`SHA256` 设为预期摘要。以下命令仅在摘要匹配时安装。

```bash
node --input-type=module - "${PKG:?Set PKG}" "${SHA256:?Set SHA256}" <<'JS' &&
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const [, , file, expected] = process.argv
if (createHash('sha256').update(readFileSync(file)).digest('hex') !== expected)
  throw Error('SHA-256 mismatch')
JS
dsh plugin --profile web add "$PKG"
```

两种方式任选其一。检查实际安装版本和 Web profile 的登记。以下检查针对准备启用的插件。升级前已禁用的插件可能仍未启用，先在插件管理中核对。

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const dir = process.env.DSH_HOME + '/profiles/web'
const manifest = path => JSON.parse(readFileSync(path, 'utf8'))
const p = manifest(dir + '/package.json')
const name = 'dot-use-dsh'
if (!p.dependencies?.[name] || p.dsh?.profile?.bundles?.filter(x => x === name).length !== 1)
  throw Error('Check Web profile registration')
const installed = manifest(dir + '/node_modules/' + name + '/package.json')
if (installed.name !== name || installed.version !== '0.8.2') throw Error('Unexpected plugin version')
console.log(installed.name, installed.version)
JS
```

按原方式启动 DSH Web，刷新页面，从侧栏或「更多」打开「Dot 连接」。

## 3. 配置和授权

常规安装直接在「Dot 连接 → ＋」添加连接。DSH 的 `storageDomain` 保存连接清单，`credentials` 保存独立 Key 或解析明确选用的 `OPENAI_API_KEY`。模型及其凭据由 DSH 管理。

- **生命周期**。「创建后立即连接」控制本次启动，「DSH 启动时自动连接」控制以后启动。保存编辑保留当前启停状态。只改名称或自动连接选项时，运行中的客户端保持连接。
- **授权范围**。最多 32 条连接，每条选择 1–32 个已登记工作区。「全部当前工作区」固定当前集合。勾选自动包含未来工作区才会扩大授权。只开放允许将会话、文件、差异和工具结果发送给客户端及模型的工作区。
- **历史工作**。工作、成果和通知按当前授权范围显示。同一连接重新授权原工作区后可查历史。仅使用相同目录名或重建同名连接不能恢复原绑定。诊断调用记录只显示调用时授权范围和当前范围完全一致的记录。
- **目录**。工作区使用真实路径，排除文件系统根目录和用户主目录。工作区之间，以及与 `DSH_HOME`、站点状态目录、站点配置所在目录之间，均须避免重叠。站点配置可用 `excludedNames` 屏蔽工作区根下的插件目录、调试记录等一级名称。另行检查历史会话中的引用。
- **共享和并发**。原生会话与文件按工作区共享，委派控制、订阅和调用审计按连接隔离。并行委派中，首个写入者持有该工作区的写入权至结束。遇到 `BUSY`，等写入者结束后先核对最新文件再重试。

委派采用 `dot-work-guard`、`workspace-write` 和宿主 `ask` 审批策略。DSH Agent 使用 `ask_user_question`、`list`、`read`、`write`、`edit` 和 `run_tests`。后者在 QuickJS 中运行根目录的同步 CommonJS `test.js`，支持 `require('./calculator.js')` 形式的本地依赖。上限为 32 个文件、每个 32 KiB、合计 256 KiB。

### Linux 工程命令与目录保护

Linux x64 主机可在「高级选项」启用隔离的 `shell`。要求非 root 账号、用户命名空间、`/usr/bin/prlimit`、`/usr/bin/ps`、Git、Node 和与 Node 同目录的 npm。

1. 使用 DSH CLI 安装树的 `.bin/bwrap` 或用 `DOT_USE_DSH_BWRAP` 指定绝对路径。默认校验内置摘要。其他构建需独立审查后用 `DOT_USE_DSH_BWRAP_SHA256` 固定摘要。
2. 在已安装开发依赖的同版源码根目录，将 `BWRAP` 设为经核验的可执行文件绝对路径。它必须由 root 持有，不得为符号链接、带 setuid/setgid 或允许组及其他账号写入。更换 DSH、系统工具或 bubblewrap 后重新验证。测试跳过或失败时保持关闭。

```bash
DOT_USE_DSH_TEST_ENGINEERING=1 DOT_USE_DSH_BWRAP="${BWRAP:?Set BWRAP}" node --test test/integration/engineering-host.test.ts
```

`cwd` 相对于工作区根。临时副本只含所选子树内符合访问规则的文本，跳过隐藏项、链接、`node_modules`、需脱敏或超过 2 MiB 的文件。达到 1,000 个文件或 32 MiB 时拒绝执行。

命令在无外网、无宿主凭据的副本内通过 `/bin/sh -c` 执行。限时 30 秒，单进程 CPU 15 秒，合计输出上限 128 KiB。退出码只对应本次副本。退出后丢弃副本，持久修改用 `write`、`edit`。

### 可选的站点预配置

| 宿主启动环境 | 工作方式 |
|---|---|
| 以下两个变量均未设置 | Web 页面管理连接 |
| 同时设置 `DOT_USE_DSH_CONFIG` 和 `DOT_USE_DSH_TUNNEL_ID` | Web 托管，首次无已存清单时导入站点连接。保留两项设置，后续在页面修改清单 |
| 仅设置 `DOT_USE_DSH_CONFIG` | 独立 MCP 服务，使用文件配置，停用 Web 连接管理接口 |

`DOT_USE_DSH_CONFIG` 指向私有 JSON 绝对路径。[示例](../config/example.json)默认关闭。按实际值填写后设置 `enabled: true`，允许委派时设置 `admission: true`。修改站点文件或启动环境后重启宿主。

- 配置与凭据放在仓库及工作区之外。运行账号持有目录（0700）和单链接文件（0600）。`credentialRef` 填独立的本机 MCP 令牌环境变量名。该变量可用 `file:/绝对路径` 引用令牌文件。为每个宿主单独分配 `stateDir` 和空闲回环端口。
- 导入的 `workspaceBindings` 使用 `kind: workspace`，ID 和真实路径与 DSH 登记一致，各项 `engineering` 一致。导入使用 DSH 的 `OPENAI_API_KEY`，先核对通道权限。`allowedModels` 建议填写完整的 `provider/model`。
- 调度器 `timeoutMs` 默认 3,600,000，范围 1,000–86,400,000 毫秒。超时进入 `needs_check`，先核实原生进度。

## 4. 核验与委派

从目标客户端列出工作区，确认 ID、`can_dispatch` 和 `engineering`。获准后在测试工作区派发短任务，记录 `request_id`、`work_id` 和 `job_id`。断线后按原请求号找回回执。完成后核对成果版本与测试退出码。详见[工具和请求契约](../specs/03-mcp.md)。

## 5. 完成通知

按委派号核对订阅、投递和原对话中的汇报。配置及排障见[代理](tunnel.md#proxy)和[完成通知](tunnel.md#完成通知)。

## 6. 维护、停用和恢复

- **备份**。暂停新委派，核对在途任务、待处理交互及订阅。宿主停稳后保存 Web profile、锁文件、制品、连接配置、完整状态目录、原生会话和工作区。凭据另行保管，排除临时运行目录。
- **升级**。备份后按[安装步骤](#install)为同一 Web profile 添加目标版本，保留原有配置、连接清单和数据。重启后核对版本、连接范围、自动连接选项和在途记录，再从目标客户端重新发现工具与事件。迁移时旧版停用的连接保持停止。
- **停用**。在「设置」中关闭自动连接并保存，再断开目标连接。仅手动断开只影响本次运行。在途委派和既有订阅可能继续运行。永久停用时另行撤销平台授权。卸载前停机，执行 `dsh plugin --profile web remove dot-use-dsh`，重启后核对其他插件。
- **恢复**。先隔离新请求及外发，保留升级后新增的记录，再恢复匹配的制品、插件登记和一致快照。核对目录身份、授权、会话与订阅。保留绑定异常的副本，逐项处理 `needs_check`，避免重复派发。

## 7. 长结果与调用审计

`harness_get_task` 的 `result.text` 预览最多 1,800 个 UTF-16 单元。查看 `result.preview_truncated` 和 `result.read_more`。用 `harness_read_result` 读取原文，核对正文版本 `result.content_revision`。

| 用途 | 除 `job_id` 外的参数 |
|---|---|
| 通读 | 首次 `mode: head`，后续只传 `cursor`，取上页的 `next_cursor` |
| 看末尾或前文 | `mode: tail`，或将 `previous_cursor` 用作 `cursor` |
| 定位 | `mode: around` 配 `query` 和 `occurrence`（`first`、`last` 或从 1 起的整数） |
| 按位置读取 | `mode: range` 配 `revision` 和字符边界上的 `start_byte` |

默认每页 8,192 字节，`max_bytes` 可设 4–32,768。按脱敏后 UTF-8 字节核对同一 `revision` 的 `[start_byte,end_byte)`，从 0 连续覆盖至 `total_bytes`。只读尾页也会返回 `has_more=false`。只有会话号时，用 `harness_read_session` 找到目标消息的 `seq`，再以它作为 `message_seq`，配合 `content_mode` 分页。

### 管理员查证

用实例运行账号在同版源码或安装包根目录执行。`CONNECTION_ID` 填插件内部连接号，`JOB` 填完整委派号，`SINCE` 填带时区的 ISO 时间。将 `STATE` 设为 `$DSH_HOME/dot-use-dsh/state`，有站点配置时改用实际 `stateDir`。

```bash
node scripts/audit.mjs --state "${STATE:?Set STATE}" \
  --connection "${CONNECTION_ID:?Set CONNECTION_ID}" --job "${JOB:?Set JOB}" \
  --since "${SINCE:?Set SINCE}" --coverage --limit 500
```

`audit.sqlite` 支持在线只读查询。默认取 50 条，上限 500 条，还可按 `--session`、`--work` 或 `--tool` 筛选。`coverage` 按连接、认证通道、委派、会话、消息和版本合并成功返回的区间。检查 `gaps`、`complete`、`truncated` 和 `prior_write_errors`。确认具体客户端实际收到的内容还需对照其回复。

调用审计默认启用，`audit.retentionDays` 默认 30，`audit.maxRows` 默认 50,000。订阅历史保留 30 天内最近 10,000 项。查投递时，在线使用 `harness_get_task` 的 `notifications`，离线查证时将 `STATE` 指向同时含 `audit.sqlite` 和 `journal.sqlite` 的一致副本，再在上述命令加 `--events`。
