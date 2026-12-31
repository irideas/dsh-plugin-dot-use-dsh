import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Runtime } from '../host/runtime.ts'
import { atomic } from '../storage/database.ts'
import { Fault, type Data } from '../types.ts'
import { digest } from '../work/helpers.ts'
import { id, published, publishedKindsJson, urgent } from './protocol.ts'

const lifetime = 7 * 86400_000
const received = `EXISTS (
  SELECT 1 FROM dw_outbox o JOIN dw_subscriptions s ON s.id=o.subscription
  WHERE o.event=e.id AND s.owner=e.owner AND s.workspace=e.workspace AND s.work=e.work
    AND (s.job='' OR s.job=e.job) AND s.kind=e.kind
    AND o.status='received' AND o.lastCode BETWEEN 200 AND 299 AND o.acknowledged_at IS NOT NULL
)`

export function acknowledge(rt: Runtime, args: Data): Data {
  const { request_id, event_id, job_id, revision, outcome } = args
  if (
    ![request_id, event_id, job_id].every((v) => typeof v === 'string' && id.test(v)) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !['processed', 'merged', 'skipped_stale'].includes(outcome)
  )
    throw new Fault('INVALID_ARGUMENT')
  if (!rt.current()) throw new Fault('SCOPE_DENIED')
  const { db } = rt.journal
  const owner = rt.access.connectionId
  const job = rt.journal.get(rt.access, job_id)
  const fingerprint = digest({ action: 'acknowledge', args: { event_id, job_id, revision, outcome } })
  return atomic(db, () => {
    const prior = db
      .prepare('SELECT job_id,fingerprint,receipt FROM receipts WHERE connection_id=? AND request_id=?')
      .get(owner, request_id)
    if (prior) {
      rt.journal.get(rt.access, String(prior.job_id))
      if (prior.fingerprint !== fingerprint) throw new Fault('ID_CONFLICT')
    }
    const event = db
      .prepare(
        `SELECT e.kind,e.occurred FROM dw_events e
      WHERE e.id=? AND e.owner=? AND e.workspace=? AND e.work=? AND e.job=? AND e.revision=? AND ${received}`,
      )
      .get(event_id, owner, job.workspace_id, job.work_id, job_id, revision)
    if (!event || !Object.hasOwn(published, String(event.kind))) throw new Fault('NOT_FOUND')
    if (prior) {
      const { user_visible, ...receipt } = JSON.parse(String(prior.receipt))
      return { ...receipt, duplicate: true }
    }
    const now = Date.now()
    if (Number(event.occurred) + lifetime <= now) throw new Fault('EVENT_EXPIRED')
    const receipt = {
      event_id,
      job_id,
      revision,
      request_id,
      outcome,
      handled_at: new Date(now).toISOString(),
      platform_received: true,
      duplicate: false,
    }
    db.prepare(
      'INSERT INTO dw_receipts(owner,event_id,job_id,revision,request_id,outcome,handled_at) VALUES(?,?,?,?,?,?,?)',
    ).run(owner, event_id, job_id, revision, request_id, outcome, now)
    db.prepare(
      'INSERT INTO receipts(connection_id,request_id,job_id,fingerprint,receipt) VALUES(?,?,?,?,?)',
    ).run(owner, request_id, job_id, fingerprint, JSON.stringify(receipt))
    return receipt
  })
}

function expired(): never {
  throw new Fault(
    'CURSOR_EXPIRED',
    '变化游标已失效，请去掉 changes_cursor 重新读取概览，并按原委派号核对当前状态',
  )
}

export function changesPage(rt: Runtime, args: Data): Data {
  if (!rt.current()) throw new Fault('SCOPE_DENIED')
  const { db } = rt.journal
  const { connectionId, workspaceIds } = rt.access
  const { work_id, workspace_id, changes_cursor, limit = 5 } = args
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10) throw new Fault('INVALID_ARGUMENT')
  if (workspace_id && !workspaceIds.includes(workspace_id)) throw new Fault('NOT_FOUND')
  const spaces = workspace_id ? [workspace_id] : [...workspaceIds].sort()
  if (
    work_id &&
    !db
      .prepare(
        'SELECT 1 FROM works WHERE work_id=? AND connection_id=? AND workspace_id IN (SELECT value FROM json_each(?))',
      )
      .get(work_id, connectionId, JSON.stringify(spaces))
  )
    throw new Fault('NOT_FOUND')
  const scope = `FROM dw_events e JOIN works w ON w.work_id=e.work AND w.connection_id=e.owner AND w.workspace_id=e.workspace
    JOIN jobs j ON j.job_id=e.job AND j.work_id=e.work
    WHERE e.owner=? AND e.workspace IN (SELECT value FROM json_each(?)) AND (? IS NULL OR e.work=?)`
  const filter = scope + ' AND e.kind IN (SELECT value FROM json_each(?))'
  const bindingParams = [connectionId, JSON.stringify(spaces), work_id ?? null, work_id ?? null]
  const params = [...bindingParams, publishedKindsJson]
  const key = db.prepare("SELECT value FROM metadata WHERE key='cursor'").get()!.value as Uint8Array
  const binding = digest(['changes', connectionId, [...workspaceIds].sort(), workspace_id, work_id])
  const sign = (body: string) => createHmac('sha256', key).update(binding).update(body).digest('base64url')
  const seal = (anchor: string) => {
    const body = Buffer.from(JSON.stringify([anchor, Date.now() + lifetime])).toString('base64url')
    return body + '.' + sign(body)
  }
  if (changes_cursor === undefined) {
    const anchor = db.prepare('SELECT e.id ' + filter + ' ORDER BY e.rowid DESC LIMIT 1').get(...params)
    return { changes: [], changes_cursor: seal(String(anchor?.id ?? '')), changes_truncated: false }
  }
  const [body, mac, ...extra] = String(changes_cursor).split('.')
  const expected = sign(body)
  if (
    extra.length ||
    !mac ||
    Buffer.byteLength(mac) !== expected.length ||
    !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
  )
    expired()
  const [anchor, until] = JSON.parse(Buffer.from(body, 'base64url').toString())
  if (until <= Date.now()) expired()
  const after = anchor
    ? db.prepare('SELECT e.rowid AS position ' + scope + ' AND e.id=?').get(...bindingParams, anchor)
        ?.position
    : 0
  if (after === undefined) expired()
  const rows = db
    .prepare(
      `SELECT e.id,e.job,e.work,e.workspace,e.kind,e.revision,e.occurred,e.cause,
    ${received} AS received,
    (SELECT blocked FROM dw_signals WHERE owner=e.owner AND workspace=e.workspace AND work=e.work AND job=e.job) AS blocked
    ${filter} AND e.rowid>? ORDER BY e.rowid LIMIT ?`,
    )
    .all(...params, after, limit + 1)
  const changes = rows.slice(0, limit).map((r) => ({
    event_id: r.id,
    name: r.kind,
    job_id: r.job,
    work_id: r.work,
    workspace_id: r.workspace,
    revision: r.revision,
    occurred_at: new Date(Number(r.occurred)).toISOString(),
    platform_received: r.received === 1,
    ...(urgent.includes(String(r.kind)) ? { stale: r.blocked !== r.cause } : {}),
  }))
  return {
    changes,
    changes_cursor: seal(String(changes.at(-1)?.event_id ?? anchor)),
    changes_truncated: rows.length > limit,
  }
}
