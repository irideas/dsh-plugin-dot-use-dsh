import { adminRPC, namespace } from '../src/admin/wire.ts'
import { renderPanel } from './view.ts'
import { renderShortcut } from './shortcut.ts'
import { records, sessionAccess } from './records.ts'
import { icon } from './icon.ts'

// The Web client seeds React into its CommonJS module loader.
const React = require('react')
export const inject = ['remote', 'slots']
export async function apply(ctx: any) {
  const release = await ctx.remote.$mount(adminRPC)
  const ui = ctx.inject(
    ['remote.' + namespace, 'slots', 'layout', 'uiWorkspace', 'sessions', 'workspaces'],
    (child: any) => {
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
      const id = adminRPC.package
      const slots = child.slots
      const sessions = sessionAccess(child)
      const Records = ({ data, work }: any) => records(React, data, sessions, work)
      const Page = () => renderPanel(React, call, Records)
      const Shortcut = () => renderShortcut(React, call, () => child.layout.selectPanel(id))
      const LinkIcon = ({ size }: { size: number }) => icon(React, 'link', size)

      slots.inject('main', () => slots.register({ name: 'main', key: id }, Page))
      slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id, order: 20, label: 'Dot 连接' }, LinkIcon),
      )
      slots.inject('plugins.bundle.config', () =>
        slots.register({ name: 'plugins.bundle.config', key: id }, Shortcut),
      )
    },
  )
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
