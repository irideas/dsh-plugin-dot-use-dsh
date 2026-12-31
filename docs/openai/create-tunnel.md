# 创建 OpenAI Tunnel 并关联 ChatGPT 工作区

中文 · [English](create-tunnel.en.md) · [接入教程](../getting-started.md)

先在 OpenAI Platform 选择管理通道的组织，再关联要使用 ChatGPT Dots 的工作区。允许访问的目录稍后在 DSH 中选择。

![关联 ChatGPT 工作区，在 DSH 和 ChatGPT 选用同一个 Tunnel ID](../images/create-tunnel.svg)

## 核对权限

| 操作 | 所需权限 |
|---|---|
| 在 Platform 创建、编辑通道或关联工作区 | Tunnels **Read + Manage** |
| 让 DSH 客户端连接 | 运行身份与密钥都具备目标通道的 **Read + Use** |
| 在 ChatGPT 选择通道 | 插件创建者具备目标通道的 **Read + Use**，且工作区允许自定义 MCP 插件 |

管理员可在 [Roles](https://platform.openai.com/settings/organization/people/roles) 设置权限，通过 [Groups](https://platform.openai.com/settings/organization/people/groups) 分配。已有专用通道时，核对关联和权限后直接[准备运行密钥](create-runtime-key.md)。

## 创建通道

1. 打开 [Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels)，核对 **Organization**，创建名为 `dsh-demo` 的通道。
2. 在 **ChatGPT Workspace** 选择目标工作区。需要手填时，请管理员在 [Workspace settings](https://help.openai.com/en/articles/8411955-managing-workspace-settings-in-chatgpt-enterprise) 核对 **Workspace ID**。
3. 按组织策略设置 **Network restrictions**。若启用 IP 白名单，填入 DSH 主机访问 OpenAI 时的实际出口 IP，使用代理时需核对代理出口。
4. 创建后在通道详情复制完整的 **Tunnel ID**（以 `tunnel_` 开头）。DSH 连接名与通道名可以不同，两端按编号匹配。同一 DSH 实例中，一个编号只能绑定一条连接。

ChatGPT 中找不到通道时，先核对当前工作区、通道关联和插件创建者的权限。[OpenAI 通道指南](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [权限说明](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)

下一步，[准备运行密钥](create-runtime-key.md)或[返回 DSH 创建连接](../getting-started.md#dsh)。
