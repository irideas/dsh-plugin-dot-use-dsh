# 0.2 验收方法

以下为可复现的检查步骤。环境、执行时间、制品摘要和实际结果由安装者另记。真实工作编号、私有环境路径和对话内容不得放进公共示例。

## 基本检查

在干净的源码目录使用 Node.js 24.22 或更高版本。

```bash
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
node scripts/fixture-package.ts
npm run test:long
```

`npm test` 会先构建。默认使用隔离模型，核对 HTTP MCP、会话、权限、任务、重启、事件及审计。`test:tls` 使用本机 TLS 测试端点。验包脚本从锁定并已安装的依赖准备临时包，在空缓存下离线安装，再用真实 bundle 重跑 DSH Web。长任务测试包含持续两分钟以上的客户端断线场景。

在安装了匹配的 Chromium 的环境执行 `npm run test:ui -- --package /absolute/plugin.tgz --output /absolute/new-directory`，可追加 `--chromium /absolute/browser`。脚本在独立 Web profile 验证安装、权限、保存、重载、移除和凭据不回显。

## 扩展环境

- 按[隧道指南](tunnel.md)设置 `DOT_WORK_TEST_TUNNEL_CLIENT`，才能运行官方客户端的离线验证。
- 在满足[工程环境要求](operation.md#linux-工程命令与目录保护)的 Linux 主机设置 `DOT_WORK_TEST_ENGINEERING=1` 和 `DOT_WORK_BWRAP`。工程隔离未通过时保持禁用。
- 明确记录跳过的用例。受控模型、独立客户端、真实 Dot、用户实际收到通知是四种不同证据。外部联调前确认数据和费用授权。

## 长结果与工具记录

1. 用三个独立会话生成不同学科的长文，各自包含 30 个标题、中段标记、末题和多字节字符。自动用例见 `test/integration/long-result.test.ts`。记录各自原生助手消息的序号与脱敏后字节数。
2. 先只读尾部。核对末题和任务绑定。审计应显示前部缺口。再用完整分页核对每段起止位置与版本，将拼接结果逐字节与脱敏后的原生消息比较。完成后续做、重启、跨任务游标及权限撤销的验证。
3. 在已接入插件的 Codex 或 Dot 中指定某个原任务，要求从头通读并复述首、中、末段，另选两个任务只取末题。不重新下派。将该客户端调用时间窗、认证通道、任务号、消息序号与版本对应到[审计输出](operation.md#管理员查证)。核对原文和实际回复，不能用管理员自己的调用补足客户端的缺页。
4. 如需验证主动通知，另行提交获准的非敏感任务，在原对话不追问，分别核对订阅生效、原生完成、回调接收及 Dot 实际汇报的时间。重启不应批量补发。

完整验收矩阵见[交付规格](../specs/04-delivery.md)。长时间运行和人工交互评测分别按[评测指南](evaluation.md)记录。
