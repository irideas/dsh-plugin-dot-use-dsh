import type { DatabaseSync } from 'node:sqlite'
import { atomic } from '../storage/database.ts'
import { Fault, type Data } from '../types.ts'

const busyIndex = `CREATE UNIQUE INDEX jobs_busy_session ON jobs(session_id)
  WHERE status NOT IN ('completed','failed','cancelled')
  AND NOT (status='accepted' AND data->>'stage' IS 'queued')`

export function workSchema(db: DatabaseSync) {
  atomic(db, () => {
    const index = db
      .prepare("SELECT sql FROM sqlite_schema WHERE type='index' AND name='jobs_busy_session'")
      .get()
    if (index?.sql !== busyIndex) {
      db.exec('DROP INDEX IF EXISTS jobs_busy_session')
      db.exec(busyIndex)
    }
    db.exec(`CREATE TABLE IF NOT EXISTS work_reports(
      work_id TEXT PRIMARY KEY REFERENCES works,
      report_policy TEXT CHECK(report_policy IN ('each','all','exceptions')),
      expected_jobs INTEGER CHECK(expected_jobs>0)
    ) STRICT`)
  })
}

export function setReport(db: DatabaseSync, workId: string, args: Data) {
  const { report_policy, expected_jobs } = args
  if (report_policy === undefined && expected_jobs === undefined) return
  if (
    (report_policy !== undefined && !['each', 'all', 'exceptions'].includes(report_policy)) ||
    (expected_jobs !== undefined && (!Number.isSafeInteger(expected_jobs) || expected_jobs <= 0))
  )
    throw new Fault('INVALID_ARGUMENT')
  db.prepare(
    `INSERT INTO work_reports VALUES(?,?,?) ON CONFLICT(work_id) DO UPDATE SET
    report_policy=coalesce(excluded.report_policy,work_reports.report_policy),
    expected_jobs=coalesce(excluded.expected_jobs,work_reports.expected_jobs)`,
  ).run(workId, report_policy ?? null, expected_jobs ?? null)
}
