import { readArtifact } from './artifacts/index.ts'
import { installBridge } from './admin/bridge.ts'
import { Manager } from './admin/manager.ts'
import { statusPage } from './web/status.ts'
import type { Data } from './types.ts'
import { lstatSync } from 'node:fs'
import { Fault } from './types.ts'
import { inject as services, createNativeHost, listenNative } from './dsh/index.ts'
import { installGuard } from './guard/index.ts'
import { Runtime } from './host/runtime.ts'
import { readConfig, credentialPath, secret } from './policy/config.ts'
import { startMcp } from './mcp/index.ts'

export const name = 'dot-use-dsh'
export const inject = [
  ...new Set([...services, 'storageDomain', 'subprocess', 'credentials', 'tools', 'agents', 'agentPresets']),
]
export async function launch(ctx: Data, path: string) {
  function stamp(file: string) {
    const s = lstatSync(file, { bigint: true })
    return [s.dev, s.ino, s.ctimeNs, s.size, s.mode].join('/')
  }
  const initial = stamp(path)
  const config = readConfig(path)
  if (!config) return
  const refs = [config.credentialRef, ...(config.events?.keyRef ? [config.events.keyRef] : [])]
  const pins = refs
    .map((ref) => credentialPath(ref, config))
    .filter((p) => p !== undefined)
    .map((p) => [p, stamp(p)])
  const token = secret(config.credentialRef, config)
  const events = config.events
  const probe =
    events?.mode === 'probe'
      ? { ...events, key: Buffer.from(secret(events.keyRef!, config), 'hex') }
      : undefined
  let runtime: Runtime | undefined
  const guard = await installGuard(ctx, {
    timeoutMs: config.timeoutMs,
    engineering: (root) =>
      config.workspaceBindings.some(
        (b) => b.root === root && b.kind === 'workspace' && b.engineering === true,
      ),
    allowed: (root, rpcId) => runtime?.allows(root, rpcId) === true,
    beforeWrite: async (root, rpcId) => {
      if (!runtime) throw new Fault('HOST_UNAVAILABLE')
      await runtime.beforeWrite(root, rpcId)
    },
  })
  let remove: (() => void) | undefined
  try {
    const rt = (runtime = new Runtime(config, createNativeHost(ctx), probe))
    rt.setPolicyCheck(() => stamp(path) === initial && pins.every(([p, v]) => stamp(p) === v))
    const wake = () => {
      void rt.tick().catch(() => {})
      void rt.events.drain().catch(() => {})
    }
    await rt.tick()
    remove = listenNative(ctx, wake)
    const api = await startMcp({
      port: config.port,
      audit: rt.audit,
      token,
      tools: () => rt.tools(),
      readArtifact: (args) => readArtifact(rt, args),
      call: async (n, a, signal) => {
        const result = await rt.call(n, a, signal)
        if (result.status === 'accepted' || result.status === 'cancel_requested') setImmediate(wake)
        return result
      },
      events: rt.events.rpc(config.connectionId),
      web: (req, res) => statusPage(rt, req, res),
    })
    const clock = setInterval(wake, 2000)
    clock.unref()
    return async () => {
      clearInterval(clock)
      remove?.()
      rt.pause()
      try {
        await api.close()
      } finally {
        try {
          await rt.close()
        } finally {
          await guard()
        }
      }
    }
  } catch (e) {
    remove?.()
    try {
      await runtime?.close()
    } finally {
      await guard()
    }
    throw e
  }
}
export function apply(ctx: Data) {
  const path = process.env.DOT_USE_DSH_CONFIG
  const standalone = path && !process.env.DOT_USE_DSH_TUNNEL_ID
  let manager: Manager | undefined
  let failure: string | undefined
  let active: Promise<(() => Promise<void>) | undefined> | undefined
  let closing = false
  if (!standalone)
    installBridge(ctx, async (action, payload, signal) => {
      if (!manager && !closing) await active
      if (!manager || closing) throw new Fault(failure ?? 'HOST_UNAVAILABLE')
      return manager.call(action, payload, signal)
    })
  async function open() {
    if (standalone && path) return launch(ctx, path)
    const config = path ? readConfig(path) : undefined
    if (path && !config) throw new Fault('CONFIG_INVALID')
    manager = await Manager.open(ctx, config)
    return () => manager!.close()
  }
  const start = () => {
    if (closing || active) return
    active = open().catch((err) => {
      failure = err instanceof Fault ? err.code : 'HOST_UNAVAILABLE'
      console.error('[dot-use-dsh] startup refused', failure)
      return undefined
    })
  }
  ctx.effect(() => {
    const ready = ctx.get('appReady')
    const cancel = ready?.onReady(start)
    if (!ready) start()
    return async () => {
      closing = true
      cancel?.()
      const dispose = await active
      await dispose?.()
    }
  }, 'dot-use-dsh.dispose()')
}
