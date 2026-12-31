import { ProtocolError } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { validSecret } from './webhook.ts'

export interface EventRpc {
  capabilities: Record<string, unknown>
  handle(
    method: 'events/list' | 'events/subscribe' | 'events/unsubscribe',
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>>
}

export const published = {
  'work.input_required': '任务正在等候回答，请回读委派确认最新问题和可用渠道',
  'work.approval_required': '任务正在等待你在 DSH Web 中审批',
  'work.blocked': '任务受阻，需要核对当前进度',
  'work.completed': '本次委派已正常完成',
  'work.failed': '任务执行失败',
  'work.cancelled': '任务已取消，需核对可能已产生的修改',
  'artifact.ready': '本次委派已有可取回的答复或文件版本',
} as const

export type Published = keyof typeof published
export const publishedKindsJson = JSON.stringify(Object.keys(published))
export const internal = ['work.accepted', 'work.started', 'work.progress', 'connection.recovered']
export const terminal = ['work.completed', 'work.failed', 'work.cancelled']
export const urgent = ['work.input_required', 'work.approval_required', 'work.blocked']
export const id = /^[a-zA-Z0-9_-]{1,100}$/
const ref = z.string().regex(id)
const filters = z.strictObject({
  workspace_id: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^\u0000-\u001f\u007f]+$/),
  work_id: ref,
  job_id: ref.optional(),
})
const delivery = z.strictObject({ mode: z.literal('webhook'), url: z.string().max(2048) })
const base = z.strictObject({
  name: z.enum(Object.keys(published) as Published[]),
  arguments: filters,
  delivery,
  _meta: z.record(z.string(), z.unknown()).optional(),
})
export const schemas = {
  'events/list': z.strictObject({
    _meta: z.record(z.string(), z.unknown()).optional(),
    cursor: z.null().optional(),
  }),
  'events/subscribe': base.extend({
    delivery: delivery.extend({ secret: z.string().max(94).refine(validSecret) }),
    ttlMs: z.number().int().positive().nullish(),
    cursor: z.null().optional(),
  }),
  'events/unsubscribe': base,
}
export type Subscription = z.infer<(typeof schemas)['events/subscribe']>
export type Identity = z.infer<typeof base>
const callbackErrors = [
  'challenge_failed',
  'timeout',
  'invalid_target',
  'invalid_address',
  'proxy_failed',
  'dns_failed',
  'busy',
  'capacity',
]

export function callbackError(reason: unknown) {
  return typeof reason === 'string' && callbackErrors.includes(reason) ? reason : 'challenge_failed'
}

export const invalid = () => new ProtocolError(-32602, 'Invalid event parameters')
export function parse<T extends z.ZodType>(schema: T, data: unknown) {
  const result = schema.safeParse(data)
  if (!result.success) throw invalid()
  return result.data as z.output<T>
}

const inputSchema = z.toJSONSchema(filters)
const payloadSchema = z.toJSONSchema(
  z.strictObject({
    work_id: ref,
    job_id: ref,
    work_revision: z.number().int().positive(),
    reason: z.string(),
    requires_user_decision: z.boolean(),
  }),
)
export function definitions() {
  return Object.entries(published).map(([name, description]) => ({
    name,
    description:
      description +
      '。按 workspace_id 和 work_id 订阅，可附 job_id 限定一次委派。' +
      (terminal.includes(name)
        ? '订阅晚于执行结束时会补发匹配的终态，已结束的委派只补发真实结果，其他订阅正常结束。每项都要收到通知时请逐项指定 job_id，省略时只核对最新委派。'
        : ''),
    delivery: ['webhook'],
    inputSchema,
    payloadSchema,
  }))
}
