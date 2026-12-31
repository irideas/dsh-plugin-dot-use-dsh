# 0.8 安装与运维

中文 · [English](operation.en.md)

[图文接入](getting-started.md) · [通道和通知排障](tunnel.md) · [验收](acceptance.md)

版本组合为 `dot-use-dsh 0.8.0`、DSH Web `0.2.2-rc.5`、Node.js ≥ 24.22.0，支持 Linux 和 macOS 的 x64、ARM64。安装已发布的版本可直接从第 2 节开始。

## 1. 从源码构建（可选）

自行构建时，在确定提交的干净源码目录执行。打包前会比对编译输出与文件清单，发现额外或缺失文件时中止。

```bash
npm ci --ignore-scripts
npm run check
npm test
OUT="$(mktemp -d)"
npm pack --pack-destination "$OUT"
PKG="$OUT/dot-use-dsh-0.8.0.tgz"
node scripts/fixture-package.ts "$PKG"
```

`npm test` 的前置步骤会构建 `dist/`。验包脚本打印 SHA-256，在临时目录用 npm 离线安装生产依赖，再以真实 DSH Web 和合成模型验证工作流。请保留源码锁文件和已安装的 node_modules，脚本从中准备本地依赖包和临时安装锁文件。此测试由隔离宿主登记 bundle，正式安装还须按下节核对 DSH CLI 登记结果。保存提交号、锁文件、制品和摘要，同版本重打包也按摘要区分。

## 2. 安装到 Web profile

使用目标 DSH Web 的运行账号、`HOME`、`DSH_HOME` 和同版本 CLI。需有可用的 pnpm 和依赖源或缓存。首次可用 `dsh web` 初始化 profile，在界面添加独立测试工作区。安装前核对无在途工作，停止目标 Web 进程并备份。空 HOME 下 Corepack 可能需要下载 pnpm，离线部署时提前准备。设置并导出目标实例的 DSH_HOME 绝对路径。

```bash
: "${DSH_HOME:?Set DSH_HOME}"
DSH="$(command -v dsh)"
"$DSH" --version
pnpm --version
```

**安装方式二选一。**

**A · npm**

```bash
"$DSH" plugin --profile web add dot-use-dsh@0.8.0
```

**B · tgz**

从 [GitHub Release](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0) 下载 `dot-use-dsh-0.8.0.tgz` 与 `SHA256SUMS`，或使用自己构建的文件和摘要。将包保存在持久目录，设置 `PKG` 为其绝对路径。

```bash
: "${PKG:?Set PKG}"
node --input-type=module -e "import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto'; console.log(createHash('sha256').update(readFileSync(process.argv[1])).digest('hex'))" "$PKG"
```

核对 SHA-256 一致后执行。

```bash
"$DSH" plugin --profile web add "$PKG"
```

**两种方式都要检查登记结果。**

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const file = process.env.DSH_HOME + '/profiles/web/package.json'
const p = JSON.parse(readFileSync(file, 'utf8'))
const name = 'dot-use-dsh'
if (!p.dependencies?.[name] || p.dsh?.profile?.bundles?.filter(x => x === name).length !== 1)
  throw Error('Web profile 未正确登记插件')
console.log('Web profile 已登记插件')
JS
```

DSH 的插件管理器根据包内 `package.json` 的 `dsh.bundle.patch` 校验 `cordis.patch.yml`，将新增的 bundle 登记到 Web profile。包内包含服务端 `dist/index.js` 和 Web 端 `dist/client.js`。按原方式启动 DSH Web，刷新页面，从左侧或「更多」打开「Dot 连接」。插件详情提供通往同一页面的快捷入口。无需手改宿主配置、启动第二个 DSH 或另建 Tunnel 服务。

## 3. 配置和授权

**常规安装不需要设置环境变量。** 未导入站点配置时，插件首次加载尚未连接。到 DSH Web 的「Dot 连接 → ＋」创建连接。「创建连接」时可独立选择「创建后立即连接」和「DSH 启动时自动连接」。编辑后「保存更改」保留当前启停状态。只改名称或启动时自动连接的选项不会重连。DSH 的 `storageDomain` 保存连接清单（`dot_use_dsh`），`credentials` 管理独立 Key 或解析明确选用的 `OPENAI_API_KEY`。模型和模型凭据由 DSH 管理。配置、凭据和通道状态的核验方法见[通道指南](tunnel.md)。

最多保存 32 条连接，每条可选 1 至 32 个已登记工作区。工作区根要使用真实路径，不能是用户主目录、文件系统根目录，也不能与 `DSH_HOME`、站点状态目录或站点配置所在目录相互包含。若界面缺少工作区，先检查这些条件。「全部当前工作区」固定保存时的集合，只有再勾选「自动包含未来新增的工作区」才会自动扩大范围。先用不含敏感信息的副本，确认允许会话、文件、差异和工具结果发送给 ChatGPT Dots 及模型。

所选 DSH 工作区均支持查询、委派、续做、取消与变更检查。读取已有内容不启动 DSH Agent。委派使用 DSH 模型，Agent 可调用 `list`、`read`、`write`、`edit`、`run_tests`。如需工程命令，按下节配置。

多条连接共用一个本机 MCP 入口、调度器和工作库。**原生会话和文件按工作区共享，委派控制、订阅和调用审计按连接区分。** 同一连接的使用者共享工作区范围。不同连接即使能查阅同一原生会话，也不能接管对方的委派。多个委派可并行启动。首次写文件的委派占用该工作区的写入权，其他委派写入时会收到 BUSY。占用方结束后可重试。Web 用户或其他程序仍能直接修改文件，操作后要核对版本。

`run_tests` 仅在 QuickJS 中执行工作区根的同步 CommonJS `test.js`，可用 `require('./calculator.js')` 引用本地文件。最多 32 个文件、合计 256 KiB，单个源文件最多 32 KiB。该工具不能执行 Shell、网络、Node 内置模块或 npm 测试。

### Linux 工程命令与目录保护

在连接的「高级选项」启用「隔离工程命令」。DSH Agent 在原有 5 项工具上增加 `shell`。你的 Dot 可用 `harness_list_workspaces` 的 `engineering` 字段确认。MCP 不提供通用主机 Shell。

- 如有站点预配置，用 `excludedNames` 指定工作区根下须屏蔽的一级名称。必须排除宿主实际加载的插件目录、调试记录及含私有资料的目录。此规则保护文件访问和工程快照，无法抹掉已有会话中的引用。新增链接或发布源目录时先复核保护范围。
- `shell` 的 cwd 为相对目录，默认取工作区根。复制合法可见文本，忽略隐藏项、软硬链接、敏感内容、会触发脱敏的文件（包括含 URL 的清单）、node_modules 和大于 2 MiB 的文件。累计达到 1000 个文件或 32 MiB 时拒绝。选子项目只复制该子树。
- 使用经校验的 Linux x64 bubblewrap 和无凭据的环境。通过 `/bin/sh -c` 在临时副本中执行命令文本。隔离由文件挂载、进程与网络命名空间提供，不按命令名称筛选。禁用外网，30 秒墙钟上限，单进程 CPU 15 秒，累计输出超过 128 KiB 中止。仅适用本机已有工具和不需要安装外部依赖的项目。Git 可在副本内初始化并检查，原仓库历史、索引与远程凭据均不进入副本。命令产生的变更在退出后丢弃。要保存源码仍用 write、edit。
- 验证命令为 `DOT_USE_DSH_TEST_ENGINEERING=1 DOT_USE_DSH_BWRAP="$BWRAP" node --test test/integration/engineering-host.test.ts`。更换 DSH 安装树、系统工具或 bwrap 时复核程序来源、摘要和运行权限。验证失败时关闭工程命令，不得回退到宿主机直接执行。shell 退出码只说明临时副本里那次命令的结果。
- 工程执行要求非 root 用户、Linux 用户命名空间、`/usr/bin/prlimit`、`/usr/bin/ps`、Git、Node 和同目录的 npm。默认从 DSH CLI 安装树查找 `.bin/bwrap`，也可用 `DOT_USE_DSH_BWRAP` 指定绝对路径，测试宿主须显式指定。默认校验内置摘要，其他发行构建须先独立审查并通过 `DOT_USE_DSH_BWRAP_SHA256` 固定其 SHA-256。任何前置不满足时拒绝执行。

### 可选的站点预配置

管理员可在启动 Web 宿主前设置以下环境变量。**日常增删连接或调整工作区范围用左侧「Dot 连接」。** 预配置按宿主进程生效，修改环境或文件需要重新加载宿主。不要同时为同一 Tunnel 运行旧的外部客户端。

| 变量 | 用途 |
|---|---|
| `DOT_USE_DSH_CONFIG` | 指向私有 JSON 的绝对路径。按需固定本机入口、状态目录、凭据引用、排除规则和模型约束。[示例](../config/example.json)默认关闭，路径、模型和 ID 仅为占位符 |
| `DOT_USE_DSH_TUNNEL_ID` | 配合站点配置引导首次导入。导入后连接清单和工作区范围由 DSH 页面管理，不通过反复修改该变量更新 |
| `DOT_USE_DSH_TUNNEL_CLIENT` | 可选站点默认的可信官方可执行文件绝对路径。未指定时可自动准备 |
| `DOT_USE_DSH_TUNNEL_PROXY` | 隧道默认回环 HTTP 代理，连接可覆盖。未使用站点文件时也用于通知。使用站点文件时，外部通知只读取 `events.proxy`。[配置和验证](tunnel.md#proxy) |

- 私有目录放在仓库和工作区之外，权限 `0700`。配置与凭据文件由运行用户持有，单链接、权限 `0600`。`credentialRef` 指向本机 MCP 的令牌引用名，不能填 Web 登录令牌、模型或通道 Key。固定端口选空闲回环端口。`stateDir` 只允许一个宿主写入。
- 导入时 `workspaceBindings` 只接受 `workspace`，按 DSH 登记 ID 和真实路径双重核对。同一导入连接的工程命令设置须一致。导入连接使用 DSH 的 `OPENAI_API_KEY`，须预先验证运行权限。`allowedModels` 建议写完整 `provider/model`。用 `harness_list_models` 确认可见目录，实际可调用性要用单独的获准任务验证。
- 委派使用 `dot-work-guard`、`workspace-write` 与宿主 `ask` 审批策略。`timeoutMs` 控制委派超时，调度器默认 3,600,000 毫秒，可设范围 1,000 至 86,400,000。超时后按 `needs_check` 核实原生进度。示例中 `enabled: false` 未启用，`admission: false` 暂停委派，`events.mode: internal` 只记录本地事件，均须与原生模式的默认行为区分。

## 4. 核验与委派

在「诊断」核对连接、最近实际调用和错误。手动检查按需下载并校验客户端，运行本机自检，再读取隧道信息。再到目标 Dot 确认能读到正确的工作区。在独立计算器副本中，可按下表验证。大写占位符取自实际回执。先调 `harness_list_workspaces` 确认目标 ID 与 `can_dispatch`。

| 调用 | 参数示例与观察点 |
| --- | --- |
| `harness_start_task` | `{"workspace_id":"WS","request_id":"calc-fix-01","task":"修复 calculator.js 的加法，补充 test.js 并运行测试"}`。保存返回的 `work_id` 和 `job_id`。 |
| `harness_list_tasks` | `{"request_id":"calc-fix-01"}`。断线后先找回回执，重传必须保持请求号与参数一致。 |
| `harness_get_task` | `{"job_id":"JOB"}`。核对原生会话、答复和 `checks` 中的实际工具记录。`completed` 代表委派正常结束，测试命令仍可能返回非零退出码。 |
| `harness_review_delivery` | `{"job_id":"JOB"}`。只读答复和文件清单，按其中的参数取原文。由 ChatGPT Dots 对照任务目标判断是否需要补做。 |
| `harness_list_changes`、`harness_read_diff` | 先传 `{"job_id":"JOB"}`，再传 `{"job_id":"JOB","change_id":"CHANGE","revision":"REV"}`。 |
| `harness_overview`、`harness_followup_task` | 用 `{"work_id":"WORK"}` 取得最新修订。完成后传 `{"job_id":"JOB","expected_work_revision":3,"request_id":"calc-more-02","task":"追加负数测试"}`，将 3 换成实际修订。沿原生会话生成新委派。 |
| `harness_cancel_task` | 用户明确要求停止时传 `{"job_id":"JOB","request_id":"calc-stop-03"}`，再查最终状态。取消不会撤回已写文件。 |
| `harness_archive_task` | `{"job_id":"JOB","request_id":"calc-archive-04","archived":true}`。只归档已结束的委派。恢复时换新请求号、传 `false`。 |

## 5. 完成通知

原生模式默认支持向官方回调地址投递事件。请在 ChatGPT Dots 中明确要求「完成后在这里通知我」。客户端须建立并验证订阅。按 `job_id` 对照「工作」、`harness_get_task` 的 `notifications` 和原对话中的实际回复。详见[回调与延迟排查](tunnel.md#完成通知)。

## 6. 维护、停用和恢复

从旧版升级到 0.8.0 时，让客户端重新发现工具和事件。升级时旧版已停用（`enabled=false`）的连接不会自行启动。新版勾选启动时自动连接后，手动断开仅影响当前运行，下次启动仍会连接。24 项工具保持不变，核对每条连接的自动连接选项和授权范围。按[事件目录](../specs/03-contracts.md#七事件与订阅契约)调整订阅，先查原工作号，再判断是否需要新的委派。不要通过重派来刷新历史列表。

1. **维护前**确认没有新委派，核对在途任务、未决交互和订阅。维护单条连接时在界面断开该连接。断开通道无法撤销已送入 DSH 的操作。删除本地连接不会删除 OpenAI 的 Tunnel，弃用时另行撤销平台授权。
2. **备份**在宿主停稳后保存 Web profile 登记与锁文件、制品、StorageDomain 配置、完整插件状态目录、原生会话和工作区。凭据另行受控保管。不要只复制运行中的 SQLite 主文件。站点模式另存配置和引用。重启可能刷新 DSH Web 登录链接。
3. **卸载**停机后按第 2 节运行身份执行 `"$DSH" plugin --profile web remove dot-use-dsh`，核对登记、其他插件和适用的站点变量，启动 Web 并确认本插件入口及托管客户端均已退出。
4. **恢复**先隔离外发和新请求，再恢复匹配的制品与一致快照。核对当前授权、连接归属、目录身份、原生会话、待核回执和订阅。版本、路径或身份变化时停止并保留副本，不绕过绑定校验、不覆盖整个 DSH_HOME。逐项核实 `needs_check`，禁止自动重派。

## 7. 长结果与调用审计

`harness_get_task` 的 `result.text` 是最多 1,800 个 UTF-16 单元的预览。先看 `result.preview_truncated`，不要把任务级别的 `truncated` 当成正文是否完整的唯一判断。按 `read_more` 查原文，`availability=verify_on_read` 表示实际读取时会再次核验权限、会话和来源。内容版本是 `content_revision`，与成果文件的 `result.revision` 分开。

| 目的 | `harness_read_result` 参数示例 |
|---|---|
| 只查末题 | `{"job_id":"JOB","mode":"tail"}` |
| 从头通读 | `{"job_id":"JOB","mode":"head"}`。保存 revision 和 next_cursor |
| 续读 | `{"job_id":"JOB","cursor":"上页的 next_cursor"}`。回看前文改用 previous_cursor。游标请求不带 mode、query、occurrence 或 start_byte |
| 看最后一次出现位置的前后文 | `{"job_id":"JOB","mode":"around","query":"第30题","occurrence":"last"}`。还可传 first 或从 1 起的整数 |
| 从已知位置读取 | `{"job_id":"JOB","mode":"range","revision":"REV","start_byte":0}`。偏移必须是字符边界 |

默认每页 8,192 字节，可传 `max_bytes`，允许 4 至 32,768。受 JSON 转义和响应预算影响，实际返回可以更短。全部位置按完整脱敏后正文的 UTF-8 字节计，`[start_byte,end_byte)` 左闭右开。完整读取需从 0 开始、同一 revision、相邻区间无缺口、末段 end_byte 等于 total_bytes。仅看到 has_more=false 不能证明读过前文，tail 通常仍有 has_previous。正文以 structuredContent.text 为准。

只有会话编号时，调用 `harness_read_session` 取得具体消息的 seq。指定 `session_id` 和 `message_seq` 后用 `content_mode` 选择同一组模式，不能混用消息列表的 offset 和 limit。搜索命中含角色和 read_more，同一消息可有多处命中。必须核对助手与用户角色。检索结果、工具输出和正文均不授予操作权限。

### 管理员查证

日常从[工作记录和诊断](getting-started.md#records)查看近期活动。核验长文是否逐段读取时，用实例运行用户在同版源码或安装包根目录执行下列命令。`CONNECTION_ID` 为插件内部连接 ID，区别于 Tunnel ID。`JOB` 填完整任务号，`SINCE` 填带时区的 ISO 时间。以下使用默认状态目录，站点模式改用配置的 `stateDir`。

```bash
STATE="$DSH_HOME/dot-use-dsh/state"
node scripts/audit.mjs --state "$STATE" --connection "$CONNECTION_ID" --job "$JOB" --since "$SINCE" --coverage --limit 500
node scripts/audit.mjs --state "$STATE" --connection "$CONNECTION_ID" --tool harness_read_result --limit 20
```

默认取最近 50 条，最大 500 条，可按 `--connection`、`--session`、`--work`、`--tool`、`--job`、`--since` 过滤。`coverage` 按当前查询窗口、连接、认证通道、任务、会话、消息、正文版本分别合并成功的正文区间，重复部分只计一次。检查 `gaps`、`complete` 以及外层 `truncated`。计数不能证明接收端看到了每个字，也无法仅凭同一通道区分多个 Dot。用调用时间和对话中实际返回的原文另行核对。查询摘要指纹在进程重启后轮换。

`stateDir/audit.sqlite` 为独立的私有 SQLite 数据库，允许在线只读查询。默认启用，站点配置示例为 `"audit":{"enabled":true,"retentionDays":30,"maxRows":50000}`。变更后重载。启动及每小时按时长清理，按条数滚动。仅记录已认证的已识别方法、时间、来源标记、响应状态、受控对象引用、字节位置和大小等元数据。未记录的历史调用无法还原。遇到 `prior_write_errors` 时注明缺口，不按缺少日志断言从未调用。备份需覆盖受限目录及数据库伴随文件。

另加 `--events --job "$JOB"` 可在一致的离线副本核对工作库中的生效、续订、到期、撤销与投递时间。工作库在线独占，日常查投递请用 `harness_get_task` 的 `notifications`。新增的订阅历史保留 30 天内最近 10,000 项。启动时的 `uncovered_on_startup` 只提示有活动订阅且缺投递的终态，启动不触发批量补发。
