# Security and access control

[中文](SECURITY.md) · English

## Report a vulnerability

[Report privately on GitHub](https://github.com/irideas/dsh-plugin-dot-use-dsh/security/advisories/new). Include plugin, DSH and Node.js versions, reproduction steps and impact. Use sample data and remove credentials, sign-in links, callback URLs and conversation text. If a credential leaks, revoke or rotate it first, then check access logs.

## Grant workspace access

- Select only directories approved for reading, model processing and editing. Review session history and the setting for automatically including future workspaces.
- Connections to the same workspace can share files and native sessions. Each connection has its own work records, subscriptions and task controls.
- Prefer a separate restricted key per tunnel. Limit DSH Web administration to trusted people. Protect the local MCP port, runtime account, state and backups.
- Check [isolation requirements](docs/operation.en.md#engineering) before enabling engineering commands. Commands run in temporary copies. File tools can edit the workspace directly.

## Revoke access

**Planned shutdown**  Stop new submissions. Use the original connection to review active jobs, let them finish or cancel them individually and check file changes. Have the subscriber unsubscribe. Disable automatic connection at startup, then disconnect. For permanent removal, revoke ChatGPT access, delete the DSH connection and revoke its dedicated key.

**Exposed credential**  Revoke affected grants and keys immediately and disconnect the tunnel. Check ongoing sessions, file changes and notifications in DSH. When rotating a shared key, update dependent services.

Manual disconnection preserves the startup preference. Accepted jobs and event deliveries may continue. Files already written remain in place. [Removal and recovery](docs/operation.en.md#recovery)
