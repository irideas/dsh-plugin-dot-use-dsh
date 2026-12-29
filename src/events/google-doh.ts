import { request } from 'node:https'
import { isIPv4, type Socket } from 'node:net'
import { connect } from 'node:tls'
import { z } from 'zod'

const host = 'connectors.api.openai.com'
const resolver = 'dns.google'

export function eventProxyPort(value: unknown): number | undefined {
  if (typeof value !== 'string') return
  const port = value.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/)?.[1]
  if (port && Number(port) <= 65535) return Number(port)
}

export function permitsDns(options: {
  mode?: string
  proxy?: string
  dns?: string
  callbackHosts?: string[]
}) {
  if (options.proxy !== undefined && (options.mode !== 'probe' || !eventProxyPort(options.proxy)))
    return false
  return (
    options.dns === undefined ||
    (options.dns === 'google-doh' &&
      options.proxy !== undefined &&
      options.callbackHosts?.length === 1 &&
      options.callbackHosts[0] === host)
  )
}

const domain = z
  .string()
  .max(254)
  .transform((x) => x.toLowerCase().replace(/\.$/, ''))
  .pipe(z.string().regex(/^[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/))
const reply = z.object({
  Status: z.literal(0),
  TC: z.literal(false),
  Question: z.tuple([z.object({ name: domain, type: z.literal(1) })]),
  Answer: z
    .array(
      z
        .object({ name: domain, TTL: z.number().int().nonnegative() })
        .and(
          z.discriminatedUnion('type', [
            z.object({ type: z.literal(1), data: z.string().refine(isIPv4) }),
            z.object({ type: z.literal(5), data: domain }),
          ]),
        ),
    )
    .min(1)
    .max(48),
})
function invalid(): never {
  throw new Error('DNS_UNAVAILABLE')
}

export function parseDnsResponse(value: unknown, isPublic: (ip: string) => boolean) {
  const data = reply.safeParse(value)
  if (!data.success || data.data.Question[0].name !== host) return invalid()
  const aliases = new Map<string, string>()
  const ips: { address: string; family: number }[] = []
  let ttl = 30
  for (const record of data.data.Answer) {
    ttl = Math.min(ttl, record.TTL)
    if (record.type === 5) {
      if (aliases.has(record.name)) return invalid()
      aliases.set(record.name, record.data)
    } else {
      if (!isPublic(record.data)) return invalid()
      ips.push({ address: record.data, family: 4 })
    }
  }
  const seen = new Set<string>()
  let name: string = host
  while (aliases.has(name)) {
    seen.add(name)
    const next = aliases.get(name)!
    if (seen.has(next)) return invalid()
    aliases.delete(name)
    name = next
  }
  if (aliases.size || !ips.length || data.data.Answer.some((a) => a.type === 1 && a.name !== name))
    return invalid()
  return { ips, ttl }
}

// This request is independent of callback data. Only the fixed public name is sent to the resolver.
async function query(socket: Socket, signal: AbortSignal): Promise<unknown> {
  if (signal.aborted) {
    socket.destroy()
    signal.throwIfAborted()
  }
  return new Promise((resolve, reject) => {
    const req = request(
      {
        method: 'GET',
        host: resolver,
        path: '/resolve?name=' + host + '&type=A',
        headers: { Host: resolver, Accept: 'application/dns-json, application/json' },
        signal,
        createConnection: () => connect({ socket, servername: resolver, rejectUnauthorized: true }),
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          !/^application\/(?:dns-)?json(?:;|$)/i.test(res.headers['content-type'] ?? '')
        ) {
          res.destroy()
          reject(new Error('DNS_UNAVAILABLE'))
          return
        }
        let size = 0
        const chunks: Buffer[] = []
        res.on('error', reject)
        res.on('data', (part: Buffer) => {
          size += part.length
          if (size > 16384) {
            res.destroy()
            reject(new Error('DNS_UNAVAILABLE'))
          } else chunks.push(part)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            reject(new Error('DNS_UNAVAILABLE'))
          }
        })
      },
    )
    req.on('error', reject)
    req.end()
  })
}

export function googleLookup(
  tunnel: (host: string, signal: AbortSignal) => Promise<Socket>,
  isPublic: (ip: string) => boolean,
) {
  let cached: ReturnType<typeof parseDnsResponse> | undefined
  let expires = 0
  return async (target: URL, signal: AbortSignal) => {
    if (
      target.hostname !== host ||
      target.protocol !== 'https:' ||
      target.port ||
      target.username ||
      target.password ||
      target.hash
    )
      return invalid()
    signal.throwIfAborted()
    if (cached && performance.now() < expires) return cached.ips
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(4000)])
    const response = await query(await tunnel(resolver, deadline), deadline)
    deadline.throwIfAborted()
    cached = parseDnsResponse(response, isPublic)
    expires = performance.now() + cached.ttl * 1000
    return cached.ips
  }
}
