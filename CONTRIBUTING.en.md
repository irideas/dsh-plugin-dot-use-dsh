# Contributing

[中文](CONTRIBUTING.md) · English

Open an [issue](https://github.com/irideas/dsh-plugin-dot-use-dsh/issues) with minimal steps to reproduce the problem. [Report security issues privately](SECURITY.en.md).

## Local checks

Use Node.js ≥ 24.22.0, npm, OpenSSL and tar at the repository root. The basic checks run without an OpenAI key or tunnel.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
```

`npm test` builds the plugin first. After the build, rerun a single test with a command such as `node --test test/recovery/events.test.ts`. See the [test guide](docs/acceptance.en.md) for UI, long-running tasks and isolated commands.

## What to check

| Area | Code | Check |
|---|---|---|
| MCP | `src/mcp/`, `src/host/` | Access scope, revisions, [contracts](specs/03-mcp.en.md) and examples agree |
| Tasks and recovery | `src/work/`, `src/storage/` | Retrying with the same request ID writes only once |
| Events and audit | `src/events/`, `src/audit/` | Check delivery, receipts and replies separately. Verify log redaction |
| Management UI | `client/`, `src/admin/` | Check data after switching connections, both languages, keyboard navigation and narrow screens |
| Documentation | [Specifications](specs/README.en.md) and `docs/` | Update both languages, language switches and local links. Check tool examples with `node --test test/contracts/documentation.test.ts` and package links with `npm run test:package` |

Keep each pull request focused. Describe user-visible changes and test results. Include regression tests for fixes. Use sample data in screenshots and exclude personal settings, logs and build output.
