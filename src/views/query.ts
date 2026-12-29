import {
  Fault,
  type Binding,
  type NativeHost,
  type Data,
  type Access,
  type SearchHit,
  type Job,
} from '../types.ts'
import { taskSummary, digest } from '../work/helpers.ts'
import { snapshot, checkRevision, changeSummary, readDiff } from '../files/index.ts'
import type { Journal } from '../work/index.ts'

export function page(items: Data[], args: Data): Data {
  const start = args.offset ?? 0,
    end = start + (args.limit ?? 20)
  return {
    items: items.slice(start, end),
    truncated: end < items.length,
    next_offset: end < items.length ? end : null,
  }
}
export class Views {
  readonly db: Journal
  readonly host: NativeHost
  constructor(db: Journal, host: NativeHost) {
    this.db = db
    this.host = host
  }
  async sessions(bindings: Binding[], args: Data) {
    const end = (args.offset ?? 0) + (args.limit ?? 20)
    if (bindings.length === 1) return this.host.listSessions(bindings[0], args)
    const items: Data[] = []
    let extra = false
    for (const b of bindings) {
      let offset = 0
      for (let n = 0; n < 20; n++) {
        const part = await this.host.listSessions(b, { ...args, offset, limit: Math.min(end - offset, 100) })
        items.push(...part.items)
        if (part.next_offset == null) break
        if (part.next_offset >= end || n === 19) {
          extra = true
          break
        }
        offset = part.next_offset
      }
    }
    const result = page(
      items.sort(
        (a, b) => b.updated_at.localeCompare(a.updated_at) || a.session_id.localeCompare(b.session_id),
      ),
      args,
    )
    return {
      ...result,
      scope: 'metadata',
      partial: extra,
      ...(extra && result.items.length ? { next_offset: end, truncated: true } : {}),
    }
  }
  async readSession(bindings: Binding[], args: Data) {
    for (const b of bindings) {
      try {
        return await this.host.readSession(b, args.session_id, args)
      } catch (err) {
        if (!(err instanceof Fault && err.code === 'NOT_FOUND')) throw err
      }
    }
    throw new Fault('NOT_FOUND')
  }
  async search(access: Access, bindings: Binding[], args: Data) {
    const fileWorkspaces = new Set(bindings.filter((b) => b.scopes.includes('files')).map((b) => b.id))
    const results = this.db
      .search(access, args)
      .filter((r) => r.kind !== 'artifact' || fileWorkspaces.has(r.workspace_id))
    const scope = args.work_id ? new Set(this.db.sessionsFor(access, args.work_id)) : undefined
    const unavailable: string[] = []
    for (const b of bindings) {
      for (const kind of ['session', 'message']) {
        if (args.kinds && !args.kinds.includes(kind)) continue
        try {
          const part = await (kind === 'session'
            ? this.host.listSessions(b, { query: args.query, limit: 100 })
            : this.host.searchMessages(b, {
                query: args.query,
                limit: 100,
                session_ids: scope && [...scope],
              }))
          if (part.partial || part.next_cursor || part.truncated) unavailable.push(kind)
          for (const hit of part.items) {
            if (scope && !scope.has(hit.session_id)) continue
            results.push({
              ...hit,
              workspace_id: b.id,
              kind,
              id: hit.id ?? hit.session_id,
              source_ref: hit.source_ref ?? 'session:' + hit.session_id,
            })
          }
        } catch {
          unavailable.push(kind)
        }
      }
    }
    const q = args.query.toLowerCase()
    const rank = (r: SearchHit) => (r.id === args.query ? 0 : r.title.toLowerCase().includes(q) ? 1 : 2)
    results.sort(
      (a, b) => rank(a) - rank(b) || b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id),
    )
    const version = digest([
      access,
      args.query,
      args.work_id,
      args.kinds,
      results.map((i) => [i.id, i.updated_at, i.work_revision, i.revision, i.start_byte]),
    ])
    const [hash, pos, extra] = args.cursor?.split('.') ?? [version, 0]
    const start = Number(pos),
      end = start + (args.limit ?? 5)
    if (
      extra !== undefined ||
      hash !== version ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      start > results.length
    )
      throw new Fault('CURSOR_EXPIRED')
    return {
      items: results.slice(start, end),
      truncated: end < results.length,
      partial: !!unavailable.length,
      missing: [...new Set(unavailable)],
      next_cursor: end < results.length ? version + '.' + end : undefined,
      ambiguous: results.filter((i) => i.title.toLowerCase() === q).length > 1,
    }
  }
  async changeList(b: Binding, j: Job, args: Data): Promise<Data> {
    const list: Data[] = j.changes ?? []
    const p = page(
      list.filter((v) => args.turn == null || v.turn === args.turn),
      args,
    )
    const out: Data[] = []
    let hidden = false
    for (const item of p.items) {
      const current = await checkRevision(b.root, item)
      if (current === 'unknown') {
        hidden = true
        continue
      }
      out.push({ ...changeSummary(item), current, stale: current !== 'current' })
    }
    return { ...p, items: out, partial: hidden || !!j.result?.partial, revision: j.result?.revision }
  }
  async diff(b: Binding, j: Job, args: Data) {
    const item = j.changes?.find((c: Data) => c.change_id === args.change_id)
    if (!item) throw new Fault('NOT_FOUND')
    return readDiff(b.root, item, args)
  }
  async detail(b: Binding, j: Job): Promise<Data> {
    const details: Data = {
      ...taskSummary(j),
      attempt_id: j.attempt_id,
      turns: j.turns ?? [],
      interactions: j.interactions ?? [],
      model_id: j.model_id,
      effort: j.effort,
      acceptance: j.acceptance,
      checks: j.checks ?? [],
      constraints: j.constraints,
      side_effects: j.cancel_requested ? '未撤回已写入的文件，进程退出状态需单独核实' : undefined,
    }
    const change = await this.changeList(b, j, { limit: 10 })
    const result = j.result ?? {}
    let stale = change.partial || change.items.some((v: Data) => v.stale)
    if (result.revision && j.mode === 'develop') {
      try {
        const now = await snapshot(b.root)
        stale ||= now.partial || now.revision !== result.revision
      } catch {
        stale = true
      }
    }
    const preview = result.text?.slice(0, 1800).replace(/[\uD800-\uDBFF]$/, '')
    const previewTruncated = !!result.preview_truncated || result.text?.length > preview?.length
    const reference =
      j.status === 'completed' && this.host.readResult && j.session_id
        ? { tool: 'harness_read_result', arguments: { job_id: j.job_id, revision: result.content_revision } }
        : undefined
    details.result = {
      text: preview,
      preview_truncated: previewTruncated,
      availability: reference ? 'verify_on_read' : 'unavailable',
      read_more: reference,
      message_seq: result.message_seq,
      content_revision: result.content_revision,
      total_bytes: result.total_bytes,
      role: result.role,
      turn: result.turn,
      model_id: result.model_id,
      revision: result.revision,
      changed: change.items.filter((i: Data) => i.attributed).map((i: Data) => i.path),
      unattributed: result.unattributed,
      tool_errors: result.tool_errors,
      partial: change.partial,
      change_gap: result.change_gap,
      stale,
    }
    details.stale = stale
    details.truncated =
      !!change.truncated || previewTruncated || details.checks.length > 14 || details.constraints.length > 8
    details.checks = details.checks.slice(-14)
    details.constraints = details.constraints.slice(0, 8)
    return details
  }
}
