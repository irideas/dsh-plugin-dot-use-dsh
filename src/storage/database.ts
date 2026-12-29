import { closeSync, constants, lstatSync, mkdirSync, openSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const application = 0x44574431
const schema = 1

function privateFile(stateDir: string) {
  if (!isAbsolute(stateDir)) throw new Error('Expected absolute state directory')
  mkdirSync(stateDir, { mode: 0o700, recursive: true })
  const dir = lstatSync(stateDir)
  if (!dir.isDirectory() || dir.mode & 0o077 || dir.uid !== process.getuid?.()) {
    throw new Error('Expected a private state directory owned by the service')
  }
  const file = join(stateDir, 'journal.sqlite')
  // POSIX may release the process's SQLite locks on closing a second fd for the same inode.
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    const fd = openSync(
      file,
      constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    )
    closeSync(fd)
  }
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== dir.uid || stat.mode & 0o077) {
    throw new Error('Expected a private journal file owned by the service')
  }
  return file
}

export function atomic<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    if (result instanceof Promise) throw new Error('Transactions must be synchronous')
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function openStore(stateDir: string, definitions: string): DatabaseSync {
  const db = new DatabaseSync(privateFile(stateDir), {
    enableForeignKeyConstraints: true,
    enableDoubleQuotedStringLiterals: false,
  })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
    // SQLite holds the exclusive lock across commits until this connection closes.
    db.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT')
    atomic(db, () => {
      const version = db.prepare('PRAGMA user_version').get()!.user_version
      const app = db.prepare('PRAGMA application_id').get()!.application_id
      if (version === 0 && app === 0 && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
        db.exec(definitions)
        db.exec(`PRAGMA application_id=${application}; PRAGMA user_version=${schema}`)
      } else if (app !== application || version !== schema) {
        throw new Error('Incompatible journal')
      }
      const check = db.prepare('PRAGMA quick_check').get()
      if (check?.quick_check !== 'ok') throw new Error('Journal integrity check failed')
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
