import { routes } from './proxy.ts'
import { isDeepStrictEqual } from 'node:util'
import { readArtifact } from '../artifacts/index.ts'
import { pluginVersion } from '../version.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { openSettings } from './persistence.ts'
import { settingsSchema, saveSchema, type Connection } from './schema.ts'
import {
  registry,
  pins,
  expand,
  runtimeConfig,
  fromDeployment,
  harnessHome,
  distinguish,
} from './workspaces.ts'
import { Fault, type Data } from '../types.ts'
import { ManagedTunnel, prepareRunDirectory } from '../tunnel/managed.ts'
import { clientVersion, ensureClient, verified } from '../tunnel/installer.ts'
import { type Config, secret } from '../policy/config.ts'
import { RuntimePool } from '../host/pool.ts'
import { createNativeHost, listenNative } from '../dsh/index.ts'
import { installGuard } from '../guard/index.ts'
import { openRouter } from '../mcp/index.ts'
import { catalog } from '../mcp/catalog.ts'
import { statusPage } from '../web/status.ts'
import { activity, History } from './history.ts'
import { delivery } from './delivery.ts'
import type { ConnectionDetail, Summary } from './panel-types.ts'

type Settings = Awaited<ReturnType<typeof openSettings>>
type Router = Awaited<ReturnType<typeof openRouter>>
type Instance = {
  token: string
  client?: ManagedTunnel
  detach?: () => Promise<void>
  revision: string
  clientVerifiedAt?: string
  scopeError?: string
  check?: Data
  pending?: Promise<void>
  status: Data
  enabled: boolean
  retired: boolean
}
const keyId = (id: string) => 'connection:' + id
function code(error: unknown) {
  const name = (error as Data)?.code
  return typeof name === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(name) ? name : 'HOST_UNAVAILABLE'
}
async function eventOptions(
  settings: Settings,
  site: Config | undefined,
  network: ReturnType<typeof routes>,
) {
  if (site) {
    const e = network.events
    return e?.mode === 'probe' ? { ...e, key: Buffer.from(secret(e.keyRef!, site), 'hex') } : undefined
  }
  const ref = 'events-internal'
  if (!(await settings.has(ref))) await settings.write(ref, randomBytes(32).toString('hex'))
  return {
    mode: 'probe' as const,
    key: Buffer.from(await settings.resolve(ref), 'hex'),
    callbackHosts: ['connectors.api.openai.com'],
    proxy: network.events?.proxy,
  }
}

export function sameRuntime(a: Connection, b: Connection) {
  const runtime = ({ name, autoStart, workspaceIds, ...rest }: Connection) => ({
    ...rest,
    workspaceIds: [...workspaceIds].sort(),
  })
  return isDeepStrictEqual(runtime(a), runtime(b))
}

export class Manager {
  private readonly home = harnessHome()
  private readonly root = join(this.home, 'dot-use-dsh')
  private readonly stateDir: string
  private runDirectory!: ReturnType<typeof prepareRunDirectory>
  private configs: Connection[] = []
  private readonly live = new Map<string, Instance>()
  private pool!: RuntimePool
  private router!: Router
  private timer?: NodeJS.Timeout
  private remove?: () => void
  private guard?: () => Promise<void>
  private closing = false
  private changes: Promise<unknown> = Promise.resolve()
  private refreshing = false

  private readonly ctx: Data
  private readonly settings: Settings
  private readonly network: ReturnType<typeof routes>
  private readonly site?: Config
  private constructor(ctx: Data, settings: Settings, site?: Config) {
    this.ctx = ctx
    this.settings = settings
    this.site = site
    this.network = routes(site, process.env.DOT_USE_DSH_TUNNEL_PROXY)
    this.stateDir = site?.stateDir ?? join(this.root, 'state')
  }
  static async open(ctx: Data, site?: Config) {
    const settings = await openSettings(ctx)
    let manager: Manager | undefined
    try {
      manager = new Manager(ctx, settings, site)
      await manager.init()
      return manager
    } catch (e) {
      if (manager) await manager.close()
      else await settings.close()
      throw e
    }
  }

  private async init() {
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    if (realpathSync(this.root) !== this.root) throw new Fault('CONFIG_UNSAFE')
    this.runDirectory = prepareRunDirectory(this.root)
    const saved = this.settings.get()
    if (saved === undefined && this.site && process.env.DOT_USE_DSH_TUNNEL_ID) {
      await this.persist([fromDeployment(this.site, process.env.DOT_USE_DSH_TUNNEL_ID)])
    } else this.configs = settingsSchema.parse(saved ?? { connections: [] }).connections
    this.pool = new RuntimePool(
      this.stateDir,
      createNativeHost(this.ctx),
      await eventOptions(this.settings, this.site, this.network),
    )
    this.guard = await installGuard(this.ctx, {
      timeoutMs: this.site?.timeoutMs,
      engineering: (root, rpcId) => [...this.pool.values()].some((rt) => rt.canEngineer(root, rpcId)),
      allowed: (root, rpcId) => [...this.pool.values()].some((rt) => rt.allows(root, rpcId)),
      beforeWrite: async (root, rpcId) => {
        const rt = [...this.pool.values()].find((rt) => rt.allows(root, rpcId))
        if (!rt) throw new Fault('SCOPE_DENIED')
        await rt.beforeWrite(root, rpcId)
      },
    })
    this.router = await openRouter(this.site?.port ?? 0, () => this.health())
    for (const c of this.configs) this.load(c, c.autoStart)
    this.remove = listenNative(this.ctx, this.wake)
    this.timer = setInterval(() => {
      this.wake()
      if (!this.refreshing && this.configs.some((c) => c.includeFuture)) {
        this.refreshing = true
        void this.serialize(() => this.refresh())
          .catch(() => {})
          .finally(() => (this.refreshing = false))
      }
    }, 2000)
    this.timer.unref()
    this.wake()
  }
  private list() {
    return registry(this.ctx, this.home, this.site)
  }
  private wake = () => {
    if (this.closing) return
    for (const rt of this.pool.values()) void rt.tick().catch(() => {})
    void this.pool.events.drain().catch(() => {})
  }
  private serialize<T>(fn: () => Promise<T>) {
    const op = this.changes.then(() => {
      if (this.closing) throw new Fault('HOST_UNAVAILABLE')
      return fn()
    })
    this.changes = op.catch(() => {})
    return op
  }
  private async persist(connections: Connection[]) {
    const parsed = settingsSchema.safeParse({ connections })
    if (!parsed.success) throw new Fault('CONFIG_INVALID')
    await this.settings.put(parsed.data)
    this.configs = parsed.data.connections
  }
  private async refresh() {
    let list
    try {
      list = this.list()
    } catch (error) {
      for (const c of this.configs) {
        const entry = this.live.get(c.id)
        if (c.includeFuture && entry) entry.scopeError = code(error)
      }
      return
    }
    for (const c of this.configs) {
      const entry = this.live.get(c.id)
      if (!c.includeFuture || !entry) continue
      try {
        if (this.busy(c.id)) continue
        const next = expand(c, list)
        if (c === next) {
          entry.scopeError = undefined
          continue
        }
        runtimeConfig(next, list, this.stateDir, this.site)
        await this.persist(this.configs.map((v) => (v.id === c.id ? next : v)))
        await this.unload(c.id, false)
        this.load(next, entry.enabled)
      } catch (error) {
        entry.scopeError = code(error)
      }
    }
  }
  private load(c: Connection, start: boolean) {
    const entry: Instance = {
      token: randomBytes(32).toString('hex'),
      revision: randomUUID(),
      status: { state: 'stopped' },
      enabled: start,
      retired: false,
    }
    this.live.set(c.id, entry)
    try {
      if (this.site?.connectionId === c.id) entry.token = secret(this.site.credentialRef, this.site)
      const cfg = runtimeConfig(c, this.list(), this.stateDir, this.site)
      const rt = this.pool.add(cfg)
      rt.setPolicyCheck(() =>
        cfg.workspaceBindings.every((w) => this.ctx.workspaceRegistry.get(w.id)?.path === w.root),
      )
      if (start) this.connect(c, entry)
    } catch (e) {
      entry.status = { state: 'error', code: code(e) }
    }
  }
  private async client(c: Connection, entry: Instance) {
    if (entry.client) return entry.client
    const proxy = this.network.tunnel(c.proxy)
    const existing =
      c.existing ??
      (process.env.DOT_USE_DSH_TUNNEL_CLIENT
        ? realpathSync(process.env.DOT_USE_DSH_TUNNEL_CLIENT)
        : undefined)
    const checkLocation = () => {
      if (existing && this.list().some((w) => existing === w.path || existing.startsWith(w.path + sep)))
        throw new Fault('TUNNEL_CLIENT_UNSAFE_PATH')
    }
    checkLocation()
    const executable = await ensureClient({
      root: join(this.root, 'bin'),
      existing,
      proxy,
      onProgress: (stage) => (entry.status = { state: 'installing', stage }),
    })
    if (entry.retired || this.closing) throw new Fault('TUNNEL_CANCELLED')
    entry.clientVerifiedAt = new Date().toISOString()
    entry.client = new ManagedTunnel(this.ctx, {
      runDirectory: this.runDirectory,
      getExecutable: async () => {
        checkLocation()
        const program = await verified(executable, !existing)
        entry.clientVerifiedAt = new Date().toISOString()
        return program
      },
      tunnelId: c.tunnelId,
      port: this.router.port,
      token: entry.token,
      proxy,
      getKey: () => this.settings.resolve(c.source === 'dsh' ? undefined : keyId(c.id)),
    })
    return entry.client
  }
  private connect(c: Connection, entry: Instance) {
    if (entry.pending || entry.detach) return
    const rt = this.pool.get(c.id)
    if (!rt?.current()) throw new Fault('BINDING_CHANGED')
    entry.detach = this.router.attach({
      token: entry.token,
      port: this.router.port,
      audit: rt.audit,
      tools: () => rt.tools(),
      readArtifact: (args) => readArtifact(rt, args),
      call: async (n, a, signal?: AbortSignal) => {
        if (!entry.detach || entry.retired) throw new Fault('SCOPE_DENIED')
        const out = await rt.call(n, a, signal)
        if (out.status === 'accepted' || out.status === 'cancel_requested') setImmediate(this.wake)
        return out
      },
      events: rt.events.rpc(c.id),
      web: (req, res) => statusPage(rt, req, res),
    })
    entry.pending = this.client(c, entry)
      .then((client) => {
        if (!entry.retired && !this.closing && entry.detach) client.start()
      })
      .catch(async (e) => {
        entry.status = { state: 'error', code: code(e) }
        const detach = entry.detach
        entry.detach = undefined
        await detach?.()
      })
      .finally(() => {
        entry.pending = undefined
      })
  }
  private async stop(entry: Instance) {
    const detach = entry.detach
    entry.detach = undefined
    await detach?.()
    await entry.pending
    await entry.client?.stop()
    entry.status = { state: 'stopped' }
  }
  private async unload(id: string, revoke: boolean) {
    const entry = this.live.get(id)
    if (entry) {
      entry.retired = true
      await this.stop(entry)
      this.live.delete(id)
    }
    await this.pool.remove(id, revoke)
  }
  private busy(id: string) {
    return this.pool.journal.active().some((j) => j.connection_id === id)
  }
  private async save(payload: Data) {
    const { revision, ...input } = payload
    if (Array.isArray(input.workspaceIds) && input.workspaceIds.length > 32) throw new Fault('LIMIT_EXCEEDED')
    const parsed = saveSchema.safeParse(input)
    if (!parsed.success) throw new Fault('CONFIG_INVALID')
    const { id: requested, connect, key, ...fields } = parsed.data
    const old = this.configs.find((v) => v.id === requested)
    if (requested && !old) throw new Fault('NOT_FOUND')
    if (!requested && this.configs.length >= 32) throw new Fault('LIMIT_EXCEEDED')
    if (old && this.live.get(old.id)?.revision !== revision) throw new Fault('REVISION_CHANGED')
    const id = requested ?? randomUUID()
    if (this.configs.some((v) => v.id !== id && v.tunnelId === fields.tunnelId))
      throw new Fault('TUNNEL_DUPLICATE')
    if (old && old.tunnelId !== fields.tunnelId) throw new Fault('TUNNEL_IMMUTABLE')
    const list = this.list()
    const connection = expand({ ...fields, id, pins: pins(fields.workspaceIds, list) }, list)
    const config = runtimeConfig(connection, list, this.stateDir, this.site)
    if (
      connection.engineering &&
      (process.platform !== 'linux' ||
        process.arch !== 'x64' ||
        !config.workspaceBindings.some((b) => b.engineering))
    )
      throw new Fault('SCOPE_DENIED')
    const current = this.live.get(id)
    if (old && current && !key && sameRuntime(old, connection)) {
      await this.persist(this.configs.map((v) => (v.id === id ? connection : v)))
      current.revision = randomUUID()
      return { id }
    }
    if (this.busy(id)) throw new Fault('BUSY')
    const ref = keyId(id)
    if (connection.source === 'dsh') {
      if (key || !(await this.settings.describe()).configured) throw new Fault('CREDENTIAL_UNAVAILABLE')
    } else if (!key && !(await this.settings.has(ref))) throw new Fault('CREDENTIAL_UNAVAILABLE')
    const next = old ? this.configs.map((v) => (v.id === id ? connection : v)) : [...this.configs, connection]
    const before = key && (await this.settings.has(ref)) ? await this.settings.resolve(ref) : undefined
    if (key) await this.settings.write(ref, key)
    try {
      await this.persist(next)
    } catch (e) {
      if (key) await (before ? this.settings.write(ref, before) : this.settings.erase(ref))
      throw e
    }
    if (old) await this.unload(id, false)
    this.load(connection, current?.enabled ?? connect)
    if (old?.source === 'dedicated' && connection.source === 'dsh') await this.settings.erase(ref)
    return { id }
  }
  private async change(action: string, p: Data) {
    if (action === 'save') return { ...(await this.save(p)), snapshot: this.snapshot() }
    const c = this.configs.find((v) => v.id === p.id)
    const entry = c && this.live.get(c.id)
    if (!c || !entry) throw new Fault('NOT_FOUND')
    if (p.revision !== entry.revision) throw new Fault('REVISION_CHANGED')
    if (action === 'delete') {
      if (this.busy(c.id)) throw new Fault('BUSY')
      await this.unload(c.id, true)
      await this.persist(this.configs.filter((v) => v.id !== c.id))
      if (c.source === 'dedicated') await this.settings.erase(keyId(c.id))
    } else if (action === 'connect' || action === 'disconnect') {
      const enabled = action === 'connect'
      entry.enabled = enabled
      entry.revision = randomUUID()
      if (enabled) this.connect(c, entry)
      else await this.stop(entry)
    } else if (action === 'check') {
      try {
        await entry.pending
        entry.check = await (await this.client(c, entry)).check()
      } catch (e) {
        entry.check = { ok: false, doctor: false, readable: false, code: code(e) }
        if (!entry.client) entry.status = { state: 'error', code: code(e) }
      }
      entry.check!.at = new Date().toISOString()
    } else throw new Fault('INVALID_ARGUMENT')
    return { id: c.id }
  }

  private snapshot() {
    return { observedAt: new Date().toISOString(), connections: this.configs.map((c) => this.summary(c)) }
  }

  async call(action: string, p: Data = {}, signal?: AbortSignal): Promise<Data> {
    signal?.throwIfAborted()
    if (action === 'connections.summary') {
      // A saved scope and the retiring tunnel must never appear as one connection revision.
      if (this.configs.some((c) => this.live.get(c.id)?.retired !== false)) await this.changes
      signal?.throwIfAborted()
      return this.snapshot()
    }
    if (action === 'connection.detail') return this.detail(p)
    if (
      [
        'connection.save',
        'connection.delete',
        'connection.connect',
        'connection.disconnect',
        'connection.check',
      ].includes(action)
    )
      return this.serialize(() => this.change(action.slice('connection.'.length), p))
    const current = () => {
      const entry = this.live.get(p.id)
      if (!entry || entry.retired) throw new Fault('NOT_FOUND')
      if (entry.revision !== p.revision) throw new Fault('REVISION_CHANGED')
      const rt = this.pool.get(p.id)
      if (!rt?.current()) throw new Fault('BINDING_CHANGED')
      return rt
    }
    const rt = current()
    const history = () => new History(rt, action, p)
    switch (action) {
      case 'works.page':
        return history().works()
      case 'work.detail':
        return history().detail()
      case 'events.page':
        return history().events()
      case 'audit.page':
        return history().audit()
      default: {
        const result = await delivery(rt, action, p, signal)
        signal?.throwIfAborted()
        if (current() !== rt) throw new Fault('REVISION_CHANGED')
        return result
      }
    }
  }
  private health() {
    const states = [...this.live.values()]
    return {
      ok: !this.closing,
      connections: this.configs.length,
      enabled: states.filter((e) => e.enabled).length,
      ready: states.filter((e) => e.detach && e.client?.status().ready).length,
    }
  }

  private summary(c: Connection): Summary {
    const rt = this.pool.get(c.id)
    const entry = this.live.get(c.id)
    const status = entry?.client?.status() ?? entry?.status ?? { state: 'stopped' }
    const summary: Summary = {
      id: c.id,
      name: c.name,
      order: this.configs.indexOf(c),
      disambiguator: distinguish(c, this.configs),
      scopeError: entry?.scopeError,
      revision: entry?.revision ?? 'unknown',
      workspaceCount: c.workspaceIds.length,
      includeFuture: c.includeFuture,
      status: {
        state: status.state,
        code: status.code,
        stage: status.stage,
        retry_in_ms: status.retry_in_ms,
      },
      workRevision: null,
      attention: null,
    }
    if (rt?.current()) {
      try {
        Object.assign(summary, activity(rt))
      } catch {}
    } else if (rt) summary.status = { state: 'error', code: 'BINDING_CHANGED' }
    return summary
  }
  private async detail(p: Data): Promise<ConnectionDetail> {
    const c = this.configs.find((c) => c.id === p.id)
    const entry = c && this.live.get(c.id)
    if (p.id !== undefined && (!entry || entry.retired)) throw new Fault('NOT_FOUND')
    if (entry && entry.revision !== p.revision) throw new Fault('REVISION_CHANGED')
    const key = await this.settings.describe().catch(() => ({ configured: false, unavailable: true }))
    const base: ConnectionDetail = {
      network: this.network.view,
      workspaces: this.list(),
      version: pluginVersion,
      clientVersion,
      platform: process.platform + '-' + process.arch,
      key,
      auditDisabled: this.site?.audit?.enabled === false,
      observedAt: new Date().toISOString(),
    }
    if (!c || !entry) return base
    let keyUnavailable = c.source === 'dsh' && 'unavailable' in key && key.unavailable
    const hasKey =
      c.source === 'dsh'
        ? key.configured
        : await this.settings.has(keyId(c.id)).catch(() => {
            keyUnavailable = true
            return false
          })
    if (entry.retired || entry.revision !== p.revision || entry !== this.live.get(c.id))
      throw new Fault('REVISION_CHANGED')
    const rt = this.pool.get(c.id)
    const { pins: _pins, ...settings } = c
    const attached = !!entry.detach
    const state = rt?.current() ? new History(rt, 'connection.detail', p).diagnostics() : undefined
    const runtime = state ? rt?.status() : undefined
    const tools = rt?.tools() ?? []
    const active = this.pool.journal
      .active()
      .filter((j) => j.connection_id === c.id && c.workspaceIds.includes(j.workspace_id)).length
    return {
      ...base,
      connection: {
        ...settings,
        ...this.summary(c),
        hasKey,
        keyUnavailable,
        active,
        subscriptions: state?.subscriptions ?? 0,
        attached,
        enabled: entry.enabled,
        tools: tools.length,
        capabilities: catalog
          .filter(({ wire }) => tools.includes(wire.name))
          .map(({ wire }) => ({ name: wire.name, readOnly: wire.annotations?.readOnlyHint === true })),
        dispatchPaused: runtime?.paused,
        targetDshVersion: runtime?.target_version,
        check: entry.check as NonNullable<ConnectionDetail['connection']>['check'],
      },
      diagnostics: state ? { ...state.diagnostics, clientVerifiedAt: entry.clientVerifiedAt } : undefined,
    }
  }
  async close() {
    this.closing = true
    this.remove?.()
    clearInterval(this.timer)
    await this.changes
    try {
      await Promise.allSettled([...this.live.values()].map((e) => this.stop(e)))
      await this.router?.close()
    } finally {
      try {
        await this.pool?.close()
      } finally {
        try {
          await this.guard?.()
        } finally {
          await this.settings.close()
        }
      }
    }
  }
}
