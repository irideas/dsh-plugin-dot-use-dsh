# dot-use-dsh

中文 · [English](README.en.md)　|　[项目主页](https://dot-use-dsh.irideas.pro/) · [npm](https://www.npmjs.com/package/dot-use-dsh) · [下载插件](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/latest) · [更新日志](CHANGELOG.md) · [MIT](LICENSE)

**在 ChatGPT Dots 里交办工作，在自己的 DeepSeek Harness 工作区里执行。** 你可以离开对话，稍后查看每项工作的原始答复、文件变化和工具调用，也可以让 Dot 接着上次的成果继续做。

**0.8.0** 可从通知回到对应工作，复制完整答复，展开诊断查看调用失败的原因和处理方法。

> 帮我在培训工作区同时准备 Git、SQL 和接口测试三套题，每科 30 题。不改文件，做好一科就告诉我，附上最后一道题的原文。

这次交办可以分到三个独立的 DSH 会话。第二天说「SQL 改用 PostgreSQL，另外两科不动」，Dot 就能按委派号找回对应的会话。如果要请另一个会话复核第一版，也可以直接引用那个版本的原文。

![工作页展示同一工作中的三个会话，其中两项完成，一项失败](docs/screenshots/work.png)

*0.8.0 界面实拍，使用虚构的培训任务。所有连接均在隔离测试环境中，未接入真实通道。*

## 它怎样运行？

![ChatGPT Dots 通过 OpenAI Tunnel 访问 DSH Web 内的插件，插件把任务交给 DSH Agent 在授权工作区执行](docs/images/architecture.svg)

插件安装在 **DSH Web**。插件管理的 Tunnel Client 主动向外连接，DSH 使用自己的模型与工作区，无需把 Web 登录页或 MCP 端口开放到公网。通过连接获得的会话、文件和结果可能发送到外部服务。请先选一个测试工作区。

## 安装和首次连接

适用环境为 DSH Web `0.2.2-rc.5`、Node.js ≥ 24.22.0、pnpm，以及 Linux 或 macOS（x64 / arm64）。隔离工程命令仅支持 Linux x64。插件界面跟随 DSH 的语言设置。

可直连的主机无需填写代理。内网部署先看[代理配置与核对](docs/tunnel.md#proxy)，隧道、通知和模型各有自己的出口设置。

1. 在 DSH Web 的「插件」中添加 `dot-use-dsh@0.8.0`，或用同一实例的账号和环境执行下方命令。也可下载 [GitHub 安装包和校验文件](https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0)，按[安装与升级说明](docs/operation.md)操作。安装依赖和首次获取 Tunnel Client 可能需要联网。
2. 在 OpenAI Platform [创建隧道](docs/openai/create-tunnel.md)，关联 Dot 所在的 ChatGPT 工作区，准备有 [Tunnels Read 和 Use 权限的运行密钥](docs/openai/create-runtime-key.md)。
3. 在 DSH 侧栏打开「Dot 连接」，填写 Tunnel ID、选择凭据和工作区，点击「创建连接」。看到「已连接」后，在 ChatGPT [配置同一隧道的 MCP 插件](docs/openai/configure-chatgpt.md)。
4. 先问 Dot「只列出这条连接能访问的工作区」。核对范围后再派任务。模型调用可能计费。详见[图文教程](docs/getting-started.md)。

```sh
dsh plugin --profile web add dot-use-dsh@0.8.0
```

**授权范围**　连接能读取所选工作区的文件和会话，也可委派修改文件。两条连接选中同一工作区时，原生会话和文件可能共享。工作记录、订阅和控制权按连接区分。[安全说明](SECURITY.md)

## 工作完成了，消息在哪里？

「工作」看执行进展，「成果」读原文，「通知」查 OpenAI 是否接收以及客户端有无处理回执。只有原对话能确认汇报是否出现。普通 ChatGPT 或 Codex 客户端可以在具备工具权限时主动查询，后台通知取决于客户端。[实测与限制](docs/openai/clients.md#delivery)

![通知从执行完成到 OpenAI 接收和客户端处理](docs/screenshots/delivery.png)

<details><summary>查看成果和诊断截图</summary>

![按委派打开原始成果](docs/screenshots/artifact.png)
![诊断中查看一次失败调用及处理方法](docs/screenshots/calls.png)

</details>

## 继续了解

- [排查连接](docs/tunnel.md) · [运行维护](docs/operation.md) · [贡献指南](CONTRIBUTING.md)
- [架构](specs/02-architecture.md) · [工具清单](specs/03-contracts.md) · [并行交办](specs/v0.8/README.md) · [验证方法](docs/acceptance.md)
- `dot-use-dsh://` 是 MCP 资源地址。客户端可用 `resources/read` 读取，或用 `inputs` 把指定版本交给新会话。人在「成果」中查看。[示例](specs/v0.8/protocol.md#resources)
