import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { redact } from '../redact.ts'
import { Fault, type Access, type Data, type Job, type Status, type SearchHit } from '../types.ts'
import { atomic, openStore } from '../storage/database.ts'
import { schemaSQL, viewSQL } from '../storage/schema.ts'
import { digest, excerpt, taskSummary, terminal } from './helpers.ts'
import { workSchema } from './extension.ts'
import { artifactSchema } from '../artifacts/index.ts'

const authorized = 'w.connection_id=? AND w.workspace_id IN (SELECT value FROM json_each(?))'

function scope(access: Access, requested?: string): [string, string] {
  if (requested && !access.workspaceIds.includes(requested)) throw new Fault('NOT_FOUND')
  return [access.connectionId, JSON.stringify(requested ? [requested] : access.workspaceIds)]
}

function readJob(row?: Data): Job {
  if (!row) throw new Fault('NOT_FOUND')
  const job = JSON.parse(row.data) as Job
  job.work_revision = row.work_revision
  job.checks = (job.checks ?? []).filter(
    (check: Data) => check.source === 'tool' && check.type === 'evidence',
  )
  return job
}

const currentOrder = `CASE WHEN data->>'stage'='withdrawn' AND data->>'parent_job_id' IS NOT NULL THEN 3
             WHEN status='accepted' AND data->>'stage'='queued' THEN 1
             WHEN status IN ('completed','failed','cancelled') THEN 2 ELSE 0 END,
        CASE WHEN data->>'stage'='queued' THEN rowid ELSE -rowid END`

const phases = [
  'needs_check',
  'waiting_input',
  'running',
  'pending',
  'failed',
  'cancelled',
  'completed',
] as const

function phaseOf(status: Status) {
  switch (status) {
    case 'starting':
    case 'cancel_requested':
      return 'running'
    case 'accepted':
      return 'pending'
    default:
      return status
  }
}

export class WorkViews {
  readonly db!: DatabaseSync
  private readonly cursorKey: Uint8Array

  constructor(stateDir: string) {
    try {
      this.db = openStore(stateDir, schemaSQL)
      workSchema(this.db)
      artifactSchema(this.db)
      this.cursorKey = this.db.prepare("SELECT value FROM metadata WHERE key='cursor'").get()!
        .value as Uint8Array
      if (!this.cursorKey?.length) throw new Error('Missing cursor metadata')
      this.db.exec(viewSQL)
      if (
        this.db
          .prepare(
            `SELECT 1 FROM works w LEFT JOIN work_heads h USING(work_id)
        LEFT JOIN revisions r USING(stamp)
        WHERE r.stamp IS NULL OR h.payload->>'cancelled' IS NULL OR h.payload->>'missing' IS NULL OR w.work_revision!=r.work_revision OR w.work_id!=r.work_id
        OR h.payload->>'work_id' IS NOT w.work_id OR h.payload->>'workspace_id' IS NOT w.workspace_id
        OR h.payload->>'work_revision' IS NOT w.work_revision LIMIT 1`,
          )
          .get()
      )
        this.rebuild()
    } catch {
      this.db?.close()
      throw new Fault('STORE_UNAVAILABLE', '工作记录无法打开，请检查目录权限、单写锁及数据版本')
    }
  }
  close() {
    if (this.db.isOpen) this.db.close()
  }

  protected work(access: Access, workId: string) {
    const row = this.db
      .prepare(`SELECT * FROM works w WHERE w.work_id=? AND ${authorized}`)
      .get(workId, ...scope(access))
    if (!row) throw new Fault('NOT_FOUND')
    return row as Data
  }

  assertBinding(access: Access, workspaceId: string, bindingKey: string): void {
    if (
      this.db
        .prepare(`SELECT 1 FROM works w WHERE ${authorized} AND binding_key<>? LIMIT 1`)
        .get(...scope(access, workspaceId), bindingKey)
    )
      throw new Fault('BINDING_CHANGED')
  }

  sessionsFor(access: Access, workId: string): string[] {
    this.work(access, workId)
    return this.db
      .prepare(
        `SELECT DISTINCT session_id FROM jobs WHERE work_id=? AND session_id IS NOT NULL
      AND data->>'stage' NOT IN ('creating','withdrawn') ORDER BY session_id`,
      )
      .all(workId)
      .map((row) => String(row.session_id))
  }

  protected load(jobId: string, access?: Access) {
    const row = this.db
      .prepare(
        'SELECT data,w.work_revision FROM jobs j JOIN works w USING(work_id) WHERE j.job_id=?' +
          (access ? ' AND ' + authorized : ''),
      )
      .get(jobId, ...(access ? scope(access) : []))
    return readJob(row)
  }

  private withCurrent(job: Job): Job {
    const current = this.db
      .prepare(
        `SELECT job_id, data->>'archived' AS archived FROM jobs
       WHERE work_id=? AND data->>'root_job_id'=? ORDER BY ${currentOrder} LIMIT 1`,
      )
      .get(job.work_id, job.root_job_id)
    if (current) {
      job.current_job_id = current.job_id
      job.current_archived = !!current.archived
    }
    return job
  }

  describe(access: Access, jobId: string): Job {
    return this.withCurrent(this.load(jobId, access))
  }

  get(access: Access, jobId: string): Job {
    const job = this.describe(access, jobId)
    job.changes = this.db
      .prepare('SELECT payload FROM artifacts WHERE job_id=? ORDER BY rowid')
      .all(jobId)
      .map((r) => JSON.parse(String(r.payload)))
    return job
  }

  active(): Job[] {
    return this.db
      .prepare(
        `SELECT data,w.work_revision FROM jobs j JOIN works w USING(work_id)
    WHERE j.status NOT IN ('completed','cancelled','failed') ORDER BY j.rowid`,
      )
      .all()
      .map(readJob)
  }

  list(access: Access, args: Data = {}): Data {
    const conditions = [authorized]
    const params: (string | number)[] = scope(access, args.workspace_id)
    if (args.archived !== undefined || !args.request_id) {
      conditions.push("coalesce(j.data->>'archived',0)=?")
      params.push(args.archived ? 1 : 0)
    }
    if (args.work_id) {
      this.work(access, args.work_id)
      conditions.push('w.work_id=?')
      params.push(args.work_id)
    }
    if (args.status) {
      conditions.push('j.status=?')
      params.push(args.status)
    }
    if (args.request_id) {
      conditions.push(`EXISTS (SELECT 1 FROM receipts r WHERE r.connection_id=w.connection_id AND r.request_id=?
        AND (r.job_id=j.job_id OR (r.receipt->>'work_id'=j.work_id AND j.data->>'request_id'=r.request_id)))`)
      params.push(args.request_id)
    }
    if (args.query) {
      conditions.push(
        "instr(lower((j.data->>'title')||' '||w.objective||' '||j.job_id||' '||w.work_id||' '||coalesce(j.session_id,'')),lower(?))>0",
      )
      params.push(args.query)
    }
    const { limit = 20, offset = 0 } = args
    const rows = this.db
      .prepare(
        `SELECT data,w.work_revision FROM jobs j JOIN works w USING(work_id)
      WHERE ${conditions.join(' AND ')} ORDER BY j.seq DESC,j.job_id LIMIT ? OFFSET ?`,
      )
      .all(...params, limit + 1, offset)
    return {
      items: rows.slice(0, limit).map((row) => taskSummary(this.withCurrent(readJob(row)))),
      truncated: rows.length > limit,
      next_offset: rows.length > limit ? offset + limit : null,
    }
  }

  search(access: Access, args: Data): SearchHit[] {
    if (args.work_id) this.work(access, args.work_id)
    const q = String(args.query)
    const kindFilter = args.kinds ?? ['work', 'job', 'artifact', 'decision']
    const rows = this.db
      .prepare(
        `SELECT i.*,w.workspace_id,w.work_revision,
      CASE WHEN i.id=:query THEN 0 WHEN instr(lower(i.title),lower(:query))>0 THEN 1 ELSE 2 END AS rank,
      instr(lower(i.content),lower(:query)) AS pos
      FROM search_index i JOIN works w USING(work_id)
      WHERE ${authorized}
      AND (? IS NULL OR i.work_id=?) AND i.kind IN (SELECT value FROM json_each(?))
      AND (rank<2 OR pos>0 OR instr(i.id,:query)>0)
      ORDER BY rank,i.updated_at DESC,i.id,i.source_ref`,
      )
      .all(
        { ':query': q },
        ...scope(access, args.workspace_id),
        args.work_id ?? null,
        args.work_id ?? null,
        JSON.stringify(kindFilter),
      )
    return rows.map((row) => ({
      kind: String(row.kind),
      id: String(row.id),
      source_ref: String(row.source_ref),
      title: excerpt(String(row.title)),
      updated_at: String(row.updated_at),
      workspace_id: row.workspace_id,
      work_id: row.work_id,
      work_revision: row.work_revision,
      excerpt: excerpt(redact(String(row.content)).slice(Math.max(0, Number(row.pos) - 60)), 180),
      ...(row.kind === 'artifact' ? { revision: row.content } : {}),
    }))
  }

  protected refresh(workId: string) {
    const work = this.db
      .prepare(
        `SELECT w.*,r.stamp,p.report_policy,p.expected_jobs FROM works w JOIN revisions r USING(work_id,work_revision)
          LEFT JOIN work_reports p USING(work_id) WHERE w.work_id=?`,
      )
      .get(workId)!
    const roots = this.db
      .prepare(
        `SELECT data, queued FROM (
      SELECT data,seq,
        count(*) FILTER (WHERE status='accepted' AND data->>'stage'='queued')
          OVER (PARTITION BY data->>'root_job_id') AS queued,
        row_number() OVER (PARTITION BY data->>'root_job_id' ORDER BY ${currentOrder}) AS rank
      FROM jobs WHERE work_id=?
    ) WHERE rank=1 ORDER BY seq DESC`,
      )
      .all(workId)
    const latest = roots.map((r) => JSON.parse(String(r.data)) as Job)
    const queued = roots.reduce((total, row) => total + Number(row.queued), 0)
    const pending = latest.filter((j) => j.status === 'accepted' && j.stage !== 'queued').length
    const current = JSON.parse(
      String(
        this.db.prepare('SELECT data FROM jobs WHERE work_id=? ORDER BY rowid DESC LIMIT 1').get(workId)!
          .data,
      ),
    )
    const currentRoot = latest.find((j) => j.root_job_id === current.root_job_id)
    const archived = !this.db
      .prepare("SELECT 1 FROM jobs WHERE work_id=? AND coalesce(data->>'archived',0)=0 LIMIT 1")
      .get(workId)
    const finished = latest.filter((j) => terminal(j.status)).length
    const expected = work.expected_jobs == null ? undefined : Number(work.expected_jobs)
    const missing = Math.max(0, (expected ?? 0) - latest.length)
    const complete = !missing && finished === latest.length
    const currentPhase = phases.find(
      (phase) => (phase === 'pending' && missing > 0) || latest.some((j) => phaseOf(j.status) === phase),
    )!
    const attention = latest.find((j) => phaseOf(j.status) === currentPhase) ?? latest[0]
    const requiresAttention = currentPhase === 'needs_check' || currentPhase === 'waiting_input'
    const priority = archived ? 4 : requiresAttention ? 0 : currentPhase === 'failed' ? 1 : complete ? 3 : 2
    const decisions = this.db
      .prepare(
        `SELECT decision_id,kind,text,source_ref,supplied_ref,work_revision FROM decisions
      WHERE work_id=? ORDER BY kind='constraint' DESC, work_revision DESC, rowid LIMIT 5`,
      )
      .all(workId)
    const original = this.db
      .prepare(
        `SELECT d.text, j.data->>'request_id' AS source, j.data->>'objective_truncated' AS clipped
       FROM jobs j LEFT JOIN decisions d ON d.work_id=j.work_id AND d.kind='objective' AND d.work_revision=1
       WHERE j.work_id=? ORDER BY j.rowid LIMIT 1`,
      )
      .get(workId)!
    const objective = String(original.text ?? work.objective)
    const objectiveTruncated =
      objective.length > 200 ||
      (original.text == null && (original.clipped == null ? objective.length >= 120 : !!original.clipped))
    const summaries = decisions.slice(0, 4).map((row) => ({
      ...row,
      supplied_ref: row.supplied_ref == null ? undefined : redact(String(row.supplied_ref)),
      text: excerpt(String(row.text)),
      truncated: String(row.text).length > 120,
    }))
    const gaps: string[] = []
    if (missing) gaps.push(`已登记 ${latest.length} 项，计划 ${expected} 项`)
    for (const j of latest) {
      if (j.reason && j.reason !== j.status) gaps.push(excerpt(j.reason))
      if (j.result?.change_gap) gaps.push(excerpt(j.result.change_gap))
      if (gaps.length > 3) break
    }
    const head = {
      work_id: workId,
      workspace_id: work.workspace_id,
      work_revision: work.work_revision,
      as_of: work.updated_at,
      title: work.title,
      objective: excerpt(objective, 200),
      objective_source: original.source,
      objective_truncated: objectiveTruncated,
      missing,
      pending,
      queued,
      phase: currentPhase,
      stale: currentPhase === 'needs_check',
      latest_job: {
        job_id: current.job_id,
        status: current.status,
        stage: current.stage,
        archived: !!current.archived,
        current_job_id: currentRoot?.job_id,
        current_archived: !!currentRoot?.archived,
      },
      attention_job: attention.job_id,
      archived,
      report_policy: work.report_policy ?? undefined,
      expected_jobs: expected,
      completed: latest.filter((j) => j.status === 'completed').length,
      finished,
      group_finished: complete,
      root_count: latest.length,
      roots: latest.slice(0, 5).map(({ job_id, root_job_id, status, stage, archived }) => ({
        job_id,
        root_job_id,
        status,
        stage,
        archived: !!archived,
      })),
      running: latest.filter((j) => phaseOf(j.status) === 'running').length,
      blocked: latest.filter((j) => j.status === 'needs_check' || j.status === 'waiting_input').length,
      failed: latest.filter((j) => j.status === 'failed').length,
      cancelled: latest.filter((j) => j.status === 'cancelled').length,
      requires_attention: requiresAttention,
      decisions: summaries,
      decisions_truncated: decisions.length > 4 || summaries.some((d) => d.truncated),
      interactions: (attention.interactions ?? [])
        .slice(0, 2)
        .map((v: Data) =>
          v.kind === 'question' && v.channel === 'dot'
            ? { kind: v.kind, channel: v.channel, interaction_id: v.interaction_id, expires_at: v.expires_at }
            : { kind: v.kind, channel: 'dsh-web' },
        ),
      delivery: {
        job_id: attention.job_id,
        revision: attention.result?.revision,
      },
      gaps: gaps.slice(0, 3),
      truncated:
        objectiveTruncated ||
        summaries.some((d) => d.truncated) ||
        latest.length > 5 ||
        decisions.length > 4 ||
        gaps.length > 3 ||
        (attention.interactions ?? []).length > 2,
    }
    this.db
      .prepare(
        `INSERT INTO work_heads VALUES(?,?,?,?) ON CONFLICT(work_id) DO UPDATE SET
      stamp=excluded.stamp,priority=excluded.priority,payload=excluded.payload`,
      )
      .run(workId, work.stamp, priority, JSON.stringify(head))
  }

  rebuild() {
    atomic(this.db, () => {
      this.db.exec('DROP VIEW IF EXISTS search_index; DROP TABLE IF EXISTS work_heads')
      this.db.exec(viewSQL)
      for (const row of this.db.prepare('SELECT work_id FROM works').all()) this.refresh(String(row.work_id))
    })
  }

  overview(access: Access, args: Data = {}): Data {
    const filter = scope(access, args.workspace_id)
    const binding = digest([
      access.connectionId,
      [...access.workspaceIds].sort(),
      args.workspace_id,
      args.work_id,
    ])
    const seal = (body: string) =>
      createHmac('sha256', this.cursorKey).update(binding).update(body).digest('base64url')
    const high = Number(
      this.db
        .prepare(
          `SELECT max(stamp) AS high FROM work_heads h JOIN works w USING(work_id) WHERE ${authorized}`,
        )
        .get(...filter)?.high ?? 0,
    )
    let lo = 0,
      hi = high,
      last = -1,
      tail = high + 1
    if (args.since) {
      const [body, mac, ...extra] = String(args.since).split('.')
      const signature = seal(body)
      if (
        extra.length ||
        !mac ||
        Buffer.byteLength(mac) !== signature.length ||
        !timingSafeEqual(Buffer.from(mac), Buffer.from(signature))
      )
        throw new Fault('CURSOR_EXPIRED')
      const [start, end, priority, before, expires] = JSON.parse(Buffer.from(body, 'base64url').toString())
      if (expires <= Date.now() || end > high || start > high) throw new Fault('CURSOR_EXPIRED')
      lo = start
      if (priority !== null) {
        hi = end
        last = priority
        tail = before
      }
    }
    const limit = args.work_id ? 1 : Math.min(10, args.limit ?? 5)
    const rows = this.db
      .prepare(
        `SELECT payload,stamp,priority FROM work_heads h JOIN works w USING(work_id)
      WHERE ${authorized} AND (? IS NULL OR w.work_id=?) AND stamp>? AND stamp<=?
      AND (priority>? OR (priority=? AND stamp<?)) ORDER BY priority ASC,stamp DESC LIMIT ?`,
      )
      .all(...filter, args.work_id ?? null, args.work_id ?? null, lo, hi, last, last, tail, limit + 1)
    const items = rows.slice(0, limit).map((r) => JSON.parse(String(r.payload)))
    const more = rows.length > limit
    const page = more ? [lo, hi, rows[limit - 1].priority, rows[limit - 1].stamp] : [hi, hi, null, null]
    const body = Buffer.from(JSON.stringify([...page, Date.now() + 7 * 86400000])).toString('base64url')
    const next_cursor = body + '.' + seal(body)
    if (args.work_id) {
      const row = this.work(access, args.work_id)
      if (args.workspace_id && row.workspace_id !== args.workspace_id) throw new Fault('NOT_FOUND')
      if (!items.length && !args.since) throw new Fault('STORE_UNAVAILABLE')
      return { ...(items[0] ?? { work_id: args.work_id, unchanged: true }), next_cursor }
    }
    return { items, truncated: more, next_cursor, as_of: new Date().toISOString() }
  }
}
