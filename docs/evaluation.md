# 0.7 交互评测与可靠性测试

中文 · [English](evaluation.en.md)

本页供源码开发者复现实验，评测脚本随源码提供。安装者按[图文教程](getting-started.md)和[验收方法](acceptance.md)检查真实连接。下列数字为计划样本及判断标准，实际结果另行登记。

准备 Node.js ≥ 24.22.0，执行 `npm ci --ignore-scripts` 和 `npm run build`。使用独立 Web 实例和非敏感副本。真实模型、私有通道和目标 Dot 须分别授权。

## 1. 固定问法

`test/scenarios/questions.mjs` 包含 12 类交互、17 个场景。每个场景有直述、口语和省略对象三种表达，每种在两组各重复三次，共 306 个样本。固定提交、制品、模型、权限和起始对话，每次从同一数据集创建干净副本。失败的尝试也要登记。

```bash
umask 077
run=$(mktemp -d)
mkdir -m 700 "$run/traces" "$run/records"
node scripts/eval.mjs plan > "$run/plan.json"
node scripts/eval.mjs template open-direct-full-1 > "$run/observation.json"
```

**两组使用相同底层权限。** `full` 展示全部获准工具，`focus` 优先展示七个常用工具。另记实际发现方式。只有能证明客户端会按需加载时才填 `deferred`，只有固定列表时填 `static`。同名工作先澄清。把不支持的排队、纠偏或分叉请求擅自转成新委派计为错误写入。

## 2. 捕获实际调用

在同一终端执行，沿用上一步的私有目录。默认使用合成模型。真实模型的文件引用和限额参数见 `node scripts/fixture.ts --help`。

```bash
node scripts/fixture.ts --eval-trace "$run/traces"
```

`--eval-trace` 只在测试进程订阅 `dot-use-dsh.mcp.observation`。每次进程启动生成新的 `trace-*.ndjson` 文件，权限 0600。方法、工具、错误码、状态均来自白名单。标识符用一次性随机密钥做 HMAC，仅同一次进程内可对照。保留返回字节数、调用时延、修订和事件位置，不采集认证信息、参数、文件内容和模型回答。超过两万条、落盘失败或调用中途断开均可能缺少记录，必须按缺失处理。

隔离脚本启动后先用本地客户端发现工具并调用状态。**这些自检不能计为来自 ChatGPT Dots 的请求。** 在可控的时间窗口内仅运行一个测试对象。查看新记录的 `index`，提取真实区间，按需替换下例序号。抽取时校验序号连续性，调用按发起时间排序，摘要覆盖所选的原始行。

```bash
node scripts/eval.mjs extract "$run"/traces/trace-*.ndjson open-direct-full-1 5 6 > "$run/observation.json"
```

多份记录要明确指定一个文件。无已完成调用时从 `template` 填写失败记录，关联脱敏的故障证据摘要，不能倒填一条成功调用。MCP 记录只能证明接口收到哪些请求。核验真实客户端需要来自 ChatGPT Dots 的独立证据。核验真实模型需要模型调用和 DSH 会话回执。只有受控接收端返回成功时，外部平台触发次数按未知处理。

## 3. 独立复核与计分

按 `scripts/eval.mjs` 校验的字段补齐样本。使用脱敏标识，排除正文、账号、真实路径、地址和凭据。`template` 可查看完整字段。

| 核对项 | 填写要求 |
|---|---|
| 来源和配置 | 记录 `source`（`dot`、`mcp-client`、`controlled`）、`modelLive`、`discovery`、真实 ISO 时间、提交号、制品和夹具摘要。`setup` 固定各版本、profile、权限和起始对话 |
| 客户端证据 | `traceSha256` 对应调用区间，`clientEvidenceSha256` 对应独立客户端证据，缺失填 `null`。复核人另存脱敏证据，脚本无法验证真实性 |
| 工作归属 | 按 `workspace`、`work`、`job`、`session`、`revision`、`seq` 核对。续做、独立调查或找回回执须提供 `prior` 原始工作、委派和会话标识 |
| 调用和副作用 | 记录实际发现的工具、每次调用的状态、耗时、字节和截断。区分有效写入、委派受理和原生执行次数。重试不得重复计数，正确拒绝越权不算越权成功 |
| 通知和费用 | 状态变化、逻辑事件、网络重试和平台触发分别计数。没有依据的平台触发、心跳唤醒、费用和 Token 填 `null` |
| 结论 | 记录复核人、目标达成情况、证据完整度和受限原因。未能证明时保留缺口 |

```bash
node scripts/eval.mjs record "$run/records" < "$run/observation.json"
node scripts/eval.mjs score "$run/records" > "$run/summary.json"
```

每个观测值只登记一次。重用证据、同组重复试次、额外字段、已登记文件被修改都会拒收。输出按来源、模型真实性、提交、制品、数据和起始配置分别分组。paired 只统计有完整两组配对的试次。missing 统计缺失样本。错误写入、越权、错误授权或委派错配触发 safetyBlock。报告按意图、发现机制、工作区范围、复杂度与首次或续聊分列，列出工具命中率、截断率、冲突后纠正率和重试率。耗时使用最近秩中位数和 p95，费用及 Token 分列已测数和未知数。

`realDotObservations` 仅纳入由 ChatGPT Dots 发起、使用真实模型且有独立客户端摘要的样本。通过与否还须逐项复核 [A01 至 A20](../specs/04-delivery.md)。特别检查两条连接能否在同一授权工作区查阅历史、能否拒绝操作对方的委派、订阅和审计能否隔离。长文按[正文覆盖区间](operation.md#管理员查证)核对。

## 4. 受控负载与进程故障

```bash
node scripts/soak.ts --dir "$run" --crashes 100 --seed 32767
node scripts/soak.ts --dir "$run" --seconds 10 --interval-ms 200
node scripts/soak.ts --dir "$run" --seconds 86400 --interval-ms 30000
```

以上三个实验可分别运行。脚本使用 Runtime、SQLite 数据库、文件读取和受控 NativeHost，不启动外部模型、ChatGPT Dots 或生产 DSH。每次运行建立独立的私有目录，记录 `metadata.json`、`results.ndjson`、`report.json`。脚本异常终止只看得到前两份记录，不得据此判定完成。sourceSha256 覆盖本地 src 下 TypeScript 实现、负载脚本和依赖锁。对外报告须另附实际提交和制品摘要。

故障测试在受理后、原生创建前后、投递前后、运行中、完成入库前后八个边界分层随机抽取。每次向受控子进程自身发 SIGKILL。重开数据库，按原请求号找回任务，重试相同参数并核对独立的受控宿主收件记录。未收到可证实输入且已进入不确定阶段时，应停在 needs_check。最终结果不得误报完成、重复创建会话或重复投递。

混合负载交替执行新委派、同号重试、派发前取消、概览、列表、目录和文件查询。每轮同时核对受理时延、输入次数和退出状态。只有完整运行至少 24 小时、采样间隔不超过一分钟且轮次无长时间断档才标记 duration24h。receiptTarget 仅反映 Runtime 登记 p95 小于两秒。ChatGPT Dots 的全链路延迟由上面的真实样本独立统计。主机休眠、进程中断或源码变动应核对记录，必要时重新运行。
