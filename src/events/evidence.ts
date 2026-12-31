import type { DatabaseSync } from 'node:sqlite'
import type { Data } from '../types.ts'
import { deliveryError, deliveryStatus, known, time } from './history.ts'
import { publishedKindsJson } from './protocol.ts'

type Scope = { owner: string; workspace: string; work: string; job: string }
const states = ['active', 'finishing', 'expired', 'revoked', 'ended']

function atMatch(row: Data, occurred: number) {
  if (row.snapshot) {
    return {
      subscription: known(row.matched_state, states) ?? 'unknown',
      requested_at: time(row.requested),
      verified_at: time(row.verified),
      activated_at: time(row.activated),
      renewed_at: time(row.renewed),
      expires_at: time(row.expiry),
    }
  }
  const cutoff = row.status ? row.queued_at : occurred
  const action = known(row.action, ['activated', 'renewed', 'expired', 'revoked', 'ended'])
  const active = action === 'activated' || action === 'renewed'
  const state = active ? (row.valid_until <= cutoff ? 'expired' : 'active') : action
  return {
    subscription: state ?? 'unknown',
    requested_at: time(row.requested_before),
    verified_at: time(row.verified_before),
    activated_at: time(active ? row.activation : null),
    renewed_at: time(action === 'renewed' ? row.changed_at : null),
    expires_at: time(row.valid_until),
  }
}

export function deliveryEvidence(
  db: DatabaseSync,
  scope: Scope,
  event: Data | undefined,
  now: number,
  limit: number,
) {
  const { owner, workspace, work, job } = scope
  const rows = db
    .prepare(
      `SELECT s.kind,s.state,s.expires,s.requested_at,s.verified_at,s.activated_at,s.renewed_at,s.job='' AS is_work,
        o.status,o.queued_at,o.sent_at,o.acknowledged_at,o.attempts,o.delivery_reason,o.last_error,o.nextAttempt,o.lastCode,
        c.event AS snapshot,c.state AS matched_state,c.requested_at AS requested,c.verified_at AS verified,c.activated_at AS activated,
        c.renewed_at AS renewed,c.expires_at AS expiry,
        h.action,h.changed_at,h.expires_at AS valid_until,h.requested_at AS requested_before,h.verified_at AS verified_before,
        (SELECT changed_at FROM dw_subscription_history
         WHERE subscription=s.id AND seq<=h.seq AND action='activated' ORDER BY seq DESC LIMIT 1) AS activation
       FROM dw_subscriptions s
       LEFT JOIN dw_outbox o ON o.subscription=s.id AND o.event=?
       LEFT JOIN dw_delivery_context c ON c.subscription=o.subscription AND c.event=o.event
       LEFT JOIN dw_subscription_history h ON c.event IS NULL AND h.seq=(
         SELECT seq FROM dw_subscription_history WHERE subscription=s.id
         AND changed_at<=CASE WHEN o.event IS NULL THEN ? ELSE o.queued_at END
         AND (o.event IS NULL OR action IN ('activated','renewed'))
         ORDER BY seq DESC LIMIT 1)
       WHERE s.owner=? AND s.workspace=? AND s.work=? AND (s.job='' OR s.job=?)
         AND CASE WHEN ? IS NULL THEN s.kind IN ('work.completed','work.failed','work.cancelled') ELSE s.kind=? END
         AND (o.event IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM dw_outbox d JOIN dw_subscriptions peer ON peer.id=d.subscription
          WHERE d.event=? AND peer.destination=s.destination AND peer.owner=s.owner AND peer.workspace=s.workspace
            AND peer.work=s.work AND (peer.job='' OR peer.job=?) AND peer.kind=s.kind))
       ORDER BY o.event IS NOT NULL DESC,o.queued_at DESC,o.rowid DESC,s.expires DESC,s.rowid DESC LIMIT ?`,
    )
    .all(
      event?.id ?? null,
      event?.occurred ?? null,
      owner,
      workspace,
      work,
      job,
      event?.kind ?? null,
      event?.kind ?? null,
      event?.id ?? null,
      job,
      limit + 1,
    )
  const items = rows.slice(0, limit).map((r) => {
    const status = r.status != null ? deliveryStatus(r) : event ? 'not_queued' : 'waiting'
    const current = known(r.state, states) ?? 'unknown'
    return {
      event: String(r.kind),
      scope: r.is_work ? 'work' : 'job',
      subscription:
        (current === 'active' || current === 'finishing') && Number(r.expires) <= now ? 'expired' : current,
      requested_at: time(r.requested_at),
      verified_at: time(r.verified_at),
      activated_at: time(r.activated_at),
      renewed_at: time(r.renewed_at),
      expires_at: time(r.expires),
      at_match: event ? atMatch(r, event.occurred) : null,
      status,
      queued_at: time(r.queued_at),
      sent_at: time(r.sent_at),
      acknowledged_at: status === 'received' ? time(r.acknowledged_at) : null,
      delivery_reason: known(r.delivery_reason, ['live', 'catch_up']),
      attempts: Number(r.attempts ?? 0),
      next_attempt_at: status === 'pending' && r.attempts ? time(r.nextAttempt) : null,
      http_status:
        typeof r.lastCode === 'number' && r.lastCode >= 100 && r.lastCode < 600 ? r.lastCode : null,
      last_error: deliveryError(r.last_error),
    }
  })
  return { items, truncated: rows.length > limit }
}

export function receipts(db: DatabaseSync, scope: Scope, limit: number, eventId?: string) {
  const { owner, workspace, work, job } = scope
  const rows = db
    .prepare(
      `SELECT r.event_id,r.revision,r.outcome,r.handled_at,e.kind
      FROM dw_receipts r JOIN dw_events e ON e.id=r.event_id AND e.owner=r.owner
      AND e.revision=r.revision AND e.job=r.job_id WHERE r.owner=? AND e.workspace=? AND e.work=? AND r.job_id=?
      AND e.kind IN (SELECT value FROM json_each(?)) ${eventId === undefined ? '' : 'AND r.event_id=?'}
      ORDER BY r.handled_at DESC,r.rowid DESC LIMIT ?`,
    )
    .all(
      owner,
      workspace,
      work,
      job,
      publishedKindsJson,
      ...(eventId === undefined ? [] : [eventId]),
      limit + 1,
    )
  return {
    items: rows.slice(0, limit).map((r) => ({
      event_id: r.event_id,
      event: r.kind,
      revision: r.revision,
      outcome: known(r.outcome, ['processed', 'merged', 'skipped_stale']) ?? 'unknown',
      handled_at: time(r.handled_at),
    })),
    truncated: rows.length > limit,
  }
}
