import { pluginVersion } from '../version.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { openSettings } from './persistence.ts'
import { settingsSchema, saveSchema, type Connection } from './schema.ts'
import { registry, pins, expand, runtimeConfig, fromDeployment, harnessHome } from './workspaces.ts'
import { Fault, type Data } from '../types.ts'
import { ManagedTunnel, prepareRunDirectory } from '../tunnel/managed.ts'
import { clientVersion, ensureClient, verified } from '../tunnel/installer.ts'
import { type Config, secret } from '../policy/config.ts'
import { RuntimePool } from '../host/pool.ts'
import { createNativeHost, listenNative } from '../dsh/index.ts'
import { installGuard } from '../guard/index.ts'
import { openRouter } from '../mcp/index.ts'
import { statusPage } from '../web/status.ts'
import { queryAudit } from '../audit/query.ts'

type Settings = Awaited<ReturnType<typeof openSettings>>
type Router = Awaited<ReturnType<typeof openRouter>>
type Instance = {
  token: string
  client?: ManagedTunnel
  detach?: () => Promise<void>
  check?: Data
  pending?: Promise<void>
  status: Data
  retired: boolean
}
const keyId = (id: string) => 'connection:' + id
function code(error: unknown) {
  const name = (error as Data)?.code
  return typeof name === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(name) ? name : 'HOST_UNAVAILABLE'
}
async function eventOptions(settings: Settings, site?: Config) {
  if (site) {
    const e = site.events
    return e?.mode === 'probe' ? { ...e, key: Buffer.from(secret(e.keyRef!, site), 'hex') } : undefined
  }
  const ref = 'events-internal'
  if (!(await settings.has(ref))) await settings.write(ref, randomBytes(32).toString('hex'))
  return {
    mode: 'probe' as const,
    key: Buffer.from(await settings.resolve(ref), 'hex'),
    callbackHosts: ['connectors.api.openai.com'],
    proxy: process.env.DOT_WORK_TUNNEL_PROXY,
  }
}

export class Manager {
  private readonly home = harnessHome()
  private readonly root = join(this.home, 'dot-work-with-dsh')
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
  private readonly site?: Config
  private constructor(ctx: Data, settings: Settings, site?: Config) {
    this.ctx = ctx
    this.settings = settings
    this.site = site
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
    if (saved === undefined && this.site && process.env.DOT_WORK_TUNNEL_ID) {
      await this.persist([fromDeployment(this.site, process.env.DOT_WORK_TUNNEL_ID)])
    } else this.configs = settingsSchema.parse(saved ?? { connections: [] }).connections
    this.pool = new RuntimePool(
      this.stateDir,
      createNativeHost(this.ctx),
      await eventOptions(this.settings, this.site),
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
    for (const c of this.configs) this.load(c, c.enabled && c.autoStart)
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
    const list = this.list()
    for (const c of this.configs) {
      if (!c.includeFuture || this.busy(c.id)) continue
      const next = expand(c, list)
      if (c === next) continue
      runtimeConfig(next, list, this.stateDir, this.site)
      const active = !!this.live.get(c.id)?.detach
      await this.persist(this.configs.map((v) => (v.id === c.id ? next : v)))
      await this.unload(c.id, false)
      this.load(next, active)
    }
  }
  private load(c: Connection, start: boolean) {
    const entry: Instance = {
      token: randomBytes(32).toString('hex'),
      status: { state: 'stopped' },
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
    const proxy = c.proxy ?? process.env.DOT_WORK_TUNNEL_PROXY
    const existing =
      c.existing ??
      (process.env.DOT_WORK_TUNNEL_CLIENT ? realpathSync(process.env.DOT_WORK_TUNNEL_CLIENT) : undefined)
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
    entry.client = new ManagedTunnel(this.ctx, {
      runDirectory: this.runDirectory,
      getExecutable: async () => {
        checkLocation()
        return verified(executable, !existing)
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
      call: async (n, a) => {
        if (!entry.detach || entry.retired) throw new Fault('SCOPE_DENIED')
        const out = await rt.call(n, a)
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
    const parsed = saveSchema.safeParse(payload)
    if (!parsed.success) throw new Fault('CONFIG_INVALID')
    const { id: requested, connect, key, ...fields } = parsed.data
    const old = this.configs.find((v) => v.id === requested)
    if (requested && !old) throw new Fault('NOT_FOUND')
    const id = requested ?? randomUUID()
    if (this.busy(id)) throw new Fault('BUSY')
    if (this.configs.some((v) => v.id !== id && v.tunnelId === fields.tunnelId))
      throw new Fault('TUNNEL_DUPLICATE')
    if (old && old.tunnelId !== fields.tunnelId) throw new Fault('TUNNEL_IMMUTABLE')
    const list = this.list()
    const connection = expand(
      { ...fields, id, pins: pins(fields.workspaceIds, list), enabled: connect },
      list,
    )
    const config = runtimeConfig(connection, list, this.stateDir, this.site)
    if (
      connection.engineering &&
      (process.platform !== 'linux' ||
        process.arch !== 'x64' ||
        !config.workspaceBindings.some((b) => b.engineering))
    )
      throw new Fault('SCOPE_DENIED')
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
    this.load(connection, connect)
    if (old?.source === 'dedicated' && connection.source === 'dsh') await this.settings.erase(ref)
  }
  private async change(action: string, p: Data) {
    if (action === 'save') return this.save(p)
    const c = this.configs.find((v) => v.id === p.id)
    const entry = c && this.live.get(c.id)
    if (!c || !entry) throw new Fault('NOT_FOUND')
    if (action === 'delete') {
      if (this.busy(c.id)) throw new Fault('BUSY')
      await this.unload(c.id, true)
      await this.persist(this.configs.filter((v) => v.id !== c.id))
      if (c.source === 'dedicated') await this.settings.erase(keyId(c.id))
    } else if (action === 'connect' || action === 'disconnect') {
      const enabled = action === 'connect'
      await this.persist(this.configs.map((v) => (v.id === c.id ? { ...v, enabled } : v)))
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
    } else throw new Fault('INVALID_ARGUMENT')
  }
  async call(action: string, payload: Data = {}) {
    if (action !== 'get') await this.serialize(() => this.change(action, payload))
    return this.snapshot()
  }
  private health() {
    const states = [...this.live.values()]
    return {
      ok: !this.closing,
      connections: this.configs.length,
      enabled: this.configs.filter((c) => c.enabled).length,
      ready: states.filter((e) => e.detach && e.client?.status().ready).length,
    }
  }
  private async snapshot() {
    const key = await this.settings.describe().catch(() => ({ configured: false }))
    const connections = await Promise.all(
      this.configs.map(async ({ pins: _pins, ...c }) => {
        const rt = this.pool.get(c.id)
        const entry = this.live.get(c.id)
        const status: Data = { ...(entry?.client?.status() ?? entry?.status ?? { state: 'stopped' }) }
        if (rt && !rt.current()) Object.assign(status, { state: 'error', code: 'BINDING_CHANGED' })
        const hasKey =
          c.source === 'dsh' ? key.configured : await this.settings.has(keyId(c.id)).catch(() => false)
        const active = this.pool.journal.active().filter((j) => j.connection_id === c.id).length
        const activity: Data[] = [],
          recent: Data[] = []
        let auditUnavailable = false
        try {
          for (const call of queryAudit(this.stateDir, { connection: c.id, limit: 12 }).calls)
            activity.push({
              tool: call.tool ?? call.method,
              at: call.finished_at,
              id: call.id,
              status: call.status,
              failed: !!call.is_error || Number(call.status) >= 400,
              code: call.code,
              rpcCode: call.rpc_code,
              duration: call.duration_ms,
              job: call.job_id,
              session: call.session_id,
              seq: call.message_seq,
              start: call.start_byte,
              end: call.end_byte,
              total: call.total_bytes,
              more: call.has_more,
              truncated: call.truncated,
            })
        } catch {
          auditUnavailable = this.site?.audit?.enabled !== false
        }
        if (rt?.current()) {
          const jobs = rt.journal.list(rt.access, { limit: 8 }).items
          for (const j of jobs) {
            const n = rt.events.notifications(c.id, j.workspace_id, j.work_id, j.job_id)
            recent.push({
              title: j.title,
              workspace: j.workspace_id,
              created: j.created_at,
              job_id: j.job_id,
              work_id: j.work_id,
              session_id: j.session_id,
              status: j.status,
              updated_at: j.updated_at,
              acceptance: j.acceptance,
              notifications: {
                occurred: n.occurred_at,
                truncated: n.truncated,
                deliveries: (n.deliveries ?? []).map((d: Data) => ({
                  event: d.event,
                  status: d.status,
                  subscription: d.subscription,
                  activated: d.activated_at,
                  queued: d.queued_at,
                  sent: d.sent_at,
                  received: d.acknowledged_at,
                  attempts: d.attempts,
                  catchUp: d.delivery_reason === 'catch_up',
                  error:
                    /^(?:http_[1-5]\d\d|no_longer_current|transport_error|timeout|proxy_failed|dns_failed|endpoint_rejected|queue_full)$/.test(
                      d.last_error,
                    )
                      ? d.last_error
                      : undefined,
                })),
              },
            })
          }
        }
        return {
          ...c,
          hasKey,
          attached: !!entry?.detach,
          auditUnavailable,
          recordsUnavailable: !rt?.current(),
          status,
          active,
          check: entry?.check,
          recent,
          activity,
          tools: rt?.tools().length ?? 0,
        }
      }),
    )
    return {
      version: pluginVersion,
      clientVersion,
      auditDisabled: this.site?.audit?.enabled === false,
      platform: process.platform + '-' + process.arch,
      connections,
      workspaces: this.list(),
      key,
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
