# 01　Product boundaries

[中文](01-product.md) · English

[Specifications](README.en.md) · [Architecture](02-architecture.en.md) · [Getting started](../docs/getting-started.en.md)

**Delegate to Dot. Run in DSH.**

A Dot interprets the goal, divides the work, checks the results and reports back. DSH can keep running tasks after the user leaves the chat. The plugin tracks where each job ran and the evidence it produced. Users can inspect the sessions and source material in DSH Web.

## One assignment, three sets of exercises

> Prepare 30 exercises each on Git, SQL and API testing in the training workspace. Tell me when each set is ready.

1. The Dot confirms the workspace and registers one work item with three independent jobs using the [parallel request](03-mcp.en.md#parallel). DSH creates a session for each subject.
2. The client can subscribe to each job’s completion or look it up by ID. If two succeed and one fails, the group shows a partial failure.
3. The SQL session ends normally but returns 29 questions. The plugin records completed execution. The Dot notices the missing question and, with authorization, requests one more in the same session. The follow-up has a new job ID. The first ID still identifies the original answer.
4. For an independent review, the Dot can pass [a revision within the size limit](03-mcp.en.md#inputs) to a new session on the same connection and workspace. Archiving preserves the execution outcome.

## Objects and ownership

| Object | Owner | Meaning |
|---|---|---|
| Connection | Plugin | Identity, credential reference, workspace scope and startup settings for one tunnel |
| Workspace | DSH | Registered working directory and session membership |
| Work item | Plugin | Constraints, assignments, rationale and revision for one goal |
| Job | Plugin | Receipt, state, evidence and session reference for one execution |
| Session | DSH | Messages, tool history and continuation context |
| Artifact | Plugin stores references, DSH or the workspace holds the original | A verifiable answer or file revision |

## User interfaces

Configure each tunnel separately in ChatGPT. People using the same connection share its scope. The Dot can relay ordinary answers. Users handle approvals in DSH.

The [DSH management UI](05-management.en.md) covers work, artifacts, notifications, diagnostics and settings. Cards and proactive replies depend on [client capabilities](../docs/openai/clients.en.md). A tools-only client can retrieve a job by ID and read the original in pages.
