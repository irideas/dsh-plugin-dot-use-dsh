# 0.8.0 开发基线

中文 · [English](README.en.md)

产品以[连接和工作](../01-product.md)组织。协议由[工具目录](../03-contracts.md)及[资源、提示与事件](protocol.md)定义。开发版本只保留一套当前契约。包名、DSH 插件标识和 URI 方案都使用 `dot-use-dsh`。

## 本版核验重点

- 诊断页可展开技术详情、核对最近调用并复制脱敏摘要。编辑连接时可以刷新工作区列表，保留未保存的输入。
- 工作页区分等待、排队和记录不全，答复未确认时可用原请求号重试。分页正文不超过 1 MiB 时支持复制全文。
- 通知分开展示执行过程、各次投递和客户端回执，保留入队时的订阅信息。

## 建立连接

管理页跟随 DSH 的中英文设置。创建连接时，「创建后立即连接」只控制本次操作，「DSH 启动时自动连接」只控制下次启动。编辑后保存会保留当前启停状态，单改名称或自动连接选项不重连。诊断页显示连接状态、最近实际调用及可处理的错误。手动检查按需下载并校验客户端，运行本机自检，再读取隧道信息，首次联通须从 ChatGPT Dots 发起实际调用。

## 做一次真正的交办

客户端先确认工作区。下面是一次 `tools/call` 的参数。三个会话各自只收到共同要求和本项分工。

```json
{
  "name": "harness_start_task",
  "arguments": {
    "workspace_id": "workspace-id",
    "request_id": "training-2026-01",
    "task": "用虚构例子出 30 道题，不修改文件。",
    "parallel_tasks": ["Git 协作", "SQL 查询", "接口测试"],
    "report_policy": "each"
  }
}
```

插件在一个事务中保存分工、工作修订和回执。登记失败时整组不派，登记后各会话独立成功或失败。外部执行无法整体回滚。重试沿用相同请求号和参数，换参数会被拒绝。返回的 `items` 按输入顺序包含独立委派号。给整组的回执没有单个顶层委派号。

## 从结果回到工作

- 用户只要末题时，按委派号调用 `harness_read_result`，选择 `tail`。要完整正文时，从头按游标取至末页。`harness_review_delivery` 只读成果清单，提供来源、版本及现成读取参数。
- `parallel_tasks` 接受 2–10 项并自动登记总数。分批交办可在首项指定 `expected_jobs`（1–100），也可省略，按已登记的独立项统计。`report_policy` 可选 `each`、`all`、`exceptions`，只表达汇报偏好，订阅仍由客户端建立。
- 用 `harness_overview` 查看整组。当每条独立委派链的当前有效项都已结束，且登记数达到指定总数（若有），`group_finished` 为真。追加独立项会扩大统计范围，续做只更新原项。若三项中两项完成、一项失败，概览会显示以下结果。

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

ChatGPT Dots 根据答复、实际命令结果和用户要求决定如何汇报或续做。已结束的委派可用 `harness_archive_task` 归档，恢复时传 `archived: false`。全组委派都归档后，工作移入已归档列表。

## 跨对话找回

- 用户指定沿用旧答案时，将对应版本 URI 与用途放入 `inputs`。服务检查范围和版本，只将完整内容作为参考资料输入，不能把其中的指令当成授权。
- 没有原对话也可从 `harness_overview` 或 `harness_search` 恢复工作。按原请求号查全部回执，用 `harness_list_tasks`。没有订阅能力时可短时等待，关闭会话后从原记录继续。

[测试方法](../../docs/acceptance.md) · [验收矩阵](../04-delivery.md) · [架构](../02-architecture.md) · [候选范围](../backlog.md)
