import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QuestionInbox } from '../../src/dsh/questions.ts'
import { Fault, type Data, type Job } from '../../src/types.ts'

const job = {
  connection_id: 'dot',
  workspace_id: 'test',
  session_id: 's',
  job_id: 'j',
  attempt_id: 'attempt',
  rpc_id: 'rpc',
} as Job
const question = { id: 'name', question: 'Which title?' }
const owns = (id: string) => id === 'call'
const allowed = () => true

function fixture() {
  const inbox = new QuestionInbox(job)
  const remote = Promise.withResolvers<Data>()
  const sent: Data[] = []
  const agent = {
    ctx: {
      get: (name: string) => {
        assert.equal(name, 'userQuestions')
        return {
          ask: (req: Data) => {
            sent.push(req)
            return remote.promise
          },
        }
      },
    },
  }
  const controller = new AbortController()
  let authorized = true
  const ask = (batch: Data[] = [question], ttl = 10000) =>
    inbox.ask(agent, 'call', batch, Date.now() + ttl, controller.signal, () => {
      if (!authorized) throw new Fault('SCOPE_DENIED')
    })
  const args = () => ({
    job_id: job.job_id,
    interaction_id: inbox.interaction(job, owns)?.interaction_id,
    answers: [{ id: 'name', selected: [], custom: 'Guide' }],
  })
  return {
    inbox,
    remote,
    sent,
    controller,
    ask,
    args,
    revoke() {
      authorized = false
    },
  }
}

test('B02 ordinary questions reject approval and plan intents, secret prompts and ambiguous batches before Web delivery', async () => {
  const { ask, sent } = fixture()
  for (const batch of [
    [{ ...question, intent: { kind: 'approval' } }],
    [{ ...question, intent: { kind: 'plan-review' } }],
    [{ ...question, detail: '请批准计划' }],
    [{ ...question, question: 'Enter an API key' }],
    [{ ...question, options: [{ label: 'OK', description: 'authorize tool execution' }] }],
    [{ ...question, options: [{ label: 'OK' }, { label: 'OK' }] }],
    [question, question],
    [],
    Array.from({ length: 21 }, (_, i) => ({ ...question, id: String(i) })),
  ])
    await assert.rejects(ask(batch), Fault)
  await assert.rejects(ask(undefined, -1), { code: 'INTERACTION_EXPIRED' })
  assert.equal(sent.length, 0)
})

test('B02 a revoked grant, another native call or a sensitive answer cannot resolve the guarded question', async () => {
  const { inbox, ask, args, sent, controller, revoke } = fixture()
  const result = ask()
  const valid = args()
  assert.equal(
    inbox.interaction(job, () => false),
    undefined,
  )
  assert.throws(() => inbox.answer(job, valid, allowed, () => false), { code: 'INTERACTION_EXPIRED' })
  assert.throws(
    () =>
      inbox.answer(
        job,
        { ...valid, answers: [{ ...valid.answers[0], custom: 'password=sample' }] },
        allowed,
        owns,
      ),
    { code: 'INVALID_ARGUMENT' },
  )
  revoke()
  assert.throws(() => inbox.answer(job, valid, allowed, owns), { code: 'SCOPE_DENIED' })
  controller.abort()
  await assert.rejects(result, { code: 'INTERACTION_EXPIRED' })
  assert.ok(sent[0].signal.aborted)
  assert.equal(inbox.interaction(job, owns), undefined)
})

test('B02 expiry and guard disposal release the native request and reject stale answers', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  for (const expire of [true, false]) {
    const { inbox, ask, args, sent, remote } = fixture()
    const result = ask()
    const valid = args()
    if (expire) t.mock.timers.tick(10001)
    else inbox.close()
    await assert.rejects(result, { code: 'INTERACTION_EXPIRED' })
    assert.ok(sent[0].signal.aborted)
    assert.throws(() => inbox.answer(job, valid, allowed, owns), { code: 'INTERACTION_EXPIRED' })
    remote.resolve({ answers: valid.answers })
    assert.equal(inbox.interaction(job, owns), undefined)
  }
})
