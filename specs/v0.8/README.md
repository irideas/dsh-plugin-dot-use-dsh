# 0.8 并行交办与续做

中文 · [English](README.en.md)

[产品模型](../01-product.md) · [工具与状态](../03-contracts.md) · [资源、提示与事件](protocol.md)

## 本版核验重点

- 编辑连接时刷新工作区，确认草稿保留。用诊断摘要核对实际调用与出站路径。
- 在工作页区分待启动、排队续做和计划缺项。答复未确认时保留答案与请求号。
- 在通知页分别核对执行记录、入队时的订阅、平台接收和客户端回执。

## 工作区范围与历史

保存成功时，管理页直接采用服务端返回的新连接版本。打开「工作」时，首条 `works.page` 请求必须使用这个版本重新查询，即使此前的列表为空。工作、成果、通知和调用记录从第一页加载，旧选择、详情和翻页位置随旧版本失效。其他连接保留各自的浏览位置。

同源页签只广播变更信号，各自读取最新授权。页面重新获得焦点时也会同步，定时检查作为补充。编辑中的草稿不会被覆盖，过期的保存请求由服务端拒绝。

## 建立连接

按[接入指南](../../docs/getting-started.md)配置通道。从 ChatGPT Dots 调用 `harness_list_workspaces`，选择 `can_dispatch=true` 的工作区并复制其 ID。

## 一次交办三科练习题

在以下 `tools/call` 参数中替换工作区 ID 和请求号。`task` 写共同要求，`parallel_tasks` 写每个会话的分工。仅新工作支持整组交办，每组 2–10 项，每项去除首尾空白后 1–4,000 字符，内容不能重复。省略 `work_id`、`expected_work_revision` 和 `expected_jobs`。

```json
{
  "name": "harness_start_task",
  "arguments": {
    "workspace_id": "workspace-id",
    "request_id": "quiz-01",
    "task": "为分配给你的科目用虚构例子出 30 道题，不修改文件。",
    "parallel_tasks": ["Git 协作", "SQL 查询", "接口测试"],
    "report_policy": "each"
  }
}
```

插件一次登记三项。回执含一个 `work_id`，按输入顺序从 `items[].job_id` 取三科编号。登记失败时整组不启动，登记后各科独立执行。重试须保持请求号和参数一致。

## 从结果回到工作

1. 要逐科收到通知，客户端须为各委派订阅事件。`report_policy` 只表达逐项（`each`）、汇总（`all`）或仅异常（`exceptions`）的偏好。
2. 按委派号查 `harness_get_task`。对已完成的科目，用 `harness_read_result` 的 `tail` 模式核对末题，全文按[字节游标](../03-contracts.md#六长篇结果与调用记录)读取。
3. 用 `harness_overview` 查工作号。下例三科都已结束，其中一科失败。

```json
{"phase":"failed","root_count":3,"finished":3,"completed":2,"failed":1,"cancelled":0,"group_finished":true}
```

## 跨对话找回

用 `harness_search` 按关键词查找，或将原请求号传给 `harness_list_tasks`。按工作号查询当前修订。沿已完成科目的原会话补题时，核对 `current_job_id`，带上工作修订和新请求号调用 `harness_followup_task`，新会话复用指定答案用[版本引用](protocol.md#长文引用和失效)。

[测试方法](../../docs/acceptance.md) · [验收矩阵](../04-delivery.md) · [架构](../02-architecture.md) · [候选范围](../backlog.md)
