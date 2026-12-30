import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { auditScope, readAuditDb } from '../audit/store.ts'
import { internal, published } from '../events/protocol.ts'
import { Fault, type Data } from '../types.ts'
import { excerpt } from '../work/helpers.ts'
import { sanitize } from '../redact.ts'
import type { Runtime } from '../host/runtime.ts'
import type { Audit, Diagnostics, Event, Job, Work, WorkDetail, Page } from './panel-types.ts'

const ref = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const parameters = z.strictObject({
  id: ref,
  revision: z.string().min(1).max(100),
  query: z.string().trim().max(120).default(''),
  filter: z
    .enum([
      'all',
      'attention',
      'running',
      'completed',
      'cancelled',
      'archived',
      'failed',
      'success',
      'samples',
    ])
    .default('all'),
  workId: ref.optional(),
  jobId: ref.optional(),
  cursor: z.string().max(512).optional(),
  limit: z.number().int().min(1).max(30).default(12),
})
const scope = 'w.connection_id=? AND w.workspace_id IN (SELECT value FROM json_each(?))'
const groupSQL = `CASE
  WHEN h.payload->>'archived' THEN 'archived'
  WHEN h.payload->>'phase' IN ('needs_check','waiting_input') THEN 'attention'
  WHEN h.payload->>'phase'='pending' THEN 'running'
  ELSE h.payload->>'phase' END`
const eventKinds = JSON.stringify([...internal, ...Object.keys(published)])
const utc = (time: unknown) => (typeof time === 'number' ? new Date(time).toISOString() : undefined)
const now = () => new Date().toISOString()
const signingKey = randomBytes(32)
type Position = { high: number; before: number; rank: number }
const start = { high: Number.MAX_SAFE_INTEGER, before: Number.MAX_SAFE_INTEGER, rank: -1 }

export function activity(rt: Runtime) {
  const row = rt.journal.db
    .prepare(
      `SELECT max(h.stamp) AS revision,max(w.updated_at) AS updated,
 count(*) FILTER (WHERE ${groupSQL}='attention') AS attention FROM works w JOIN work_heads h USING(work_id)
 WHERE ${scope}`,
    )
    .get(rt.access.connectionId, JSON.stringify(rt.access.workspaceIds))!
  return {
    workRevision: Number(row.revision ?? 0),
    updatedAt: row.updated ? String(row.updated) : undefined,
    attention: Number(row.attention),
  }
}

function jobView(j: Data): Job {
  return sanitize({
    jobId: j.job_id,
    workId: j.work_id,
    workspaceId: j.workspace_id,
    sessionId: j.session_id,
    title: j.title,
    status: j.status,
    stage: j.stage,
    reason: j.reason,
    createdAt: j.created_at,
    updatedAt: j.updated_at,
    archived: !!j.archived,
    revision: j.result?.revision,
    contentRevision: j.result?.content_revision,
    preview: j.result?.text?.slice(0, 1800),
    truncated: j.result?.preview_truncated || j.result?.text?.length > 1800,
    interactions: (j.interactions ?? []).map((item: Data) => ({
      kind: item.kind,
      interactionId: item.channel === 'dot' ? item.interaction_id : undefined,
      expiresAt: item.expires_at,
      questions: item.questions?.map((q: Data) => ({
        id: q.id,
        question: q.question,
        detail: q.detail,
        options: (q.options ?? []).map((o: Data) => ({ label: o.label, description: o.description })),
        multiple: !!q.multiSelect,
        allowCustom: true,
      })),
    })),
    checks: (j.checks ?? [])
      .filter(
        (c: Data) =>
          c.type === 'evidence' &&
          c.source === 'tool' &&
          typeof c.tool === 'string' &&
          Number.isInteger(c.exit_code),
      )
      .slice(-20)
      .map((c: Data) => ({
        tool: c.tool,
        exitCode: c.exit_code,
        revision: c.revision,
        isolated: !!c.isolated,
      })),
  })
}

const failed = `(coalesce(record->>'is_error',0) OR record->>'status'>=400)`
const successfulTool = `(NOT ${failed} AND record->>'method'='tools/call' AND record->>'tool' IS NOT NULL)`

export class History {
  private readonly rt: Runtime
  private readonly p: z.infer<typeof parameters>
  private readonly binding: string
  private readonly cursor: Position
  private readonly args: [string, string]
  constructor(rt: Runtime, action: string, payload: Data) {
    this.rt = rt
    const parsed = parameters.safeParse(payload)
    if (!parsed.success) throw new Fault('INVALID_ARGUMENT')
    this.p = parsed.data
    if (this.p.id !== rt.access.connectionId || !rt.current()) throw new Fault('BINDING_CHANGED')
    this.args = [rt.access.connectionId, JSON.stringify(rt.access.workspaceIds)]
    const { cursor, ...rest } = this.p
    this.binding = JSON.stringify([action, rest, this.args])
    this.cursor = cursor ? this.decode(cursor) : start
  }
  private sign(body: string) {
    return createHmac('sha256', signingKey).update(this.binding).update(body).digest('base64url')
  }
  private decode(cursor: string): Position {
    const [body, mac, ...extra] = cursor.split('.')
    const signature = this.sign(body)
    if (
      !mac ||
      extra.length ||
      Buffer.byteLength(mac) !== signature.length ||
      !timingSafeEqual(Buffer.from(mac), Buffer.from(signature))
    )
      throw new Fault('CURSOR_EXPIRED')
    const { expires, ...position } = JSON.parse(Buffer.from(body, 'base64url').toString())
    if (expires <= Date.now()) throw new Fault('CURSOR_EXPIRED')
    return position
  }
  private page<T>(rows: Data[], toItem: (r: Data) => T): Page<T> {
    const { limit } = this.p
    let nextCursor: string | undefined
    if (rows.length > limit) {
      const tail = rows[limit - 1]
      const body = Buffer.from(
        JSON.stringify({
          high: this.cursor.high === start.high ? Number(rows[0].high ?? rows[0].pos) : this.cursor.high,
          rank: tail.rank ?? 0,
          before: tail.pos,
          expires: Date.now() + 3600_000,
        }),
      ).toString('base64url')
      nextCursor = body + '.' + this.sign(body)
    }
    return { items: rows.slice(0, limit).map(toItem), observedAt: now(), nextCursor }
  }
  private work(row: Data): Work {
    const w = JSON.parse(row.payload)
    const binding = this.rt.config.workspaceBindings.find((b) => b.id === w.workspace_id)
    return sanitize({
      workId: w.work_id,
      workspaceId: w.workspace_id,
      workspaceName: binding?.name ?? w.workspace_id,
      title: w.title,
      objective: w.objective,
      revision: w.work_revision,
      updatedAt: w.as_of,
      group: row.category,
      phase: w.phase,
      jobCount: Number(row.jobs),
      rootCount: w.root_count,
      expected: w.expected_jobs,
      groupFinished: w.group_finished,
      archived: w.archived,
      finished: w.finished,
      completed: w.completed,
      failed: w.failed,
      cancelled: w.cancelled,
      blocked: w.blocked,
      running: w.running,
      gaps: w.gaps,
      reportPolicy: w.report_policy,
    })
  }
  works() {
    const { query, filter, limit, workId } = this.p
    const { high, before, rank } = this.cursor
    const rows = this.rt.journal.db
      .prepare(
        `SELECT h.payload,h.stamp AS pos,${groupSQL} AS category,
    h.priority AS rank,
    (SELECT count(*) FROM jobs WHERE work_id=w.work_id) AS jobs,
    max(h.stamp) OVER () AS high
    FROM works w JOIN work_heads h USING(work_id) WHERE ${scope} AND h.stamp<=?
    AND (? IS NULL OR w.work_id=?) AND (?='all' OR category=?)
    AND (rank>? OR (rank=? AND h.stamp<?))
    AND (?='' OR instr(lower(w.title||' '||w.objective||' '||w.work_id),lower(?)) OR
    EXISTS(SELECT 1 FROM jobs j WHERE j.work_id=w.work_id AND instr(lower(j.job_id||' '||coalesce(j.session_id,'')||' '||(j.data->>'title')),lower(?))))
    ORDER BY rank,h.stamp DESC LIMIT ?`,
      )
      .all(
        ...this.args,
        high,
        workId ?? null,
        workId ?? null,
        filter,
        filter,
        rank,
        rank,
        before,
        query,
        query,
        query,
        limit + 1,
      )
    return this.page(rows, (row) => this.work(row))
  }
  detail(): WorkDetail {
    const { workId, query, limit } = this.p
    if (!workId) throw new Fault('INVALID_ARGUMENT')
    const db = this.rt.journal.db
    const row = db
      .prepare(
        `SELECT h.payload,${groupSQL} AS category,(SELECT count(*) FROM jobs WHERE work_id=w.work_id) AS jobs
    FROM works w JOIN work_heads h USING(work_id) WHERE ${scope} AND w.work_id=?`,
      )
      .get(...this.args, workId)
    if (!row) throw new Fault('NOT_FOUND')
    const { high, before, rank } = this.cursor
    const rows = db
      .prepare(
        `SELECT data,rowid AS pos,max(rowid) OVER () AS high,
       CASE WHEN ?!='' AND instr(lower(job_id||' '||coalesce(session_id,'')||' '||(data->>'title')),lower(?)) THEN 0
       WHEN status IN ('waiting_input','needs_check') AND NOT coalesce(data->>'archived',0) THEN 1 ELSE 2 END AS rank
       FROM jobs WHERE work_id=? AND rowid<=? AND (rank>? OR (rank=? AND rowid<?))
       ORDER BY rank,rowid DESC LIMIT ?`,
      )
      .all(query, query, workId, high, rank, rank, before, limit + 1)
    return {
      ...this.page(rows, (r) => jobView(JSON.parse(r.data))),
      work: this.work(row),
      decisions: JSON.parse(String(row.payload)).decisions.map((d: Data) => ({
        kind: d.kind,
        text: excerpt(d.text, 350),
      })),
    }
  }
  events() {
    const { query, limit, workId, jobId } = this.p
    const db = this.rt.journal.db
    const rows = db
      .prepare(
        `SELECT e.id,e.kind,e.work,e.workspace,e.job,e.occurred,e.revision,e.rowid AS pos,
     j.data->>'title' AS title,h.payload->>'report_policy' AS policy FROM dw_events e
     JOIN works w ON w.work_id=e.work AND w.workspace_id=e.workspace AND w.connection_id=e.owner
     JOIN jobs j ON j.job_id=e.job AND j.work_id=w.work_id JOIN work_heads h ON h.work_id=e.work
     WHERE ${scope} AND e.kind IN (SELECT value FROM json_each(?)) AND e.rowid<? AND (? IS NULL OR e.work=?) AND (? IS NULL OR e.job=?)
     AND (?='' OR instr(lower(e.work||' '||e.job||' '||e.id||' '||e.kind||' '||w.title||' '||(j.data->>'title')),lower(?)))
     ORDER BY e.rowid DESC LIMIT ?`,
      )
      .all(
        ...this.args,
        eventKinds,
        this.cursor.before,
        workId ?? null,
        workId ?? null,
        jobId ?? null,
        jobId ?? null,
        query,
        query,
        limit + 1,
      )
    const delivery =
      db.prepare(`SELECT s.state,s.verified_at,s.activated_at,o.status,o.queued_at,o.sent_at,o.acknowledged_at,o.attempts,o.delivery_reason,o.last_error
      FROM dw_outbox o JOIN dw_subscriptions s ON s.id=o.subscription WHERE s.owner=? AND s.workspace=? AND s.work=? AND (s.job='' OR s.job=?) AND o.event=?
      ORDER BY o.queued_at DESC LIMIT 17`)
    const received = db.prepare(
      `SELECT outcome,handled_at FROM dw_receipts WHERE owner=? AND event_id=? AND job_id=? AND revision=? ORDER BY handled_at DESC LIMIT 1`,
    )
    return this.page<Event>(rows, (r) => {
      const instances = delivery.all(this.p.id, r.workspace, r.work, r.job, r.id) as Data[]
      const receipt = received.get(this.p.id, r.id, r.job, r.revision)
      return sanitize({
        eventId: r.id,
        event: r.kind,
        revision: r.revision,
        workId: r.work,
        jobId: r.job,
        workspaceId: r.workspace,
        title: r.title,
        occurred: utc(r.occurred)!,
        reportPolicy: r.policy,
        userVisible: 'unknown' as const,
        truncated: instances.length > 16,
        receipt: receipt ? { outcome: String(receipt.outcome), at: utc(receipt.handled_at)! } : undefined,
        deliveries: instances.slice(0, 16).map((d) => ({
          subscription: d.state,
          status: d.status,
          verified: utc(d.verified_at),
          activated: utc(d.activated_at),
          queued: utc(d.queued_at),
          sent: utc(d.sent_at),
          received: utc(d.acknowledged_at),
          attempts: d.attempts,
          catchUp: d.delivery_reason === 'catch_up',
          error:
            /^(?:http_[1-5]\d\d|no_longer_current|transport_error|timeout|proxy_failed|dns_failed|endpoint_rejected|queue_full)$/.test(
              d.last_error,
            )
              ? d.last_error
              : undefined,
        })),
      })
    })
  }
  audit() {
    if (!this.rt.audit) throw new Fault('AUDIT_DISABLED')
    const { query, filter, workId, jobId, limit } = this.p
    const db = readAuditDb(this.rt.config.stateDir)
    try {
      const owned = `record->>'connection_id'=? AND record->>'scope'=?`
      const params = [this.p.id, auditScope(this.rt.access.workspaceIds)]
      const where =
        filter === 'samples'
          ? `(${failed} OR id=(SELECT max(id) FROM mcp_calls WHERE ${owned} AND ${successfulTool} AND id<=?))`
          : filter === 'failed'
            ? failed
            : filter === 'success'
              ? successfulTool
              : '1'
      const rows = db
        .prepare(
          `SELECT id AS pos,finished_at,record FROM mcp_calls WHERE ${owned} AND id<? AND ${where}
        AND (? IS NULL OR record->>'work_id'=?) AND (? IS NULL OR record->>'job_id'=?)
        AND (?='' OR instr(lower(coalesce(record->>'tool',record->>'method','')||' '||coalesce(record->>'event','')||' '||coalesce(record->>'code','')||' '||coalesce(record->>'work_id','')||' '||coalesce(record->>'job_id','')||' '||coalesce(record->>'session_id','')||' '||id),lower(?)))
        ORDER BY id DESC LIMIT ?`,
        )
        .all(
          ...params,
          this.cursor.before,
          ...(filter === 'samples' ? [...params, this.cursor.high] : []),
          workId ?? null,
          workId ?? null,
          jobId ?? null,
          jobId ?? null,
          query,
          query,
          limit + 1,
        )
      return this.page<Audit>(rows, (r) => {
        const c = JSON.parse(r.record)
        return {
          id: r.pos,
          at: r.finished_at,
          tool: c.tool ?? c.method,
          event: c.event,
          channel: c.auth_channel,
          status: c.status,
          failed: !!c.is_error || Number(c.status) >= 400,
          code: c.code,
          rpcCode: c.rpc_code,
          duration: c.duration_ms,
          jobId: c.job_id,
          workId: c.work_id,
          sessionId: c.session_id,
          seq: c.message_seq,
          start: c.start_byte,
          end: c.end_byte,
          total: c.total_bytes,
          more: c.has_more,
          truncated: c.truncated,
          priorWriteErrors: c.prior_write_errors,
        }
      })
    } finally {
      db.close()
    }
  }
  diagnostics(attached: boolean): { subscriptions: number; diagnostics: Diagnostics } {
    const db = this.rt.journal.db
    const d = db
      .prepare(
        `SELECT count(DISTINCT CASE WHEN s.state IN ('active','finishing') AND s.expires>? THEN s.id END) AS n,
       max(s.verified_at) AS verified,max(o.acknowledged_at) AS received
       FROM dw_subscriptions s LEFT JOIN dw_outbox o ON o.subscription=s.id
       WHERE s.owner=? AND s.workspace IN (SELECT value FROM json_each(?))`,
      )
      .get(Date.now(), ...this.args)!
    const handled = db
      .prepare(
        `SELECT max(r.handled_at) AS at FROM dw_receipts r JOIN dw_events e ON e.id=r.event_id
       WHERE r.owner=? AND e.owner=r.owner AND e.workspace IN (SELECT value FROM json_each(?))`,
      )
      .get(...this.args)
    const diagnostics: Diagnostics = {
      mcp: attached ? 'attached' : 'detached',
      eventsEnabled: this.rt.events.status(this.p.id).mode === 'probe',
      verifiedAt: utc(d.verified),
      receivedAt: utc(d.received),
      processedAt: utc(handled?.at),
      userVisible: 'unknown',
    }
    if (this.rt.audit) {
      const sample = (filter: string) =>
        new History(this.rt, 'audit.page', { ...this.p, filter, limit: 1 }).audit().items[0]
      try {
        diagnostics.lastSuccess = sample('success')
        diagnostics.lastFailure = sample('failed')
      } catch {
        diagnostics.auditUnavailable = true
      }
    }
    return { subscriptions: Number(d.n), diagnostics }
  }
}
