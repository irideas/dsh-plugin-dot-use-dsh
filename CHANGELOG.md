# 更新日志

中文 · [English](CHANGELOG.en.md)

## [0.8.2] · 2026-12-31

- 工作区范围保存后立即刷新当前连接，其他打开的管理页也会同步。移除工作区只隐藏相关工作，重新加入后可查看原记录。
- 修复工作、成果、通知和诊断调用记录沿用旧范围分页的问题。空列表可直接前往设置核对授权。
- README、官网和 DSH 管理入口采用统一的项目图标。

## [0.8.1] · 2026-12-31

- 更新中英文 README，新增 ChatGPT 自定义 MCP 服务器填写示意和 DSH 设置截图。
- 精简中英文接入指南、故障排查和协议参考。按目标服务说明直连与代理配置。
- 代理地址错误提示显示格式和端口范围。

## [0.8.0] · 2026-12-31

- 设置页显示隧道和回调的代理来源。编辑时刷新工作区可保留草稿。
- 诊断页新增技术详情、最近调用和脱敏摘要。
- 工作页区分待启动、排队和记录缺项。答复未确认时可用原请求号重试。支持复制不超过 1 MiB 的完整正文。
- 通知页分开展示执行、投递和回执，保留入队时的订阅信息。

## [0.7.0] · 2026-12-31

- 支持简体中文和英文，界面跟随 DSH 语言。开始通过 [npm](https://www.npmjs.com/package/dot-use-dsh) 发布。
- 立即连接与启动时自动连接可分别设置。改名或修改启动偏好时保持连接。
- 通知页新增投递详情，诊断页显示最近调用。自建客户端改用投递记录和回执，移除对 `user_visible`、`dot_trigger` 的依赖。

## [0.6.0] · 2026-12-31

- 工作状态只反映执行结果。移除待复核和自动里程碑，归档保留原会话和成果引用。
- 修正并行工作的结束判定和续做结果查询。使用指南独立显示，编辑连接保留导航。
- **升级**　刷新 MCP 工具与事件清单。把 `acceptance` 的内容写入 `task`，移除该参数并停止订阅 `verification.passed`、`verification.failed`、`work.milestone_reached`。[升级说明](docs/operation.md)

## [0.5.0] · 2026-12-30

- 插件更名为 `dot-use-dsh`，管理页按连接分栏。
- 支持成组派发、排队续做和回答 DSH 问题。用 `inputs` 将指定版本的答复或文件交给新会话。
- 修复多项任务相继完成后，迟到的订阅被拒绝的问题。

## [0.3.0] · 2026-12-30

- DSH 侧栏新增「Dot 连接」。以工作区范围和隔离命令开关替代权限分档，协调共享工作区的写入。

## [0.2.0] · 2026-12-30

- 以 `dot-work-with-dsh` 首次发布。支持多条隧道、委派与续做、取消任务、分页读取和投递记录。

[0.8.2]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.2
[0.8.1]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.1
[0.8.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0
[0.7.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.7.0
[0.6.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.6.0
[0.5.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/e57817fb82156131ec9a681d452804fe1fbeec6d
[0.3.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/739d22d25713dd7dbc74e3126180cd224171362e
[0.2.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/ff684b247529d1de6926ef64a3c7769ce69e37fd
