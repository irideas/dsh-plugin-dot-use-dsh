import type { DatabaseSync } from 'node:sqlite'
import { id, publishedKindsJson, terminal } from './protocol.ts'

const retention = 30 * 86400_000
const capacity = 10000
const actions = ['activated', 'renewed', 'expired', 'revoked', 'ended'] as const
type Action = (typeof actions)[number]

export const historySchema = `
CREATE TABLE IF NOT EXISTS dw_subscription_history(
  seq INTEGER PRIMARY KEY, subscription TEXT NOT NULL REFERENCES dw_subscriptions(id),
  action TEXT NOT NULL, changed_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  requested_at INTEGER, verified_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS dw_history_sub ON dw_subscription_history(subscription,seq);
CREATE INDEX IF NOT EXISTS dw_history_time ON dw_subscription_history(changed_at);`

export function pruneHistory(db: DatabaseSync, now: number) {
  db.prepare('DELETE FROM dw_subscription_history WHERE changed_at<?').run(now - retention)
}

export function track(db: DatabaseSync, subscription: string, action: Action, now: number) {
  const activation = Number(action === 'activated' || action === 'renewed')
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO dw_subscription_history(subscription,action,changed_at,expires_at,requested_at,verified_at)
       SELECT id,?,?,expires,CASE WHEN ? THEN requested_at END,CASE WHEN ? THEN verified_at END
       FROM dw_subscriptions WHERE id=?`,
    )
    .run(action, now, activation, activation, subscription)
  if (Number(lastInsertRowid) > capacity)
    db.prepare('DELETE FROM dw_subscription_history WHERE seq<=?').run(Number(lastInsertRowid) - capacity)
}

export function time(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && Math.abs(n) <= 8640000000000000
    ? new Date(n).toISOString()
    : null
}

const errors = [
  'no_longer_current',
  'transport_error',
  'timeout',
  'proxy_failed',
  'dns_failed',
  'endpoint_rejected',
  'queue_full',
]

export const known = (value: unknown, choices: readonly string[]) =>
  typeof value === 'string' && choices.includes(value) ? value : null

export function deliveryError(error: unknown) {
  return typeof error === 'string' && /^http_[1-5]\d\d$/.test(error) ? error : known(error, errors)
}

export const platformReceipt = `o.status='received' AND o.lastCode BETWEEN 200 AND 299
  AND o.acknowledged_at BETWEEN -8640000000000000 AND 8640000000000000`

export function deliveryStatus(row: Record<string, unknown>) {
  if (
    row.status === 'received' &&
    !(
      typeof row.lastCode === 'number' &&
      row.lastCode >= 200 &&
      row.lastCode < 300 &&
      time(row.acknowledged_at)
    )
  )
    return 'unknown'
  return known(row.status, ['pending', 'failed', 'received', 'suppressed']) ?? 'unknown'
}

export function eventHistory(db: DatabaseSync, jobId: string, now = Date.now(), ownerFilter?: string) {
  if (!id.test(jobId)) throw new Error('Invalid job id')
  const scopes = db
    .prepare('SELECT DISTINCT owner,workspace,work FROM dw_events WHERE job=? LIMIT 2')
    .all(jobId)
  if (scopes.length !== 1 || (ownerFilter !== undefined && scopes[0].owner !== ownerFilter))
    throw new Error('No unique event scope for job')
  const { owner, workspace, work } = scopes[0]
  const scope = [owner, workspace, work, jobId]
  const outcomes = db
    .prepare(
      `SELECT kind,occurred,EXISTS(SELECT 1 FROM dw_outbox o JOIN dw_subscriptions s ON o.subscription=s.id
             WHERE o.event=e.id AND s.owner=e.owner AND s.workspace=e.workspace AND s.work=e.work
               AND (s.job='' OR s.job=e.job) AND s.kind=e.kind) AS queued,
              (SELECT count(*) FROM dw_subscriptions s WHERE s.owner=e.owner AND s.workspace=e.workspace
               AND s.work=e.work AND (s.job='' OR s.job=e.job) AND s.kind=e.kind) AS matching
       FROM dw_events e WHERE owner=? AND workspace=? AND work=? AND job=?
       AND kind IN ('work.completed','work.failed','work.cancelled') LIMIT 1`,
    )
    .all(...scope)
  const subscriptions = db
    .prepare(
      `SELECT s.rowid AS ref,s.kind,(s.job='') AS is_work,h.action,h.changed_at,h.requested_at,h.verified_at,h.expires_at
       FROM dw_subscription_history h JOIN dw_subscriptions s ON h.subscription=s.id
       WHERE s.owner=? AND s.workspace=? AND s.work=? AND (s.job='' OR s.job=?)
       AND s.kind IN (SELECT value FROM json_each(?)) AND h.changed_at>=? ORDER BY h.seq DESC LIMIT 101`,
    )
    .all(...scope, publishedKindsJson, now - retention)
  const deliveries = db
    .prepare(
      `SELECT s.rowid AS ref,e.kind,e.occurred,o.status,o.attempts,o.lastCode,o.delivery_reason,o.last_error,
              o.queued_at,o.sent_at,o.acknowledged_at
       FROM dw_outbox o JOIN dw_events e ON o.event=e.id JOIN dw_subscriptions s ON o.subscription=s.id
       WHERE e.owner=? AND e.workspace=? AND e.work=? AND e.job=?
       AND s.owner=e.owner AND s.workspace=e.workspace AND s.work=e.work AND (s.job='' OR s.job=e.job)
       AND s.kind=e.kind AND e.kind IN (SELECT value FROM json_each(?))
       ORDER BY e.rowid DESC,o.rowid DESC LIMIT 101`,
    )
    .all(...scope, publishedKindsJson)
  return {
    outcomes: outcomes.map((r) => ({
      event: known(r.kind, terminal),
      occurred_at: time(r.occurred),
      has_outbox_record: r.queued === 1,
      matching_subscription_rows: r.matching,
    })),
    subscriptions: subscriptions
      .slice(0, 100)
      .reverse()
      .map((r) => ({
        ref: r.ref,
        event: r.kind,
        scope: r.is_work === 1 ? 'work' : 'job',
        action: known(r.action, actions),
        changed_at: time(r.changed_at),
        requested_at: time(r.requested_at),
        verified_at: time(r.verified_at),
        expires_at: time(r.expires_at),
      })),
    deliveries: deliveries
      .slice(0, 100)
      .reverse()
      .map((r) => ({
        ref: r.ref,
        event: r.kind,
        occurred_at: time(r.occurred),
        reason: known(r.delivery_reason, ['live', 'catch_up']),
        status: deliveryStatus(r),
        attempts: r.attempts,
        http_status:
          typeof r.lastCode === 'number' && r.lastCode >= 100 && r.lastCode < 600 ? r.lastCode : null,
        last_error: deliveryError(r.last_error),
        queued_at: time(r.queued_at),
        sent_at: time(r.sent_at),
        acknowledged_at: deliveryStatus(r) === 'received' ? time(r.acknowledged_at) : null,
      })),
    truncated: subscriptions.length > 100 || deliveries.length > 100,
  }
}
