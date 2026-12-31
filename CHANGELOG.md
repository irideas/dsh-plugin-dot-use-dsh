# 更新日志

中文 · [English](CHANGELOG.en.md)

## [0.8.0] · 2026-12-31

- 设置页列出隧道和通知回调各自的代理来源，复制诊断摘要时省略地址。
- 诊断页可展开技术详情、核对最近调用并复制脱敏摘要。编辑连接时可以刷新工作区列表，保留未保存的输入。
- 工作页区分等待、排队和记录不全，答复未确认时可用原请求号重试。分页正文不超过 1 MiB 时支持复制全文。
- 通知分开展示执行过程、各次投递和客户端回执，保留入队时的订阅信息。

## [0.7.0] · 2026-12-31

- 在 DSH Web 跟随宿主语言切换简体中文和英文。说明文档、界面截图和[项目主页](https://dot-use-dsh.irideas.pro/)同步提供两种语言。
- 创建时分别选择是否立即连接、下次启动时是否连接。编辑时使用「保存更改」。仅改名称或自动连接偏好时保持通道运行。升级前已停用的连接保持关闭。
- 通知展示执行、投递和实际处理回执。订阅、重试与技术编号放在投递详情。诊断展示连接状态、最近成功调用和可操作的故障提示。
- 移除没有观测依据的 `user_visible` 和 `dot_trigger` 字段。自建客户端请以投递记录和回执为准。原有工具名称与调用方式保持不变。
- 增加 [npm 发行](https://www.npmjs.com/package/dot-use-dsh)。GitHub Release 提供同一安装包和 SHA-256 校验文件。[安装与升级](docs/operation.md)

## [0.6.0] · 2026-12-31

**升级提示**　请让 MCP 客户端重新获取工具和事件清单。自建客户端需移除派发和续做请求中的 `acceptance` 参数，将要求写入 `task`，并停止订阅下方列出的已移除事件。详见[升级说明](docs/operation.md)。

### 变更

- 插件记录执行结果，ChatGPT Dots 判断成果是否满足要求。「已完成」表示 DSH 正常结束执行。旧记录按已有委派重新计算，无需重派。
- 归档与执行状态分开。归档或恢复保留原会话和成果，不重复发送完成通知。全部委派归档后，整项工作才归档。
- 「使用指南」独立显示，返回时恢复原连接和栏目。编辑已有连接时保留两层导航并选中「设置」。

### 移除

- 移除「待复核」、插件验收结论及自动里程碑。保留实际命令、测试输出和文件变更。
- 移除 `verification.passed`、`verification.failed` 和 `work.milestone_reached` 事件。

### 修复

- 单项工作结束后正确标记整项工作已结束。并行工作分别统计完成、失败和取消，仍有执行项时不会提前结束。
- 续做受理后的查询提示指向新委派，避免客户端读回上一轮结果。

## [0.5.0] · 2026-12-30

- 插件从 `dot-work-with-dsh` 更名为 `dot-use-dsh`。管理页以连接为标签，分别展示工作、成果、通知、诊断和设置。
- 支持成组派发、排队续做和按工作汇总进度。可从原对话回答 DSH 提出的普通问题。
- 提供 MCP 资源地址。客户端可读取工作、答复、文件和差异，并通过 `inputs` 将指定版本的答复或文件交给新会话。
- 修复多项任务先后结束时，迟到的事件订阅可能被拒绝的问题。

## [0.3.0] · 2026-12-30

- DSH Web 侧栏新增「Dot 连接」，集中管理连接、查看工作记录和排查通知投递。
- 移除「查阅、分析、开发」权限分档。按连接指定工作区范围，单独控制隔离工程命令。多条连接同时访问同一工作区时协调写入。

## [0.2.0] · 2026-12-30

- 首个公开版本，以 `dot-work-with-dsh` 发布。支持从 ChatGPT Dots 或已接入的 Codex 会话向 DSH 派发、续做、取消任务及读取结果。
- 支持在 DSH Web 配置多条私有通道和工作区范围，由插件托管 Tunnel Client。
- 支持分页读取长答复、查询工具调用记录和核对事件投递回执。

[0.6.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.6.0
[0.5.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/e57817fb82156131ec9a681d452804fe1fbeec6d
[0.3.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/739d22d25713dd7dbc74e3126180cd224171362e
[0.2.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/ff684b247529d1de6926ef64a3c7769ce69e37fd
[0.7.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.7.0
[0.8.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0
