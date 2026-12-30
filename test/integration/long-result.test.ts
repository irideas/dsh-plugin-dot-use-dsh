import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
import type { Data } from '../../src/types.ts'
import { completedTask, connect, jsonResource, structured } from '../host/client.ts'
import { runFixture } from '../host/fixture.ts'
import { quiz } from '../host/model.ts'

const subjects = ['GIT', 'API', 'SQL']
const query = '第30题'

function audit(dshHome: string, pages: Data[], stage: 'tail' | 'full') {
  const output = execFileSync(
    process.execPath,
    [
      join(process.env.DOT_FIXTURE_PACKAGE!, 'scripts/audit.mjs'),
      '--state',
      join(dirname(dshHome), 'state'),
      '--tool',
      'harness_read_result',
      '--coverage',
      '--limit',
      '100',
    ],
    { encoding: 'utf8' },
  )
  assert.doesNotMatch(output, /DOT_CALC|第30题|fixture-obscured|终点|参考答案/)
  const { calls, coverage, truncated } = JSON.parse(output)
  assert.equal(truncated, false)
  const full = stage === 'full'
  const errors = calls.filter((r: Data) => r.is_error)
  assert.deepEqual(
    errors.map((r: Data) => r.code),
    full ? ['REVISION_CHANGED'] : [],
  )
  assert.equal(coverage.length, subjects.length)
  for (const tail of pages.slice(0, subjects.length)) {
    const group = coverage.find((r: Data) => r.job_id === tail.job_id)
    assert.equal(group.session_id, tail.session_id)
    assert.equal(group.revision, tail.revision)
    assert.equal(group.complete, full)
    assert.equal(group.total_bytes, tail.total_bytes)
    assert.equal(group.covered_bytes, full ? tail.total_bytes : Buffer.byteLength(tail.text))
    assert.deepEqual(group.gaps, full ? [] : [[0, tail.start_byte]])
  }
  const key = (r: Data) =>
    [r.job_id, r.session_id, r.message_seq, r.revision, r.start_byte, r.end_byte, r.total_bytes].join('/')
  assert.deepEqual(
    calls
      .filter((r: Data) => !r.is_error)
      .map(key)
      .sort(),
    pages.map(key).sort(),
  )
}

export async function fixtureScenario({ stage, endpoint, token, workspaceId, requests, dshHome }: Data) {
  const client = await connect(endpoint, token)
  const pages: Data[] = []
  async function call(name: string, args: Data, error?: string) {
    const response = await client.callTool({ name: 'harness_' + name, arguments: args })
    const data = structured(response)
    assert.equal(Boolean(response.isError), Boolean(error), name + ' ' + data.code)
    if (error) assert.equal(data.code, error)
    else if (name === 'read_result') pages.push(data)
    return data
  }
  const finish = ({ job_id }: Data) => completedTask(client, job_id)
  try {
    if (stage === 'restart') {
      const read = async (request_id: string) => {
        const [job] = (await call('list_tasks', { request_id })).items
        return call('read_result', { job_id: job.job_id, mode: 'tail' })
      }
      const first = await read('quiz-GIT')
      const second = await read('quiz-again')
      assert.equal(first.session_id, second.session_id)
      assert.ok(first.message_seq < second.message_seq)
      assert.ok(first.text.endsWith('GIT-终点🎯'))
      assert.equal(second.text, 'fixture host acknowledged')
      const resource = await jsonResource(client, first.uri)
      assert.equal(resource.start_byte, 0)
      assert.equal(resource.revision, first.revision)
      assert.equal(resource.has_more, true)
      assert.ok(resource.next_cursor)
      const next = await call('read_result', { job_id: first.job_id, cursor: resource.next_cursor })
      assert.equal(next.revision, first.revision)
      assert.equal(next.start_byte, resource.end_byte)
      const original = Buffer.from(quiz('GIT').replace('token=fixture-obscured', '[redacted]'))
      assert.deepEqual(Buffer.from(resource.text + next.text), original.subarray(0, next.end_byte))
      assert.equal(requests.length, 0)
      return
    }

    const jobs = await Promise.all(
      subjects.map(async (subject) =>
        finish(
          await call('start_task', {
            request_id: 'quiz-' + subject,
            workspace_id: workspaceId,
            task: 'DOT_CALC_QUIZ_' + subject + ' 请保留第30题',
          }),
        ),
      ),
    )
    assert.equal(new Set(jobs.map((j) => j.session_id)).size, subjects.length)
    await Promise.all(
      jobs.map(async (job, i) => {
        assert.equal(job.result.preview_truncated, true)
        assert.ok(!job.result.text.includes('终点'))
        assert.equal(job.result.read_more.tool, 'harness_read_result')
        const tail = await call('read_result', { ...job.result.read_more.arguments, mode: 'tail' })
        assert.equal(tail.message_seq, job.result.message_seq)
        assert.equal(tail.revision, job.result.content_revision)
        assert.equal(tail.session_id, job.session_id)
        assert.equal(tail.has_more, false)
        assert.equal(tail.has_previous, true)
        assert.ok(tail.text.endsWith(subjects[i] + '-终点🎯'))
      }),
    )

    audit(dshHome, pages, 'tail')
    const { work_id, job_id, session_id, work_revision } = jobs[0]
    const bodies = subjects.map((subject) =>
      Buffer.from(quiz(subject).replace('token=fixture-obscured', '[redacted]')),
    )
    const [expected] = bodies
    assert.ok(expected.length > 100 * 1024)
    const preview = (await call('read_session', { session_id })).items.find(
      (m: Data) => m.role === 'assistant',
    )
    assert.equal(preview.truncated, true)
    const next = await call('read_session', preview.read_more.arguments)
    assert.equal(next.start_byte, Buffer.byteLength(preview.text))
    assert.ok(Buffer.from(preview.text + next.text).equals(expected.subarray(0, next.end_byte)))
    const heads = await Promise.all(
      jobs.map(({ job_id }) => call('read_result', { job_id, mode: 'head', max_bytes: 32768 })),
    )
    const [first] = heads
    assert.equal(first.total_bytes, expected.length)
    assert.ok(first.next_cursor)
    await call('read_result', { job_id: jobs[1].job_id, cursor: first.next_cursor }, 'REVISION_CHANGED')
    const more = await finish(
      await call('followup_task', {
        job_id,
        expected_work_revision: work_revision,
        request_id: 'quiz-again',
        task: 'DOT_CALC_ACK 收到',
      }),
    )
    assert.equal(more.session_id, session_id)
    await Promise.all(
      heads.map(async (head, i) => {
        const { job_id } = jobs[i]
        const body = bodies[i]
        let page = head,
          offset = 0
        for (;;) {
          assert.equal(page.job_id, job_id)
          assert.equal(page.revision, jobs[i].result.content_revision)
          assert.equal(page.start_byte, offset)
          assert.ok(page.end_byte > offset && page.end_byte <= body.length)
          assert.ok(Buffer.from(page.text).equals(body.subarray(offset, page.end_byte)))
          offset = page.end_byte
          if (!page.has_more) break
          assert.ok(page.next_cursor)
          page = await call('read_result', { job_id, cursor: page.next_cursor, max_bytes: 16001 })
        }
        assert.equal(offset, body.length)
      }),
    )
    const { items } = await call('search', { workspace_id: workspaceId, work_id, query, kinds: ['message'] })
    assert.ok(items.every((h: Data) => h.session_id === session_id))
    assert.equal(items.filter((h: Data) => h.role === 'user').length, 1)
    const hits = items
      .filter((h: Data) => h.role === 'assistant')
      .sort((a: Data, b: Data) => a.start_byte - b.start_byte)
    assert.deepEqual(
      hits.map((h: Data) => h.start_byte),
      [expected.indexOf(query), expected.lastIndexOf(query)],
    )
    const hit = hits[1]
    assert.equal(hit.seq, first.message_seq)
    const around = await call('read_result', {
      job_id,
      mode: 'around',
      query,
      occurrence: 'last',
      max_bytes: 128,
    })
    assert.equal(around.match_start_byte, hit.start_byte)
    assert.equal(hit.read_more.tool, 'harness_read_session')
    const session = await call('read_session', hit.read_more.arguments)
    assert.equal(session.revision, first.revision)
    assert.equal(session.text, expected.toString('utf8', hit.start_byte))
    assert.equal(requests.length, 4)
    audit(dshHome, pages, 'full')
  } finally {
    await client.close()
  }
}

if (!new URL(import.meta.url).searchParams.has('scenario')) {
  test(
    'DSH Web: concurrent quiz results, complete MCP pages across follow-up, audited reads and restart',
    { timeout: 280000 },
    async () => {
      await runFixture(new URL('?scenario=1', import.meta.url), {
        relaunch: true,
        packageDir: process.env.DOT_TEST_PACKAGE_DIR,
      })
    },
  )
}
