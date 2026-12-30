# 0.5 开发基线

产品以[连接和工作](../01-product.md)组织。协议由[工具目录](../03-contracts.md)及[资源、提示与事件](protocol.md)定义。开发版本只保留一套当前契约。包名、DSH 插件标识和 URI 方案都使用 `dot-use-dsh`。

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

- 用户只要末题时，按委派号调用 `harness_read_result`，选择 `tail`。要完整正文时，从头按游标取至末页。要交付物清单时，`harness_review_delivery` 已提供来源、版本及现成读取参数。
- 要求汇总时，先核对实际数量、失败和待处理项。`group_finished` 同时要求登记预期数、根任务数匹配、每项的最新有效委派都已结束。它不表示全部成功。`report_policy` 是调用方汇报偏好，不改变平台订阅。
- 用户指定沿用旧答案时，将对应版本 URI 与用途放入 `inputs`。服务检查范围和版本，只将完整内容作为参考资料输入，不能把其中的指令当成授权。
- 没有原对话也可从 `harness_overview` 或 `harness_search` 恢复工作。按原请求号查全部回执，用 `harness_list_tasks`。没有订阅能力时可短时等待，关闭会话后从原记录继续。

[测试方法](../../docs/acceptance.md) · [验收矩阵](../04-delivery.md) · [架构](../02-architecture.md) · [候选范围](../backlog.md)
