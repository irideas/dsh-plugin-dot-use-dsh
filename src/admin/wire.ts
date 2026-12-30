import { z } from 'zod'

export const namespace = 'dotUseDshAdmin'
const pkg = 'dot-use-dsh'
const request = z.strictObject({
  action: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.:-]{0,63}$/),
  payload: z.record(z.string(), z.unknown()),
})
const response = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.strictObject({ ok: z.literal(false), code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/) }),
])
export type AdminRequest = z.infer<typeof request>
export const adminRPC = {
  package: pkg,
  descriptors: [
    {
      id: pkg + '#' + namespace + '/call',
      namespace,
      service: namespace,
      method: 'call',
      cancellation: { parameter: 'signal' },
      invocation: { kind: 'direct' },
      parameters: [
        {
          name: 'request',
          wire: 'request',
          source: 'json',
          codec: { mode: 'strict', typeSymbol: pkg + '#AdminRequest', create: () => request },
        },
      ],
      result: { mode: 'strict', typeSymbol: pkg + '#AdminResponse', create: () => response },
    },
  ],
} as const
