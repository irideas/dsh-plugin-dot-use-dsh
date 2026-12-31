# Create an OpenAI tunnel and link your ChatGPT workspace

[中文](create-tunnel.md) · English · [Setup guide](../getting-started.en.md)

On OpenAI Platform, select the organization that manages the tunnel and link the ChatGPT workspace where you use ChatGPT Dots. Choose which directories to share later in DSH.

![Link the ChatGPT workspace and use the same Tunnel ID in DSH and ChatGPT](../images/create-tunnel.en.svg)

## Check permissions

| Action | Required access |
|---|---|
| Create, edit or link a tunnel on Platform | Tunnels **Read + Manage** |
| Connect the DSH client | Both the runtime identity and the key need **Read + Use** on the tunnel |
| Select the tunnel in ChatGPT | The plugin creator needs **Read + Use** on the tunnel and permission to add custom MCP plugins in the workspace |

Admins can configure [Roles](https://platform.openai.com/settings/organization/people/roles) and assign them through [Groups](https://platform.openai.com/settings/organization/people/groups). If you have a dedicated tunnel, verify its workspace and permissions, then [prepare a runtime key](create-runtime-key.en.md).

## Create the tunnel

1. Open [Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels), check **Organization** and create a tunnel named `dsh-demo`.
2. Select the target **ChatGPT Workspace**. If the form requires a **Workspace ID**, ask an admin to check [Workspace settings](https://help.openai.com/en/articles/8411955-managing-workspace-settings-in-chatgpt-enterprise).
3. Set **Network restrictions** according to organization policy. For IP allowlists, use the address OpenAI sees from the DSH host, accounting for any gateway or proxy.
4. Copy the full **Tunnel ID** starting with `tunnel_` from the tunnel details. The DSH connection and the tunnel can have different names. Match them by ID. Each DSH instance can bind an ID to only one connection.

If the tunnel is missing in ChatGPT, check the active workspace, tunnel association and plugin creator’s permissions. See the [OpenAI tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) and [permission reference](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md).

Next, [prepare a runtime key](create-runtime-key.en.md) or [create the DSH connection](../getting-started.en.md#dsh).
