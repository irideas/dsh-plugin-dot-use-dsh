# Create an OpenAI tunnel and link the ChatGPT workspace

[中文](create-tunnel.md) · English

[Setup](../getting-started.en.md) · **Create a tunnel** → [Runtime key](create-runtime-key.en.md) → [DSH connection](../getting-started.en.md#dsh) → [ChatGPT plugin](configure-chatgpt.en.md)

Create a private tunnel on OpenAI Platform so ChatGPT can reach DSH tools. If you already have a dedicated tunnel, verify ownership, workspace and permissions. Codex users should also check their signed-in ChatGPT workspace.

![Link the ChatGPT workspace and select the same tunnel ID in DSH and ChatGPT](../images/create-tunnel.en.svg)

## Check the scope

Suppose a team Dot should query Training.

| Object | Where to check | Purpose |
|---|---|---|
| Platform organization | Platform organization selector | Manages tunnels, roles and runtime keys. Use it for both tunnel and key creation |
| ChatGPT workspace | Where you will install the MCP plugin | Link this workspace so authorized people can select the tunnel |
| DSH workspace | Web sidebar | Files and native sessions in Training. Select it later in DSH |
| Tunnel ID | Platform tunnel details | Identifies the same route on both sides. Confers no access by itself |

Accounts may belong to several organizations and workspaces. Check both even if the company names match. A personal tunnel may be invisible to the team. See [linking rules](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).

## 1. Identify the target workspace

1. Switch to the target ChatGPT workspace and confirm custom MCP plugins are permitted.
2. Select the listed workspace on Platform after checking its name and ID. For manual entry, open **Workspace settings** from your avatar. Enterprise admins can locate the **Workspace ID**, usually a hyphenated UUID. See [settings](https://help.openai.com/en/articles/8411955-managing-workspace-settings-in-chatgpt-enterprise) and [ID lookup](https://help.openai.com/en/articles/20001323-corporate-network-controls-in-chatgpt-enterprise).
3. Menus depend on plan and role. Ask a workspace admin to confirm the ID and MCP policy if needed. For a personal account use the corresponding personal organization and available associations. Never substitute a chat ID, API project ID or directory name.

## 2. Verify permissions

| Action | Principal | Minimum tunnel access |
|---|---|---|
| Create, edit or link a tunnel | Platform operator | Read + Manage |
| Connect DSH | Both runtime identity and key | Read + Use on the tunnel |
| Select a tunnel in ChatGPT | Plugin creator | Read + Use plus permission to add custom MCP plugins |

One person performing all three needs all corresponding permissions. Admins configure [Roles](https://platform.openai.com/settings/organization/people/roles) and assign them through [Groups](https://platform.openai.com/settings/organization/people/groups). Prefer a tunnel-specific **User** role where available. See the [role](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-role.png) and [group](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-group-role.png) examples.

## 3. Create the tunnel

1. Open [Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels), check the organization and start creation. See the [v0.0.23 dialog](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-create-modal.png).
2. Name it `dsh-training` and describe its purpose, such as “ChatGPT Dots access to Training.” Omit secrets, sign-in links and file contents.
3. Check **Organization** and select the target **ChatGPT Workspace** or enter its verified ID. Limit access to the required scope.
4. Follow organization policy for **Network restrictions**. For IP allowlists, have the network administrator verify actual DSH egress after proxying. Never infer it from your browser machine or disable restrictions to clear an error.
5. Copy the full **Tunnel ID** beginning with `tunnel_` and allow propagation. Zero active connections is normal before the DSH client starts. See [v0.0.23 permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md).

## If the tunnel is missing

- **No create button** — Check the organization and your account's Read and Manage roles. Runtime keys cannot grant website administration.
- **Link validation fails** — Check that the same account manages the tunnel on Platform and has the required tunnel management role or workspace owner/admin access in ChatGPT. Contact the OpenAI account team if needed. Business users without one can send organization and workspace IDs, error and request ID to [support](https://help.openai.com/). Omit credentials.
- **Missing in ChatGPT** — Check the workspace link, active workspace, creator's Read and Use permissions and plugin policy. Allow time for role changes before creating duplicates.

A DSH instance accepts each tunnel ID once. Isolate teams using separate DSH workspaces, tunnels and ChatGPT plugins.

[Prepare a restricted runtime key](create-runtime-key.en.md) or [create the DSH connection](../getting-started.en.md#dsh).
