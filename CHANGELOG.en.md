# Changelog

[中文](CHANGELOG.md) · English

## [0.8.2] · 2026-12-31

- Saving workspace access refreshes the connection and informs other open management tabs. Restoring access brings previous work back into view.
- Fixed stale pagination in Work, Artifacts, Notifications and diagnostic calls. The empty state links to workspace settings.
- Updated the project icon across the README, website and DSH interface.

## [0.8.1] · 2026-12-31

- Added a field guide for connecting ChatGPT over a tunnel and a DSH settings screenshot. Reorganized both READMEs.
- Shortened setup, troubleshooting and protocol guides in both languages. Documented direct and proxied access by destination.
- Proxy validation now shows the address format and port range.

## [0.8.0] · 2026-12-31

- Settings show the proxy source for tunnels and callbacks. Refreshing workspaces preserves drafts.
- Diagnostics show technical details, recent calls and a redacted summary.
- Work distinguishes pending tasks, queued follow-ups and missing records. Retry unconfirmed answers with the original request ID. Copy full text up to 1 MiB.
- Notifications separate execution, deliveries and receipts. Each delivery retains subscription details from enqueue time.

## [0.7.0] · 2026-12-31

- Added Simplified Chinese and English following the DSH language setting. Published to [npm](https://www.npmjs.com/package/dot-use-dsh).
- Set immediate and startup connections independently. Renaming a connection or changing startup settings keeps it online.
- Added delivery details and recent calls. Custom clients should use delivery records and receipts in place of the removed `user_visible` and `dot_trigger` fields.

## [0.6.0] · 2026-12-31

- Work reports execution status. Removed pending reviews and automatic milestones. Archiving preserves sessions and artifact references.
- Fixed completion tracking for parallel work and result lookup after follow-ups. The guide opens separately. Editing keeps connection navigation visible.
- **Upgrade** · Refresh MCP tools and events. Move requirements from `acceptance` into `task`, remove that parameter and stop subscribing to `verification.passed`, `verification.failed` and `work.milestone_reached`. [Upgrade guide](docs/operation.en.md)

## [0.5.0] · 2026-12-30

- Renamed the plugin to `dot-use-dsh` and organized the interface by connection.
- Added grouped tasks, queued follow-ups and replies to DSH questions. Pass a specific answer or file revision to another session with `inputs`.
- Fixed late subscriptions when several tasks finished close together.

## [0.3.0] · 2026-12-30

- Added Dot connections to the DSH sidebar. Replaced access tiers with workspace scope and an isolated command switch. Coordinated writes across connections.

## [0.2.0] · 2026-12-30

- First release as `dot-work-with-dsh` with multiple tunnels, task delegation, follow-ups, cancellation, paginated results and delivery records.

[0.8.2]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.2
[0.8.1]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.1
[0.8.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.8.0
[0.7.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.7.0
[0.6.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/releases/tag/v0.6.0
[0.5.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/e57817fb82156131ec9a681d452804fe1fbeec6d
[0.3.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/739d22d25713dd7dbc74e3126180cd224171362e
[0.2.0]: https://github.com/irideas/dsh-plugin-dot-use-dsh/tree/ff684b247529d1de6926ef64a3c7769ce69e37fd
