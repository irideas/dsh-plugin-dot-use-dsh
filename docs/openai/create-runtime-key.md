# 配置通道运行密钥

中文 · [English](create-runtime-key.en.md) · [接入教程](../getting-started.md)

DSH 主机上的通道客户端用运行密钥连接 [OpenAI Tunnel](create-tunnel.md)。建议每条连接使用独立的受限密钥。插件不接受 Admin API Key。模型调用由 DSH 的模型提供方单独配置。

![运行身份和密钥都需要目标通道的 Read 和 Use 权限](../images/create-runtime-key.svg)

## 创建独立 Key

1. 在创建通道的 Platform 组织中，确认用户或服务账号拥有目标通道的 **Read + Use** 权限。
2. 打开 [API keys](https://platform.openai.com/settings/organization/api-keys)，选择所属身份和项目，创建密钥。将 **Permissions** 设为 **Restricted**，只勾选 **Tunnels → Read、Use**。缺少选项时请管理员[核对权限](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md)。
3. 将密钥保存到密码管理器。在受信的 DSH Web 中进入 **Dot 连接 → 添加连接 → 通道凭据**，选 **独立 Key**，只在密码框输入密钥。DSH 凭据服务负责保存。

## 复用已有密钥

若获准共用，且现有密钥属于同一组织并具备上述权限，可选 **复用 DSH 的 OPENAI_API_KEY**。DSH 的凭据服务按名称解析已有密钥，无需复制。检测到密钥后，仍需核对通道权限。轮换共享密钥会影响所有使用方。

[返回 DSH 选择工作区并创建连接](../getting-started.md#dsh)。

## 更换独立 Key

常规轮换时，等该连接的委派全部结束，在 **设置 → 编辑连接** 输入新密钥，点 **保存更改**。在线连接会重连，已断开的连接需要手动连接。通过[工作区查询](configure-chatgpt.md#scope)验证后再撤销旧密钥。如有泄露，立即在 Platform 撤销受影响的密钥。
