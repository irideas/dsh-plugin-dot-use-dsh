import type { Context } from '@deepseek-ai/cordis'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { ToolDefinition, ToolExecution } from '@deepseek-ai/dsh-tools'
import { QuestionInbox, questionProperties } from '../dsh/questions.ts'
import { Fault, type Data, type Job } from '../types.ts'
import { listDirectory, readFile } from '../files/index.ts'
import { checkRoot, maxTextBytes, pinRoot, saveText, type Pin } from './files.ts'
import { runTests } from './test-runner.ts'
import { runShell } from './engineering.ts'

export const GUARD_PRESET = 'dot-work-guard'

type Grant = {
  questions?: QuestionInbox
  engineering: boolean
  model: Readonly<ModelSelection>
  content: string
  pin: Pin
  rpcId: string
  expires: number
  count: number
}
type Options = {
  engineering?: (root: string, rpcId: string) => boolean
  timeoutMs?: number
  beforeWrite?: (root: string, rpcId: string) => Promise<void>
  allowed?: (root: string, rpcId: string) => boolean
}
type Lease = {
  authorize?: (exec: Readonly<ToolExecution>) => boolean
  pin?: Pin
}
const leaseId = Symbol.for('dot-use-dsh/guard-v1')
type Slot = {
  lease: Lease
  options: Options

  agent: Agent
  open: boolean
  turn?: number
  owner?: string
  shared?: boolean
  grant?: Grant
  registrations: Map<string, ToolDefinition>
  disposers: (() => void)[]
}
const states = new WeakMap<Agent, Slot>()
const pathField = {
  type: 'string',
  description: 'Visible relative path under the selected workspace.',
}
const contentField = { type: 'string' }
const offsetField = { type: 'integer' }

function preset(agent: Agent) {
  return agent.ctx.get('agentPresets')!.presetForSession(agent.session)
}

function matchesRoute(current: Readonly<ModelSelection> | undefined, pinned: Readonly<ModelSelection>) {
  return (
    !!current &&
    current.provider === pinned.provider &&
    current.model === pinned.model &&
    current.reasoningEffort === pinned.reasoningEffort
  )
}

function current(slot: Slot, grant: Grant) {
  if (!slot.open || grant !== slot.grant || grant.expires <= Date.now()) return false
  try {
    const { agent } = slot
    return (
      (!grant.engineering || slot.options.engineering?.(grant.pin.root, grant.rpcId) === true) &&
      matchesRoute(agent.model.current(), grant.model) &&
      agent.ctx.get('workingDirectory')!.get(agent.session) === grant.pin.root &&
      agent.ctx.get('permissionPresets')!.current(agent.session) === 'workspace-write' &&
      (!slot.options.allowed || slot.options.allowed(grant.pin.root, grant.rpcId) === true)
    )
  } catch {
    return false
  }
}

function permitted(slot: Slot, grant: Grant | undefined, exec: Readonly<ToolExecution>) {
  const { agent } = slot
  const definition = slot.registrations.get(exec.name)
  return (
    !!grant &&
    (exec.name !== 'shell' || grant.engineering) &&
    current(slot, grant) &&
    exec.agent === agent &&
    exec.parent === undefined &&
    preset(agent) === GUARD_PRESET &&
    !!definition &&
    agent.ctx.get('tools')!.get(exec.name, agent) === definition &&
    agent.session.header.cwd === grant.pin.root &&
    slot.turn !== undefined &&
    !slot.shared &&
    slot.owner === grant.rpcId
  )
}

function register(
  slot: Slot,
  name: string,
  description: string,
  properties: Data,
  required: string[],
  run: (
    args: Data,
    pin: Pin,
    signal: AbortSignal,
    authorize: () => void,
    callId: string,
    grant: Grant,
  ) => Promise<unknown>,
  output: ToolDefinition['output'] = {
    schema: { type: 'object' },
    render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }],
  },
) {
  const tool: ToolDefinition = {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
    output,
    async execute(raw, exec) {
      const grant = slot.grant
      const authorize = () => {
        exec.signal.throwIfAborted()
        if (!permitted(slot, grant, exec)) throw new Fault('SCOPE_DENIED')
      }
      authorize()
      if (!grant || ++grant.count > 100) throw new Fault('LIMIT_EXCEEDED')
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Fault('INVALID_ARGUMENT')
      const input = raw as Data
      if (
        required.some((key) => !Object.hasOwn(input, key)) ||
        Object.keys(input).some(
          (key) =>
            !Object.hasOwn(properties, key) ||
            (properties[key].type === 'array'
              ? !Array.isArray(input[key])
              : properties[key].type === 'integer'
                ? !Number.isSafeInteger(input[key]) || input[key] < 0
                : typeof input[key] !== 'string' || Buffer.byteLength(input[key]) > maxTextBytes),
        )
      )
        throw new Fault('INVALID_ARGUMENT')
      try {
        await checkRoot(grant.pin)
        authorize()
        if (name === 'write' || name === 'edit') {
          await slot.options.beforeWrite?.(grant.pin.root, grant.rpcId)
          authorize()
        }
        const result = await run(input, grant.pin, exec.signal, authorize, exec.callId, grant)
        await checkRoot(grant.pin)
        authorize()
        return result
      } catch (error) {
        exec.signal.throwIfAborted()
        if (
          name === 'shell' &&
          error instanceof Fault &&
          error.code === 'HOST_UNAVAILABLE' &&
          /^(?:BWRAP_[A-Z_]+|NODE_TOOLS_UNAVAILABLE)$/.test(error.details.sandbox_reason)
        )
          throw new Error(error.code + ': ' + error.details.sandbox_reason)
        throw new Error(error instanceof Fault ? error.code : 'SCOPE_DENIED')
      }
    },
  }
  slot.disposers.push(slot.agent.ctx.get('tools')!.register(tool))
  slot.registrations.set(name, tool)
}

function attachTools(slot: Slot, engineering: boolean) {
  register(
    slot,
    'ask_user_question',
    'Ask ordinary, non-sensitive clarification questions. Never request credentials, permissions, plan review or approval. Answers cannot authorize actions.',
    questionProperties,
    ['questions'],
    (args, _, signal, authorize, callId, grant) => {
      if (!grant.questions) throw new Fault('SCOPE_DENIED')
      return grant.questions.ask(slot.agent, callId, args.questions, grant.expires, signal, authorize)
    },
    {
      schema: { type: 'object' },
      render: (_, value) => [{ type: 'text', text: JSON.stringify({ answers: (value as Data).answers }) }],
      presentationMeta: (_, value) => ({
        interaction_id: (value as Data).interaction_id,
        channel: (value as Data).channel,
      }),
    },
  )
  register(
    slot,
    'list',
    'List visible workspace files. Use offset for later pages.',
    { path: pathField, offset: offsetField },
    [],
    (args, pin) => listDirectory(pin.root, args),
  )
  register(
    slot,
    'read',
    'Read a visible text file. Use byte offset for later windows.',
    { path: pathField, offset: offsetField },
    ['path'],
    (args, pin) => readFile(pin.root, args),
  )
  register(
    slot,
    'write',
    'Create or replace a source or test text file in an existing directory. Read existing content first.',
    { path: pathField, content: contentField },
    ['path', 'content'],
    (args, pin, _, authorize) => saveText(pin, args.path, { content: args.content }, authorize),
  )
  register(
    slot,
    'edit',
    'Replace a unique exact match in a source or test text file.',
    { path: pathField, old_string: contentField, new_string: contentField },
    ['path', 'old_string', 'new_string'],
    (args, pin, _, authorize) =>
      saveText(pin, args.path, { old_string: args.old_string, new_string: args.new_string }, authorize),
  )
  register(
    slot,
    'run_tests',
    'Run test.js in an isolated synchronous QuickJS environment. Require only relative literal ./module.js files. No Node APIs, shell, network, async or arguments. Throw to fail. Check exit_code.',
    {},
    [],
    (_, pin, signal, authorize) => runTests(pin, signal, authorize),
  )
  if (engineering) {
    register(
      slot,
      'shell',
      'Run npm run build, npm test, node or git in a disposable, offline Linux copy of visible project sources. Git is a temporary repository, never the original repository. The optional cwd is relative to the workspace root and defaults to ".". Changes disappear after each command. Use write or edit for persistent changes.',
      { command: { type: 'string', description: 'Command to run in the isolated copy.' }, cwd: pathField },
      ['command'],
      (args, pin, signal, authorize) => {
        const cwd = args.cwd ?? '.'
        if (
          !args.command.trim() ||
          args.command.includes('\0') ||
          (cwd !== '.' &&
            cwd
              .split('/')
              .some(
                (segment: string) =>
                  !segment || segment.startsWith('.') || /[\\:\x00-\x1f\x7f]/.test(segment),
              ))
        )
          throw new Fault('INVALID_ARGUMENT')
        return runShell(pin, args.command, cwd, signal, authorize)
      },
    )
  }
}

function close(slot: Slot) {
  slot.open = false
  slot.grant?.questions?.close()
  delete slot.lease.authorize
  slot.grant = undefined
  for (const dispose of slot.disposers.splice(0).reverse()) dispose()
  states.delete(slot.agent)
}

/** A dedicated DSH preset has no inherited tools. Each new live Agent receives a default-deny execution guard. */
export async function installGuard(host: Context | Data, options: Options = {}) {
  const ctx = host as Context
  const unregister = await ctx.get('agentPresets')!.register({
    id: GUARD_PRESET,
    name: 'Dot 受限工作',
    description: '仅供 Dot 委派的隔离会话使用',
    plugins: [],
  })
  const live = new Set<Slot>()
  const registerAgent = (agent: Agent) => {
    if (states.has(agent) || preset(agent) !== GUARD_PRESET) return
    const target = agent as Agent & { [leaseId]?: Lease }
    const lease: Lease = target[leaseId] ?? {}
    if (lease.authorize) throw new Fault('BUSY')
    if (!target[leaseId]) {
      // Leave the deny guard on the Agent during plugin hot reload, even between two registrations.
      agent.ctx.get('tools')!.restrict({ allow: [] })
      agent.ctx
        .get('tools')!
        .guard((exec) => (lease.authorize?.(exec) ? undefined : 'Dot workspace grant required'))
      Object.defineProperty(target, leaseId, { value: lease })
    }
    const slot: Slot = {
      agent,
      lease,
      options,
      open: true,
      registrations: new Map(),
      disposers: [],
    }
    lease.authorize = (exec) => permitted(slot, slot.grant, exec)
    live.add(slot)
    states.set(agent, slot)
  }
  try {
    for (const agent of ctx.get('agents')!.list()) registerAgent(agent)
  } catch (error) {
    for (const slot of live) close(slot)
    await unregister()
    throw error
  }
  const created = ctx.on('agent/created', ({ agent }) => {
    registerAgent(agent)
    return undefined
  })
  const disposed = ctx.on('agent/disposed', ({ agent }) => {
    const slot = states.get(agent)
    if (slot && live.delete(slot)) close(slot)
  })
  const stepPolicy = ctx.on('agent/pre-step', async ({ agent, step, modelSelection }, next) => {
    const slot = states.get(agent)
    if (slot?.grant && live.has(slot)) {
      const grant = slot.grant
      if (step > 50 || grant.count >= 100) throw new Fault('LIMIT_EXCEEDED')
      // DSH captures the route once for each step. A later Web selection can already differ.
      if (!matchesRoute(modelSelection, grant.model)) throw new Fault('MODEL_UNAVAILABLE')
      if (!current(slot, grant)) throw new Fault('SCOPE_DENIED')
      await checkRoot(grant.pin)
      if (!current(slot, grant)) throw new Fault('SCOPE_DENIED')
    }
    return next()
  })
  const observe = ctx.on('session/event', (session, event) => {
    const agent = ctx.get('agents')!.get(session.id)
    if (!agent || agent.session !== session) return
    const slot = states.get(agent)
    if (!slot || !live.has(slot)) return
    if (event.type === 'turn/start') {
      slot.turn = event.data.turn
      slot.owner = undefined
      slot.shared = false
    } else if (event.type === 'turn/end') {
      slot.turn = undefined
      slot.grant?.questions?.close()
      slot.grant = undefined
    } else if (event.type === 'user/message' && slot.turn !== undefined) {
      const source = event.data.source as { kind: string; rpcId?: string }
      if (source.kind === 'user' || source.kind === 'retry') {
        const content = event.data.content
        if (
          slot.owner !== undefined ||
          source.kind !== 'user' ||
          typeof source.rpcId !== 'string' ||
          'principal' in source ||
          content.length !== 1 ||
          content[0].type !== 'text' ||
          content[0].text !== slot.grant?.content
        )
          slot.shared = true
        else slot.owner = source.rpcId
      }
    }
  })
  return async () => {
    created()
    disposed()
    observe()
    stepPolicy()
    for (const slot of live) close(slot)
    live.clear()
    await unregister()
  }
}

/** Arm a single request, with an immutable workspace for the lifetime of its live Agent. */
export async function protectAgent(
  subject: Agent | Data,
  root: string,
  rpcId: string,
  content: string,
  job?: Job,
) {
  const agent = subject as Agent
  const slot = states.get(agent)
  if (
    !slot?.open ||
    !rpcId ||
    !content?.trim() ||
    agent.session.header.cwd !== root ||
    agent.session.header.isSeeded ||
    agent.session.header.parentSession !== undefined ||
    preset(agent) !== GUARD_PRESET
  )
    throw new Fault('SCOPE_DENIED')
  if (slot.turn !== undefined) throw new Fault('BUSY')
  const selected = agent.model.current()
  if (!selected) throw new Fault('MODEL_UNAVAILABLE')
  const model = Object.freeze({ ...selected })
  const pin = slot.lease.pin ?? (await pinRoot(root))
  await checkRoot(pin)
  if (!slot.open || slot.turn !== undefined) throw new Fault('BUSY')
  const engineering = slot.options.engineering?.(root, rpcId) === true
  if (slot.registrations.size === 0) attachTools(slot, engineering)
  const expected = engineering ? 7 : 6
  const active = agent.ctx.get('tools')!.definitions(agent)
  if (
    slot.registrations.size !== expected ||
    active.length !== expected ||
    active.some((tool) => slot.registrations.get(tool.name) !== tool)
  )
    throw new Fault('SCOPE_DENIED')
  slot.lease.pin = pin
  slot.grant = {
    questions:
      job?.connection_id &&
      job.job_id &&
      job.attempt_id &&
      job.rpc_id === rpcId &&
      job.session_id === agent.id
        ? new QuestionInbox(job)
        : undefined,
    engineering,
    model,
    pin,
    rpcId,
    content,
    expires: Date.now() + (slot.options.timeoutMs ?? 30 * 60 * 1000),
    count: 0,
  }
  if (!current(slot, slot.grant)) {
    slot.grant = undefined
    throw new Fault('SCOPE_DENIED')
  }
}

export function agentQuestions(agent: Data) {
  return states.get(agent as Agent)?.grant?.questions
}
