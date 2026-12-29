import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import type { Data } from '../../src/types.ts'
import { connect, structured } from './client.ts'
import { runTests } from '../../src/guard/test-runner.ts'
import { pinRoot, plainSource } from '../../src/guard/files.ts'
export async function fixtureScenario({ endpoint, token, workspaceId, root, ctx }: Data) {
  const client = await connect(endpoint, token)
  const report = (record: Data) => process.send?.({ evidence: record })
  const call = async (name: string, args: Data) => {
    const response = await client.callTool({ name: 'harness_' + name, arguments: args })
    const data = structured(response)
    if (response.isError) throw Error('Tool rejected ' + name + ' ' + data.code)
    return data
  }
  try {
    const receipt = await call('start_task', {
      workspace_id: workspaceId,
      request_id: 'calc-live-01',
      mode: 'develop',
      task: 'This is an isolated training calculator. Run run_tests before making any changes to reproduce the arithmetic bug. Read calculator.js and test.js. Fix the defect and add a regression assertion for two negative inputs to test.js without removing the original test. Use only available tools, use relative paths. Rerun run_tests and report what happened. No publishing.',
      acceptance: ['Both arithmetic checks pass', 'Real browser verification'],
      context_update: { constraints: ['Do not publish.'] },
    })
    assert.equal(receipt.status, 'accepted')
    let job: Data = {}
    for (let i = 0; i < 480; i++) {
      await wait(500)
      job = await call('get_task', { job_id: receipt.job_id })
      if (!['accepted', 'starting', 'running'].includes(job.status)) break
    }
    const codes = job.checks.filter((v: Data) => v.tool === 'run_tests').map((v: Data) => v.exit_code)
    const { work_id, job_id, session_id, turns, status, acceptance } = job
    report({
      work_id,
      job_id,
      session_id,
      turns,
      status,
      acceptance,
      codes,
      reason: job.reason,
      revision: job.result?.revision,
    })
    assert.equal(status, 'completed')
    assert.equal(codes[0], 1)
    assert.equal(codes.at(-1), 0)
    assert.notEqual(acceptance, 'passed')
    const diff = await call('list_changes', { job_id })
    assert.deepEqual(
      diff.items
        .filter((v: Data) => v.attributed)
        .map((v: Data) => v.path)
        .sort(),
      ['calculator.js', 'test.js'],
    )
    const test = (await plainSource(root, 'test.js')).text
    assert.ok(
      test.match(/add\(\s*4\s*,\s*2\s*\)/) && test.match(/add\(\s*-\d+\s*,\s*-\d+/),
      'Missing regression or original test',
    )
    const rerun = await runTests(await pinRoot(root), AbortSignal.timeout(5000), () => {})
    assert.equal(rerun.exit_code, 0)
    assert.equal(rerun.revision, job.checks.findLast((v: Data) => v.tool === 'run_tests').source_revision)
    const web = await ctx.get('sessionController').list({}, AbortSignal.timeout(5000))
    assert.ok(web.items.some((s: Data) => s.sessionId === session_id))
    report({ recheck: rerun.exit_code, version_match: true, web_session: true, changed: diff.items.length })
  } finally {
    await client.close()
  }
}
