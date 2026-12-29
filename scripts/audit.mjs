import { parseArgs } from 'node:util'
import { existsSync } from 'node:fs'

const usage =
  'node scripts/audit.mjs --state DIR [--connection ID] [--job ID [--events]] [--session ID] [--work ID] [--tool NAME] [--since ISO] [--limit 1..500] [--coverage]'
const source = existsSync(new URL('../src/audit/query.ts', import.meta.url))
const load = (name) => import(source ? `../src/${name}.ts` : `../dist/${name}.js`)

async function main() {
  const {
    values: { state, connection, job, session, work, tool, since, limit, events, coverage, help },
  } = parseArgs({
    options: {
      state: { type: 'string' },
      connection: { type: 'string' },
      job: { type: 'string' },
      session: { type: 'string' },
      work: { type: 'string' },
      tool: { type: 'string' },
      since: { type: 'string' },
      limit: { type: 'string' },
      events: { type: 'boolean' },
      coverage: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  if (help) return console.log(usage)
  if (!state || (events && !job)) throw new Error('Invalid options')
  const { queryAudit } = await load('audit/query')
  const result = queryAudit(state, {
    connection,
    job,
    session,
    work,
    tool,
    since,
    limit: limit === undefined ? undefined : Number(limit),
  })
  if (coverage) result.coverage = (await load('audit/coverage')).coverage(result.calls)
  if (events) {
    const { readAuditDb } = await load('audit/store')
    const { eventHistory } = await load('events/history')
    const db = readAuditDb(state, true)
    try {
      result.events = eventHistory(db, job, Date.now(), connection)
    } finally {
      db.close()
    }
  }
  console.log(JSON.stringify(result, null, 2))
}

main().catch(() => {
  console.error(
    'Audit unavailable. Check filters and private state ownership. --events needs a job ID and an offline journal.',
  )
  console.error(usage)
  process.exitCode = 1
})
