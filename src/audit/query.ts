import { readAuditDb } from './store.ts'

type Filters = {
  connection?: string
  job?: string
  session?: string
  work?: string
  since?: string
  tool?: string
  limit?: number
}

export function queryAudit(stateDir: string, filters: Filters = {}) {
  const { limit = 50 } = filters
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error('Invalid limit')
  const predicates: string[] = []
  const args: (string | number)[] = []
  if (filters.connection !== undefined) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(filters.connection)) throw new Error('Invalid connection ID')
    predicates.push("record->>'connection_id'=?")
    args.push(filters.connection)
  }
  if (filters.since !== undefined) {
    if (!/^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(filters.since)) throw new Error('Invalid timestamp')
    predicates.push('finished_at>=?')
    args.push(new Date(filters.since).toISOString())
  }
  if (filters.tool !== undefined) {
    predicates.push("record->>'tool'=?")
    args.push(filters.tool)
  }
  for (const key of ['job', 'work', 'session'] as const) {
    const id = filters[key]
    if (id === undefined) continue
    predicates.push(`(record->>'${key}_id'=? OR EXISTS(
      SELECT 1 FROM json_each(record,'$.hits') WHERE value->>'${key}_id'=?))`)
    args.push(id, id)
  }
  const db = readAuditDb(stateDir)
  try {
    const where = predicates.length ? 'WHERE ' + predicates.join(' AND ') : ''
    const rows = db
      .prepare(`SELECT id,finished_at,record FROM mcp_calls ${where} ORDER BY id DESC LIMIT ?`)
      .all(...args, limit + 1)
    return {
      calls: rows
        .slice(0, limit)
        .map(({ id, finished_at, record }) => ({ id, finished_at, ...JSON.parse(String(record)) })),
      truncated: rows.length > limit,
    }
  } finally {
    db.close()
  }
}
