# Changelog

[中文](CHANGELOG.md) · English

## [0.8.0] · 2026-12-31

- Settings show how the tunnel and callback routes are configured. Copied diagnostics omit proxy addresses.
- Expand diagnostics to inspect recent calls and copy a redacted summary. Refresh workspaces while editing without losing the draft.
- Distinguish pending, queued and incomplete work. Retry unconfirmed answers with the same request ID. Copy paginated text up to 1 MiB.
- Inspect execution history, deliveries and client receipts separately. Each new delivery preserves subscription details at enqueue time.

## [0.7.0] · 2026-12-31

- The DSH Web plugin follows the host language. The documentation, screenshots and [website](https://dot-use-dsh.irideas.pro/en/) are available in Simplified Chinese and English.
- Choose separately whether to connect immediately and whether to connect on startup. Saving a name or startup preference keeps the tunnel running. Connections disabled before upgrade remain off.
- Notifications show execution, delivery and actual client acknowledgements. Expand details for subscriptions, retries and IDs. Diagnostics focus on connection health, recent successful calls and actionable errors.
- Removed the unobservable `user_visible` and `dot_trigger` fields. Use delivery records and client receipts. Tool names and arguments remain unchanged.
- Added [npm distribution](https://www.npmjs.com/package/dot-use-dsh). GitHub Releases include the same package and its SHA-256 checksum. [Upgrade guide](docs/operation.en.md)

## [0.6.0] · 2026-12-31

**Upgrading from 0.5** · Refresh MCP tool and event lists. Custom clients should remove `acceptance` from new and continued requests, include requirements in `task` and drop subscriptions to the removed events.

- DSH reports execution results. ChatGPT Dots assesses the deliverables. Existing records recalculate without running the work again.
- Archive or restore finished tasks without changing execution state, losing results or repeating notifications. Work moves to the archive once all its tasks are archived.
- The guide opens on its own. Returning restores the selected tab. Connection editing keeps both navigation levels visible.
- Removed pending reviews, plugin verdicts, automated milestones and the events `verification.passed`, `verification.failed` and `work.milestone_reached`. Command output, tests and file changes remain available.
- Fixed completion detection for single and parallel tasks and lookup of the latest follow-up result.

## [0.5.0] · 2026-12-30

- Renamed `dot-work-with-dsh` to `dot-use-dsh`. Each connection has tabs for work, artifacts, notifications, diagnostics and settings.
- Added grouped delegation, queued follow-ups, progress summaries and responses to ordinary DSH questions.
- Added MCP resource URIs for work, answers, files and diffs. Pass specific answers and files through `inputs`.
- Fixed late subscriptions after several tasks finished close together.

## [0.3.0] · 2026-12-30

- Added the DSH Web sidebar entry for connection management, work history and notification tracing.
- Replaced permission tiers with workspace scope and an independent isolated command option. Coordinate writes when connections share a workspace.

## [0.2.0] · 2026-12-30

- First public version as `dot-work-with-dsh`. Delegate, continue, cancel and read results from ChatGPT Dots or connected Codex sessions.
- Configure multiple private tunnels and workspace scopes in DSH Web with a managed Tunnel Client.
- Read long responses in pages, inspect tool history and verify delivery receipts.

[0.6.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.6.0
[0.5.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/e57817fb82156131ec9a681d452804fe1fbeec6d
[0.3.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/739d22d25713dd7dbc74e3126180cd224171362e
[0.2.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/ff684b247529d1de6926ef64a3c7769ce69e37fd
[0.7.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.7.0
[0.8.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0
