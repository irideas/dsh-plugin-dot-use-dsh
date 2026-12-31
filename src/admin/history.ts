import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { auditScope, readAuditDb } from '../audit/store.ts'
import { internal, publishedKindsJson } from '../events/protocol.ts'
import { deliveryEvidence, receipts } from '../events/evidence.ts'
import { Fault, type Data } from '../types.ts'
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
      'pending',
      'missing',
      'completed',
      'cancelled',
      'archived',
      'failed',
      'success',
      'samples',
      'history',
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
  WHEN h.payload->>'phase'='pending' AND h.payload->>'missing'>0
    AND h.payload->>'pending'=0 AND h.payload->>'queued'=0 THEN 'missing'
  ELSE h.payload->>'phase' END`
const internalKinds = JSON.stringify(internal)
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
  const checks = (j.checks ?? []).filter(
    (c: Data) =>
      c.type === 'evidence' &&
      c.source === 'tool' &&
      typeof c.tool === 'string' &&
      Number.isInteger(c.exit_code),
  )
  return sanitize({
    jobId: j.job_id,
    rootJobId: j.root_job_id,
    parentJobId: j.parent_job_id,
    queuedAfter: j.queued_after,
    currentJobId: j.current_job_id,
    currentArchived: j.current_archived,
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
    preview: j.result?.text?.slice(0, 1800).replace(/[\uD800-\uDBFF]$/, ''),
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
    checksTruncated: checks.length > 20,
    checks: checks.slice(-20).map((c: Data) => ({
      tool: c.tool,
      exitCode: c.exit_code,
      revision: c.revision,
      sourceRevision: c.source_revision,
      status: c.status,
      matchesDelivery: typeof c.matches_delivery === 'boolean' ? c.matches_delivery : undefined,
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
      missing: w.missing,
      pending: w.pending,
      queued: w.queued,
      objectiveSource: w.objective_source,
      objectiveTruncated: w.objective_truncated,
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
        `SELECT job_id,rowid AS pos,max(rowid) OVER () AS high,
       CASE WHEN job_id=? THEN 0 WHEN ?!='' AND instr(lower(job_id||' '||coalesce(session_id,'')||' '||(data->>'title')),lower(?)) THEN 1
       WHEN status IN ('waiting_input','needs_check') AND NOT coalesce(data->>'archived',0) THEN 2 ELSE 3 END AS rank
       FROM jobs WHERE work_id=? AND rowid<=? AND (rank>? OR (rank=? AND rowid<?))
       ORDER BY rank,rowid DESC LIMIT ?`,
      )
      .all(query, query, query, workId, high, rank, rank, before, limit + 1)
    const original = db
      .prepare(
        "SELECT text,supplied_ref FROM decisions WHERE work_id=? AND kind='objective' AND work_revision=1",
      )
      .get(workId)
    const decisions = db
      .prepare(
        `SELECT kind,text,source_ref AS source,supplied_ref AS suppliedRef,work_revision AS revision
       FROM decisions WHERE work_id=? ORDER BY work_revision DESC,rowid LIMIT 21`,
      )
      .all(workId)
    return {
      ...this.page(rows, (r) => jobView(this.rt.journal.describe(this.rt.access, r.job_id))),
      work: this.work(row),
      originalObjective: original ? sanitize(String(original.text)) : undefined,
      originalSource: original?.supplied_ref == null ? undefined : sanitize(String(original.supplied_ref)),
      decisionsTruncated: decisions.length > 20,
      decisions: sanitize(
        decisions.slice(0, 20).map((d) => ({
          kind: String(d.kind),
          text: String(d.text),
          source: String(d.source),
          suppliedRef: d.suppliedRef == null ? undefined : String(d.suppliedRef),
          revision: Number(d.revision),
        })),
      ),
    }
  }
  events() {
    const execution = this.p.filter === 'history'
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
        execution ? internalKinds : publishedKindsJson,
        this.cursor.before,
        workId ?? null,
        workId ?? null,
        jobId ?? null,
        jobId ?? null,
        query,
        query,
        limit + 1,
      )
    const observed = Date.now()
    return this.page<Event>(rows, (r) => {
      const subject = { owner: this.p.id, workspace: r.workspace, work: r.work, job: r.job }
      const deliveries = execution ? undefined : deliveryEvidence(db, subject, r, observed, 16)
      const handled = execution ? undefined : receipts(db, subject, 16, r.id)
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
        internal: execution,
        truncated: !!(deliveries?.truncated || handled?.truncated),
        moreReceipts: handled?.truncated,
        moreDeliveries: deliveries?.truncated,
        receipts:
          handled?.items.map((item) => ({
            outcome: item.outcome,
            at: item.handled_at ?? undefined,
          })) ?? [],
        deliveries:
          deliveries?.items.map((d) => ({
            scope: d.scope,
            subscription: d.at_match?.subscription ?? 'unknown',
            currentSubscription: d.subscription,
            status: d.status,
            requested: d.at_match?.requested_at ?? undefined,
            verified: d.at_match?.verified_at ?? undefined,
            activated: d.at_match?.activated_at ?? undefined,
            renewed: d.at_match?.renewed_at ?? undefined,
            expires: d.at_match?.expires_at ?? undefined,
            queued: d.queued_at ?? undefined,
            sent: d.sent_at ?? undefined,
            received: d.acknowledged_at ?? undefined,
            attempts: d.attempts,
            nextAttempt: d.next_attempt_at ?? undefined,
            httpStatus: d.http_status ?? undefined,
            catchUp: d.delivery_reason === 'catch_up',
            error: d.last_error ?? undefined,
          })) ?? [],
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
  diagnostics(): { subscriptions: number; diagnostics: Diagnostics } {
    const db = this.rt.journal.db
    const d = db
      .prepare(
        `SELECT count(*) AS n FROM dw_subscriptions
        WHERE state IN ('active','finishing') AND expires>? AND owner=? AND workspace IN (SELECT value FROM json_each(?))`,
      )
      .get(Date.now(), ...this.args)!
    const diagnostics: Diagnostics = {}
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
