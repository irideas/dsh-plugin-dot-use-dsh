import { realpath, stat } from 'node:fs/promises'
import { Fault, type Binding, type Data, type Job, type NativeHost, type Observation } from '../types.ts'
import { agentQuestions, GUARD_PRESET, protectAgent } from '../guard/index.ts'
import { assertHeader, member, nativeHistory, workspace } from './history.ts'
import { assertSelected, listModels, selectRoute } from './models.ts'
import { ReceiptFold, type Event } from './observation.ts'

export const inject = [
  'sessionController',
  'agents',
  'sessions',
  'sessionQuery',
  'workspaceRegistry',
  'llm',
  'agentPresets',
  'permissionPresets',
  'typert',
  'typertGateway',
  'workingDirectory',
  'userQuestions',
]
const permission = 'workspace-write'

function sessionId(b: Binding, j: Job): string {
  if (j.workspace_id !== b.id || !j.session_id || !j.rpc_id) throw new Fault('BINDING_CHANGED')
  return j.session_id
}

function assertPrior(j: Job, events: readonly Event[], cwd: string, pinnedSeq?: number) {
  const firstTurn = events.findIndex((e) => e.type === 'turn/start')
  const since = firstTurn >= 0 ? firstTurn : pinnedSeq
  for (const event of events) {
    if (event.type === 'working-directory/change' && event.data.cwd !== cwd)
      throw new Fault('BINDING_CHANGED')
    if (since === undefined || event.seq < since) continue
    if (event.type === 'model/selection') throw new Fault('MODEL_UNAVAILABLE')
    if (
      (event.type === 'permission/preset' && event.data.preset !== permission) ||
      (event.type === 'agent-preset/selected' && event.data.agentPreset !== GUARD_PRESET)
    )
      throw new Fault('SCOPE_DENIED')
  }
  if (j.parent_job_id) {
    if (!j.parent_rpc_id) throw new Fault('SHARED_TURN')
    const previous = new ReceiptFold(j.parent_rpc_id)
    previous.ingest(events)
    if (
      previous.hasPending ||
      previous.view(true).status !== 'completed' ||
      previous.targetTurn !== previous.latestTurn
    )
      throw new Fault('SHARED_TURN')
  } else if (events.some((e) => ['turn/start', 'agent/inbox/spliced', 'user/message'].includes(e.type)))
    throw new Fault('SHARED_TURN')
}

function assertIdle(agent: Data, events: readonly Event[]) {
  if (agent.status !== 'idle' || agent.inbox.nextTurn.length || agent.inbox.nextStep.length)
    throw new Fault('BUSY')
  if (agent.session.seq !== events.length) throw new Fault('REVISION_CHANGED')
}

export function createNativeHost(ctx: Data): NativeHost {
  const history = nativeHistory(ctx)
  const folds = new WeakMap<object, ReceiptFold>()
  const created = new WeakMap<object, number>()

  async function verify(b: Binding, dispatch = false) {
    if (!dispatch && b.kind === 'context') return
    workspace(ctx, b)
    if ((await realpath(b.root)) !== b.root || !(await stat(b.root)).isDirectory())
      throw new Fault('BINDING_CHANGED')
    if (!dispatch) return
    if (
      b.kind !== 'workspace' ||
      (b.agentPreset && b.agentPreset !== GUARD_PRESET) ||
      (b.permissionPreset && b.permissionPreset !== permission)
    )
      throw new Fault('SCOPE_DENIED')
    const preset = await ctx.agentPresets.resolve(GUARD_PRESET)
    const spec = ctx.permissionPresets.resolve(permission)
    if (preset.id !== GUARD_PRESET || spec.sandbox !== permission || spec.approval !== 'ask')
      throw new Fault('SCOPE_DENIED')
    workspace(ctx, b)
  }

  function checkedAgent(b: Binding, id: string, initial = false): Data {
    member(ctx, b, id)
    const agent = ctx.agents.get(id)
    if (!agent || agent.id !== id || ctx.sessions.get(id) !== agent.session)
      throw new Fault('HOST_UNAVAILABLE')
    const s = agent.session
    assertHeader(s.header, id, b)
    if (
      s.inheritedEventCount ||
      ctx.agentPresets.presetForSession(s) !== GUARD_PRESET ||
      ctx.workingDirectory.get(s) !== b.root
    )
      throw new Fault('BINDING_CHANGED')
    if (initial) ctx.permissionPresets.set(s, permission)
    if (ctx.permissionPresets.current(s) !== permission) throw new Fault('SCOPE_DENIED')
    return agent
  }

  const persisted = new WeakMap<object, number>()
  async function flush(s: Data) {
    const target = s.seq
    if ((persisted.get(s) ?? -1) >= target) return
    if (!(await ctx.sessions.flush(s))) throw new Fault('STORE_UNAVAILABLE')
    persisted.set(s, Math.max(persisted.get(s) ?? -1, target))
  }

  const readCut = (id: string) =>
    ctx.sessionQuery.observeSession(id, { projectionMode: 'none', signal: AbortSignal.timeout(15000) })

  async function create(b: Binding, j: Job) {
    await verify(b, true)
    const id = sessionId(b, j)
    const selected = await selectRoute(ctx, b, j)
    if (workspace(ctx, b).sessionIds.includes(id) || ctx.sessions.get(id) || j.parent_job_id)
      throw new Fault('ID_CONFLICT')
    const actual = await ctx.sessionController.create({
      sessionId: id,
      workspaceId: b.id,
      agentPreset: GUARD_PRESET,
    })
    if (actual.sessionId !== id || actual.agentPreset !== GUARD_PRESET) throw new Fault('BINDING_CHANGED')
    const a = checkedAgent(b, id, true)
    using cut = await readCut(id)
    if (checkedAgent(b, id) !== a) throw new Fault('BINDING_CHANGED')
    assertIdle(a, cut.events)
    assertPrior(j, cut.events, b.root)
    // DSH 0.2.2-rc.5 sessionController.selectModel also persists the global default.
    a.model.select(selected)
    assertSelected(b, a, j, selected)
    created.set(a.session, a.session.seq)
    await flush(a.session)
  }

  async function prompt(b: Binding, j: Job, content: string) {
    if (!content.trim()) throw new Fault('INVALID_ARGUMENT')
    await verify(b, true)
    const id = sessionId(b, j)
    member(ctx, b, id)
    if (!ctx.agents.get(id)) {
      if (!j.parent_job_id) throw new Fault('EXECUTION_UNKNOWN')
      using previous = await readCut(id)
      assertHeader(previous.header, id, b)
      assertPrior(j, previous.events, b.root)
      await ctx.sessionQuery.inspectSession(id, (s: Data) => {
        if (previous.header !== s.header) throw new Fault('REVISION_CHANGED')
        assertHeader(s.header, id, b)
        if (
          s.inheritedEventCount ||
          ctx.agentPresets.presetForSession(s) !== GUARD_PRESET ||
          ctx.workingDirectory.get(s) !== b.root ||
          ctx.permissionPresets.current(s) !== permission
        )
          throw new Fault('SCOPE_DENIED')
      })
      member(ctx, b, id)
      await ctx.typert.lookups.get('agent').resolve(id)
    }
    using cut = await readCut(id)
    const agent = checkedAgent(b, id)
    assertIdle(agent, cut.events)
    const pinnedSeq = created.get(agent.session)
    if (!j.parent_job_id && pinnedSeq === undefined) throw new Fault('EXECUTION_UNKNOWN')
    assertPrior(j, cut.events, b.root, pinnedSeq)
    assertSelected(b, agent, j)
    await protectAgent(agent, b.root, j.rpc_id, content, j)
    if (checkedAgent(b, id) !== agent) throw new Fault('BINDING_CHANGED')
    assertIdle(agent, cut.events)
    assertSelected(b, agent, j)
    const fold = new ReceiptFold(j.rpc_id, { workspace: b.id, session: id })
    fold.ingest(cut.events)
    folds.set(agent.session, fold)
    const receipt = await ctx.sessionController.prompt(
      { sessionId: id, requestId: j.rpc_id, mode: 'queue', content: [{ type: 'text', text: content }] },
      AbortSignal.timeout(15000),
    )
    if (receipt?.accepted !== true) throw new Fault('EXECUTION_UNKNOWN')
    await flush(agent.session)
  }

  function liveFold(b: Binding, session: Data, rpcId: string, cut: Data) {
    if (cut.header.id !== session.id || cut.source !== 'live' || session.seq !== cut.cursor + 1)
      throw new Fault('REVISION_CHANGED')
    let fold = folds.get(session)
    if (!fold || fold.rpcId !== rpcId || fold.cursor >= session.seq) {
      fold = new ReceiptFold(rpcId, { workspace: b.id, session: session.id })
      folds.set(session, fold)
    }
    if (cut.cursor > fold.cursor) fold.ingest(cut.events.slice(fold.cursor + 1), cut.inheritedEventCount)
    return fold
  }

  async function observe(b: Binding, j: Job): Promise<Observation> {
    const id = sessionId(b, j)
    member(ctx, b, id)
    using cut = await readCut(id)
    assertHeader(cut.header, id, b)
    member(ctx, b, id)
    const agent = ctx.agents.get(id)
    if (!agent) {
      if (cut.inheritedEventCount || cut.header.agentPreset !== GUARD_PRESET)
        throw new Fault('BINDING_CHANGED')
      const fold = new ReceiptFold(j.rpc_id, { workspace: b.id, session: id })
      fold.ingest(cut.events, cut.inheritedEventCount)
      return fold.view(false, [], cut.source === 'prepared')
    }
    checkedAgent(b, id)
    const session = agent.session
    const fold = liveFold(b, session, j.rpc_id, cut)
    const pending: string[] = []
    for (const { event, agentId } of ctx.typertGateway.getPendingRemoteEvents()) {
      if (agentId === id)
        pending.push(
          event === 'approval/request'
            ? 'approval'
            : event === 'user-questions/request'
              ? 'question'
              : 'other',
        )
    }
    const view = fold.view(true, pending)
    if (view.status === 'waiting_input' || view.status === 'running') {
      const question = agentQuestions(agent)?.interaction(j, (id) => fold.questionOpen(id))
      if (question) {
        view.status = 'waiting_input'
        view.stage = 'question'
        const others = view.interactions ?? []
        const index = others.findIndex((i) => i.kind === 'question')
        if (index >= 0) others.splice(index, 1)
        view.interactions = [question, ...others]
      }
    }
    if (view.persisted === false) {
      await flush(session)
      member(ctx, b, id)
      view.persisted = true
    }
    return view
  }

  async function answerQuestion(b: Binding, j: Job, args: Data, usable: () => boolean) {
    await verify(b, true)
    const id = sessionId(b, j)
    member(ctx, b, id)
    using cut = await readCut(id)
    const agent = checkedAgent(b, id)
    assertSelected(b, agent, j)
    const fold = liveFold(b, agent.session, j.rpc_id, cut)
    const inbox = agentQuestions(agent)
    if (!inbox || fold.view(true).status !== 'running' || agent.status !== 'running')
      throw new Fault('INTERACTION_EXPIRED')
    return inbox.answer(j, args, usable, (call) => fold.questionOpen(call))
  }

  async function cancel(b: Binding, j: Job): Promise<Observation> {
    const id = sessionId(b, j)
    member(ctx, b, id)
    using cut = await readCut(id)
    const a = checkedAgent(b, id)
    const fold = liveFold(b, a.session, j.rpc_id, cut)
    const view = fold.view(true)
    if (fold.pendingId && view.stage === 'inbox') {
      await ctx.sessionController.updateQueue({
        sessionId: id,
        itemId: fold.pendingId,
        action: { kind: 'remove' },
      })
    } else if (
      (view.status === 'running' || view.stage === 'claimed') &&
      a.status === 'running' &&
      fold.latestTurn === fold.targetTurn
    ) {
      ctx.sessionController.cancel({ sessionId: id })
    } else if (['failed', 'cancelled', 'completed'].includes(view.status ?? '')) {
      return observe(b, j)
    } else throw new Fault(view.reason === 'SHARED_TURN' ? 'SHARED_TURN' : 'EXECUTION_UNKNOWN')
    await flush(a.session)
    const result = await observe(b, j)
    if (result.status === 'running' || result.status === 'starting' || result.status === 'waiting_input')
      return { ...result, status: 'cancel_requested', stage: 'awaiting_turn_end' }
    return result
  }

  function canRead(b: Binding) {
    if (b.kind !== 'workspace') throw new Fault('SCOPE_DENIED')
  }

  return {
    verify,
    create,
    prompt,
    answerQuestion,
    observe,
    cancel,
    async listModels(b, args) {
      await verify(b)
      return listModels(ctx, b, args)
    },
    async listSessions(b, args) {
      canRead(b)
      await verify(b)
      return history.listSessions(b, args)
    },
    async readResult(b, j, args) {
      canRead(b)
      await verify(b)
      const id = sessionId(b, j)
      return history.readResult(b, id, j, args)
    },
    async readSession(b, id, args) {
      canRead(b)
      await verify(b)
      return history.readSession(b, id, args)
    },
    async searchMessages(b, args) {
      canRead(b)
      await verify(b)
      return history.searchMessages(b, args)
    },
  }
}

/** Coalesce native event bursts without running a reconciliation inside Session.append. */
export function listenNative(ctx: Data, onSessionId: (id: string) => void): () => void {
  const pending = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  const remove = ctx.on('session/event', (s: Data, event: Event) => {
    if (s.header.agentPreset !== GUARD_PRESET) return
    if (
      ![
        'turn/start',
        'turn/end',
        'user/message',
        'agent/inbox/spliced',
        'tool/call',
        'tool/result',
        'approval/asked',
        'approval/decided',
      ].includes(event.type)
    )
      return
    pending.add(s.id)
    timer ??= setTimeout(() => {
      timer = undefined
      const ids = [...pending]
      pending.clear()
      for (const id of ids) onSessionId(id)
    }, 20).unref()
  })
  return () => {
    remove()
    clearTimeout(timer)
    pending.clear()
  }
}
