import { AuditPool } from '../audit/store.ts'
import { Events, type EventOptions } from '../events/index.ts'
import { installExclusions } from '../files/tree.ts'
import { pin, type Config } from '../policy/config.ts'
import { redact } from '../redact.ts'
import { Fault, type Binding, type NativeHost } from '../types.ts'
import { Journal } from '../work/index.ts'
import { Runtime } from './runtime.ts'

type Lease = { identity: string; release: () => void; users: number }

export class RuntimePool {
  readonly journal: Journal
  readonly events: Events
  readonly #audit = new AuditPool()
  readonly #dir: string
  readonly #host: NativeHost
  readonly #active = new Map<string, Runtime>()
  readonly #retiring = new Map<string, Promise<void>>()
  readonly #leases = new Map<string, Lease>()
  #closing?: Promise<void>

  constructor(
    stateDir: string,
    host: NativeHost,
    probe?: EventOptions,
    adapters?: ConstructorParameters<typeof Events>[2],
  ) {
    this.#dir = stateDir
    this.#host = host
    this.journal = new Journal(stateDir)
    try {
      this.events = new Events(
        this.journal.db,
        {
          ...probe,
          managed: true,
          authorize: (id, ws, work, job) => this.#active.get(id)?.authorizeEvent(ws, work, job) === true,
        },
        adapters,
      )
      this.journal.emit = (event) => this.events.record(event)
    } catch (error) {
      this.journal.close()
      throw error
    }
  }

  #acquire(bindings: Binding[]) {
    const held = new Set<string>()
    const release = () => {
      for (const id of held) {
        const lease = this.#leases.get(id)!
        if (--lease.users === 0) {
          lease.release()
          this.#leases.delete(id)
        }
      }
      held.clear()
    }
    try {
      const active = this.journal.active()
      for (const b of bindings) {
        const key = pin(b.root)
        const identity = JSON.stringify([key, [...new Set(b.excludedNames)].sort()])
        const lease = this.#leases.get(b.id)
        // The journal serializes writes by workspace ID. No alias may evade an outstanding lock.
        if (active.some((j) => (j.workspace_id === b.id) !== (j.binding_key === key)))
          throw new Fault('BINDING_CHANGED')
        if (lease) {
          if (lease.identity !== identity) throw new Fault('BINDING_CHANGED')
          lease.users++
        } else {
          this.#leases.set(b.id, { identity, users: 1, release: installExclusions([b]) })
        }
        held.add(b.id)
      }
      return release
    } catch (error) {
      release()
      throw error
    }
  }

  get(connectionId: string) {
    return this.#active.get(connectionId)
  }

  values() {
    return this.#active.values()
  }

  add(config: Config) {
    const id = config.connectionId
    if (this.#closing || this.#active.has(id) || this.#retiring.has(id)) throw new Fault('BUSY')
    if (config.stateDir !== this.#dir || !config.enabled || typeof id !== 'string' || redact(id) !== id)
      throw new Fault('CONFIG_INVALID')
    const runtime = new Runtime(config, this.#host, undefined, {
      audit: this.#audit,
      journal: this.journal,
      events: this.events,
      acquire: (bindings) => this.#acquire(bindings),
    })
    this.events.attach(id)
    this.#active.set(id, runtime)
    return runtime
  }

  async remove(id: string, revoke = true) {
    const runtime = this.#active.get(id)
    if (!runtime) return this.#retiring.get(id)
    if (revoke) runtime.revoke()
    this.#active.delete(id)
    const retiring = runtime.close().finally(() => this.#retiring.delete(id))
    this.#retiring.set(id, retiring)
    return retiring
  }

  close() {
    return (this.#closing ??= this.#dispose())
  }

  async #dispose() {
    const pending = [
      ...this.#retiring.values(),
      ...Array.from(this.#active.keys(), (id) => this.remove(id, false)),
    ]
    const results = await Promise.allSettled(pending)
    this.events.close()
    try {
      this.#audit.close()
    } finally {
      this.journal.close()
    }
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }
}
