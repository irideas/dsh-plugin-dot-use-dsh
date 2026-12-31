import { t, registerLocale, localeNamespace } from './locale.ts'
import { adminRPC, namespace } from '../src/admin/wire.ts'
import { renderPanel } from './view.ts'
import { renderShortcut } from './shortcut.ts'
import { sessionAccess } from './records.ts'
import { icon } from './icon.ts'

// The Web client seeds React into its CommonJS module loader.
const React = require('react')
export const inject = ['remote', 'slots', 'locale']
export async function apply(ctx: any) {
  ctx.effect(() => registerLocale(ctx.locale), 'dot-use-dsh: dictionaries')
  const release = await ctx.remote.$mount(adminRPC)
  const ui = ctx.inject(
    ['remote.' + namespace, 'slots', 'layout', 'uiWorkspace', 'sessions', 'workspaces'],
    (child: any) => {
      async function call(action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal) {
        const result = await child.remote[namespace].call({ action, payload }, signal)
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
      const Page = () => renderPanel(call, sessions)
      const Shortcut = () => renderShortcut(React, call, () => child.layout.selectPanel(id))
      const ProjectIcon = ({ size }: { size: number }) => icon(React, 'logo', size)

      slots.inject('main', () => slots.register({ name: 'main', key: id, locale: localeNamespace }, Page))
      slots.inject('sidebar.panellist', () =>
        slots.register(
          { name: 'sidebar.panellist', id, order: 20, label: () => t('panel'), locale: localeNamespace },
          ProjectIcon,
        ),
      )
      slots.inject('plugins.bundle.config', () =>
        slots.register({ name: 'plugins.bundle.config', key: id, locale: localeNamespace }, Shortcut),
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
