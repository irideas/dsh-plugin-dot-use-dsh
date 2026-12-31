# Configure the tunnel runtime key

[中文](create-runtime-key.md) · English

[Setup](../getting-started.en.md) · [Tunnel](create-tunnel.en.md) → **Runtime key** → [DSH connection](../getting-started.en.md#dsh) → [ChatGPT plugin](configure-chatgpt.en.md)

The official `tunnel-client` on the DSH host uses a runtime key to read and use the tunnel. Prefer a separate restricted key per connection with **Tunnels → Read + Use** only. Check its owner's scope too. A name or ID cannot narrow key permissions.

![Both the owner and key need Read and Use. Choose a dedicated key or explicitly reuse an authorized DSH credential](../images/create-runtime-key.en.svg)

## 1. Check the owner

In [Platform → Tunnels](https://platform.openai.com/settings/organization/tunnels), select the tunnel organization. Confirm the owning user or service account can read and use this tunnel. Both the identity and the key must allow the operation.

An admin with Read and Manage may still lack Use. See [roles and groups](create-tunnel.en.md) and the [permission example](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/images/tunnel-permissions-role.png).

## 2. Choose a source

### Recommended · Dedicated key

1. Open [API keys](https://platform.openai.com/settings/organization/api-keys) in the same organization. Start key creation, select the required owner and project and use a name like `dsh-training-runtime`.
2. Set **Permissions** to **Restricted**. Select only **Read** and **Use** under **Tunnels**. Leave inference, Manage and unrelated permissions off.
3. Store the key in an approved password manager. If Tunnels is missing, check the organization and runtime key page with an admin. Avoid All, read-only templates and Admin API keys.
4. In trusted DSH Web, open **Dot connections → Add connection**. Choose a dedicated tunnel key. Enter it only in the password field. DSH stores it through its credentials service. Leave it blank during edits only when the form confirms that the saved key will be retained.

Web configuration requires neither `CONTROL_PLANE_API_KEY` nor `OPENAI_ADMIN_KEY`. See [permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md) and [credential references](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/configuration.md).

### Optional · Reuse OPENAI_API_KEY

Explicitly select reuse only with authorization and a matching organization, identity and permissions. The DSH Web host resolves the credential. Setting a local shell variable cannot change a remote service.

- Once DSH detects the source, choose reuse without copying a key or typing the variable name in the password field.
- If unavailable, ask the operator to check resolution or use a dedicated key. Model access alone proves nothing about tunnel access.
- Shared key rotation affects all consumers. Avoid revoking a shared model key just to disable one connection.

### Credential owners

| Credential | Consumer | Purpose |
|---|---|---|
| Tunnel runtime key | Official client | Read and use the tunnel |
| Model credential | DSH provider | Run delegated work. DSH can use a different provider |
| Local MCP token | Managed client and plugin | Authenticate locally. Managed automatically |
| Event signing and callback material | Plugin and subscription platform | Validate and deliver events during subscription |

Keep values out of chats, tunnel descriptions, plugin names and repositories. Record only error codes, times, source choices and permissions for troubleshooting.

## 3. Verify and rotate

In the [DSH form](../getting-started.en.md#dsh), select the test workspace, enable immediate connection and choose **Create connection**. A manual check verifies the client, downloads it if needed, runs local diagnostics and looks up the tunnel and proves only Read. [Check Use and networking](../tunnel.en.md) if needed. Once connected, [configure ChatGPT](configure-chatgpt.en.md).

For planned rotation, let active work finish. Create an equally restricted replacement, enter it under **Settings → Edit connection** and save changes. Connect manually if stopped. Verify a real query before revoking the old key. Revoke a leaked key immediately on Platform.
