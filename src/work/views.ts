import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { redact } from '../redact.ts'
import { Fault, type Access, type Data, type Job, type SearchHit } from '../types.ts'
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
  return { ...JSON.parse(row.data), work_revision: row.work_revision }
}

function priority(job: Job) {
  if (job.status === 'needs_check') return 0
  if (job.status === 'waiting_input') return 1
  if (job.status === 'failed' || job.acceptance === 'failed') return 2
  if (['running', 'cancel_requested', 'starting'].includes(job.status)) return 3
  return job.status === 'accepted' ? 4 : 5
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
        WHERE r.stamp IS NULL OR h.payload->>'group_finished' IS NULL OR w.work_revision!=r.work_revision OR w.work_id!=r.work_id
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

  get(access: Access, jobId: string): Job {
    const job = this.load(jobId, access)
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
      items: rows.slice(0, limit).map((row) => taskSummary(readJob(row))),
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
    const latest = this.db
      .prepare(
        `SELECT data FROM (
      SELECT data,seq,row_number() OVER (
        PARTITION BY data->>'root_job_id' ORDER BY
        CASE WHEN data->>'stage'='withdrawn' AND data->>'parent_job_id' IS NOT NULL THEN 3
             WHEN status='accepted' AND data->>'stage'='queued' THEN 1
             WHEN status IN ('completed','failed','cancelled') THEN 2 ELSE 0 END,
        CASE WHEN data->>'stage'='queued' THEN rowid ELSE -rowid END
      ) AS rank FROM jobs WHERE work_id=?
    ) WHERE rank=1 ORDER BY seq DESC`,
      )
      .all(workId)
      .map((r) => JSON.parse(String(r.data)) as Job)
    const current = JSON.parse(
      String(
        this.db.prepare('SELECT data FROM jobs WHERE work_id=? ORDER BY seq DESC LIMIT 1').get(workId)!.data,
      ),
    )
    const archived = !this.db
      .prepare("SELECT 1 FROM jobs WHERE work_id=? AND coalesce(data->>'archived',0)=0 LIMIT 1")
      .get(workId)
    const finished = latest.filter((j) => terminal(j.status)).length
    const expected = work.expected_jobs == null ? undefined : Number(work.expected_jobs)
    const complete = expected !== undefined && expected === latest.length && finished === latest.length
    const acceptance = latest.some((j) => j.acceptance === 'failed')
      ? 'failed'
      : (expected === undefined || complete) && latest.every((j) => j.acceptance === 'passed')
        ? 'passed'
        : 'pending'
    const highest = latest.reduce((p, j) => Math.min(p, priority(j)), 5)
    const attention = latest.find((j) => priority(j) === highest)!
    const decisions = this.db
      .prepare(
        `SELECT decision_id,kind,text,source_ref,work_revision FROM decisions
      WHERE work_id=? ORDER BY kind='constraint' DESC, work_revision DESC, rowid LIMIT 5`,
      )
      .all(workId)
    const gaps = (attention.checks ?? [])
      .filter((c: Data) => c.status !== 'passed')
      .map((c: Data) =>
        excerpt(
          c.criterion ||
            c.reason ||
            (c.status === 'failed' ? '工具检查失败，请核对版本与输出' : '缺少当前版本的验证依据'),
          90,
        ),
      )
    if (attention.reason && attention.reason !== 'completed') gaps.unshift(excerpt(attention.reason))
    if (attention.result?.change_gap) gaps.unshift(excerpt(attention.result.change_gap))
    if (attention.status === 'completed' && attention.acceptance !== 'passed' && !gaps.length)
      gaps.push('本次执行结束，尚未确认验收')
    if (expected !== undefined && expected !== latest.length)
      gaps.unshift(`已登记 ${latest.length} 项，计划 ${expected} 项，请核对工作范围`)
    const head = {
      work_id: workId,
      workspace_id: work.workspace_id,
      work_revision: work.work_revision,
      as_of: work.updated_at,
      title: work.title,
      objective: excerpt(String(work.objective), 200),
      phase: ['needs_check', 'waiting_input', 'blocked', 'running', 'pending', 'review'][highest],
      stale: highest === 0,
      latest_job: { job_id: current.job_id, status: current.status },
      attention_job: attention.job_id,
      acceptance,
      archived,
      report_policy: work.report_policy ?? undefined,
      expected_jobs: expected,
      completed: latest.filter((j) => j.status === 'completed').length,
      finished,
      group_finished: complete,
      root_count: latest.length,
      roots: latest
        .slice(0, 5)
        .map(({ job_id, root_job_id, status, acceptance }) => ({ job_id, root_job_id, status, acceptance })),
      running: latest.filter((j) => priority(j) === 3).length,
      blocked: latest.filter((j) => priority(j) < 3).length,
      requires_attention: highest <= 2 || highest === 5,
      decisions: decisions.slice(0, 4).map((row) => ({ ...row, text: excerpt(String(row.text)) })),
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
        acceptance: attention.acceptance,
      },
      gaps: gaps.slice(0, 3),
      truncated:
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
      .run(workId, work.stamp, highest, JSON.stringify(head))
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
