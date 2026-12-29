import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import type { Pin } from '../../src/guard/files.ts'

const handled: string[] = []

// Substitute the Linux execution boundary in this isolated Web Host. No command reaches a host shell.
export async function runShell(
  pin: Pin,
  command: string,
  cwd: string,
  signal: AbortSignal,
  authorize: () => void,
) {
  authorize()
  signal.throwIfAborted()
  handled.push(command)
  return { root: pin.root, command, cwd }
}

export async function fixtureScenario({ ctx, workspaceId, root, requests }) {
  const origin = new URL('../../src/guard/index.ts', import.meta.url).href
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === './engineering.ts' && context.parentURL === origin)
        return { url: import.meta.url, shortCircuit: true }
      return next(specifier, context)
    },
  })
  const { installGuard, protectAgent, GUARD_PRESET } = await import('../../src/guard/index.ts').finally(() =>
    hook.deregister(),
  )
  let engineering = true
  const dispose = await installGuard(ctx, { engineering: (path) => engineering && path === root })
  try {
    const controller = ctx.get('sessionController')
    const create = async (mode) => {
      const { sessionId } = await controller.create({ workspaceId, agentPreset: GUARD_PRESET })
      const agent = ctx.get('agents').get(sessionId)
      ctx.get('permissionPresets').set(agent.session, 'workspace-write')
      const requestId = randomUUID()
      await protectAgent(agent, root, mode, requestId, 'DOT_CALC_FIX')
      return { agent, sessionId, requestId }
    }
    const tools = ctx.get('tools')
    const names = (agent) =>
      tools
        .definitions(agent)
        .map((t) => t.name)
        .sort()
    const readonly = await create('analysis')
    assert.deepEqual(names(readonly.agent), ['list', 'read'])
    const { agent, sessionId, requestId } = await create('develop')
    const expected = ['edit', 'list', 'read', 'run_tests', 'shell', 'write']
    assert.deepEqual(names(agent), expected)
    const shell = tools.get('shell', agent)
    assert.deepEqual(shell.parameters.required, ['command'])
    assert.equal(shell.parameters.additionalProperties, false)
    const execute = async (args: unknown) => {
      const { results } = await tools.execute({
        calls: [{ type: 'tool-call', name: 'shell', id: randomUUID(), arguments: JSON.stringify(args) }],
        signal: AbortSignal.timeout(2500),
        agent,
      })
      return results[0].result
    }
    assert.equal((await execute({ command: 'npm test' })).isError, true)
    let checked = false
    let failure
    const detach = ctx.on('agent/pre-step', async ({ agent: subject, step }, next) => {
      if (agent === subject && step === 2) {
        try {
          const first = await execute({ command: 'npm test' })
          assert.deepEqual(first.value, { root, command: 'npm test', cwd: '.' })
          const nested = await execute({ command: 'node --version', cwd: 'src/app' })
          assert.deepEqual(nested.value, { root, command: 'node --version', cwd: 'src/app' })
          for (const invalid of [
            {},
            { command: '   ' },
            { command: 3 },
            { command: 'abc\0def' },
            { command: 'git status', cwd: '' },
            { command: 'git status', cwd: '/tmp' },
            { command: 'git status', cwd: 'prefix/../other' },
            { command: 'git status', cwd: '.git' },
            { command: 'git status', env: { flags: 'blocked' } },
          ])
            assert.equal((await execute(invalid)).isError, true, JSON.stringify(invalid))
          engineering = false
          assert.equal((await execute({ command: 'git status' })).isError, true)
          checked = true
        } catch (error) {
          failure = error
        }
      }
      return next()
    })
    try {
      await controller.prompt(
        { sessionId, requestId, mode: 'queue', content: [{ type: 'text', text: 'DOT_CALC_FIX' }] },
        AbortSignal.timeout(5000),
      )
      await agent.whenIdle()
    } finally {
      detach()
    }
    if (failure) throw failure
    assert.ok(checked)
    assert.deepEqual(handled, ['npm test', 'node --version'])
    assert.ok(requests.some((r) => r.tools?.some((t) => t.function.name === 'shell')))
  } finally {
    await dispose()
  }
}
