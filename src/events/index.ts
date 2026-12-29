import { randomUUID } from 'node:crypto'
import { permitsDns } from './google-doh.ts'
import { Ledger, type Delivery } from './store.ts'
import type { DatabaseSync } from 'node:sqlite'
import { ProtocolError } from '@modelcontextprotocol/server'
import {
  challenge,
  digest,
  endpointError,
  publicSender,
  seal,
  signedHeaders,
  targetURL,
  unseal,
  type Send,
  type Target,
} from './webhook.ts'
import {
  definitions,
  invalid,
  parse,
  published,
  schemas,
  terminal,
  urgent,
  type EventRpc,
  type Identity,
  type Subscription,
} from './protocol.ts'
export type { EventRpc } from './protocol.ts'

export type WorkEvent = {
  connectionId: string
  workspaceId: string
  workId: string
  jobId: string
  revision: number
  name: string
  from?: string
  to?: string
  reason?: string
  interactionId?: string
  sourceId?: string
}
export type EventOptions = {
  managed?: boolean
  mode?: 'internal' | 'probe'
  callbackHosts?: string[]
  key?: Buffer
  proxy?: string
  dns?: 'google-doh'
  authorize?: (connectionId: string, workspaceId: string, workId: string, jobId?: string) => boolean
  queueLimit?: number
  maxAttempts?: number
  ttlMs?: number
}

type Adapters = { send?: Send; clock?: () => number }
const invalidOptions = () => new Error('Invalid event probe configuration')

export class Events {
  #store: Ledger
  #uncovered: ReturnType<Ledger['uncovered']>
  #options: EventOptions
  #now: () => number
  #send: Send
  #closed = false
  #probes = new Map<
    string,
    { list: number; subscribe: number; unsubscribe: number; verified: number; last_error?: string }
  >()
  #attempts = new Map<string | undefined, Promise<void>>()
  #pending = new Map<string, { owner: string; abort: AbortController }>()
  #verified = new Map<string, { owner: string; at: number }>()
  #revoked = new Set<string>()
  #owners?: Map<string, symbol>

  constructor(db: DatabaseSync, options: EventOptions = {}, adapters: Adapters = {}) {
    const {
      mode = 'internal',
      key,
      callbackHosts,
      queueLimit = 500,
      maxAttempts = 5,
      ttlMs = 3600_000,
    } = options
    if (mode === 'probe' && (!options.authorize || !callbackHosts?.length || !key || key.length !== 32))
      throw invalidOptions()
    if (
      !permitsDns(options) ||
      !Number.isSafeInteger(queueLimit) ||
      queueLimit < 1 ||
      queueLimit > 10000 ||
      !Number.isSafeInteger(maxAttempts) ||
      maxAttempts < 1 ||
      maxAttempts > 10 ||
      !Number.isSafeInteger(ttlMs) ||
      ttlMs < 1 ||
      ttlMs > 86400_000
    )
      throw invalidOptions()
    this.#store = new Ledger(db, queueLimit)
    this.#options = {
      ...options,
      mode,
      key: key && Buffer.from(key),
      callbackHosts: callbackHosts?.slice(),
      maxAttempts,
      ttlMs,
    }
    this.#now = adapters.clock ?? Date.now
    this.#send = adapters.send ?? publicSender(options.proxy, options.dns)
    this.#uncovered = mode === 'probe' ? this.#store.uncovered(this.#now()) : []
    if (options.managed) this.#owners = new Map()
    else if (mode === 'internal') this.#store.sweep(this.#now(), () => false)
  }

  attach(owner: string) {
    if (!this.#owners || this.#closed || this.#owners.has(owner)) throw invalidOptions()
    this.#revoked.delete(owner)
    this.#owners.set(owner, Symbol())
  }

  detach(owner: string) {
    if (!this.#owners?.delete(owner)) return
    this.#probes.delete(owner)
    this.#revoked.delete(owner)
    this.#abort(owner)
  }

  #forget(owner: string) {
    for (const [key, record] of this.#verified) if (record.owner === owner) this.#verified.delete(key)
  }

  #abort(owner: string) {
    this.#forget(owner)
    for (const item of this.#pending.values()) if (item.owner === owner) item.abort.abort()
  }

  #attached(owner: string) {
    return !this.#owners || this.#owners.has(owner)
  }

  record(event: WorkEvent) {
    if (this.#closed) throw new Error('Events closed')
    this.#store.atomic(() => this.#store.record(event, this.#now(), this.#options.mode === 'probe'))
  }

  recovered(owner: string) {
    if (this.#closed) throw new Error('Events closed')
    this.#store.db
      .prepare(
        "INSERT INTO dw_events(id,owner,workspace,work,job,revision,kind,fingerprint,cause,occurred) VALUES(?,?,'','','',0,'connection.recovered',?,'',?)",
      )
      .run('evt_' + randomUUID(), owner, randomUUID(), this.#now())
  }

  #allowed(owner: string, workspace: string, work: string, job?: string) {
    try {
      return (
        !this.#closed &&
        this.#attached(owner) &&
        !this.#revoked.has(owner) &&
        this.#options.mode === 'probe' &&
        this.#options.authorize?.(owner, workspace, work, job || undefined) === true
      )
    } catch {
      return false
    }
  }

  #sweep(owner?: string) {
    this.#store.sweep(
      this.#now(),
      (s) => this.#allowed(s.owner, s.workspace, s.work, s.job),
      (s, now) => (owner === undefined ? this.#attached(s.owner) || s.expires <= now : owner === s.owner),
    )
  }

  rpc(owner: string): EventRpc | undefined {
    if (this.#closed || this.#options.mode !== 'probe' || !this.#attached(owner) || this.#revoked.has(owner))
      return
    const generation = this.#owners?.get(owner)
    const probes = this.#probes.get(owner) ?? { list: 0, subscribe: 0, unsubscribe: 0, verified: 0 }
    this.#probes.set(owner, probes)
    return {
      capabilities: { events: {} },
      handle: async (method, params) => {
        if (this.#closed || this.#revoked.has(owner) || generation !== this.#owners?.get(owner))
          throw invalid()
        if (method === 'events/list') {
          probes.list++
          parse(schemas[method], params)
          return { events: definitions() }
        }
        if (method === 'events/unsubscribe') {
          probes.unsubscribe++
          const args = parse(schemas[method], params)
          const { sub } = this.#identity(owner, args)
          this.#pending.get(sub)?.abort.abort()
          this.#store.stop(sub, 'revoked', this.#now())
          return {}
        }
        if (method !== 'events/subscribe') throw invalid()
        probes.subscribe++
        try {
          const result = await this.#subscribe(owner, parse(schemas[method], params))
          probes.last_error = undefined
          return result
        } catch (error) {
          const reason =
            error instanceof ProtocolError
              ? (error.data as { reason?: string } | undefined)?.reason
              : undefined
          probes.last_error =
            reason ?? (error instanceof ProtocolError ? 'invalid_parameters' : 'unavailable')
          throw error
        }
      },
    }
  }

  #identity(owner: string, request: Identity) {
    const url = targetURL(request.delivery.url, this.#options.callbackHosts!)
    const { workspace_id: workspace, work_id: work, job_id: job = '' } = request.arguments
    const destination = digest(owner, url.href)
    const sub = 'sub_' + digest(destination, request.name, workspace, work, job)
    return { sub, url, destination, workspace, work, job }
  }

  async #subscribe(owner: string, args: Subscription) {
    const requested = this.#now()
    const { sub, url, destination, workspace, work, job } = this.#identity(owner, args)
    const allowed = () => {
      if (!this.#allowed(owner, workspace, work, job)) return false
      if (!job) return true
      const outcome = this.#store.db
        .prepare(
          "SELECT kind FROM dw_events WHERE owner=? AND workspace=? AND work=? AND job=? AND kind IN ('work.completed','work.cancelled','work.failed') LIMIT 1",
        )
        .get(owner, workspace, work, job)
      return !outcome || (terminal.includes(args.name) && outcome.kind === args.name)
    }
    if (!allowed()) throw invalid()
    this.#sweep(owner)
    if (this.#pending.size >= 8 || this.#pending.has(sub)) throw endpointError('busy')
    const abort = new AbortController()
    this.#pending.set(sub, { owner, abort })
    try {
      const { secret } = args.delivery
      const challengeKey = digest(destination, secret)
      let verified = this.#verified.get(challengeKey)?.at
      if (verified === undefined || verified + 30000 <= this.#now()) {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(10000)])
        await challenge(url, sub, secret, signal, this.#send)
        if (abort.signal.aborted || this.#closed) throw invalid()
        this.#probes.get(owner)!.verified++
        if (this.#verified.size >= 256) this.#verified.clear()
        verified = this.#now()
        this.#verified.set(challengeKey, { owner, at: verified })
      }
      if (abort.signal.aborted || !allowed()) throw invalid()
      const now = this.#now()
      const row = this.#store.get(sub)
      if (row?.target && row.expires <= now) this.#store.stop(sub, 'expired', this.#now())
      if (
        !row?.target &&
        this.#store.db
          .prepare("SELECT 1 FROM dw_subscriptions WHERE state IN ('active','finishing') LIMIT 1 OFFSET 127")
          .get()
      )
        throw endpointError('capacity')
      const expires = now + Math.min(args.ttlMs ?? Infinity, this.#options.ttlMs!)
      const key = this.#options.key!
      let target: Target = { url: url.href, secret }
      if (row?.target && row.expires > now) {
        const prev = unseal(key, sub, row.target)
        if (prev.secret !== secret) target = { ...target, old: prev.secret, retireAt: now + 60000 }
        else if (prev.retireAt && prev.retireAt > now) target = prev
      }
      const ciphertext = seal(key, sub, target)
      this.#store.activate(
        {
          id: sub,
          owner,
          workspace,
          work,
          job,
          kind: args.name,
          destination,
          expires,
          target: ciphertext,
          state: 'active',
        },
        requested,
        verified,
        now,
      )
      return { id: sub, refreshBefore: new Date(expires).toISOString(), cursor: null, truncated: false }
    } finally {
      this.#pending.delete(sub)
    }
  }

  revoke(owner: string) {
    this.#revoked.add(owner)
    this.#abort(owner)
    this.#sweep(owner)
  }

  notifications(owner: string, workspace: string, work: string, job: string) {
    return this.#store.notifications(owner, workspace, work, job, this.#now())
  }

  status(owner: string) {
    const db = this.#store.db
    const row = db
      .prepare(
        `SELECT state,expires FROM dw_subscriptions WHERE owner=? ORDER BY
      CASE WHEN state IN ('active','finishing') AND expires>? THEN 0 ELSE 1 END,expires DESC LIMIT 1`,
      )
      .get(owner, this.#now())
    const state =
      this.#closed || this.#options.mode !== 'probe'
        ? 'unavailable'
        : this.#revoked.has(owner) || row?.state === 'revoked'
          ? 'revoked'
          : !row || row.state === 'ended'
            ? 'not_subscribed'
            : Number(row.expires) <= this.#now()
              ? 'expired'
              : row.state
    const counts = db
      .prepare(
        `SELECT status,count(*) AS n FROM dw_outbox o JOIN dw_subscriptions s ON s.id=o.subscription
      WHERE s.owner=? GROUP BY status`,
      )
      .all(owner)
    const pending = db
      .prepare(
        "SELECT MIN(occurred) oldest FROM dw_outbox o JOIN dw_events e ON e.id=o.event WHERE e.owner=? AND o.status='pending'",
      )
      .get(owner)
    return {
      state,
      mode: this.#options.mode,
      uncovered_on_startup: this.#uncovered.filter(
        (g) => g.owner === owner && this.#allowed(owner, g.workspace, g.work, g.job),
      ).length,
      probe: { ...this.#probes.get(owner) },
      oldest_pending: pending?.oldest ? new Date(Number(pending.oldest)).toISOString() : null,
      delivery: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      dot_trigger: 'unverified',
    }
  }

  async drain(): Promise<void> {
    if (this.#closed || this.#options.mode !== 'probe') return
    this.#sweep()
    const owners = this.#owners ? [...this.#owners.keys()] : [undefined]
    await Promise.all(
      owners.map((owner) => {
        const current = this.#attempts.get(owner)
        if (current) return current
        const batch = this.#batch(owner).finally(() => this.#attempts.delete(owner))
        this.#attempts.set(owner, batch)
        return batch
      }),
    )
  }

  async #batch(owner?: string) {
    const generation = owner && this.#owners?.get(owner)
    for (let i = 0; i < 16 && !this.#closed; i++) {
      const row = this.#store.due(this.#now(), owner)
      if (!row || this.#pending.has(row.id)) return
      await this.#deliver(row)
      if (this.#closed || (owner && generation !== this.#owners?.get(owner))) return
      this.#sweep(owner)
    }
  }

  async #deliver(row: Delivery) {
    if (!this.#allowed(row.owner, row.workspace, row.work, row.jobId) || row.expires <= this.#now()) {
      this.#store.result(row, 'suppressed', 0, 0, this.#now(), 'no_longer_current')
      return
    }
    const event = {
      eventId: row.event,
      name: row.kind,
      timestamp: new Date(row.occurred).toISOString(),
      cursor: null,
      data: {
        work_id: row.work,
        job_id: row.jobId,
        work_revision: row.revision,
        reason: row.failedCheck ? '委派已结束，存在验证失败项' : published[row.kind],
        requires_user_decision: urgent.includes(row.kind),
        verification_failed: !!row.failedCheck || row.kind === 'verification.failed',
      },
    }
    const body = JSON.stringify(event)
    const abort = new AbortController()
    this.#pending.set(row.id, { owner: row.owner, abort })
    let code = 0
    let failure = 'transport_error'
    try {
      const key = this.#options.key!
      const target = unseal(key, row.id, row.target)
      const url = targetURL(target.url, this.#options.callbackHosts!)
      if (digest(row.owner, url.href) !== row.destination) throw endpointError('invalid_target')
      const headers = signedHeaders(row.event, row.id, body, target, this.#now())
      const remaining = row.expires - this.#now()
      if (remaining <= 0) {
        this.#store.stop(row.id, 'expired', this.#now())
        return
      }
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(Math.min(10000, remaining))])
      const ready = () =>
        !abort.signal.aborted &&
        this.#allowed(row.owner, row.workspace, row.work, row.jobId) &&
        row.expires > this.#now() &&
        !!this.#store.db
          .prepare("SELECT 1 FROM dw_outbox WHERE subscription=? AND event=? AND status='pending'")
          .get(row.id, row.event)
      this.#store.db
        .prepare("UPDATE dw_outbox SET sent_at=? WHERE subscription=? AND event=? AND status='pending'")
        .run(this.#now(), row.id, row.event)
      code = (await this.#send(url, body, headers, signal, ready)).status
      failure = 'http_' + code
    } catch (error) {
      if (this.#closed || abort.signal.aborted) return
      if (error instanceof ProtocolError) {
        if ((error.data as { reason?: string })?.reason === 'no_longer_current') {
          this.#store.result(row, 'suppressed', 0, 0, this.#now(), 'no_longer_current')
          return
        }
        const reason = (error.data as { reason?: string })?.reason ?? ''
        if (!['timeout', 'proxy_failed', 'dns_failed'].includes(reason)) {
          this.#store.atomic(() => {
            this.#store.result(row, 'failed', 0, 0, this.#now(), 'endpoint_rejected')
            this.#store.stop(row.id, 'revoked', this.#now())
          })
          return
        }
        failure = reason
      }
    } finally {
      this.#pending.delete(row.id)
    }
    if (this.#closed || abort.signal.aborted) return
    const ok = code >= 200 && code < 300
    const retry =
      (code === 0 || code === 408 || code === 429 || code >= 500) &&
      row.attempts + 1 < this.#options.maxAttempts!
    this.#store.atomic(() => {
      this.#store.result(
        row,
        ok ? 'received' : retry ? 'pending' : 'failed',
        code,
        this.#now() + 1000 * 2 ** row.attempts,
        this.#now(),
        ok ? undefined : failure,
      )
      if (code === 410) {
        this.#store.gone(row.destination, this.#now())
        this.#forget(row.owner)
      }
    })
  }

  close() {
    this.#closed = true
    for (const item of this.#pending.values()) item.abort.abort()
    this.#verified.clear()
    this.#options.key?.fill(0)
  }
}
