import { createHash } from 'node:crypto'
import { Fault, type Binding, type Data, type Job, type SearchHit } from '../types.ts'
import { redact, redactedSlice } from '../redact.ts'
import { contentMeta, matches, messageIdentity } from '../results/content.ts'
import { messagePage, readMore, resultPage } from './results.ts'
import { human, textOf, type Event } from './observation.ts'

export function page<T>(rows: T[], args: Data, reverse = false) {
  const offset = args.offset ?? 0
  const limit = args.limit ?? 20
  const remaining = Math.max(0, rows.length - offset)
  const items = reverse
    ? rows.slice(Math.max(0, remaining - limit), remaining)
    : rows.slice(offset, offset + limit)
  return {
    items,
    total: rows.length,
    truncated: remaining > items.length,
    ...(remaining > items.length ? { next_offset: offset + items.length } : {}),
  }
}

export function workspace(ctx: Data, b: Binding): Data {
  const ws = ctx.workspaceRegistry.get(b.id)
  if (!ws || ws.id !== b.id || ws.path !== b.root) throw new Fault('BINDING_CHANGED')
  return ws
}

export function member(ctx: Data, b: Binding, id: string) {
  if (!workspace(ctx, b).sessionIds.includes(id) || ctx.workspaceRegistry.archivedSessionIds.includes(id))
    throw new Fault('NOT_FOUND')
}

export function assertHeader(header: Data, id: string, b: Binding) {
  if (header.id !== id || header.cwd !== b.root || header.origin === 'subagent' || header.parentSession)
    throw new Fault('NOT_FOUND')
}

export function nativeHistory(ctx: Data) {
  async function rows(b: Binding) {
    const ids = new Set<string>(workspace(ctx, b).sessionIds)
    const { items } = await ctx.sessionController.list({}, AbortSignal.timeout(15000))
    const current = new Set<string>(workspace(ctx, b).sessionIds)
    const archived = new Set<string>(ctx.workspaceRegistry.archivedSessionIds)
    const rows: Data[] = []
    for (const item of items) {
      const id = item.sessionId
      if (
        !ids.has(id) ||
        !current.has(id) ||
        archived.has(id) ||
        item.origin === 'subagent' ||
        item.parentSessionId ||
        item.cwd !== b.root
      )
        continue
      const title = item.projections?.values?.title
      rows.push({
        session_id: id,
        workspace_id: b.id,
        title: typeof title === 'string' ? redact(title).slice(0, 180) : '未命名',
        updated_at: new Date(item.updatedAt).toISOString(),
        running: item.running,
        blank: item.blank,
        migration_required: item.formatStatus === 'migration-required',
      })
    }
    return rows
  }

  async function inspect<T>(b: Binding, id: string, read: (s: Data, log: readonly Event[]) => T): Promise<T> {
    member(ctx, b, id)
    using cut = await ctx.sessionQuery.observeSession(id, {
      projectionMode: 'none',
      signal: AbortSignal.timeout(15000),
    })
    const value: T = await ctx.sessionQuery.inspectSession(
      id,
      (s: Data) => {
        assertHeader(s.header, id, b)
        const log: readonly Event[] = cut.events
        // DSH 0.2.2-rc.5 appends a synthetic session/end-seed to prepared Sessions only.
        const marker = cut.source === 'prepared' && log.at(-1)?.type !== 'session/end-seed' ? 1 : 0
        if (cut.header !== s.header || cut.cursor + 1 + marker !== s.seq) throw new Fault('REVISION_CHANGED')
        if (log.some((e) => e.type === 'working-directory/change' && e.data.cwd !== b.root))
          throw new Fault('BINDING_CHANGED')
        return read(s, log)
      },
      AbortSignal.timeout(15000),
    )
    member(ctx, b, id)
    return value
  }

  async function visible(b: Binding, id: string, selected?: number) {
    return inspect(b, id, (s, log) => {
      const names = new Map<string, string>()
      if (selected === undefined)
        for (const e of log) if (e.type === 'tool/call') names.set(e.data.callId, e.data.name)
      const result: Data[] = []
      for (const seq of s.surface.nodes) {
        if (seq < s.inheritedEventCount || (selected !== undefined && seq !== selected)) continue
        const e = log[seq]
        if (!['user/message', 'assistant/message', 'tool/result'].includes(e.type)) continue
        const msg = s.deriveEventMessage(e)
        if (!msg || (msg.role === 'user' && !human(msg))) continue
        const data = { session_id: id, seq, role: msg.role, updated_at: new Date(e.time).toISOString() }
        if (msg.role === 'tool') {
          result.push({
            ...data,
            tool: redact(names.get(msg.toolCallId) ?? 'unknown').slice(0, 100),
            failed: !!msg.isError,
          })
        } else {
          const text = redact(textOf(msg))
          if (text.trim()) result.push({ ...data, text })
        }
      }
      return result
    })
  }

  return {
    async readResult(b: Binding, id: string, job: Job, args: Data) {
      return inspect(b, id, (s, log) => resultPage(b, id, job, s, log, args))
    },
    async listSessions(b: Binding, args: Data) {
      const query = args.query?.toLowerCase()
      const list = (await rows(b)).filter(
        (row) => !query || row.title.toLowerCase().includes(query) || row.session_id === args.query,
      )
      return { ...page(list, args), scope: 'metadata' }
    },
    async readSession(b: Binding, id: string, args: Data) {
      const rows = await visible(b, id, args.message_seq)
      if (args.message_seq !== undefined) {
        const row = rows.find((m) => m.seq === args.message_seq)
        if (!row?.text) throw new Fault('NOT_FOUND')
        return messagePage(b, id, row.seq, row.role, row.text, { ...args, mode: args.content_mode })
      }
      const p = page(rows, args, true)
      const size = Math.max(120, Math.floor(12500 / Math.max(1, p.items.length)))
      const items: Data[] = []
      let bytes = 0
      for (let i = p.items.length - 1; i >= 0; i--) {
        const row = p.items[i]
        let item = row
        if (row.text?.length > size) {
          const text = row.text.slice(0, size).replace(/[\uD800-\uDBFF]$/, '')
          const meta = contentMeta(row.text, messageIdentity(b.id, id, row.seq))
          const end_byte = Buffer.byteLength(text)
          item = {
            ...row,
            ...meta,
            [redactedSlice]: true,
            text,
            start_byte: 0,
            end_byte,
            truncated: true,
            read_more: readMore(id, row.seq, meta.revision, end_byte),
          }
        }
        bytes += Buffer.byteLength(JSON.stringify(item))
        if (bytes > 40 * 1024) break
        items.unshift(item)
      }
      const next = (args.offset ?? 0) + items.length
      return {
        items,
        total: p.total,
        truncated: next < p.total,
        ...(next < p.total ? { next_offset: next } : {}),
        scope: 'current_surface',
      }
    },
    async searchMessages(b: Binding, args: Data) {
      const filter = args.session_ids && new Set<string>(args.session_ids)
      const all = (await rows(b)).filter((row) => !filter || filter.has(row.session_id))
      const key = createHash('sha256')
        .update(JSON.stringify([b.id, args.query, all.map((row) => [row.session_id, row.updated_at])]))
        .digest('hex')
        .slice(0, 20)
      const [fingerprint, rawRow, rawOffset, rawByte, unexpected] = args.cursor?.split('.') ?? [
        key,
        '0',
        '0',
        '0',
      ]
      let index = Number(rawRow),
        offset = Number(rawOffset),
        byte = Number(rawByte)
      if (
        unexpected !== undefined ||
        key !== fingerprint ||
        ![index, offset, byte].every((value) => Number.isSafeInteger(value) && value >= 0) ||
        index > all.length
      )
        throw new Fault('REVISION_CHANGED')
      const limit = args.limit ?? 20
      const items: SearchHit[] = []
      let skipped = 0,
        bytes = 0
      const end = Math.min(all.length, index + 100)
      const more = (at: number) => ({
        items,
        scope: 'current_surface',
        partial: true,
        skipped,
        next_cursor: [key, index, offset, at].join('.'),
      })
      for (; index < end; index++) {
        const row = all[index]
        let messages: Data[]
        try {
          messages = await visible(b, row.session_id)
        } catch {
          skipped++
          offset = 0
          byte = 0
          continue
        }
        for (; offset < messages.length; offset++) {
          const m = messages[messages.length - 1 - offset]
          const start = byte
          byte = 0
          if (!m.text) continue
          const hits = matches(m.text, args.query, start, limit - items.length + 1)
          if (!hits.length) continue
          const ref = 'session:' + row.session_id + '#' + m.seq
          const meta = contentMeta(m.text, messageIdentity(b.id, row.session_id, m.seq))
          for (const hit of hits) {
            if (items.length === limit) return more(hit.start_byte)
            const item = {
              kind: 'message',
              id: ref + '@' + hit.start_byte,
              workspace_id: b.id,
              session_id: row.session_id,
              seq: m.seq,
              title: row.title,
              updated_at: m.updated_at,
              role: m.role,
              ...hit,
              ...meta,
              source_ref: ref,
              read_more: readMore(row.session_id, m.seq, meta.revision, hit.start_byte),
            }
            bytes += Buffer.byteLength(JSON.stringify(item))
            if (bytes > 40 * 1024) return more(hit.start_byte)
            items.push(item)
          }
        }
        offset = 0
        byte = 0
      }
      return {
        items,
        scope: 'current_surface',
        skipped,
        partial: skipped > 0 || end < all.length,
        ...(end < all.length ? { next_cursor: [key, end, 0, 0].join('.') } : {}),
      }
    },
  }
}
