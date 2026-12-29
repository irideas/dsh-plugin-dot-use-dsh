import { z } from 'zod'
import { eventProxyPort } from '../events/google-doh.ts'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const ws = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => !/[\x00-\x1f]/.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s))
const access = z.enum(['read', 'analysis', 'develop'])
const fields = {
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\x00-\x1f]+$/),
  tunnelId: z.string().regex(/^tunnel_[a-zA-Z0-9_-]{8,128}$/),
  source: z.enum(['dedicated', 'dsh']),
  scope: z.enum(['selected', 'all']),
  workspaceIds: z
    .array(ws)
    .min(1)
    .max(32)
    .refine((a) => new Set(a).size === a.length),
  includeFuture: z.boolean(),
  access,
  overrides: z.record(ws, access),
  autoStart: z.boolean(),
  engineering: z.boolean(),
  proxy: z
    .string()
    .refine((s) => !!eventProxyPort(s))
    .optional(),
  existing: z
    .string()
    .max(1024)
    .regex(/^\/[^\x00-\x1f]+$/)
    .optional(),
}
export const saveSchema = z.strictObject({
  ...fields,
  id: id.optional(),
  connect: z.boolean(),
  key: z
    .string()
    .regex(/^[!-~]{1,4096}$/)
    .refine((k) => !/^sk-admin-/i.test(k))
    .optional(),
})
const connection = z
  .strictObject({
    ...fields,
    id,
    pins: z.record(ws, z.string().regex(/^[a-f0-9]{64}$/)),
    enabled: z.boolean(),
  })
  .refine(
    (c) =>
      c.workspaceIds.every((w) => Object.hasOwn(c.pins, w)) &&
      (!c.includeFuture || c.scope === 'all') &&
      Object.keys(c.overrides).every((w) => c.workspaceIds.includes(w)),
  )
export type Connection = z.infer<typeof connection>
export const settingsSchema = z
  .strictObject({ connections: z.array(connection).max(32) })
  .refine(({ connections: a }) =>
    ['id', 'tunnelId'].every((k) => new Set(a.map((c) => c[k as 'id' | 'tunnelId'])).size === a.length),
  )
