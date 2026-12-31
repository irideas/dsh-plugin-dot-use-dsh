# 创建 OpenAI Tunnel 并关联 ChatGPT 工作区

中文 · [English](create-tunnel.en.md)

[接入总览](../getting-started.md) · **创建通道** → [准备运行密钥](create-runtime-key.md) → [添加 DSH 连接](../getting-started.md#dsh) → [安装 ChatGPT 插件](configure-chatgpt.md)

在 OpenAI Platform 创建一条私有通道，让 ChatGPT 能通过它访问 DSH 提供的工具。已有专属通道时，核对组织、工作区和权限即可。下文以 ChatGPT Dots 为例，使用支持插件的 Codex 时也应核对实际登录的 ChatGPT 工作区。

![创建通道示意图。平台组织管理通道，关联的 ChatGPT 工作区可选择通道，DSH 和 ChatGPT 使用同一 Tunnel ID。](../images/create-tunnel.svg)

## 开始前核对范围

假设你想让团队的 Dot 查询 DSH 里的「培训样例」。

| 你要找的对象 | 在哪里确认 | 在本例中的用途 |
|---|---|---|
| OpenAI Platform Organization | OpenAI Platform 的组织选择器 | 负责管理通道、成员角色和运行密钥。创建通道和密钥时都选这个组织 |
| ChatGPT Workspace | 准备安装 MCP 插件的 ChatGPT 空间 | 关联该空间，让有权限的人在添加自定义 MCP 插件时找到通道 |
| DSH 工作区 | DSH Web 左侧的工作区列表 | 「培训样例」对应的文件和原生会话范围。稍后在 DSH 插件里勾选 |
| Tunnel ID | 通道创建成功后，在 Platform 的通道详情查看 | 让 DSH 与 ChatGPT 选中同一条通信路径。仅有这个编号不能取得访问权限 |

一个账号可以属于多个组织和工作区。两个空间即使显示同一家公司名称，也要分别核对。仅在个人 Platform 组织创建通道，团队 ChatGPT 工作区可能看不到它。[OpenAI 的关联规则](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

## 1. 找到目标 ChatGPT 工作区

1. 在 ChatGPT 网页切换到准备安装插件的空间，确认该空间允许添加自定义 MCP 插件。
2. 如果 Platform 创建页能列出该工作区，按名称和编号核对后直接选择。需要手填时，在目标 ChatGPT 工作区点击头像，打开 **Workspace settings**。Enterprise 管理员可在管理设置里查到 **Workspace ID**，通常显示为一串带连字符的 UUID。[工作区设置入口](https://help.openai.com/en/articles/8411955-managing-workspace-settings-in-chatgpt-enterprise) · [官方查找步骤](https://help.openai.com/en/articles/20001323-corporate-network-controls-in-chatgpt-enterprise)
3. 不同套餐和角色的菜单可能不同。若没有入口，请工作区管理员核对编号及自定义 MCP 权限。个人账号应在对应的个人 Platform 组织下操作，按页面列出的可用关联选择。不要拿聊天网址中的会话号、API Project ID 或 DSH 目录名代填。

## 2. 核对自己能做哪一步

| 操作 | 谁需要具备权限 | 最小通道权限 |
|---|---|---|
| 创建或修改通道、关联工作区 | 在 Platform 操作的人 | Tunnels **Read + Manage** |
| 让 DSH 客户端连接 | 运行密钥的所属身份及密钥本身 | 目标通道的 **Read + Use** |
| 在 ChatGPT 添加自定义 MCP 插件时选择通道 | 创建 ChatGPT 插件的人 | 目标通道的 **Read + Use**，还需目标工作区允许添加自定义 MCP 插件 |

同一人兼任三项时，需要同时具备对应权限。组织管理员可在 [Roles](https://platform.openai.com/settings/organization/people/roles) 设置 Tunnels 权限，经 [Groups](https://platform.openai.com/settings/organization/people/groups) 分配给成员。只用一条通道且平台提供按通道分配的 **User** 角色时，可仅授予该通道的使用权。[官方角色示例](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-role.png) · [用户组分配示例](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-group-role.png)

## 3. 在 Platform 创建通道

1. 打开 [OpenAI Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels)，再次确认当前组织。点击创建通道。对照 [v0.0.23 官方创建窗口截图](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-create-modal.png)。
2. 为通道起一个容易辨认的名字，例如 `dsh-training`。说明里可写「ChatGPT Dots 访问培训样例」。不要填写密钥、服务登录链接或工作区内的文件内容。
3. 核对 **Organization** 指向负责管理的 Platform 组织。在 **ChatGPT Workspace** 一栏选择目标空间或填入刚才核实的 Workspace ID。只关联确实需要访问的范围。
4. 如页面出现 **Network restrictions**，按组织现有网络策略选择。使用出口 IP 白名单时，先由网络管理员确认运行 DSH 的主机经代理或网关后的实际出口。不要凭浏览器所在电脑的地址推断服务端出口，也不要为了消除报错关闭组织限制。
5. 创建后进入通道详情，复制完整 **Tunnel ID**（以 `tunnel_` 开头）。等待新通道生效后再连接。此时尚未启动 DSH 端客户端，暂时没有在线连接属于正常情况。[v0.0.23 权限与创建说明](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)

## 如果找不到通道

- **没有创建按钮**。先检查组织选择和当前账号的 Read、Manage。运行密钥无法代替网页账号获取管理权限。
- **关联工作区时验证失败**。确认同一登录账号在 Platform 能管理目标通道，且在目标 ChatGPT 空间具备相应通道管理权限或属于工作区管理员、所有者。仍失败时联系 OpenAI 客户团队。无客户团队的 Business 用户可向 [OpenAI 支持](https://help.openai.com/) 提供组织 ID、工作区 ID、错误和请求编号，省略密钥和登录信息。
- **已创建，但 ChatGPT 列表里没有**。返回通道详情复核 workspace 关联，再检查 ChatGPT 当前空间、创建者的 Read、Use 及工作区插件策略。新授予的角色可能需要等待生效。不要连续重复创建同名通道。

同一 DSH 实例不能重复绑定一个 Tunnel ID。不同团队需要隔离资料时，分别准备独立的 DSH 工作区、Tunnel 和 ChatGPT 插件。

**下一步**　[为客户端准备受限运行密钥](create-runtime-key.md)。如果密钥已经准备好，回到 [DSH 创建连接](../getting-started.md#dsh)。
