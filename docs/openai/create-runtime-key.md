# 配置通道运行密钥

[接入总览](../getting-started.md) · [1 创建通道](create-tunnel.md) → **2 配置运行密钥** → [3 连接 ChatGPT](configure-chatgpt.md)

运行密钥（Runtime Key）让 DSH 主机上的官方 `tunnel-client` 读取并使用指定通道。推荐给每条连接创建一把只授予 **Tunnels → Read + Use** 的受限密钥。这样将来可以单独停用这条连接，DSH 原有模型仍能工作。

![运行密钥配置示意图。运行身份和受限密钥都须允许读取及使用目标通道，可在 DSH 选择独立 Key 或显式引用现有凭据。](../images/create-runtime-key.svg)

## 1. 先检查密钥所属身份

在 [Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels) 选中创建通道的组织，确认运行密钥的所属用户或服务账号有权读取和使用该通道。权限分两层，**身份允许哪些操作，密钥又被允许执行其中哪些操作**。两层都通过才可用。

例如，拥有通道管理权限的人能创建通道，但若只具备 Read 和 Manage，即使创建一把勾选了 Use 的密钥，运行时仍可能被拒绝。请组织管理员核对 [角色与用户组](create-tunnel.md)。[官方角色权限截图](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-role.png) 展示的是身份权限，接下来还要设置密钥自身的权限。

## 2. 选择一种密钥来源

### 推荐方式 · 为这条连接创建独立 Key

1. 在同一 Platform 组织打开 [API keys](https://platform.openai.com/settings/organization/api-keys)，进入创建密钥窗口。按组织要求选择所属身份和项目，名称可用 `dsh-training-runtime`。
2. 将 **Permissions** 设为 **Restricted**。在 **Tunnels** 一行只选择 **Read** 和 **Use**。其他无关权限保持关闭。这条连接不需要模型推理权限，也不需要 **Manage**。
3. 创建后将密钥保存到获准的密码管理器。若页面没有 Tunnels 权限项，检查是否位于目标组织的运行密钥页，并联系管理员核对角色。不要改用 **All**、只读模板或 **Admin API key**。
4. 在受信的 DSH Web 中进入 **插件 → 已安装 → dot-work-with-dsh → 连接 → 添加连接**。在「通道凭据」选择 **独立 Key**，仅在密码框输入新密钥。填好其余字段后「保存并连接」。编辑已经配置独立 Key 的连接时，按界面提示留空可以保留原值。

Web 配置不要求自行定义 `CONTROL_PLANE_API_KEY` 或 `OPENAI_ADMIN_KEY`。前者是上游客户端文档中引用运行密钥的示例名称，后者用于特定管理命令。DSH 插件负责给客户端提供运行凭据。[v0.0.23 官方密钥说明](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md) · [客户端凭据引用规则](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md)

### 可选方式 · 引用 DSH 已有的 OPENAI_API_KEY

仅当管理者允许共用，且现有密钥的身份、组织及权限满足上面的要求时，才选择 **复用 DSH 的 `OPENAI_API_KEY`**。这里读取的是运行 DSH Web 的宿主能解析的凭据。你在自己电脑的终端设置同名变量，不会改变另一台主机上的服务。

- 「DSH 密钥」显示检测到来源后，直接选择复用，无须复制密钥，也不用在密码框填入变量名。
- 选项不可用时，请部署者检查该 DSH 实例能否解析此名称，或返回上面的独立 Key 方案。某个模型在 DSH 中可用，只能证明它具备相应的模型访问能力。
- 复用会让密钥轮换、撤销的影响范围变大。尤其当同一密钥还供模型使用时，不要为停用一条连接而撤销共享密钥。

### 各类凭据放在哪里

| 凭据 | 使用者 | 负责的操作 |
|---|---|---|
| 通道运行密钥 | 官方通道客户端 | 读取和使用指定 Tunnel |
| 模型凭据 | DSH 中选择的模型提供方 | 调用模型完成委派。可使用 DSH 已配置的其他模型提供方 |
| 本机 MCP 令牌 | 托管客户端及插件 | 向本机插件证明请求来自获准客户端。托管模式自动处理 |
| 事件签名和回调材料 | 插件与平台订阅服务 | 验证及发送任务事件。由订阅流程管理 |

不要把这些值发给 Dot、写进 Tunnel 描述、粘贴到 ChatGPT 插件名称或上传到仓库。排查时只记录错误码、发生时间、所选凭据来源和通道权限。

## 3. 检查连接和换钥

回到 [DSH 连接表单](../getting-started.md#dsh)，完成工作区授权并保存。点击连接卡片上的「检查」，按以下顺序判断。

| 现象 | 下一步 |
|---|---|
| 无法读取密钥 | 检查独立 Key 是否已保存，或复用来源是否对运行中的 DSH 服务可见 |
| 客户端诊断失败 | 检查客户端版本、安装结果、本机 MCP 服务和代理配置 |
| 通道读取失败 | 核对 Tunnel ID、组织、密钥是否有效及身份和密钥有无 Read，检查网络是否能访问 Platform |
| 通道读取通过，连接仍被拒绝 | 再核对身份和密钥的 Use、网络限制及通道是否可用。可读取通道资料只证明读权限 |
| 已连接 | 到 [ChatGPT 绑定同一通道](configure-chatgpt.md)，再让 Dot 实际调用一次 |

轮换独立 Key 时，等在途工作结束，再新建同等权限的密钥。编辑该连接，填写新值并保存，重新连接。核对一次真实 Dot 调用后，再在 Platform 撤销旧密钥。因泄露而停用时应立即在 Platform 撤销受影响的凭据。
