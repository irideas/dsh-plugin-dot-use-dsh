import { readArtifact } from '../artifacts/index.ts'
import type { Runtime } from '../host/runtime.ts'
import type { Artifact, ArtifactRead } from './panel-types.ts'
import { Fault, type Data } from '../types.ts'

export async function delivery(rt: Runtime, action: string, p: Data, signal?: AbortSignal): Promise<Data> {
  if (typeof p.jobId !== 'string') throw new Fault('INVALID_ARGUMENT')
  const j = rt.journal.get(rt.access, p.jobId)
  const invoke = (name: string, args: Data) => rt.call(name, { job_id: j.job_id, ...args }, signal)
  switch (action) {
    case 'session.check': {
      if (
        !j.session_id ||
        j.session_id !== p.sessionId ||
        j.workspace_id !== p.workspaceId ||
        ['creating', 'withdrawn'].includes(j.stage)
      )
        throw new Fault('NOT_FOUND')
      const binding = rt.config.workspaceBindings.find((b) => b.id === j.workspace_id)
      if (!binding) throw new Fault('SCOPE_DENIED')
      await rt.host.verify(binding)
      return { sessionId: j.session_id, workspaceId: j.workspace_id }
    }
    case 'task.archive': {
      const result = await invoke('harness_archive_task', { archived: p.archived, request_id: p.requestId })
      return { jobId: result.job_id, archived: result.archived }
    }
    case 'question.answer': {
      if (
        !j.interactions?.some(
          (i: Data) => i.kind === 'question' && i.channel === 'dot' && i.interaction_id === p.interactionId,
        )
      )
        throw new Fault('INTERACTION_EXPIRED')
      const response = await invoke('harness_answer_question', {
        interaction_id: p.interactionId,
        request_id: p.requestId,
        answers: p.answers,
      })
      return { accepted: response.accepted === true, applied: response.applied === true }
    }
    case 'artifacts.page': {
      const review = await invoke('harness_review_delivery', { offset: p.offset ?? 0, limit: 10 })
      return {
        items: review.items.map((a: Data): Artifact => ({
          artifactId: a.artifact_id,
          revision: a.revision,
          jobId: j.job_id,
          workId: j.work_id,
          workspaceId: j.workspace_id,
          sessionId: j.session_id,
          title: a.name,
          workTitle: j.title,
          kind: a.kind,
          summary: a.summary,
          path: a.path,
          bytes: a.size,
          source: a.uri,
          availability: a.availability,
          readable: a.availability !== 'unavailable',
          createdAt: a.created_at,
        })),
        nextOffset: review.next_offset ?? undefined,
        observedAt: new Date().toISOString(),
      }
    }
    case 'artifact.read': {
      const r = await readArtifact(rt, {
        job_id: j.job_id,
        artifact_id: p.artifactId,
        revision: p.artifactRevision,
        offset: p.offset ?? 0,
        max_bytes: 8192,
      })
      if (r.revision !== p.artifactRevision) throw new Fault('REVISION_CHANGED')
      return {
        artifactId: p.artifactId,
        revision: r.revision,
        availability: r.availability ?? 'available',
        text: r.text,
        start: r.start_byte,
        end: r.end_byte,
        total: r.total_bytes,
        nextOffset: r.has_more ? r.end_byte : undefined,
      } satisfies ArtifactRead
    }
    case 'changes.page': {
      const list = await invoke('harness_list_changes', { offset: p.offset ?? 0, limit: 10 })
      return {
        items: list.items.map((c: Data) => ({
          changeId: c.change_id,
          path: c.path,
          revision: c.revision,
          available: c.diff_available,
          stale: c.stale,
          source: c.source,
        })),
        partial: list.partial,
        nextOffset: list.next_offset ?? undefined,
      }
    }
    case 'change.read': {
      const r = await invoke('harness_read_diff', {
        change_id: p.changeId,
        revision: p.artifactRevision,
        offset: p.offset ?? 0,
        limit: 80,
      })
      return {
        text: r.diff,
        start: r.offset,
        truncated: r.truncated,
        stale: r.stale,
        nextOffset: r.next_offset,
      }
    }
    default:
      throw new Fault('INVALID_ARGUMENT')
  }
}
