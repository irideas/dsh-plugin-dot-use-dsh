# 02　运行架构

中文 · [English](02-architecture.en.md)

[规格目录](README.md) · [MCP 契约](03-mcp.md) · [执行与证据](04-execution.md) · [运行维护](06-operations.md)

插件运行在 DSH Web 的 Cordis 宿主中。服务端持有工作记录，调用 DSH 的会话服务。网页负责管理和查看，关闭页面后已受理的委派仍可继续。

<a id="tunnels"></a>

## 多条连接共用一个宿主

下图表示请求流向。每条隧道由 DSH 一侧的官方客户端向外建立。

```mermaid
flowchart LR
  A["ChatGPT 连接 A"] --> TA["Tunnel A"]
  B["ChatGPT 连接 B"] --> TB["Tunnel B"]
  subgraph Host["DSH Web"]
    TA --> CA["tunnel-client A"]
    TB --> CB["tunnel-client B"]
    CA --> M["本机 MCP 入口"]
    CB --> M
    M --> P["按连接授权与调度"]
    P --> D["DSH 会话与工作区"]
    P --> J[("工作与投递记录")]
    UI["管理页"] --> P
  end
  J -.->|有效订阅| E["平台回调端点"]
```

每条运行中的托管连接有独立的进程、回环认证材料和工作区范围。MCP 服务从认证信息确定连接，管理页通过 DSH 的所有者接口操作。两者都要在服务端核对当前作用范围。

假设 A 和 B 均可访问同一目录，B 还可访问第二个目录。两者可看到前一个目录内获准读取的文件和原生会话。只有发起连接能通过工作号读取它的委派、成果引用、通知和审计。B 扩大范围也不会取得 A 的工作记录。共享目录上的执行冲突由同一调度器处理。

同时绑定同一工作区 ID 时，实际目录身份和 `excludedNames` 集合必须一致，否则返回 `BINDING_CHANGED`。文件工具、快照、差异和隔离工程副本遵循相同的根目录与排除规则。

## 一次请求怎样落到 DSH

1. **登记**　MCP 入口解析连接，验证参数、工作区和授权。调度器把工作、委派、请求回执和投递意图写入工作库。客户端拿到编号后可以离线。
2. **创建或继续**　首次投递通过 `sessionController.create` 指定候选会话号、工作区和预设，核验宿主返回的身份与目录。续做核对原会话和上下文后继续使用它。会话级模型选择保留宿主默认值。
3. **发送**　先挂接观察，再调用 `sessionController.prompt`。原生 `mode=queue` 负责把输入放进 DSH 收件队列。插件的[排队续做](04-execution.md#lifecycle)决定何时允许发送这条输入。
4. **核对**　用原生 `requestId` 对应消息的 `source.rpcId`，沿轮次定位工具结果与答复。收到回执后仍需核对实际执行情况。中断时按[恢复规则](04-execution.md#recovery)回查。
5. **取回**　插件记录可复查的定位信息，按需读取原件。订阅匹配时单独走 [HTTPS 回调](03-mcp.md#events)。未订阅时仍可按编号查询。

## 数据与代码边界

| 归属 | 内容 | 实现入口 |
|---|---|---|
| DSH | 工作区成员、真实会话、模型、工具、审批和原生事件 | `src/host/`、`src/dsh/` |
| 连接管理 | 配置、凭据引用、隧道进程、所有者界面 | `src/admin/`、`src/tunnel/`、`src/web/`、`client/` |
| MCP 服务 | 工具、资源、提示、交付卡、错误提示和调用审计 | `src/mcp/`、`src/guidance/`、`src/audit/` |
| 工作库 | 回执、委派、修订、订阅和待发送事件 | `src/work/`、`src/storage/`、`src/events/` |
| 执行边界与成果 | 授权、目录保护、变更证据、原文分页和视图 | `src/policy/`、`src/guard/`、`src/files/`、`src/artifacts/`、`src/results/`、`src/views/` |

## 关键取舍

- **复用原生会话。** [Session Controller](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/api/session-controller/README.md) 负责投递，[Session Query](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session-query.md) 支持回查冷会话。与另起 SDK 进程相比，宿主插件直接共享 Web 会话和审批，但升级要核对服务接口。进程内调用需自行执行连接授权。
- **先留回执，再执行。** 参考 DSH 的[定时任务](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/schedule.md)和 [Webhook 示例](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webhook/README.md)。插件登记的请求号覆盖创建会话前的重试，原生输入号用于投递后查证。
- **分开记录工作和执行。** [OpenWorker 的工作记录](https://github.com/andrewyng/openworker/blob/5cc16c23c8dd9f196f26d341b825fac956fc9e7a/workerbots/README.md)提供了设计参考。一个目标下的每次执行有独立依据。先读概览，再按需提取原件，避免把长答复和全部日志塞进下一次请求。
