import type { DatabaseSync } from 'node:sqlite'
import type { Runtime } from '../host/runtime.ts'
import type { WorkEvent } from '../events/index.ts'
import { checkRevision, readFile } from '../files/index.ts'
import { atomic } from '../storage/database.ts'
import { digest } from '../work/helpers.ts'
import { pin } from '../policy/config.ts'
import { artifactUri, parseUri, resultUri, workUri } from '../mcp/uri.ts'
import { Fault, type Binding, type Data, type Job } from '../types.ts'

export function artifactSchema(db: DatabaseSync) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='deliveries'").get()) return
  atomic(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS deliveries(
     id TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(job_id), source TEXT, revision TEXT NOT NULL,
     created TEXT NOT NULL);
     CREATE INDEX IF NOT EXISTS delivery_job ON deliveries(job)`)
    for (const r of db.prepare("SELECT data FROM jobs WHERE status='completed'").all())
      captureArtifacts(db, JSON.parse(String(r.data)))
  })
}

export function captureArtifacts(db: DatabaseSync, j: Job, emit?: (e: WorkEvent) => unknown) {
  if (j.status !== 'completed') return
  const write = db.prepare('INSERT INTO deliveries VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
  const captured: string[] = []
  function insert(id: string | null, revision: string) {
    const key = 'art_' + digest([j.job_id, id, revision]).slice(0, 32)
    if (write.run(key, j.job_id, id, revision, j.updated_at).changes) captured.push(key)
  }
  if (j.result?.content_revision && j.session_id) insert(null, j.result.content_revision)
  for (const r of db.prepare('SELECT payload FROM artifacts WHERE job_id=? ORDER BY rowid').all(j.job_id)) {
    const v = JSON.parse(String(r.payload))
    if (v.attributed === true && v.sha256 && v.after_revision && ['modified', 'added'].includes(v.kind))
      insert(v.change_id, v.after_revision)
  }
  if (
    captured.length &&
    emit &&
    emit({
      connectionId: j.connection_id,
      workspaceId: j.workspace_id,
      workId: j.work_id,
      jobId: j.job_id,
      revision: j.work_revision,
      name: 'artifact.ready',
      sourceId: digest(captured),
      to: j.status,
    }) instanceof Promise
  )
    throw new Fault('STORE_UNAVAILABLE')
}

function locate(rt: Runtime, row: Data) {
  const j = rt.journal.get(rt.access, row.job)
  const b = rt.config.workspaceBindings.find((b) => b.kind === 'workspace' && b.id === j.workspace_id)
  if (!b || !rt.current() || pin(b.root) !== j.binding_key) throw new Fault('BINDING_CHANGED')
  const change = row.source ? j.changes.find((c: Data) => c.change_id === row.source) : null
  if (
    j.status !== 'completed' ||
    (row.source
      ? !change?.attributed || change.after_revision !== row.revision
      : j.result?.content_revision !== row.revision)
  )
    throw new Fault('RESULT_UNAVAILABLE')
  return { j, b, change }
}

export async function reviewDelivery(rt: Runtime, args: Data): Promise<Data> {
  const { job_id, work_id, offset = 0 } = args
  const limit = Math.min(args.limit ?? 10, 20)
  const job = job_id ? rt.journal.get(rt.access, job_id) : undefined
  if (job && work_id && job.work_id !== work_id) throw new Fault('NOT_FOUND')
  const work = job?.work_id ?? work_id
  const head = rt.journal.overview(rt.access, { work_id: work })
  const owner = rt.access.connectionId
  const rows = rt.journal.db
    .prepare(
      `SELECT d.* FROM deliveries d JOIN jobs j ON j.job_id=d.job
 WHERE j.work_id=? AND (? IS NULL OR j.job_id=?) ORDER BY d.rowid LIMIT ? OFFSET ?`,
    )
    .all(work, job_id ?? null, job_id ?? null, limit + 1, offset)
  const items = []
  for (const row of rows.slice(0, limit)) {
    const { j, b, change } = locate(rt, row)
    const id = String(row.id),
      rev = String(row.revision)
    let available = 'unverified'
    let size = j.result?.total_bytes
    if (change) {
      size = undefined
      if ((await checkRevision(b.root, change)) === 'current') {
        try {
          size = (await readFile(b.root, { path: change.path, revision: rev, max_bytes: 4 })).size
          available = 'available'
        } catch {
          available = 'unavailable'
        }
      } else available = 'unavailable'
    }
    const uri = change ? artifactUri(owner, id, rev) : resultUri(owner, j.job_id, rev)
    const read = change
      ? {
          tool: 'harness_read_file',
          arguments: { workspace_id: b.id, path: change.path, revision: rev, offset: 0 },
        }
      : { tool: 'harness_read_result', arguments: { job_id: j.job_id, revision: rev } }
    items.push({
      artifact_id: id,
      work_id: work,
      job_id: j.job_id,
      revision: rev,
      uri,
      name: change ? change.path : '任务答复',
      kind: change ? 'file' : 'result',
      path: change?.path,
      size,
      created_at: row.created,
      availability: available,
      read: available === 'unavailable' ? undefined : read,
    })
  }
  const more = rows.length > limit
  return {
    work_id: work,
    work_revision: head.work_revision,
    uri: workUri(owner, work),
    job_id,
    items,
    has_more: more,
    next_offset: more ? offset + items.length : undefined,
    group_finished: head.group_finished,
    acceptance: job?.acceptance ?? head.acceptance,
    gaps: head.gaps ?? [],
    unavailable: items.filter((i) => i.availability === 'unavailable').length,
  }
}

export async function readArtifact(rt: Runtime, args: Data): Promise<Data> {
  const row = rt.journal.db.prepare('SELECT * FROM deliveries WHERE id=?').get(args.artifact_id)
  if (!row || (args.job_id && args.job_id !== row.job)) throw new Fault('NOT_FOUND')
  const { j, b, change } = locate(rt, row)
  if (args.revision !== row.revision) throw new Fault('REVISION_CHANGED')
  const { offset = 0, max_bytes = 8192 } = args
  if (!change)
    return rt.call('harness_read_result', {
      job_id: j.job_id,
      revision: row.revision,
      mode: 'range',
      start_byte: offset,
      max_bytes,
    })
  if ((await checkRevision(b.root, change)) !== 'current') throw new Fault('REVISION_CHANGED')
  const data = await rt.call('harness_read_file', {
    workspace_id: b.id,
    path: change.path,
    revision: row.revision,
    offset,
    max_bytes,
  })
  return {
    revision: row.revision,
    job_id: j.job_id,
    text: data.content,
    start_byte: offset,
    end_byte: data.end_offset,
    total_bytes: data.size,
    has_more: data.truncated,
  }
}

export async function resolveInputs(rt: Runtime, b: Binding, inputs?: Data[]) {
  if (!inputs) return
  const refs = []
  let total = 0
  for (const { uri, purpose } of inputs) {
    const t = parseUri(uri, rt.access.connectionId)
    if (t.kind !== 'result' && t.kind !== 'artifact') throw new Fault('INVALID_ARGUMENT')
    const job =
      t.kind === 'result'
        ? t.job_id
        : rt.journal.db.prepare('SELECT job FROM deliveries WHERE id=?').get(t.artifact_id)?.job
    if (!job || rt.journal.get(rt.access, String(job)).workspace_id !== b.id) throw new Fault('NOT_FOUND')
    const data =
      t.kind === 'artifact'
        ? await readArtifact(rt, { ...t, max_bytes: 32768 })
        : await rt.call('harness_read_result', { job_id: job, revision: t.revision, max_bytes: 32768 })
    if (data.revision !== t.revision) throw new Fault('REVISION_CHANGED')
    if (
      typeof data.text !== 'string' ||
      data.has_more ||
      data.start_byte !== 0 ||
      data.end_byte !== data.total_bytes ||
      (total += Buffer.byteLength(data.text)) > 32768
    )
      throw new Fault('LIMIT_EXCEEDED', '引用必须能完整读取，合计不超过 32 KiB。')
    refs.push({ uri, purpose, text: data.text })
  }
  return JSON.stringify(refs)
}
