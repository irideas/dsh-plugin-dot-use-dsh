# dot-use-dsh 规格

中文 · [English](README.en.md)

这里定义当前实现的行为。首次安装看[接入指南](../docs/getting-started.md)，查版本差异看[更新日志](../CHANGELOG.md)，查旧版契约请在仓库选择相应的发布标签。

| 要回答的问题 | 维护位置 |
|---|---|
| Dot、插件和 DSH 各负责什么？ | [01 产品边界](01-product.md) |
| 一次委派怎样进入 DSH？哪些数据按连接隔离？ | [02 运行架构](02-architecture.md) |
| 客户端怎样调用工具、读取资源和订阅事件？ | [03 MCP 契约](03-mcp.md) |
| 怎样续做、取消、恢复和核对执行结果？ | [04 执行与证据](04-execution.md) |
| 切换连接或修改工作区范围后，页面应显示什么？ | [05 管理界面](05-management.md) |
| 运行时需要哪些凭据、进程、网络和存储？ | [06 运行与维护](06-operations.md) |
| 哪些场景必须验证，要保留什么证据？ | [07 验证矩阵](07-verification.md) |

## 按任务查阅

- **并行交办**　[请求示例](03-mcp.md#parallel) → [委派链与状态](04-execution.md#lifecycle) → [接收与汇报](03-mcp.md#receipts)。
- **转交原文**　[取得资源地址](03-mcp.md#resources) → [引用指定版本](03-mcp.md#inputs) → [核对执行证据](04-execution.md#evidence)。
- **交付清单**　[卡片协议](03-mcp.md#apps) → [客户端支持情况](../docs/openai/clients.md#apps) → [实测步骤](../docs/acceptance.md#apps)。

同一条规则只在所属章节定义。变更时同步中英文、相关测试和使用说明。未落地的设想归入[待办](backlog.md)。
