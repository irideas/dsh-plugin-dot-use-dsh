import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { WorkEvent } from './index.ts'
import { digest } from './webhook.ts'
import { historySchema, pruneHistory, track } from './history.ts'
import { id, internal, published, terminal, urgent, type Published } from './protocol.ts'

export type Subscriber = {
  id: string
  owner: string
  workspace: string
  work: string
  job: string
  kind: Published
  destination: string
  expires: number
  target: Uint8Array
  state: 'active' | 'finishing' | 'expired' | 'revoked' | 'ended'
}
export type Delivery = Subscriber & {
  event: string
  jobId: string
  revision: number
  occurred: number
  failedCheck: number
  attempts: number
}

export class Ledger {
  db: DatabaseSync
  limit: number
  #pruneAt = 0
  constructor(db: DatabaseSync, limit: number) {
    this.db = db
    this.limit = limit
    this.atomic(() => {
      db.exec(`
      CREATE TABLE IF NOT EXISTS dw_events(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, workspace TEXT NOT NULL, work TEXT NOT NULL,
        job TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, fingerprint TEXT NOT NULL,
        cause TEXT NOT NULL, occurred INTEGER NOT NULL,
        UNIQUE(owner,workspace,work,job,revision,kind,fingerprint)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS dw_receipts(
        owner TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES dw_events(id), job_id TEXT NOT NULL,
        revision INTEGER NOT NULL, request_id TEXT NOT NULL, outcome TEXT NOT NULL, handled_at INTEGER NOT NULL,
        PRIMARY KEY(owner,request_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS dw_receipts_job ON dw_receipts(owner,job_id,handled_at DESC);
      CREATE TABLE IF NOT EXISTS dw_signals(
        owner TEXT, workspace TEXT, work TEXT, job TEXT, revision INTEGER NOT NULL,
        blocked TEXT NOT NULL, terminal INTEGER NOT NULL, PRIMARY KEY(owner,workspace,work,job)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS dw_subscriptions(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, workspace TEXT NOT NULL, work TEXT NOT NULL,
        job TEXT NOT NULL, kind TEXT NOT NULL, destination TEXT NOT NULL,
        expires INTEGER NOT NULL, target BLOB, state TEXT NOT NULL,
        requested_at INTEGER, verified_at INTEGER, activated_at INTEGER, renewed_at INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS dw_scope ON dw_subscriptions(owner,workspace,work,state);
      CREATE TABLE IF NOT EXISTS dw_outbox(
        subscription TEXT REFERENCES dw_subscriptions(id), event TEXT REFERENCES dw_events(id),
        status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, nextAttempt INTEGER NOT NULL,
        failedCheck INTEGER NOT NULL DEFAULT 0, lastCode INTEGER,
        queued_at INTEGER, sent_at INTEGER, acknowledged_at INTEGER, delivery_reason TEXT, last_error TEXT,
        PRIMARY KEY(subscription,event)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS dw_ready ON dw_outbox(status,nextAttempt);
      CREATE INDEX IF NOT EXISTS dw_work_events ON dw_events(owner,workspace,work,kind,revision DESC);
      CREATE INDEX IF NOT EXISTS dw_delivery_event ON dw_outbox(event,status);`)
      db.exec(historySchema)
    })
  }

  atomic<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }
  get(sub: string) {
    return this.db.prepare('SELECT * FROM dw_subscriptions WHERE id=?').get(sub) as Subscriber | undefined
  }

  private outcome(row: Pick<Subscriber, 'owner' | 'workspace' | 'work' | 'job' | 'kind'>) {
    if (!terminal.includes(row.kind)) return
    const scope = [row.owner, row.workspace, row.work]
    const job =
      row.job ||
      this.db
        .prepare(
          `SELECT job FROM dw_events WHERE owner=? AND workspace=? AND work=?
          ORDER BY (kind='work.accepted') DESC, revision DESC, rowid DESC LIMIT 1`,
        )
        .get(...scope)?.job
    if (job)
      return this.db
        .prepare(
          'SELECT id,job,revision FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=? AND kind=? LIMIT 1',
        )
        .get(...scope, job, row.kind)
  }

  uncovered(now: number) {
    const active = this.db
      .prepare(
        `SELECT owner,workspace,work,job,kind,destination FROM dw_subscriptions
         WHERE state IN ('active','finishing') AND expires>?`,
      )
      .all(now) as Pick<Subscriber, 'owner' | 'workspace' | 'work' | 'job' | 'kind' | 'destination'>[]
    const covered = this.db.prepare(
      `SELECT 1 FROM dw_outbox o JOIN dw_subscriptions s ON o.subscription=s.id
       WHERE o.event=? AND s.destination=? LIMIT 1`,
    )
    const gaps = new Map<string, { owner: string; workspace: string; work: string; job: string }>()
    for (const row of active) {
      const missed = this.outcome(row)
      if (missed && !covered.get(missed.id, row.destination))
        gaps.set(String(missed.id), {
          owner: row.owner,
          workspace: row.workspace,
          work: row.work,
          job: String(missed.job),
        })
    }
    return [...gaps.values()]
  }

  activate(row: Subscriber, requested: number, verified: number, now: number) {
    this.atomic(() => {
      const scope = [row.owner, row.workspace, row.work]
      const missed = this.outcome(row)
      const finished =
        row.job &&
        this.db
          .prepare('SELECT terminal FROM dw_signals WHERE owner=? AND workspace=? AND work=? AND job=?')
          .get(...scope, row.job)?.terminal
      const action = this.db
        .prepare(
          `INSERT INTO dw_subscriptions(id,owner,workspace,work,job,kind,destination,expires,target,state,
        requested_at,verified_at,activated_at,renewed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET
        expires=excluded.expires,target=excluded.target,state=excluded.state,
        requested_at=excluded.requested_at,verified_at=excluded.verified_at,
        activated_at=CASE WHEN target IS NOT NULL THEN activated_at ELSE excluded.activated_at END,
        renewed_at=CASE WHEN target IS NOT NULL THEN excluded.activated_at ELSE NULL END RETURNING renewed_at`,
        )
        .get(
          row.id,
          row.owner,
          row.workspace,
          row.work,
          row.job,
          row.kind,
          row.destination,
          row.expires,
          row.target,
          finished ? 'finishing' : row.state,
          requested,
          verified,
          now,
        )
      track(this.db, row.id, action?.renewed_at == null ? 'activated' : 'renewed', now)
      if (finished && !missed) this.finishIfIdle(row.id, now)
      if (missed) {
        this.enqueue(row, String(missed.id), now, 'catch_up')
        if (row.kind === 'work.completed')
          this.combine([...scope, String(missed.job)], Number(missed.revision))
      }
    })
  }

  private enqueue(sub: Subscriber, event: string, now: number, reason: 'live' | 'catch_up') {
    if (
      this.db
        .prepare(
          `SELECT 1 FROM dw_outbox o JOIN dw_subscriptions s ON s.id=o.subscription
       WHERE o.event=? AND s.destination=? AND o.status IN ('pending','received') LIMIT 1`,
        )
        .get(event, sub.destination)
    )
      return
    const full = this.db
      .prepare("SELECT 1 FROM dw_outbox WHERE status='pending' LIMIT 1 OFFSET ?")
      .get(this.limit - 1)
    this.db
      .prepare(
        `INSERT INTO dw_outbox(subscription,event,status,nextAttempt,queued_at,delivery_reason,last_error)
       VALUES(?,?,?,?,?,?,?) ON CONFLICT(subscription,event) DO NOTHING`,
      )
      .run(sub.id, event, full ? 'failed' : 'pending', now, now, reason, full ? 'queue_full' : null)
  }

  stop(sub: string, state: 'expired' | 'revoked' | 'ended', now: number) {
    this.atomic(() => {
      const { changes } = this.db
        .prepare('UPDATE dw_subscriptions SET state=?,target=NULL WHERE id=? AND target IS NOT NULL')
        .run(state, sub)
      if (changes) track(this.db, sub, state, now)
      this.db
        .prepare("UPDATE dw_outbox SET status='suppressed' WHERE subscription=? AND status='pending'")
        .run(sub)
    })
  }

  gone(destination: string, now: number) {
    for (const row of this.db
      .prepare("SELECT id FROM dw_subscriptions WHERE destination=? AND state IN ('active','finishing')")
      .all(destination)) {
      this.stop(String(row.id), 'revoked', now)
    }
  }

  sweep(
    now: number,
    authorized: (s: Subscriber) => boolean,
    included: (s: Subscriber, now: number) => boolean = () => true,
  ) {
    if (now >= this.#pruneAt) {
      pruneHistory(this.db, now)
      this.#pruneAt = now + 3600000
    }
    const live = this.db
      .prepare("SELECT * FROM dw_subscriptions WHERE state IN ('active','finishing')")
      .all() as Subscriber[]
    for (const s of live) {
      if (!included(s, now)) continue
      if (s.expires <= now) this.stop(s.id, 'expired', now)
      else if (!authorized(s)) this.stop(s.id, 'revoked', now)
      else if (s.state === 'finishing') this.finishIfIdle(s.id, now)
    }
  }

  private finishIfIdle(sub: string, now: number) {
    if (
      !this.db.prepare("SELECT 1 FROM dw_outbox WHERE subscription=? AND status='pending' LIMIT 1").get(sub)
    )
      this.stop(sub, 'ended', now)
  }

  record(e: WorkEvent, now: number, probe: boolean) {
    const { connectionId: owner, workspaceId: workspace, workId: work, jobId: job, revision, name } = e
    if (
      !id.test(work) ||
      !id.test(job) ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      (!internal.includes(name) && !Object.hasOwn(published, name))
    )
      throw new Error('Invalid work event')
    const scope = [owner, workspace, work, job]
    const current = this.db
      .prepare('SELECT * FROM dw_signals WHERE owner=? AND workspace=? AND work=? AND job=?')
      .get(...scope)
    const verification = name.startsWith('verification.')
    const afterTerminal = verification || name === 'artifact.ready'
    if (current && (Number(current.revision) > revision || (current.terminal && !afterTerminal))) return
    const event = 'evt_' + randomUUID()
    const cause = digest(name, e.interactionId || e.reason || e.to)
    const key = digest(cause, e.sourceId)
    const insert = this.db
      .prepare(
        `INSERT INTO dw_events(id,owner,workspace,work,job,revision,kind,fingerprint,cause,occurred)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      )
      .run(event, ...scope, revision, name, key, cause, now)
    if (!insert.changes) return
    if (
      name === 'work.blocked' &&
      this.db
        .prepare(
          `SELECT 1 FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=?
        AND revision=? AND kind IN ('work.approval_required','work.input_required')`,
        )
        .get(...scope, revision)
    )
      return
    const done = terminal.includes(name)
    const blocking = urgent.includes(name)
    const resolved =
      done ||
      name === 'work.started' ||
      (name === 'work.progress' && ['cancel_requested', 'running'].includes(e.to ?? ''))
    const blocked = blocking ? cause : resolved ? '' : String(current?.blocked ?? '')
    this.db
      .prepare(
        `INSERT INTO dw_signals VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,workspace,work,job)
      DO UPDATE SET revision=excluded.revision,blocked=excluded.blocked,terminal=excluded.terminal`,
      )
      .run(...scope, revision, blocked, Number(done || !!current?.terminal))
    if (!probe) return
    if (blocking && current?.blocked === cause) return
    if (resolved || blocking) {
      this.db
        .prepare(
          `UPDATE dw_outbox SET status='suppressed' WHERE status='pending' AND event IN (
        SELECT id FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=?
        AND kind IN ('work.blocked','work.approval_required','work.input_required','work.milestone_reached'))`,
        )
        .run(...scope)
    }
    if (verification) {
      this.db
        .prepare(
          `UPDATE dw_outbox SET status='suppressed' WHERE status='pending' AND event IN (
        SELECT id FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=? AND revision<?
        AND kind IN ('verification.failed','verification.passed'))`,
        )
        .run(...scope, revision)
    }
    if (!Object.hasOwn(published, name)) return
    const subs = this.db
      .prepare(
        `SELECT * FROM dw_subscriptions WHERE owner=? AND workspace=? AND work=?
       AND (job='' OR job=?) AND kind=? AND expires>? AND (state='active' OR (state='finishing' AND ?))`,
      )
      .all(...scope, name, now, Number(afterTerminal)) as Subscriber[]
    for (const sub of subs) this.enqueue(sub, event, now, 'live')
    if (done) {
      this.db
        .prepare(
          "UPDATE dw_subscriptions SET state='finishing' WHERE owner=? AND workspace=? AND work=? AND job=? AND state='active'",
        )
        .run(...scope)
    }
    if (name === 'work.completed' || name === 'verification.failed') this.combine(scope, revision)
  }

  private combine(scope: string[], revision: number) {
    const failure = this.db
      .prepare(
        "SELECT id FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=? AND revision=? AND kind='verification.failed'",
      )
      .get(...scope, revision)
    if (!failure) return
    const matching = this.db
      .prepare(
        `SELECT o.subscription,o.event,s.destination FROM dw_outbox o JOIN dw_events e ON e.id=o.event
      JOIN dw_subscriptions s ON s.id=o.subscription WHERE e.owner=? AND e.workspace=? AND e.work=? AND e.job=?
      AND e.revision=? AND e.kind='work.completed' AND o.status='pending' AND o.attempts=0`,
      )
      .all(...scope, revision)
    for (const row of matching) {
      this.db
        .prepare('UPDATE dw_outbox SET failedCheck=1 WHERE subscription=? AND event=?')
        .run(row.subscription, row.event)
      this.db
        .prepare(
          `UPDATE dw_outbox SET status='suppressed' WHERE status='pending' AND event=?
        AND subscription IN (SELECT id FROM dw_subscriptions WHERE destination=?)`,
        )
        .run(failure.id, row.destination)
    }
  }

  notifications(owner: string, workspace: string, work: string, job: string, now: number) {
    const scope = [owner, workspace, work, job]
    const end = this.db
      .prepare(
        "SELECT id,revision,kind,occurred FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=? AND kind IN ('work.completed','work.failed','work.cancelled') LIMIT 1",
      )
      .get(...scope)
    const rows = this.db
      .prepare(
        `SELECT s.kind,s.state,s.expires,s.requested_at,s.verified_at,s.activated_at,s.renewed_at,
        o.status,o.queued_at,o.sent_at,o.acknowledged_at,o.attempts,o.delivery_reason,o.last_error
       FROM dw_subscriptions s
       LEFT JOIN dw_outbox o ON o.subscription=s.id AND o.event IN
         (SELECT id FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=?)
       WHERE s.owner=? AND s.workspace=? AND s.work=? AND (s.job='' OR s.job=?)
         AND s.kind IN ('work.completed','work.failed','work.cancelled') AND (? IS NULL OR s.kind=?)
       ORDER BY o.queued_at DESC,s.expires DESC LIMIT 4`,
      )
      .all(...scope, ...scope, end?.kind ?? null, end?.kind ?? null)
    const receipts = this.db
      .prepare(
        `SELECT r.event_id,r.revision,r.outcome,r.handled_at,e.kind
      FROM dw_receipts r JOIN dw_events e ON e.id=r.event_id AND e.owner=r.owner
      AND e.revision=r.revision AND e.job=r.job_id WHERE e.owner=? AND e.workspace=? AND e.work=? AND e.job=?
      ORDER BY r.handled_at DESC,r.rowid DESC LIMIT 11`,
      )
      .all(...scope)
    const time = (n: unknown) => (typeof n === 'number' ? new Date(n).toISOString() : null)
    return {
      event: end?.kind ?? null,
      event_id: end?.id ?? null,
      revision: end?.revision ?? null,
      receipts: receipts.slice(0, 10).map((r) => ({
        event_id: r.event_id,
        event: r.kind,
        revision: r.revision,
        outcome: r.outcome,
        handled_at: time(r.handled_at),
      })),
      user_visible: 'unknown',
      occurred_at: time(end?.occurred),
      dot_trigger: 'unverified',
      deliveries: rows.slice(0, 3).map((r) => ({
        event: r.kind,
        subscription: r.state === 'active' && Number(r.expires) <= now ? 'expired' : r.state,
        requested_at: time(r.requested_at),
        verified_at: time(r.verified_at),
        activated_at: time(r.activated_at),
        renewed_at: time(r.renewed_at),
        expires_at: time(r.expires),
        status: r.status ?? (end ? 'not_queued' : 'waiting'),
        queued_at: time(r.queued_at),
        sent_at: time(r.sent_at),
        acknowledged_at: time(r.acknowledged_at),
        delivery_reason: r.delivery_reason,
        attempts: r.attempts ?? 0,
        last_error: r.last_error,
      })),
      truncated: rows.length > 3 || receipts.length > 10,
    }
  }
  due(now: number, owner?: string) {
    return this.db
      .prepare(
        `SELECT s.*,o.event,o.attempts,o.failedCheck,e.occurred,e.job AS jobId,e.revision
      FROM dw_outbox o JOIN dw_events e ON e.id=o.event JOIN dw_subscriptions s ON s.id=o.subscription
      WHERE o.status='pending' AND o.nextAttempt<=? AND s.owner=e.owner
        AND (? IS NULL OR s.owner=?)
      ORDER BY o.nextAttempt,e.rowid LIMIT 1`,
      )
      .get(now, owner ?? null, owner ?? null) as Delivery | undefined
  }
  result(
    row: Delivery,
    status: 'pending' | 'received' | 'failed' | 'suppressed',
    code: number,
    next: number,
    now: number,
    error?: string,
  ) {
    this.db
      .prepare(
        `UPDATE dw_outbox SET status=?,attempts=attempts+1,lastCode=?,nextAttempt=?,last_error=?,acknowledged_at=?
      WHERE status='pending' AND event=? AND subscription=?`,
      )
      .run(status, code, next, error ?? null, status === 'received' ? now : null, row.event, row.id)
  }
}
