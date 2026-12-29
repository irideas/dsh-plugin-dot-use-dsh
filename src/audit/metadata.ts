import { createHmac } from 'node:crypto'
import type { Data } from '../types.ts'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const work = new RegExp('^work_' + uuid + '$')
const job = new RegExp('^job_' + uuid + '$')
const session = new RegExp('^session-' + uuid + '$')
const digest = /^[a-f0-9]{64}$/
const number = (v: unknown) => (Number.isSafeInteger(v) && Number(v) >= 0 ? Number(v) : undefined)
const valid = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : undefined)
const oneOf = (v: unknown, choices: string[]) =>
  typeof v === 'string' && choices.includes(v) ? v : undefined

export type AuthChannel = 'internal' | 'bearer' | 'unknown'

function reference(row: Data) {
  return {
    work_id: valid(row.work_id, work),
    job_id: valid(row.job_id, job),
    session_id: valid(row.session_id, session),
    role: oneOf(row.role, ['assistant', 'user', 'tool']),
    revision: valid(row.revision, digest),
    start_byte: number(row.start_byte),
    end_byte: number(row.end_byte),
    total_bytes: number(row.total_bytes),
  }
}

// Never persist arbitrary request IDs, search terms, cursors, headers or textual response fields.
export function metadata(key: Buffer, tool: string | undefined, args: Data, data: Data) {
  const tag = (field: string, value: unknown) =>
    typeof value === 'string' && value
      ? createHmac('sha256', key)
          .update(field + '\0')
          .update(value)
          .digest('hex')
          .slice(0, 32)
      : undefined
  const detail = tool === 'harness_get_task' ? data.result : undefined
  const items: Data[] = Array.isArray(data.items) ? data.items : []
  const hits = items.filter((row) => row && (row.session_id || row.work_id || row.job_id))
  const page = tool === 'harness_read_result' || (tool === 'harness_read_session' && args.message_seq != null)
  const mode = oneOf(args.content_mode ?? args.mode, [
    'analysis',
    'develop',
    'head',
    'tail',
    'range',
    'around',
  ])
  return {
    ...reference(data),
    role: oneOf(data.role ?? detail?.role, ['assistant', 'user', 'tool']),
    job_id: valid(data.job_id, job) ?? valid(args.job_id, job),
    work_id: valid(data.work_id, work) ?? valid(args.work_id, work),
    session_id: valid(data.session_id, session) ?? valid(args.session_id, session),
    revision: valid(data.revision ?? detail?.content_revision, digest),
    total_bytes: number(data.total_bytes ?? detail?.total_bytes),
    message_seq: number(data.message_seq ?? detail?.message_seq ?? (page ? data.seq : undefined)),
    work_revision: number(data.work_revision),
    turn: number(data.turn ?? detail?.turn),
    preview_bytes: typeof detail?.text === 'string' ? Buffer.byteLength(detail.text) : undefined,
    preview_truncated: typeof detail?.preview_truncated === 'boolean' ? detail.preview_truncated : undefined,
    requested_message_seq: number(args.message_seq),
    offset: number(args.offset),
    limit: number(args.limit),
    mode: mode ?? (page ? (args.cursor ? 'cursor' : 'head') : undefined),
    query_tag: tag('query', args.query),
    request_tag: tag('request', args.request_id),
    workspace_tag: tag('workspace', data.workspace_id ?? args.workspace_id),
    cursor_used: args.cursor !== undefined,
    occurrence: oneOf(args.occurrence, ['first', 'last']) ?? number(args.occurrence),
    requested_start_byte: number(args.start_byte),
    max_bytes: number(args.max_bytes),
    match_start_byte: number(data.match_start_byte),
    match_end_byte: number(data.match_end_byte),
    content_bytes: typeof data.text === 'string' ? Buffer.byteLength(data.text) : undefined,
    has_more: typeof data.has_more === 'boolean' ? data.has_more : undefined,
    has_previous: typeof data.has_previous === 'boolean' ? data.has_previous : undefined,
    truncated:
      data.truncated === true ||
      detail?.preview_truncated === true ||
      items.some((i) => i?.truncated === true),
    partial: data.partial === true,
    item_count: Array.isArray(data.items) ? items.length : undefined,
    hits: hits.length
      ? hits.slice(0, 20).map((row) => ({
          ...reference(row),
          seq: number(row.message_seq ?? row.seq),
          truncated: row.truncated === true,
        }))
      : undefined,
    hits_omitted: hits.length > 20 ? hits.length - 20 : undefined,
  }
}
