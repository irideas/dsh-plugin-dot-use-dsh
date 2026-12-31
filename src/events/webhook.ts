import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import { channel } from 'node:diagnostics_channel'
import { aborted } from 'node:util'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP, type Socket } from 'node:net'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect } from 'node:tls'
import { eventProxyPort, googleLookup } from './google-doh.ts'
import { ProtocolError } from '@modelcontextprotocol/server'

export type Target = { url: string; secret: string; old?: string; retireAt?: number }
export type Send = (
  target: URL,
  body: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  ready?: () => boolean,
) => Promise<{ status: number; body?: string }>

export const digest = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
export const endpointError = (reason: string) =>
  new ProtocolError(-32015, 'CallbackEndpointError', { reason })

export function seal(key: Buffer, id: string, data: Target) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(id))
  const dataBytes = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), dataBytes])
}
export function unseal(key: Buffer, id: string, data: Uint8Array): Target {
  const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  cipher.setAAD(Buffer.from(id))
  cipher.setAuthTag(data.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
}
export function validSecret(secret: string) {
  if (!/^whsec_[A-Za-z0-9+/]{32,88}={0,2}$/.test(secret)) return false
  const value = secret.slice(6),
    raw = Buffer.from(value, 'base64')
  return raw.length >= 24 && raw.length <= 64 && raw.toString('base64') === value
}
const rejectedHost = channel('dot-use-dsh.events.rejected-host')
export function targetURL(value: string, hosts: readonly string[]) {
  const url = URL.parse(value)
  if (
    /[\x00-\x20\x7f\\]/.test(value) ||
    !url ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    value.includes('#') ||
    isIP(url.hostname) ||
    !hosts.includes(url.hostname) ||
    !/^[a-z0-9.-]+$/.test(url.hostname) ||
    !url.hostname.includes('.') ||
    url.hostname.endsWith('.')
  ) {
    if (
      rejectedHost.hasSubscribers &&
      url?.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      /^(?:[a-z][a-z-]{0,30}\.){0,3}(?:chatgpt|openai)\.com$/.test(url.hostname)
    )
      rejectedHost.publish(url.hostname)
    throw endpointError('invalid_target')
  }
  return url
}
const reserved = new BlockList()
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '3fff::/20',
]) {
  const [ip, bits] = range.split('/')
  reserved.addSubnet(ip, Number(bits), isIP(ip) === 4 ? 'ipv4' : 'ipv6')
}

export function isPublic(ip: string) {
  if (isIP(ip) === 4) return !reserved.check(ip)
  return isIP(ip) === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !ip.includes('%') && !reserved.check(ip, 'ipv6')
}

async function tunnel(port: number, ip: string, signal: AbortSignal): Promise<Socket> {
  const authority = isIP(ip) === 6 ? '[' + ip + ']:443' : ip + ':443'
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      agent: false,
      signal,
      method: 'CONNECT',
      path: authority,
      headers: { Host: authority },
    })
    req.on('error', reject)
    req.on('connect', (res, socket, head) => {
      if (res.statusCode !== 200 || head.length || signal.aborted) {
        socket.destroy()
        reject(endpointError('proxy_failed'))
      } else resolve(socket as Socket)
    })
    req.end()
  })
}

// Validate every DNS answer and dial the selected IP exactly once, including through CONNECT.
export function publicSender(proxy?: string, dns?: 'google-doh'): Send {
  const port = eventProxyPort(proxy)
  if (proxy !== undefined && !port) throw endpointError('invalid_target')
  const relay = port ? tunnel.bind(undefined, port) : undefined
  if (dns !== undefined && (dns !== 'google-doh' || !relay)) throw endpointError('invalid_target')
  const resolve = dns === 'google-doh' && relay ? googleLookup(relay, isPublic) : undefined
  return async (target, body, headers, signal, ready) => {
    const ips = resolve
      ? await resolve(target, signal).catch(() => {
          throw endpointError(signal.aborted ? 'timeout' : 'dns_failed')
        })
      : await Promise.race([
          lookup(target.hostname, { all: true }).catch(() => {
            throw endpointError(signal.aborted ? 'timeout' : 'dns_failed')
          }),
          aborted(signal, target).then(() => {
            throw endpointError('timeout')
          }),
        ])
    if (!ips.length || ips.some((i) => !isPublic(i.address))) throw endpointError('invalid_address')
    signal.throwIfAborted()
    const ip = ips.find((i) => i.family === 4)?.address ?? ips[0].address
    const socket = await relay?.(ip, signal).catch(() => {
      throw endpointError(signal.aborted ? 'timeout' : 'proxy_failed')
    })
    if (signal.aborted) {
      socket?.destroy()
      signal.throwIfAborted()
    }
    return new Promise((resolve, reject) => {
      const req = httpsRequest(
        {
          method: 'POST',
          host: target.hostname,
          path: target.pathname + target.search,
          headers: { ...headers, Host: target.hostname, 'Content-Length': Buffer.byteLength(body) },
          signal,
          createConnection: () =>
            connect({
              ...(socket ? { socket } : { host: ip, port: 443 }),
              servername: target.hostname,
              rejectUnauthorized: true,
            }),
        },
        (res) => {
          const status = res.statusCode ?? 0
          if (!headers['webhook-id'].startsWith('msg_verification_') || status < 200 || status >= 300) {
            res.destroy()
            resolve({ status })
            return
          }
          const chunks: Buffer[] = []
          let size = 0
          res.on('data', (chunk: Buffer) => {
            size += chunk.length
            if (size > 4096) {
              res.destroy()
              reject(endpointError('challenge_failed'))
            } else chunks.push(chunk)
          })
          res.on('error', reject)
          res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }))
        },
      )
      req.on('error', reject)
      req.once('socket', (tls) =>
        tls.once('secureConnect', () => {
          try {
            if (!signal.aborted && (!ready || ready())) {
              req.end(body)
              return
            }
          } catch {}
          req.destroy(endpointError('no_longer_current'))
        }),
      )
    })
  }
}

export function signedHeaders(id: string, sub: string, body: string, target: Target, now: number) {
  const time = String(Math.floor(now / 1000))
  const sign = (secret: string) =>
    'v1,' +
    createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
      .update(id + '.' + time + '.' + body)
      .digest('base64')
  const signatures = [sign(target.secret)]
  if (target.old && target.retireAt && target.retireAt > now) signatures.push(sign(target.old))
  return {
    'Content-Type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': time,
    'webhook-signature': signatures.join(' '),
    'X-MCP-Subscription-Id': sub,
  }
}

export async function challenge(url: URL, id: string, secret: string, signal: AbortSignal, send: Send) {
  const code = randomBytes(32).toString('base64url')
  const body = JSON.stringify({ type: 'verification', challenge: code })
  const headers = signedHeaders(
    'msg_verification_' + randomUUID(),
    id,
    body,
    { url: url.href, secret },
    Date.now(),
  )
  try {
    const response = await send(url, body, headers, signal)
    if (
      response.status >= 200 &&
      response.status < 300 &&
      response.body &&
      Buffer.byteLength(response.body) <= 4096 &&
      !signal.aborted
    ) {
      const echo = JSON.parse(response.body)?.challenge
      if (
        typeof echo === 'string' &&
        Buffer.byteLength(echo) === code.length &&
        timingSafeEqual(Buffer.from(code), Buffer.from(echo))
      )
        return
    }
  } catch (error) {
    if (error instanceof ProtocolError) throw error
  }
  throw endpointError(signal.aborted ? 'timeout' : 'challenge_failed')
}
