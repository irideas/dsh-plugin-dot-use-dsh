import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { readFile, writeFile, symlink } from 'node:fs/promises'
import { installGuard, protectAgent, GUARD_PRESET } from '../../src/guard/index.ts'

export async function fixtureScenario({ ctx, workspaceId, root, requests }) {
  let allowed = true
  let dispose = await installGuard(ctx)
  try {
    const controller = ctx.get('sessionController')
    const { sessionId } = await controller.create({
      workspaceId,
      agentPreset: GUARD_PRESET,
    })
    const agent = ctx.get('agents').get(sessionId)
    ctx.get('permissionPresets').set(agent.session, 'workspace-write')
    const rpcId = randomUUID()
    await protectAgent(agent, root, 'develop', rpcId, 'DOT_CALC_FIX')
    const post = async (requestId, text) => {
      await controller.prompt(
        {
          sessionId,
          requestId,
          mode: 'queue',
          content: [{ type: 'text', text }],
        },
        AbortSignal.timeout(5000),
      )
      await agent.whenIdle()
    }
    await post(rpcId, 'DOT_CALC_FIX')
    const events = agent.session.snapshotEvents()
    const list = events.filter((e) => e.type === 'tool/result').map((e) => e.data.message)
    assert.ok(
      list.length >= 5,
      JSON.stringify({
        types: events.map((e) => e.type),
        turn: events.find((e) => e.type === 'turn/end'),
        reqCount: requests.length,
        results: list,
      }),
    )
    assert.equal(
      list.some((event) => event.isError),
      false,
      JSON.stringify(list),
    )
    assert.match(await readFile(join(root, 'calculator.js'), 'utf8'), /return a\+b/)
    const before = await readFile(join(root, 'test.js'), 'utf8')
    await post(randomUUID(), 'DOT_CALC_MORE')
    assert.equal(await readFile(join(root, 'test.js'), 'utf8'), before)
    const all = agent.session.snapshotEvents()
    const tail = all.slice(events.length).filter((e) => e.type === 'tool/result')
    assert.ok(tail.length && tail.every((e) => e.data.message.isError), JSON.stringify(tail))
    await dispose()
    assert.equal(agent.ctx.get('tools').definitions(agent).length, 0)
    dispose = await installGuard(ctx, { allowed: () => allowed })
    const newRpc = randomUUID()
    await protectAgent(agent, root, 'develop', newRpc, 'DOT_CALC_MORE')
    await post(newRpc, 'DOT_CALC_MORE')
    assert.notEqual(await readFile(join(root, 'test.js'), 'utf8'), before)
    const exposed = agent.ctx
      .get('tools')
      .definitions(agent)
      .map((tool) => tool.name)
      .sort()
    assert.deepEqual(exposed, ['edit', 'list', 'read', 'run_tests', 'write'])
    const later = await readFile(join(root, 'test.js'), 'utf8')
    const sibling = join(root, '../outside.js')
    await writeFile(join(root, '.hidden'), 'synthetic hidden text')
    await writeFile(sibling, 'private test file')
    await symlink(sibling, join(root, 'link.js'))
    const start = agent.session.seq
    const denied = randomUUID()
    await protectAgent(agent, root, 'develop', denied, 'DOT_CALC_DENY')
    await post(denied, 'DOT_CALC_DENY')
    const rejected = agent.session.snapshotEvents(start).filter((e) => e.type === 'tool/result')
    assert.equal(rejected.length, 5, JSON.stringify(rejected))
    assert.ok(
      rejected.every((e) => e.data.message.isError),
      JSON.stringify(rejected),
    )
    assert.equal(await readFile(sibling, 'utf8'), 'private test file')
    assert.equal(await readFile(join(root, 'test.js'), 'utf8'), later)
    const swapped = randomUUID()
    const editedSeq = agent.session.seq
    await protectAgent(agent, root, 'develop', swapped, 'original')
    await post(swapped, 'DOT_CALC_FIX')
    assert.equal(await readFile(join(root, 'test.js'), 'utf8'), later)
    assert.ok(
      agent.session
        .snapshotEvents(editedSeq)
        .filter((e) => e.type === 'tool/result')
        .every((e) => e.data.message.isError),
    )
    await assert.rejects(protectAgent(agent, root, 'analysis', randomUUID(), 'changed mode'), {
      code: 'SCOPE_DENIED',
    })
    allowed = false
    await assert.rejects(protectAgent(agent, root, 'develop', randomUUID(), 'revoked'), {
      code: 'SCOPE_DENIED',
    })
  } finally {
    await dispose()
  }
}
