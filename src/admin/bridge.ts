import type { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { Fault, type Data } from '../types.ts'
import { adminRPC, namespace, type AdminRequest } from './wire.ts'

type Dispatch = (action: string, payload?: Data, signal?: AbortSignal) => Promise<Data>

function responseData(data: Data, key: string) {
  const json = JSON.stringify(data, (field, value) => {
    if (typeof value !== 'string') return value
    if (/^(?:key|api[_-]?key|token|authorization|password|secret)$/i.test(field)) return undefined
    if (key && value === key) return '[redacted]'
    const clean = key.length >= 8 ? value.replaceAll(key, '[redacted]') : value
    return clean.replace(/\bsk-[a-zA-Z0-9_.-]{6,}/g, '[redacted]')
  })
  return JSON.parse(json) as Data
}

export function installBridge(ctx: Data, dispatch: Dispatch) {
  class Admin extends TypertRemoteService {
    constructor(context: Context) {
      super(context, namespace)
    }

    async call(request: AdminRequest, signal?: AbortSignal) {
      const invocation = this.ctx.invocation
      if (invocation?.peer.principal.kind !== 'owner' || invocation.peer.signal.aborted)
        return { ok: false, code: 'SCOPE_DENIED' }
      const key = typeof request.payload.key === 'string' ? request.payload.key.trim() : ''
      try {
        if (Buffer.byteLength(JSON.stringify(request)) > 128 * 1024)
          return { ok: false, code: 'CONFIG_INVALID' }
        const data = await dispatch(request.action, request.payload, signal ?? invocation.peer.signal)
        return { ok: true, data: responseData(data, key) }
      } catch (error) {
        const code = error instanceof Fault ? error.code : undefined
        return {
          ok: false,
          code:
            typeof code === 'string' && code !== key && /^[A-Z][A-Z0-9_]{1,63}$/.test(code)
              ? code
              : 'UNAVAILABLE',
        }
      }
    }
  }

  new Admin(ctx as Context)
  ctx.typert.register({
    package: adminRPC.package,
    face: 'host',
    schemas: [],
    model: { services: [], objects: [], events: [] },
    invocations: adminRPC.descriptors,
  })
}
