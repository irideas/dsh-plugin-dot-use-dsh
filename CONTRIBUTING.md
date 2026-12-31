# 参与 dot-use-dsh

中文 · [English](CONTRIBUTING.en.md)

先看[产品边界](specs/01-product.md)和[一组完整请求](specs/v0.8/README.md)。遇到问题请用 [Issues](https://github.com/irideas/dsh-plugin-dot-use-dsh/issues) 提供可复现的最小样例。涉及授权绕过、数据或凭据泄露时请走[私密报告](SECURITY.md)。

## 本地检查

使用 Node.js ≥ 24.22.0 和 npm。在仓库根目录执行以下命令。基础测试使用临时目录和合成模型，无需 OpenAI Key、Tunnel 或线上工作区。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
```

`npm test` 先构建服务端和 Web 客户端。定位单个失败时，在构建后用 `node --test test/recovery/events.test.ts` 等命令重跑。修改打包或安装逻辑时，务必核对最终压缩包。涉及界面、工程隔离或长任务时按[验收方法](docs/acceptance.md)补测。记录环境与跳过原因，分开说明本机模拟、真实连接和用户实际收到的结果。

## 改哪里

| 目标 | 代码 | 需要保留的行为 |
|---|---|---|
| 工具、资源、提示 | `src/mcp/`、`src/host/` | 先核对范围和版本。优先复用现有工具，更新[协议](specs/03-contracts.md)与可运行示例 |
| 并发、续做和恢复 | `src/work/`、`src/storage/` | 丢失回执后用同一请求号找回，重试不能重复写入 |
| 事件和审计 | `src/events/`、`src/audit/` | 分开验证投递、处理和可见汇报，避免记录凭据或会话正文 |
| Web 管理 | `client/`、`src/admin/` | 验证切换连接后旧请求不会污染当前视图，并检查键盘操作与窄屏 |

一个 PR 解决一个明确问题。说明用户可观察的变化、复现方法、测试结果及限制。修复具体缺陷时尽量先提供一个能重现问题的测试。界面截图只用虚构数据。请勿提交构建产物、个人配置、真实会话或日志。
