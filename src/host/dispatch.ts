import { createHash } from 'node:crypto'
import type { Job, Binding, Data, Observation, Access, NativeHost } from '../types.ts'
import { Fault } from '../types.ts'
import type { Journal } from '../work/index.ts'
import { terminal } from '../work/helpers.ts'
import { snapshot, changes, type Snapshot } from '../files/index.ts'
import { sanitize } from '../redact.ts'

export class Dispatch {
  private readonly before = new Map<string, Promise<Snapshot>>()
  readonly host: NativeHost
  readonly store: Journal
  readonly access: Access
  readonly timeout: number
  constructor(host: NativeHost, store: Journal, access: Access, timeout: number) {
    this.host = host
    this.store = store
    this.access = access
    this.timeout = timeout
  }

  async capture(id: string, root: string) {
    if (!this.before.has(id)) {
      const pending = snapshot(root)
      this.before.set(id, pending)
    }
    await this.before.get(id)
  }

  private async attachEvidence(b: Binding, j: Job, o: Observation) {
    const old = await this.before.get(j.job_id)?.catch(() => undefined)
    if (!old && (j.writing || this.before.has(j.job_id) || o.result?.tool_writes?.length))
      return { ...o, result: { ...o.result, partial: true, change_gap: 'SNAPSHOT_UNAVAILABLE' } }
    try {
      const after = await snapshot(b.root)
      const writes: Data[] = o.result?.tool_writes ?? []
      const delta = old ? changes(old, after) : []
      for (const file of delta) {
        file.size = after.files.get(file.path)?.size
        const receipt = writes.findLast((v) => v.path === file.path)
        const text = after.files.get(file.path)?.text
        if (text !== undefined && receipt?.sha256 === createHash('sha256').update(text).digest('hex')) {
          file.turn = receipt.turn
          file.seq = receipt.seq
          file.source = 'guard+snapshot'
          file.attributed = true
        }
      }
      const checks = o.checks?.map((check) => {
        if (check.tool !== 'run_tests' || !Array.isArray(check.files)) return check
        const { files, ...brief } = check
        const verified =
          files.length > 0 &&
          files.every((v: Data) => {
            const text = after.files.get(v.path)?.text
            return text !== undefined && createHash('sha256').update(text).digest('hex') === v.sha256
          })
        return {
          ...brief,
          source_revision: check.revision,
          revision: verified ? after.revision : check.revision,
          matches_delivery: verified,
          files: files.map((v: Data) => v.path),
        }
      })
      return {
        ...o,
        checks,
        changes: delta.slice(0, 256),
        result: {
          ...o.result,
          revision: after.revision,
          changed: delta
            .filter((f) => f.attributed)
            .slice(0, 25)
            .map((f) => f.path),
          unattributed: delta.filter((f) => !f.attributed).length,
          partial: !!old?.partial || after.partial || delta.length > 256,
        },
      }
    } catch {
      return { ...o, result: { ...o.result, partial: true, change_gap: 'SNAPSHOT_INCOMPLETE' } }
    }
  }

  private async start(b: Binding, jobId: string, usable: () => boolean) {
    const j = this.store.claim(jobId)
    if (j.status !== 'starting') return
    if (!j.parent_job_id) await this.host.create(b, j)
    if (!usable()) return
    await this.host.verify(b, true)
    if (!usable()) return
    const latest = this.store.get(this.access, jobId)
    if (latest.status !== 'starting') return
    const send = this.store.observe(jobId, { stage: 'sending' })
    if (send.status !== 'starting') return
    const content = [
      latest.task,
      latest.constraints.length ? '工作限制\n' + latest.constraints.join('\n') : '',
      latest.criteria.length ? '验收条件\n' + latest.criteria.join('\n') : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    await this.host.prompt(b, latest, content)
    this.store.observe(jobId, { stage: 'sent' })
  }
  async step(b: Binding, j: Job, usable: () => boolean) {
    const id = j.job_id
    try {
      if (j.stage === 'queued' && !terminal(this.store.get(this.access, j.queued_after).status)) return
      await this.host.verify(b, true)
      if (!usable()) return
      if (j.status === 'accepted') {
        if (this.store.get(this.access, id).status !== 'accepted') return
        await this.start(b, id, usable)
      }
      if (!usable()) return
      const latest = this.store.get(this.access, id)
      if (terminal(latest.status) || latest.status === 'accepted') return
      let obs: Observation
      if (latest.status === 'cancel_requested' && !latest.cancel_attempted && latest.stage !== 'cancelling') {
        this.store.observe(id, { stage: 'cancelling' })
        obs = await this.host.cancel(b, latest)
      } else {
        obs = await this.host.observe(b, latest)
      }
      if (!usable()) return
      if (obs.status && terminal(obs.status)) {
        const job = this.store.get(this.access, id)
        if (job.writing || obs.result?.tool_writes?.length || obs.checks?.some((c) => c.tool === 'run_tests'))
          obs = await this.attachEvidence(b, job, obs)
      }
      if (
        obs.status &&
        !terminal(obs.status) &&
        Date.now() - Date.parse(latest.dispatched_at ?? latest.created_at) > this.timeout
      )
        obs = { ...obs, status: 'needs_check', reason: 'TIME_LIMIT' }
      if (obs.seq !== undefined && obs.seq < 0) delete obs.seq
      this.store.observe(id, sanitize(obs))
    } catch (err) {
      if (err instanceof Fault && err.code === 'STORE_UNAVAILABLE') throw err
      const latest = this.store.get(this.access, id)
      if (terminal(latest.status)) return
      if (latest.status === 'accepted' && this.store.claim(id).status !== 'starting') return
      const reason = err instanceof Fault ? err.code : 'HOST_UNAVAILABLE'
      this.store.observe(id, { status: 'needs_check', reason, stage: 'reconcile' })
    } finally {
      if (terminal(this.store.get(this.access, id).status)) {
        this.before.delete(id)
      }
    }
  }
}
