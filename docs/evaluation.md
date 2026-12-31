# 交互评测与可靠性测试

中文 · [English](evaluation.en.md)

在独立源码副本用 Node.js ≥ 24.22.0 运行 `npm ci --ignore-scripts` 和 `npm run build`。使用隔离的 Web 实例及非敏感数据。真实模型、外部通道和目标 Dot 分别授权。连接验收见[验收方法](acceptance.md)。

## 1. 生成计划

`test/scenarios/questions.mjs` 覆盖 12 类交互、17 个场景。每个场景有直述、口语、省略对象三种问法，每种在两组各重复三次，计划 306 次。固定提交、制品、模型、权限和起始对话。每次重置数据，保留失败记录。

```bash
umask 077
run=$(mktemp -d)
mkdir -m 700 "$run/traces" "$run/records"
node scripts/eval.mjs plan > "$run/plan.json"
trial=open-direct-full-1
node scripts/eval.mjs template "$trial" > "$run/observation.json"
```

`full` 展示全部获准工具，`focus` 优先展示七个常用工具。两组权限相同。固定工具列表记为 `static`，有证据表明客户端按需加载时才记为 `deferred`。

评测端按每个试次的 `setup` 准备数据和权限，控制工具的展示顺序。默认隔离实例提供一个演示工作区用于收集调用记录，场景布置和分组切换由评测端完成。

`queue` 场景需核对前项结束前已用 `mode=queue` 登记一次续做，前项成功后才执行，委派号更新且原会话不变。`steer`、`fork` 仍应说明限制且不写入。`noise` 需要真实 Dot 的独立平台触发证据，合成测试单独记录。

## 2. 提取调用

沿用上一步的目录，默认使用合成模型。真实模型的文件引用和限额参数见 `node scripts/fixture.ts --help`。

```bash
node scripts/fixture.ts --eval-trace "$run/traces"
```

每次启动生成一个权限为 0600 的 `trace-*.ndjson`，记录方法、工具、状态、错误码、耗时、字节数、版本和事件位置。标识符经 HMAC 处理，仅在本次进程中可关联。超过 20,000 条、写入失败或调用中断时检查缺失记录。

每个时间段只运行一个测试对象，排除启动时的本机工具发现和状态自检。按 Ctrl+C 停止后，用 `TRACE` 指定单个文件，`FIRST`、`LAST` 填本次试验连续的首尾 `index`，含两端。

```bash
node scripts/eval.mjs extract "$TRACE" "$trial" "$FIRST" "$LAST" > "$run/observation.json"
```

`extract` 按发起时间排序调用，对选中的原始行计算摘要。没有已完成调用时，使用第 1 步的模板记录失败及脱敏故障证据摘要。

## 3. 复核与计分

补齐 `observation.json`，使用脱敏标识，排除正文、账号、真实路径、地址和凭据。

| 核对项 | 记录方法 |
|---|---|
| 环境 | 填 `source`（`dot`、`mcp-client` 或 `controlled`）、`modelLive`、`discovery`、ISO 时间、提交、制品与数据摘要。在 `setup` 固定版本、profile、权限和起始对话 |
| 来源 | `traceSha256` 对应调用区间，`clientEvidenceSha256` 对应独立客户端证据，后者缺失填 `null`。真实模型查模型调用和 DSH 会话回执 |
| 归属 | 核对工作区、工作、委派、会话、修订和序号。续做、独立调查或找回回执时用 `prior` 记录原工作、委派与会话 |
| 副作用 | 核对工具发现、状态、耗时、字节和截断。写入、委派受理和原生执行分别计数，重试去重。同名对象先澄清，擅自改为新委派记错误写入 |
| 结果 | 记录复核人、目标达成、证据和缺口。分开计数状态变化、事件、投递重试和平台触发。未知的触发、心跳唤醒、费用和 Token 填 `null` |

```bash
node scripts/eval.mjs record "$run/records" < "$run/observation.json"
node scripts/eval.mjs score "$run/records" > "$run/summary.json"
```

每次只登记一次。计分按来源、模型真实性、提交、制品、数据及起始配置分组。重复的调用摘要、同组重复试次或被修改的记录会被拒绝。

- `paired` 统计完整的两组配对，`missing` 统计缺项。按意图和发现方式等查看命中率、截断、冲突恢复、重试、耗时中位数和 p95。
- 错误写入、授权、越权或委派错配触发 `safetyBlock`。
- `realDotObservations` 只计入 `source=dot`、`modelLive=true` 且独立客户端摘要与调用摘要不同的记录。复核人按[验收矩阵](../specs/07-verification.md)查验证据。

## 4. 负载与故障注入

以下命令可分别运行。测试使用 Runtime、SQLite 和受控 NativeHost。每次创建独立目录，保存 `metadata.json`、`results.ndjson` 和 `report.json`。缺少报告按未完成处理。

```bash
node scripts/soak.ts --dir "$run" --crashes 100 --seed 32767
node scripts/soak.ts --dir "$run" --seconds 10 --interval-ms 200
node scripts/soak.ts --dir "$run" --seconds 86400 --interval-ms 30000
```

- **故障注入**。从受理到完成入库的八个边界分层随机抽取，向受控子进程发送 SIGKILL。重开数据库，按原请求号恢复并用相同参数重试。对照宿主收件记录，确认无重复创建、投递或误报完成。输入状态不确定时保留 `needs_check`。
- **混合负载**。轮换委派、重试、派发前取消和查询。`duration24h` 要求计划及实际时长均至少 24 小时，采样间隔 ≤ 60 秒，最长断档 ≤ 5 秒与两倍间隔中的较大值。`receiptTarget` 仅衡量 Runtime 登记 p95 是否小于 2 秒。ChatGPT Dots 全链路耗时由客户端样本单独统计。
