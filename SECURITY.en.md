# Security and private reporting

[中文](SECURITY.md) · English

Contact the maintainers through [GitHub private vulnerability reporting](https://github.com/irideas/dsh-plugin-dot-use-dsh/security/advisories/new). Include affected plugin, DSH and Node.js versions. Use fictional files and two sample workspaces to demonstrate the steps, expected boundary and impact. Reproduce on the current baseline where possible. Keep vulnerability details out of public issues and pull requests.

Omit real API keys, login links, webhook URLs, signatures, configuration stores, databases, conversation text and full logs. If a credential leaks, revoke or rotate it with the issuer first, then review access and audit records.

## Before enabling access

- Test in an isolated workspace. Select only directories approved for reading, model processing and modification. Review session history for private material.
- Use a separate least-privilege key per tunnel. Limit workspace scope and decide explicitly whether future directories should be included. A connection name cannot identify a person.
- Restrict DSH administration to trusted people. Protect the runtime account, state and backups. Never share the internal MCP port or DSH sign-in link.
- Leave engineering commands off until you verify [isolation requirements](docs/operation.en.md#engineering). Temporary command copies and persistent workspace writes have separate permissions.

## Stop access

Disconnect the affected connection and check running jobs and changes. Cancel individual jobs if needed and verify their status. Revoke ChatGPT permissions and tunnel credentials as appropriate. Deleting local configuration cannot retract data or actions. See [maintenance and recovery](docs/operation.en.md#recovery).
