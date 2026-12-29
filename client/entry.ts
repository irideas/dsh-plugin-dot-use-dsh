import { adminRPC, namespace } from '../src/admin/wire.ts'
import { renderPanel } from './view.ts'

// The Web client seeds React into its CommonJS module loader.
const React = require('react')
export const inject = ['remote', 'slots']
export async function apply(ctx: any) {
  const release = await ctx.remote.$mount(adminRPC)
  const ui = ctx.inject(['remote.' + namespace, 'slots'], (child: any) => {
    async function call(action: string, payload: Record<string, unknown> = {}) {
      const result = await child.remote[namespace].call({ action, payload })
      if (result.ok && result.value.ok) return result.value.data
      const code = result.ok
        ? result.value.code
        : result.error?.code === 'remote-access/denied'
          ? 'SCOPE_DENIED'
          : 'UNAVAILABLE'
      throw Object.assign(new Error(code), { code })
    }
    function Panel() {
      return renderPanel(React, call)
    }
    child.slots.inject('plugins.bundle.config', () =>
      child.slots.register(
        {
          name: 'plugins.bundle.config',
          key: adminRPC.package,
        },
        Panel,
      ),
    )
  })
  try {
    await ui
  } catch (error) {
    await ui.dispose()
    await release()
    throw error
  }
  return async () => {
    await ui.dispose()
    await release()
  }
}
