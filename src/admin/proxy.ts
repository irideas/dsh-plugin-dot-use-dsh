import { eventProxyPort } from '../events/google-doh.ts'
import type { Config } from '../policy/config.ts'
import type { Network } from './panel-types.ts'

function port(proxy?: string) {
  return proxy === undefined ? ('direct' as const) : (eventProxyPort(proxy) ?? ('invalid' as const))
}

export function routes(site: Pick<Config, 'events'> | undefined, deploymentProxy?: string) {
  const events: Config['events'] = site ? site.events : { mode: 'probe' as const, proxy: deploymentProxy }
  const tunnel = (override?: string) => override ?? deploymentProxy
  const view: Network = {
    tunnelDefault: port(tunnel()),
    callback: events?.mode === 'probe' ? port(events.proxy) : 'internal',
    site: !!site,
  }
  return { tunnel, events, view }
}
