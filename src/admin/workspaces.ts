import { realpathSync } from 'node:fs'
import { basename, dirname, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { Fault, type Binding, type Data } from '../types.ts'
import { pin, parseConfig, type Config } from '../policy/config.ts'
import { type Connection } from './schema.ts'

export const harnessHome = () =>
  realpathSync(resolve(process.env.DSH_HOME?.trim() || resolve(homedir(), '.dsh')))
export type Workspace = { id: string; name: string; path: string }

function within(root: string, path: string) {
  return path === root || path.startsWith(root + sep)
}

export function registry(ctx: Data, home: string, site?: Config): Workspace[] {
  const forbidden = [home, ...(site ? [site.stateDir] : [])]
  if (process.env.DOT_WORK_CONFIG) forbidden.push(dirname(realpathSync(process.env.DOT_WORK_CONFIG)))
  return ctx.workspaceRegistry.list().flatMap((w: Data) => {
    try {
      const path = w.path
      if (
        !path ||
        path === sep ||
        path === homedir() ||
        path !== resolve(path) ||
        !w.id ||
        forbidden.some((f) => within(f, path) || within(path, f))
      )
        return []
      pin(path)
      return [
        {
          id: w.id,
          name: String(w.name || w.label || basename(path))
            .trim()
            .slice(0, 120),
          path,
        },
      ]
    } catch {
      return []
    }
  })
}

export function pins(ids: string[], list: Workspace[]) {
  return Object.fromEntries(
    ids.map((id) => {
      const w = list.find((w) => w.id === id)
      if (!w) throw new Fault('BINDING_CHANGED')
      return [id, pin(w.path)]
    }),
  )
}

export function expand(c: Connection, list: Workspace[]): Connection {
  const fresh = list.filter((w) => !Object.hasOwn(c.pins, w.id))
  if (!c.includeFuture || !fresh.length) return c
  const next = [...c.workspaceIds, ...fresh.map((w) => w.id)]
  if (next.length > 32) throw new Fault('LIMIT_EXCEEDED')
  return {
    ...c,
    workspaceIds: next,
    pins: {
      ...c.pins,
      ...pins(
        fresh.map((w) => w.id),
        list,
      ),
    },
  }
}

export function runtimeConfig(c: Connection, list: Workspace[], stateDir: string, site?: Config) {
  const workspaceBindings = c.workspaceIds.map((id): Binding => {
    const w = list.find((v) => v.id === id)
    if (!w || pin(w.path) !== c.pins[id]) throw new Fault('BINDING_CHANGED')
    const rule = site?.workspaceBindings.find((v) => v.id === id || v.root === w.path)
    if (rule && (rule.root !== w.path || rule.id !== id)) throw new Fault('BINDING_CHANGED')
    const level = Object.hasOwn(c.overrides, id) ? c.overrides[id] : c.access
    const scopes: Binding['scopes'] = ['history', 'files']
    if (level !== 'read') scopes.push('analysis')
    if (level === 'develop') scopes.push('develop')
    return {
      id,
      name: w.name,
      root: w.path,
      kind: 'workspace',
      scopes,
      excludedNames: rule?.excludedNames,
      allowedModels: rule?.allowedModels,
      permissionPreset: 'workspace-write',
      engineering: c.engineering && level === 'develop',
    }
  })
  return parseConfig({
    enabled: true,
    admission: site?.admission ?? true,
    port: site?.port ?? 0,
    credentialRef: 'DOT_WORK_TOKEN',
    stateDir,
    connectionId: c.id,
    workspaceBindings,
    timeoutMs: site?.timeoutMs,
    audit: site?.audit,
  })
}

export function fromDeployment(site: Config, tunnelId: string): Connection {
  const work = site.workspaceBindings
  const level = (w: Binding) =>
    w.scopes.includes('develop') ? 'develop' : w.scopes.includes('analysis') ? 'analysis' : 'read'
  if (
    work.some(
      (w) =>
        w.kind !== 'workspace' ||
        !w.scopes.includes('history') ||
        !w.scopes.includes('files') ||
        (w.scopes.includes('develop') && !w.scopes.includes('analysis')),
    )
  )
    throw new Fault('CONFIG_INVALID')
  return {
    id: site.connectionId,
    name: site.connectionId,
    tunnelId,
    source: 'dsh',
    enabled: true,
    scope: 'selected',
    workspaceIds: work.map((w) => w.id),
    pins: Object.fromEntries(work.map((w) => [w.id, pin(w.root)])),
    includeFuture: false,
    access: level(work[0]),
    autoStart: true,
    overrides: Object.fromEntries(
      work.filter((w) => level(w) !== level(work[0])).map((w) => [w.id, level(w)]),
    ),
    engineering:
      work.some((w) => w.engineering) && work.every((w) => !w.scopes.includes('develop') || w.engineering),
  }
}
