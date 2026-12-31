# Configure a tunnel runtime key

[中文](create-runtime-key.md) · English · [Setup guide](../getting-started.en.md)

The client on the DSH host uses a runtime key to connect to an [OpenAI tunnel](create-tunnel.en.md). Prefer a dedicated key per connection. Configure model access separately with your DSH provider.

![Both the runtime identity and the key need Read and Use on the tunnel](../images/create-runtime-key.en.svg)

## Create a dedicated key

1. In the tunnel’s Platform organization, check that the key owner (a user or service account) has **Read + Use** on the tunnel.
2. Open [API keys](https://platform.openai.com/settings/organization/api-keys), select the owner and project, and create a key. Set **Permissions** to **Restricted**. Under **Tunnels**, select only **Read** and **Use**. If these options are missing, ask an admin to [check permissions](https://github.com/openai/tunnel-client/blob/v0.0.23/docs/permissions.md).
3. Save the key in a password manager. In a trusted DSH Web instance, open **Dot connections → Add connection → Tunnel credentials**. Choose **Dedicated key** and enter it only in the password field. The DSH credentials service stores it.

## Reuse an existing key

If sharing is authorized and the existing key meets the same organization and permission requirements, select **Use the DSH OPENAI_API_KEY**. DSH Web references the key on the host, so you do not need to copy it. Rotating a shared key affects every consumer.

[Return to DSH to select a workspace and create the connection](../getting-started.en.md#dsh).

## Rotate a dedicated key

Under **Settings → Edit connection**, enter the new key and choose **Save changes**. An active connection will reconnect. [Query the workspace list](configure-chatgpt.en.md#scope) before revoking the old key. Revoke a compromised key on Platform immediately.
