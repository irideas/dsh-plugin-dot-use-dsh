# Contributing to dot-use-dsh

[中文](CONTRIBUTING.md) · English

Read the [product scope](specs/01-product.en.md) and [sample request](specs/v0.7/README.en.md). File a minimal reproduction in [Issues](https://github.com/irideas/dsh-plugin-dot-use-dsh/issues). Report authorization bypasses and data or credential leaks [privately](SECURITY.en.md).

## Local checks

Use Node.js ≥ 24.22.0 and npm at the repository root. Basic tests use temporary directories and a synthetic model. They require no OpenAI key, tunnel or live workspace.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:tls
npm run test:package
```

`npm test` builds the server and Web client first. After building, rerun an individual test with a command such as `node --test test/recovery/events.test.ts`. Verify the final archive for package or installation changes. Follow the [test guide](docs/acceptance.en.md) for UI, engineering isolation and long jobs. Record the environment and reasons for skipped tests. Distinguish simulation, live connections and actual user-visible results.

## Where to work

| Area | Code | Preserve |
|---|---|---|
| Tools, resources and prompts | `src/mcp/`, `src/host/` | Check scope and revision first. Reuse tools, update [contracts](specs/03-contracts.en.md) and runnable examples |
| Concurrency, follow-ups and recovery | `src/work/`, `src/storage/` | Recover lost receipts with the same request ID. Retries must not duplicate writes |
| Events and audit | `src/events/`, `src/audit/` | Verify delivery, processing and visible replies separately. Omit credentials and message bodies |
| Web administration | `client/`, `src/admin/` | Isolate late responses across connections. Check keyboard navigation, narrow screens and both languages |

Keep a pull request focused. Describe user-visible changes, reproduction steps, tests and limitations. Prefer a failing regression test first. Use fictional screenshots. Exclude build output, personal settings, real sessions and logs.
