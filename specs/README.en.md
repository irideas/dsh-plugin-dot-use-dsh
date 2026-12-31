# dot-use-dsh specifications

[中文](README.md) · English

These chapters describe the current implementation. For installation, see [Getting started](../docs/getting-started.en.md). For release differences, see the [changelog](../CHANGELOG.en.md). Select a release tag in the repository for its original contract.

| Question | Authoritative chapter |
|---|---|
| What do a Dot, the plugin and DSH each own? | [01 Product boundaries](01-product.en.md) |
| How does a request reach DSH? Which data belongs to each connection? | [02 Runtime architecture](02-architecture.en.md) |
| How can a client call tools, read resources and subscribe to events? | [03 MCP contract](03-mcp.en.md) |
| How do continuation, cancellation, recovery and evidence work? | [04 Execution and evidence](04-execution.en.md) |
| What changes on screen when a connection or workspace scope changes? | [05 Management UI](05-management.en.md) |
| Which credentials, processes, routes and storage does the plugin require? | [06 Operations](06-operations.en.md) |
| Which scenarios need verification and what counts as evidence? | [07 Verification matrix](07-verification.en.md) |

## Follow a task

- **Parallel work**　[Example request](03-mcp.en.md#parallel) → [Job chains and states](04-execution.en.md#lifecycle) → [Delivery and reporting](03-mcp.en.md#receipts).
- **Hand off a source**　[Get a resource URI](03-mcp.en.md#resources) → [Reference a revision](03-mcp.en.md#inputs) → [Check evidence](04-execution.en.md#evidence).
- **Delivery checklist**　[Card protocol](03-mcp.en.md#apps) → [Client support](../docs/openai/clients.en.md#apps) → [Verification steps](../docs/acceptance.en.md#apps).

Define each rule in its owning chapter. Update both languages, related tests and user guides together. Keep proposals in the [backlog](backlog.en.md).
