# 贡献指南

中文 · [English](CONTRIBUTING.en.md)

在 [Issues](https://github.com/irideas/dsh-plugin-dot-use-dsh/issues) 提供复现步骤。安全问题请[私密报告](SECURITY.md)。

## 本地检查

在仓库根目录使用 Node.js ≥ 24.22.0、npm、OpenSSL 和 tar。基础测试无需 OpenAI 密钥或隧道。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
```

`npm test` 会先构建插件。构建后可单独运行测试，例如 `node --test test/recovery/events.test.ts`。界面、长任务和隔离命令的检查见[验收指南](docs/acceptance.md)。

## 按改动选择检查项

| 模块 | 代码位置 | 检查重点 |
|---|---|---|
| MCP | `src/mcp/`、`src/host/` | 授权范围、版本、[协议](specs/03-mcp.md)与示例一致 |
| 委派与恢复 | `src/work/`、`src/storage/` | 用原请求号重试，写入只执行一次 |
| 事件与审计 | `src/events/`、`src/audit/` | 分开核对投递、回执和对话汇报，检查日志脱敏 |
| 管理界面 | `client/`、`src/admin/` | 切换连接后正确显示数据，检查中英文、键盘和窄屏操作 |
| 文档 | [规格目录](specs/README.md) 和 `docs/` | 同步中英文、顶部切换和同语言链接。用 `node --test test/contracts/documentation.test.ts` 检查示例，构建后用 `npm run test:package` 核对随包链接 |

每个 PR 聚焦一个问题，说明用户可见的变化和测试结果。修复缺陷时附回归测试。截图使用示例数据，提交前移除个人配置、日志和构建产物。
