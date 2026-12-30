import { createHash, randomBytes } from 'node:crypto'
import { closeSync, constants, lstatSync, openSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { redact } from '../redact.ts'
import type { Data } from '../types.ts'
import { metadata, type AuthChannel } from './metadata.ts'

const appId = 0x44574131
type AuditOptions = { enabled?: boolean; retentionDays?: number; maxRows?: number }
export interface AuditRecorder {
  record(info: Data, args: Data, data: Data, channel: AuthChannel): void
  close(): void
}

function privatePath(dir: string, name: string, create = false) {
  const st = lstatSync(dir)
  if (!st.isDirectory() || realpathSync(dir) !== dir || st.uid !== process.getuid?.() || st.mode & 0o077)
    throw new Error('Private state directory required')
  const path = join(dir, name)
  if (create && !lstatSync(path, { throwIfNoEntry: false }))
    closeSync(
      openSync(path, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW, 0o600),
    )
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = lstatSync(path + suffix, { throwIfNoEntry: false })
    if (suffix && !file) continue
    if (!file?.isFile() || file.nlink !== 1 || file.uid !== st.uid || file.mode & 0o077)
      throw new Error('Private database required')
  }
  return path
}

function verify(db: DatabaseSync, initialize: boolean) {
  db.exec('PRAGMA trusted_schema=OFF')
  const id = db.prepare('PRAGMA application_id').get()?.application_id
  const version = db.prepare('PRAGMA user_version').get()?.user_version
  if (id === appId && version === 1) return
  if (!initialize || id !== 0 || version !== 0 || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get())
    throw new Error('Incompatible audit database')
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE mcp_calls(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      finished_at TEXT NOT NULL,
      record TEXT NOT NULL CHECK(json_valid(record))
    ) STRICT;
    CREATE INDEX calls_time ON mcp_calls(finished_at);
    PRAGMA application_id=${appId};
    PRAGMA user_version=1;
    COMMIT;`)
}

export function readAuditDb(stateDir: string, events = false) {
  const db = new DatabaseSync(privatePath(stateDir, events ? 'journal.sqlite' : 'audit.sqlite'), {
    readOnly: true,
  })
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF')
    if (!events) verify(db, false)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function openLog(stateDir: string, retentionDays: number, maxRows: number) {
  if (![retentionDays, maxRows].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error('Invalid audit limits')
  const db = new DatabaseSync(privatePath(stateDir, 'audit.sqlite', true))
  try {
    verify(db, true)
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
    const expire = db.prepare('DELETE FROM mcp_calls WHERE finished_at < ?')
    const trim = db.prepare('DELETE FROM mcp_calls WHERE id <= ?')
    const append = db.prepare('INSERT INTO mcp_calls(finished_at,record) VALUES(?,?)')
    const clean = () => expire.run(new Date(Date.now() - retentionDays * 86400000).toISOString())
    clean()
    trim.run(Number(db.prepare('SELECT max(id) AS n FROM mcp_calls').get()?.n ?? 0) - maxRows)
    const timer = setInterval(() => {
      try {
        clean()
      } catch {
        console.error('[dot-use-dsh] MCP audit cleanup failed')
      }
    }, 3600000).unref()
    return {
      stateDir,
      retentionDays,
      maxRows,
      append(end: number, row: Data) {
        const id = Number(append.run(new Date(end).toISOString(), JSON.stringify(row)).lastInsertRowid)
        if (id > maxRows) trim.run(id - maxRows)
      },
      close() {
        clearInterval(timer)
        db.close()
      },
    }
  } catch (error) {
    db.close()
    throw error
  }
}

export class AuditPool {
  #log?: ReturnType<typeof openLog>
  acquire(stateDir: string, retentionDays: number, maxRows: number) {
    const log = (this.#log ??= openLog(stateDir, retentionDays, maxRows))
    if (log.stateDir !== stateDir || log.retentionDays !== retentionDays || log.maxRows !== maxRows)
      throw new Error('Inconsistent audit policy')
    return log
  }
  close() {
    this.#log?.close()
    this.#log = undefined
  }
}

export function auditScope(ids: string[]) {
  return createHash('sha256')
    .update(JSON.stringify([...ids].sort()))
    .digest('hex')
}

export function createAudit(
  stateDir: string,
  connectionId: string,
  options: AuditOptions = {},
  pool?: AuditPool,
  workspaceIds?: string[],
): AuditRecorder | undefined {
  if (options.enabled === false) return
  const { retentionDays = 30, maxRows = 50000 } = options
  const key = randomBytes(32)
  const scope = workspaceIds && auditScope(workspaceIds)
  const log = pool
    ? pool.acquire(stateDir, retentionDays, maxRows)
    : openLog(stateDir, retentionDays, maxRows)
  let dropped = 0,
    closed = false
  return {
    record(info, args, data, channel) {
      if (closed) return
      try {
        const end = Date.now()
        const duration = Math.max(0, Math.ceil(performance.now() - info.started))
        const row = {
          started_at: new Date(end - duration).toISOString(),
          duration_ms: duration,
          connection_id: redact(connectionId),
          scope,
          source: 'unknown',
          auth_channel: channel,
          method: info.method,
          event: info.event,
          tool: info.tool,
          status: info.status,
          is_error: info.isError,
          code: info.code,
          rpc_code: info.rpcCode,
          response_bytes: info.bytes,
          run_status: info.run_status,
          tool_count: info.tool_count,
          prior_write_errors: dropped || undefined,
          ...metadata(key, info.tool, args, data),
        }
        log.append(end, row)
        dropped = 0
      } catch {
        if (++dropped === 1) console.error('[dot-use-dsh] MCP audit incomplete')
      }
    },
    close() {
      if (closed) return
      closed = true
      key.fill(0)
      if (!pool) log.close()
    },
  }
}
