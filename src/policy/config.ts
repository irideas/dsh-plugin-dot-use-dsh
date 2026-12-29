import {
  existsSync,
  closeSync,
  constants,
  fstatSync,
  readFileSync,
  openSync,
  lstatSync,
  realpathSync,
} from 'node:fs'
import { dirname, isAbsolute, resolve, sep, parse } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { permitsDns } from '../events/google-doh.ts'
import { Fault, type Binding } from '../types.ts'

const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const absolute = z
  .string()
  .refine((path) => isAbsolute(path) && resolve(path) === path && parse(path).root !== path)
const excludedName = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (value) =>
      value === value.trim() &&
      value.isWellFormed() &&
      Buffer.byteLength(value) <= 255 &&
      !value.startsWith('.') &&
      !value.includes('..') &&
      !/[\\/:*?\[\]\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(value),
  )
const bindingSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^\x00-\x1f\x7f/\\]+$/),
  name: z.string().trim().min(1).max(120),
  root: absolute,
  kind: z.enum(['workspace', 'context']),
  scopes: z.array(z.enum(['history', 'files', 'analysis', 'develop'])).min(1),
  agentPreset: z.literal('dot-work-guard').optional(),
  permissionPreset: z.literal('workspace-write').optional(),
  engineering: z.boolean().default(false),
  excludedNames: z.array(excludedName).max(256).optional(),
  allowedModels: z.array(z.string().min(1).max(160)).min(1).max(80).optional(),
})
const configSchema = z.strictObject({
  enabled: z.boolean(),
  admission: z.boolean(),
  stateDir: absolute,
  port: z.number().int().min(0).max(65535),
  credentialRef: z.string().regex(/^DOT_WORK_[A-Z0-9_]+$/),
  connectionId: identifier,
  workspaceBindings: z.array(bindingSchema).min(1).max(32),
  timeoutMs: z.number().int().min(1000).max(86400000).optional(),
  audit: z
    .strictObject({
      enabled: z.boolean().optional(),
      retentionDays: z.int().min(1).max(365).optional(),
      maxRows: z.int().min(1).max(500000).optional(),
    })
    .optional(),
  events: z
    .strictObject({
      mode: z.enum(['internal', 'probe']),
      callbackHosts: z.array(z.string().min(1)).max(6).optional(),
      keyRef: z
        .string()
        .regex(/^DOT_WORK_[A-Z0-9_]+$/)
        .optional(),
      proxy: z.string().optional(),
      dns: z.literal('google-doh').optional(),
    })
    .refine(permitsDns)
    .optional(),
})
export type Config = Omit<z.infer<typeof configSchema>, 'workspaceBindings'> & {
  workspaceBindings: Binding[]
}
export function pin(path: string) {
  try {
    const info = lstatSync(path)
    if (!info.isDirectory() || realpathSync(path) !== path) throw Error()
    return createHash('sha256')
      .update(JSON.stringify([path, info.dev, info.ino]))
      .digest('hex')
  } catch {
    throw new Fault('BINDING_CHANGED')
  }
}
function contains(a: string, b: string) {
  return a === b || b.startsWith(a + sep)
}
export function parseConfig(input: unknown): Config {
  const result = configSchema.safeParse(input)
  if (!result.success)
    throw new Fault(
      'CONFIG_INVALID',
      'Invalid configuration at ' + result.error.issues.map((x) => x.path.join('.')).join(','),
    )
  const c = result.data
  let ancestor = c.stateDir
  while (!existsSync(ancestor)) ancestor = dirname(ancestor)
  if (realpathSync(ancestor) !== ancestor) throw new Fault('CONFIG_UNSAFE')
  const ids = new Set<string>(),
    roots = [c.stateDir]
  for (const b of c.workspaceBindings) {
    if (ids.has(b.id) || roots.some((r) => contains(r, b.root) || contains(b.root, r)))
      throw new Fault('BINDING_CHANGED')
    if (b.kind === 'context' && b.scopes.some((s) => s !== 'files')) throw new Fault('SCOPE_DENIED')
    if (b.engineering && (b.kind !== 'workspace' || !b.scopes.includes('develop')))
      throw new Fault('SCOPE_DENIED')
    if (b.scopes.some((s) => s === 'develop' || s === 'analysis')) {
      if (!b.scopes.includes('history') || !b.scopes.includes('files')) throw new Fault('SCOPE_DENIED')
      b.agentPreset = 'dot-work-guard'
    }
    pin(b.root)
    ids.add(b.id)
    roots.push(b.root)
  }
  if (
    c.events?.mode === 'probe' &&
    (!c.events.keyRef || c.events.keyRef === c.credentialRef || !c.events.callbackHosts?.length)
  )
    throw new Fault('CONFIG_INVALID')
  return c
}
export function privateFile(path: string) {
  if (!isAbsolute(path)) throw new Fault('CONFIG_INVALID')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size > 65536 ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o077
    )
      throw new Fault('CONFIG_UNSAFE')
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}
export function readConfig(path: string): Config | undefined {
  const input = JSON.parse(privateFile(path))
  if (input?.enabled === false) return
  const c = parseConfig(input)
  if (c.workspaceBindings.some((b) => contains(b.root, realpathSync(path)))) throw new Fault('CONFIG_UNSAFE')
  return c
}
export function credentialPath(ref: string, c: Config) {
  const value = process.env[ref]
  if (!value?.startsWith('file:')) return
  const path = value.slice(5)
  if (
    !isAbsolute(path) ||
    realpathSync(path) !== path ||
    c.workspaceBindings.some((b) => contains(b.root, path))
  )
    throw new Fault('CONFIG_UNSAFE')
  return path
}
export function secret(ref: string, c: Config) {
  const v = process.env[ref] || ''
  const path = credentialPath(ref, c)
  const value = path ? privateFile(path).trim() : v
  if (!/^[!-~]{32,512}$/.test(value)) throw new Fault('CREDENTIAL_UNAVAILABLE')
  return value
}
