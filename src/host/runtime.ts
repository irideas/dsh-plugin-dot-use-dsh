import { setTimeout as delay } from 'node:timers/promises'
import { reviewDelivery, resolveInputs } from '../artifacts/index.ts'
import { acknowledge, changesPage } from '../events/tracking.ts'
import { workUri, changeUri, resultUri } from '../mcp/uri.ts'
import { pluginVersion } from '../version.ts'
import { createAudit, type AuditRecorder, type AuditPool } from '../audit/store.ts'
import { Events, type EventOptions } from '../events/index.ts'
import { Journal } from '../work/index.ts'
import { Fault, type NativeHost, type Access, type Binding, type Data } from '../types.ts'
import { pin, parseConfig, type Config } from '../policy/config.ts'
import { Guidance } from '../guidance/index.ts'
import { sanitize } from '../redact.ts'
import { listDirectory, readFile, searchFiles } from '../files/index.ts'
import { installExclusions } from '../files/tree.ts'
import { toolNames, catalog } from '../mcp/catalog.ts'
import { Dispatch } from './dispatch.ts'
import { Views, page } from '../views/query.ts'

const fileTools = new Set(['harness_list_directory', 'harness_read_file', 'harness_search_files'])
type Shared = {
  audit: AuditPool
  journal: Journal
  events: Events
  acquire: (bindings: Binding[]) => () => void
}

export class Runtime {
  readonly audit?: AuditRecorder
  readonly journal: Journal
  readonly config: Config
  readonly host: NativeHost
  readonly events: Events
  readonly access: Access
  readonly views: Views
  private readonly pins = new Map<string, string>()
  private readonly guide = new Guidance()
  private readonly dispatcher: Dispatch
  private readonly releaseExclusions?: () => void
  private readonly shared: boolean
  private stopped = false
  private policyCheck = () => true
  private paused = false
  private offline = false
  private running?: Promise<void>
  private syncAt?: string
  constructor(config: Config, host: NativeHost, probe?: EventOptions, shared?: Shared) {
    this.shared = !!shared
    this.config = parseConfig(config)
    this.host = host
    this.paused = !config.admission
    this.access = {
      connectionId: config.connectionId,
      workspaceIds: this.config.workspaceBindings.filter((b) => b.kind === 'workspace').map((b) => b.id),
    }
    this.journal = shared?.journal ?? new Journal(config.stateDir)
    try {
      this.releaseExclusions = (shared?.acquire ?? installExclusions)(this.config.workspaceBindings)
      for (const b of this.config.workspaceBindings) {
        const key = pin(b.root)
        this.pins.set(b.id, key)
        if (b.kind === 'workspace') this.journal.assertBinding(this.access, b.id, key)
      }
      this.audit = createAudit(
        config.stateDir,
        config.connectionId,
        config.audit,
        shared?.audit,
        this.access.workspaceIds,
      )
      this.events =
        shared?.events ??
        new Events(this.journal.db, {
          ...probe,
          authorize: (id, ws, work, job) =>
            id === this.access.connectionId && this.authorizeEvent(ws, work, job),
        })
      if (!shared) this.journal.emit = (e) => this.events.record(e)
      this.views = new Views(this.journal, host)
      this.dispatcher = new Dispatch(host, this.journal, this.access, config.timeoutMs ?? 3600000)
    } catch (err) {
      this.releaseExclusions?.()
      this.audit?.close()
      if (!shared) this.journal.close()
      throw err
    }
  }

  authorizeEvent(ws: string, work: string, job?: string) {
    if (!this.current() || !this.access.workspaceIds.includes(ws)) return false
    const access = { connectionId: this.access.connectionId, workspaceIds: [ws] }
    return job
      ? this.journal.get(access, job).work_id === work
      : !!this.journal.overview(access, { work_id: work }).work_id
  }

  setPolicyCheck(check: () => boolean) {
    this.policyCheck = check
  }
  allows(root: string, rpcId: string) {
    if (!this.current()) return false
    return this.journal
      .active()
      .some(
        (j) =>
          j.rpc_id === rpcId &&
          j.connection_id === this.access.connectionId &&
          j.binding_key === this.pins.get(j.workspace_id) &&
          ['starting', 'running', 'waiting_input'].includes(j.status) &&
          this.binding(j.workspace_id).root === root &&
          this.binding(j.workspace_id).kind === 'workspace',
      )
  }

  async beforeWrite(root: string, rpcId: string) {
    if (!this.allows(root, rpcId)) throw new Fault('SCOPE_DENIED')
    const job = this.journal.claimWriter(this.access, rpcId)
    await this.dispatcher.capture(job.job_id, root)
  }

  canEngineer(root: string, rpcId: string) {
    return (
      this.allows(root, rpcId) &&
      this.config.workspaceBindings.some((b) => b.root === root && b.engineering === true)
    )
  }

  current() {
    if (this.stopped || !this.config.enabled) return false
    try {
      return (
        this.policyCheck() && this.config.workspaceBindings.every((b) => pin(b.root) === this.pins.get(b.id))
      )
    } catch {
      return false
    }
  }

  pause(value = true) {
    this.paused = value
  }
  revoke() {
    if (this.stopped) return
    this.config.enabled = false
    this.events.revoke(this.access.connectionId)
  }
  tools(): string[] {
    if (!this.current()) return []
    if (this.access.workspaceIds.length) return [...toolNames]
    return toolNames.filter(
      (name) => name === 'harness_status' || name === 'harness_list_workspaces' || fileTools.has(name),
    )
  }
  private binding(id: string) {
    const b = this.config.workspaceBindings.find((v) => v.id === id)
    if (!b) throw new Fault('NOT_FOUND')
    return b
  }
  private notifications(job: Data) {
    return this.events.notifications(this.access.connectionId, job.workspace_id, job.work_id, job.job_id)
  }
  status() {
    return {
      version: pluginVersion,
      host: 'dsh-web',
      audit_enabled: !!this.audit,
      target_version: '0.2.2-rc.5',
      connection_id: this.config.connectionId,
      paused: this.paused || this.offline,
      sync_at: this.syncAt,
      host_available: !this.offline,
      tool_count: this.tools().length,
      event_delivery: this.events.status(this.access.connectionId),
      tunnel: 'unverified',
      dot: 'unverified',
    }
  }
  async call(name: string, input: Data, signal?: AbortSignal): Promise<Data> {
    const allowed = this.tools()
    if (!this.current()) throw new Fault(this.config.enabled ? 'BINDING_CHANGED' : 'SCOPE_DENIED')
    if (!allowed.includes(name)) throw new Fault('SCOPE_DENIED')
    const parsed = catalog.find((c) => c.wire.name === name)?.schema.safeParse(input)
    if (!parsed?.success) throw new Fault('INVALID_ARGUMENT')
    const args = parsed.data as Data
    try {
      const value = await this.execute(name, args, signal)
      if (!this.current()) throw new Fault('BINDING_CHANGED')
      if ((name === 'harness_start_task' || name === 'harness_followup_task') && value.work_id) {
        value.uri = workUri(this.access.connectionId, value.work_id)
        value.workspace_id =
          value.workspace_id ?? args.workspace_id ?? this.journal.get(this.access, value.job_id).workspace_id
        if (value.items) delete value.job_id
      }
      return sanitize({ ...value, guidance: this.guide.for(name, args, value, allowed) })
    } catch (err) {
      const fault = err instanceof Fault ? err : new Fault('HOST_UNAVAILABLE')
      throw new Fault(fault.code, fault.message, {
        ...fault.details,
        guidance: this.guide.for(name, args, {}, allowed, fault),
      })
    }
  }
  private async execute(name: string, args: Data, signal?: AbortSignal): Promise<Data> {
    if (name === 'harness_status') return this.status()
    if (name === 'harness_list_workspaces') {
      const all = this.config.workspaceBindings
      const rows = []
      for (const b of all) {
        await this.host.verify(b)
        rows.push({
          workspace_id: b.id,
          name: b.name,
          kind: b.kind,
          ...(b.engineering ? { engineering: 'isolated_shell' } : {}),
          can_dispatch: !this.paused && !this.offline && b.kind === 'workspace',
        })
      }
      return { ...page(rows, args), ambiguous: new Set(rows.map((b) => b.name)).size !== rows.length }
    }
    if (fileTools.has(name)) {
      const b = this.binding(args.workspace_id)
      await this.host.verify(b)
      if (name === 'harness_list_directory') return listDirectory(b.root, args)
      if (name === 'harness_search_files') return searchFiles(b.root, args)
      return readFile(b.root, args)
    }
    const a = this.access
    const bindings = this.config.workspaceBindings.filter(
      (b) => a.workspaceIds.includes(b.id) && (!args.workspace_id || args.workspace_id === b.id),
    )
    if (!bindings.length) throw new Fault('NOT_FOUND')
    for (const b of bindings) await this.host.verify(b)
    if (!this.current()) throw new Fault('BINDING_CHANGED')
    const j = args.job_id ? this.journal.get(a, args.job_id) : undefined
    const b = j ? this.binding(j.workspace_id) : bindings[0]
    if (j && j.binding_key !== this.pins.get(b.id)) throw new Fault('BINDING_CHANGED')
    switch (name) {
      case 'harness_acknowledge_event':
        return acknowledge(this, args)
      case 'harness_review_delivery':
        return reviewDelivery(this, args)
      case 'harness_archive_task':
        return this.journal.archive(a, { ...args, binding_key: this.pins.get(b.id) })
      case 'harness_wait_tasks':
        return this.wait(args, signal)
      case 'harness_answer_question': {
        if (!this.host.answerQuestion) throw new Fault('HOST_UNAVAILABLE')
        const request = { ...args, binding_key: this.pins.get(b.id) }
        if (this.paused || this.offline) throw new Fault('PAUSED')
        const prior = this.journal.beginAnswer(a, request)
        if (prior.duplicate) return prior
        try {
          const receipt = await this.host.answerQuestion(b, j!, args, () => this.current() && !this.paused)
          return this.journal.finishAnswer(a, request, receipt)
        } catch (err) {
          this.journal.failAnswer(a, request, err)
          throw err
        }
      }
      case 'harness_list_models':
        return this.host.listModels(b, args)
      case 'harness_list_sessions':
        return this.views.sessions(bindings, args)
      case 'harness_read_result':
        if (j!.status !== 'completed' || !this.host.readResult) throw new Fault('RESULT_UNAVAILABLE')
        {
          const page = await this.host.readResult(b, j!, args)
          if (page.revision) page.uri = resultUri(a.connectionId, j!.job_id, page.revision)
          return page
        }
      case 'harness_read_session':
        return this.views.readSession(bindings, args)
      case 'harness_search_messages':
        return this.host.searchMessages(b, args)
      case 'harness_search':
        return this.views.search(a, bindings, args)
      case 'harness_list_tasks': {
        const list = this.journal.list(a, args)
        if (args.request_id) for (const item of list.items) item.notifications = this.notifications(item)
        return list
      }
      case 'harness_overview': {
        const changes = changesPage(this, args)
        const head = this.journal.overview(a, args)
        for (const item of head.items ?? (head.work_id ? [head] : [])) {
          if (item.work_id) item.uri = workUri(a.connectionId, item.work_id)
          if (!item.delivery?.job_id) continue
          const job = this.journal.get(a, item.delivery.job_id)
          if (args.work_id) item.notifications = this.notifications(job)
          const root = this.binding(job.workspace_id)
          if (job.result?.revision && job.status === 'completed') {
            const detail = await this.views.detail(root, job)
            if (detail.stale) {
              item.stale = true
              item.gaps.push('历史文件已变更或无法完整核对')
            }
          }
        }
        return { ...head, ...changes }
      }
      case 'harness_get_task': {
        return { ...(await this.views.detail(b, j!)), notifications: this.notifications(j!) }
      }
      case 'harness_list_changes': {
        const list = await this.views.changeList(b, j!, args)
        for (const x of list.items)
          if (x.diff_available) x.uri = changeUri(a.connectionId, j!.job_id, x.change_id, x.revision)
        return list
      }
      case 'harness_read_diff':
        return this.views.diff(b, j!, args)
      case 'harness_cancel_task':
        return this.journal.cancel(a, args)
      case 'harness_start_task':
      case 'harness_followup_task': {
        const request = { ...args, binding_key: this.pins.get(b.id) }
        const replay = this.journal.replay(a, request)
        if (replay) return replay
        await this.host.verify(b, true)
        if (args.model_id || args.effort) {
          const { items } = await this.host.listModels(b, { limit: 100 })
          const matches = items.filter((m: Data) =>
            args.model_id ? [m.model_id, m.provider + '/' + m.model_id].includes(args.model_id) : m.default,
          )
          if (matches.length !== 1 || (args.effort && !matches[0].efforts?.includes(args.effort)))
            throw new Fault('MODEL_UNAVAILABLE')
        }
        if (this.paused || this.offline) throw new Fault('PAUSED')
        if (!this.current()) throw new Fault('BINDING_CHANGED')
        const evidence = await resolveInputs(this, b, args.inputs)
        if (!this.current() || this.paused || this.offline) throw new Fault('PAUSED')
        return this.journal.submit(a, request, evidence)
      }
      default:
        throw new Fault('NOT_FOUND')
    }
  }

  private async wait(args: Data, signal?: AbortSignal) {
    const ids = args.items.map((i: Data) => i.job_id)
    if (new Set(ids).size !== ids.length) throw new Fault('INVALID_ARGUMENT')
    const baseline = new Map<string, number>()
    const end = performance.now() + (args.timeout_ms ?? 5000)
    const snapshot = this.journal.db.prepare(
      `SELECT j.status,w.work_revision FROM jobs j JOIN works w USING(work_id) WHERE j.job_id=? AND w.connection_id=? AND w.workspace_id IN (SELECT value FROM json_each(?))`,
    )
    const scope = JSON.stringify(this.access.workspaceIds)
    for (;;) {
      if (signal?.aborted) throw new Fault('CANCELLED')
      if (!this.current()) throw new Fault('BINDING_CHANGED')
      const items = args.items.map(({ job_id, after_revision }: Data) => {
        const row = snapshot.get(job_id, this.access.connectionId, scope)
        if (!row) throw new Fault('NOT_FOUND')
        if (!baseline.has(job_id)) baseline.set(job_id, after_revision ?? Number(row.work_revision))
        return { job_id, ...row, changed: row.work_revision !== baseline.get(job_id) }
      })
      const ready = items.some(
        (i: Data) =>
          i.changed ||
          ['completed', 'failed', 'cancelled', 'waiting_input', 'needs_check'].includes(i.status),
      )
      const remaining = end - performance.now()
      if (ready || remaining <= 0) return { items, timed_out: !ready }
      await delay(Math.min(250, remaining), undefined, { signal }).catch(() => {
        throw new Fault('CANCELLED')
      })
    }
  }
  tick() {
    this.running ??= this.advance().finally(() => {
      this.running = undefined
    })
    return this.running
  }
  private async advance() {
    if (!this.current()) return
    try {
      for (const job of this.journal.active()) {
        if (!this.current()) return
        if (
          job.connection_id !== this.access.connectionId ||
          !this.access.workspaceIds.includes(job.workspace_id)
        )
          continue
        const b = this.binding(job.workspace_id)
        if (job.binding_key !== this.pins.get(b.id)) continue
        if (job.status === 'accepted' && this.paused) continue
        await this.dispatcher.step(b, job, () => this.current())
      }
      if (this.offline) this.events.recovered(this.access.connectionId)
      this.syncAt = new Date().toISOString()
      this.offline = false
    } catch (err) {
      this.offline = true
      throw err
    }
  }
  async close() {
    if (this.stopped) return this.running
    this.stopped = true
    try {
      if (this.shared) this.events.detach(this.access.connectionId)
      else this.events.close()
      await this.running
    } finally {
      try {
        try {
          this.audit?.close()
        } finally {
          if (!this.shared) this.journal.close()
        }
      } finally {
        this.releaseExclusions?.()
      }
    }
  }
}
