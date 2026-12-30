import { randomUUID } from 'node:crypto'
import { atomic } from '../storage/database.ts'
import type { WorkEvent } from '../events/index.ts'
import { Fault, type Access, type Data, type Job, type Observation } from '../types.ts'
import { brief, digest, excerpt, id, requireRevision, terminal } from './helpers.ts'
import { WorkViews } from './views.ts'
import { applied, eventNames } from './observations.ts'

export class Journal extends WorkViews {
  emit: (event: WorkEvent) => unknown = () => {
    throw new Fault('STORE_UNAVAILABLE', '事件记录器未就绪')
  }

  private write<T>(fn: () => T): T {
    try {
      return atomic(this.db, fn)
    } catch (error) {
      if (error instanceof Fault) throw error
      if ((error as { code?: string }).code === 'ERR_SQLITE_ERROR') throw new Fault('STORE_UNAVAILABLE')
      throw error
    }
  }

  private save(job: Job, reason: string, source: string, previous?: Job) {
    const now = new Date().toISOString()
    const revision = Number(
      this.db
        .prepare(
          'UPDATE works SET work_revision=work_revision+1,updated_at=? WHERE work_id=? RETURNING work_revision',
        )
        .get(now, job.work_id)!.work_revision,
    )
    job.work_revision = revision
    job.updated_at = now
    const reasonCode =
      job.reason && /^[A-Za-z0-9_-]{1,64}$/.test(job.reason) ? reason + '/' + job.reason : reason
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO revisions(work_id,work_revision,source_ref,reason,created_at) VALUES(?,?,?,?,?)')
      .run(job.work_id, revision, source, reasonCode, now)
    this.db
      .prepare(
        `INSERT INTO jobs(job_id,work_id,seq,data) VALUES(?,?,?,?)
      ON CONFLICT(job_id) DO UPDATE SET seq=excluded.seq,data=excluded.data`,
      )
      .run(job.job_id, job.work_id, lastInsertRowid, JSON.stringify(job))
    this.refresh(job.work_id)
    for (const name of eventNames(previous, job)) this.publish(job, name, source, previous)
    return job
  }

  private publish(job: Job, name: string, source: string, previous?: Job) {
    const interaction = job.interactions?.[0]
    const result = this.emit({
      connectionId: job.connection_id,
      workspaceId: job.workspace_id,
      workId: job.work_id,
      jobId: job.job_id,
      revision: job.work_revision,
      name,
      sourceId: source,
      from: previous?.status,
      to: job.status,
      reason: job.reason,
      interactionId: interaction?.interaction_id || interaction?.id || (interaction && digest(interaction)),
    })
    if (result instanceof Promise)
      throw new Fault('STORE_UNAVAILABLE', '事件记录必须与工作更新在同一事务提交')
  }

  private lookup(
    access: Access,
    requestId: string,
    bindingKey: string | undefined,
    fingerprint: string,
  ): Data | undefined {
    const prior = this.db
      .prepare('SELECT * FROM receipts WHERE connection_id=? AND request_id=?')
      .get(access.connectionId, requestId)
    if (!prior) return
    const job = this.load(String(prior.job_id), access)
    if (prior.fingerprint !== fingerprint) throw new Fault('ID_CONFLICT')
    if (bindingKey !== undefined && bindingKey !== job.binding_key) throw new Fault('BINDING_CHANGED')
    return { ...JSON.parse(String(prior.receipt)), duplicate: true }
  }

  replay(access: Access, args: Data): Data | undefined {
    if (!args.request_id || !args.binding_key) throw new Fault('INVALID_ARGUMENT')
    if (args.workspace_id && !access.workspaceIds.includes(args.workspace_id)) throw new Fault('NOT_FOUND')
    const { request_id, binding_key, ...rest } = args
    return this.lookup(
      access,
      request_id,
      binding_key,
      digest({ action: args.job_id ? 'followup' : 'start', args: rest }),
    )
  }

  private request(access: Access, args: Data, action: string, apply: () => Data): Data {
    return this.write(() => {
      const { request_id: requestId, binding_key: bindingKey, ...rest } = args
      const fingerprint = digest({ action, args: rest })
      if (requestId) {
        const prior = this.lookup(access, requestId, bindingKey, fingerprint)
        if (prior) return prior
      }
      const receipt = apply()
      if (requestId)
        this.db
          .prepare('INSERT INTO receipts VALUES(?,?,?,?,?)')
          .run(access.connectionId, requestId, receipt.job_id, fingerprint, JSON.stringify(receipt))
      return receipt
    })
  }

  claimWriter(access: Access, rpcId: string): Job {
    return this.write(() => {
      const active = this.active()
      const job = active.find((j) => j.rpc_id === rpcId && j.connection_id === access.connectionId)
      if (
        !job ||
        !access.workspaceIds.includes(job.workspace_id) ||
        !['starting', 'running', 'waiting_input'].includes(job.status)
      )
        throw new Fault('SCOPE_DENIED')
      if (job.writing) return job
      if (active.some((j) => j.workspace_id === job.workspace_id && j.writing)) throw new Fault('BUSY')
      this.db
        .prepare("UPDATE jobs SET data=json_set(data,'$.writing',json('true')) WHERE job_id=?")
        .run(job.job_id)
      return { ...job, writing: true }
    })
  }

  submit(access: Access, args: Data): Data {
    const { task, request_id, context_update: context = {}, binding_key } = args
    if (!request_id || !task?.trim() || !binding_key) throw new Fault('INVALID_ARGUMENT')
    if (args.workspace_id && !access.workspaceIds.includes(args.workspace_id)) throw new Fault('NOT_FOUND')
    return this.request(access, args, args.job_id ? 'followup' : 'start', () => {
      const now = new Date().toISOString()
      const parent = args.job_id ? this.load(args.job_id, access) : undefined
      const workspace = parent?.workspace_id ?? args.workspace_id
      if (!access.workspaceIds.includes(workspace) || (args.workspace_id && args.workspace_id !== workspace))
        throw new Fault('NOT_FOUND')
      this.assertBinding(access, workspace, binding_key)
      if (parent && args.mode && args.mode !== 'after_complete') throw new Fault('SCOPE_DENIED')
      const workId = parent?.work_id ?? args.work_id
      const jobId = id('job')
      const target = workId ?? id('work')
      let revision = 1
      if (workId) {
        const work = this.work(access, workId)
        if (work.workspace_id !== workspace) throw new Fault('NOT_FOUND')
        if (work.binding_key !== binding_key) throw new Fault('BINDING_CHANGED')
        requireRevision(work, args.expected_work_revision)
        revision = work.work_revision + 1
      } else {
        const objective = excerpt(context.objective || task, context.objective ? 500 : 120)
        this.db
          .prepare(
            'INSERT INTO works(work_id,connection_id,workspace_id,binding_key,title,objective,updated_at) VALUES(?,?,?,?,?,?,?)',
          )
          .run(target, access.connectionId, workspace, binding_key, excerpt(objective, 90), objective, now)
      }
      if (parent) {
        if (parent.status !== 'completed' || !parent.session_id) throw new Fault('BUSY')
        const last = this.db
          .prepare(
            "SELECT job_id FROM jobs WHERE session_id=? AND data->>'stage' != 'withdrawn' ORDER BY rowid DESC LIMIT 1",
          )
          .get(parent.session_id)
        if (last?.job_id !== parent.job_id) throw new Fault('REVISION_CHANGED', '请从原会话的最新委派继续')
      }
      for (const other of this.active()) {
        if (other.work_id === target && other.status === 'needs_check') throw new Fault('EXECUTION_UNKNOWN')
        if (other.work_id === target && (context.constraints?.length || context.objective))
          throw new Fault('BUSY')
      }
      const decide = (kind: string, text: string) => {
        this.db
          .prepare(`INSERT INTO decisions VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(work_id,kind,text) DO NOTHING`)
          .run(id('dec'), target, revision, kind, text, request_id, context.source_ref ?? null, now)
      }
      if (context.objective) decide('objective', context.objective)
      if (context.rationale) decide('rationale', context.rationale)
      for (const constraint of context.constraints ?? []) decide('constraint', constraint)
      const constraints = this.db
        .prepare("SELECT text FROM decisions WHERE work_id=? AND kind='constraint' ORDER BY rowid")
        .all(target)
        .map((d) => String(d.text))
      if (constraints.length > 64 || constraints.join('\n').length > 16000)
        throw new Fault('SCOPE_DENIED', '累计限制过长，需先核对')
      const criteria = args.acceptance ?? parent?.criteria ?? []
      const job: Job = {
        job_id: jobId,
        work_id: target,
        work_revision: revision,
        connection_id: access.connectionId,
        workspace_id: workspace,
        binding_key,
        request_id,
        stage: 'registered',
        status: 'accepted',
        root_job_id: parent?.root_job_id ?? jobId,
        parent_job_id: parent?.job_id,
        parent_rpc_id: parent?.rpc_id,
        session_id: parent?.session_id,
        task: task.trim(),
        title: excerpt(task),
        constraints,
        criteria,
        attempt_id: id('try'),
        rpc_id: randomUUID(),
        model_id: parent?.model_id ?? args.model_id,
        effort: parent?.effort ?? args.effort,
        updated_at: now,
        created_at: now,
        turns: [],
        interactions: [],
        acceptance: 'pending',
        checks: criteria.map((criterion: string, i: number) => ({
          id: 'c' + (i + 1),
          criterion,
          status: 'unverified',
        })),
      }
      this.save(job, 'accepted', request_id)
      return { ...brief(job), duplicate: false }
    })
  }

  claim(jobId: string): Job {
    return this.write(() => {
      const job = this.load(jobId)
      if (job.status !== 'accepted') throw new Fault('BUSY')
      return this.save(
        {
          ...job,
          status: 'starting',
          stage: job.session_id ? 'resuming' : 'creating',
          session_id: job.session_id ?? 'session-' + randomUUID(),
        },
        'claim',
        job.attempt_id,
        job,
      )
    })
  }

  cancel(access: Access, args: Data): Data {
    return this.request(access, args, 'cancel', () => {
      const job = this.load(args.job_id, access)
      if (args.binding_key !== undefined && job.binding_key !== args.binding_key)
        throw new Fault('BINDING_CHANGED')
      if (args.expected_work_revision !== undefined || !args.request_id)
        requireRevision(job, args.expected_work_revision)
      const receipt = (row: Job, duplicate: boolean) => ({
        ...brief(row),
        request_id: args.request_id,
        duplicate,
      })
      if (terminal(job.status) || job.status === 'cancel_requested' || job.cancel_requested)
        return receipt(job, true)
      if (job.status === 'needs_check') throw new Fault('EXECUTION_UNKNOWN')
      const local =
        job.status === 'accepted' ||
        (job.status === 'starting' && ['creating', 'resuming', 'created'].includes(job.stage))
      const next: Job = {
        ...job,
        cancel_requested: true,
        status: local ? 'cancelled' : 'cancel_requested',
        task: '',
        interactions: [],
      }
      if (local) next.stage = 'withdrawn'
      this.save(next, 'cancel', args.request_id ?? job.attempt_id, job)
      return receipt(next, false)
    })
  }

  observe(jobId: string, observation: Observation): Job {
    return this.write(() => {
      const job = this.load(jobId)
      if (terminal(job.status)) return job
      if (job.status === 'accepted') throw new Fault('BUSY')
      const seq = observation.seq
      if (seq !== undefined && (!Number.isSafeInteger(seq) || (seq < 0 && !observation.gap)))
        throw new Fault('INVALID_ARGUMENT')
      if (seq !== undefined && seq < job.seq && !observation.gap) return job
      if (observation.status === 'starting' && ['running', 'waiting_input'].includes(job.status)) return job
      if (
        observation.status === 'waiting_input' &&
        seq !== undefined &&
        job.resolved_at === seq &&
        job.resolved_interaction === digest(observation.interactions ?? [])
      )
        return job
      const next = applied(job, observation)
      const now = new Date().toISOString()
      const location = seq === undefined ? job.attempt_id : job.attempt_id + ':' + seq
      let artifacts = 0
      for (const change of observation.changes ?? []) {
        const changeId = change.change_id ?? 'change_' + digest(change)
        const version = change.revision ?? 'unknown'
        artifacts += Number(
          this.db
            .prepare(`INSERT INTO artifacts VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING`)
            .run(
              jobId,
              changeId,
              version,
              JSON.stringify({ ...change, change_id: changeId, revision: version }),
              now,
            ).changes,
        )
      }
      if (seq !== undefined && seq >= (job.seq ?? 0)) {
        const fingerprint = digest(observation)
        this.db
          .prepare(
            `INSERT INTO observations VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET fingerprint=excluded.fingerprint,
          recorded_at=excluded.recorded_at WHERE fingerprint<>excluded.fingerprint`,
          )
          .run(job.attempt_id, seq, fingerprint, now)
        next.seq = seq
      }
      const progress = (row: Job) => {
        const { seq, progress, ...state } = row
        return digest(state)
      }
      if (!artifacts && progress(next) === progress(job)) {
        if (next.seq !== job.seq || next.progress !== job.progress) {
          this.db.prepare('UPDATE jobs SET data=? WHERE job_id=?').run(JSON.stringify(next), jobId)
          this.publish(next, 'work.progress', location, job)
        }
        return next
      }
      return this.save(next, next.status === job.status ? 'observation' : next.status, location, job)
    })
  }
}
