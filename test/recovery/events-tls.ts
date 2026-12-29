import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import dns from 'node:dns/promises'
import tls from 'node:tls'
import http from 'node:http'
import https from 'node:https'
import { connect } from 'node:net'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { publicSender } from '../../src/events/webhook.ts'

test('A20 HTTPS callbacks pin validated IP, handle TLS, CONNECT and DNS changes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dw-local-tls-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync(
    'openssl',
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-x509',
      '-days',
      '1',
      '-subj',
      '/CN=receiver.invalid',
      '-addext',
      'subjectAltName=DNS:receiver.invalid,DNS:dns.google,DNS:connectors.api.openai.com',
      '-keyout',
      'server.key',
      '-out',
      'server.crt',
    ],
    { cwd: dir, stdio: 'ignore' },
  )
  const cert = readFileSync(join(dir, 'server.crt'))
  const received: string[] = []
  const callbackHost = 'connectors.api.openai.com'
  const addresses: string[] = []
  let lookups = 0
  let answer = '93.184.216.34'
  let ttl = 60
  let redirect = false
  let badDNSCert = false
  const web = https.createServer({ key: readFileSync(join(dir, 'server.key')), cert }, (req, res) => {
    assert.equal((req.socket as tls.TLSSocket).servername, req.headers.host)
    if (req.headers.host === 'dns.google') {
      assert.equal(req.method, 'GET')
      assert.equal(req.url, '/resolve?name=connectors.api.openai.com&type=A')
      assert.equal(req.headers['webhook-id'], undefined)
      assert.equal(req.headers.authorization, undefined)
      lookups++
      if (redirect) {
        res.writeHead(302, { Location: 'https://other.invalid' }).end()
        return
      }
      res.setHeader('Content-Type', 'application/json; charset=UTF-8')
      res.end(
        JSON.stringify({
          Status: 0,
          TC: false,
          Question: [{ name: callbackHost + '.', type: 1 }],
          Answer: [{ name: callbackHost, type: 1, TTL: ttl, data: answer }],
        }),
      )
      return
    }
    assert.ok(req.headers.host === 'receiver.invalid' || req.headers.host === callbackHost)
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      received.push(Buffer.concat(chunks).toString())
      if (req.url === '/redirect') res.writeHead(302, { Location: '/target' }).end()
      else res.end(JSON.stringify({ challenge: 'echo' }))
    })
  })
  web.listen(0, '127.0.0.1')
  await once(web, 'listening')
  const local = web.address()
  assert.ok(local && typeof local === 'object')
  let tunnels = 0
  let rejectConnect = false
  const relay = http.createServer()
  relay.on('connect', (req, client) => {
    assert.ok(['93.184.216.34:443', 'dns.google:443'].includes(req.url!))
    if (rejectConnect) {
      client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      return
    }
    addresses.push(req.url!)
    tunnels++
    const upstream = connect(local.port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      client.pipe(upstream).pipe(client)
    })
    client.on('close', () => upstream.destroy())
    upstream.on('close', () => client.destroy())
  })
  relay.listen(0, '127.0.0.1')
  await once(relay, 'listening')
  const localRelay = relay.address()
  assert.ok(localRelay && typeof localRelay === 'object')
  t.after(() => {
    relay.close()
    web.close()
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  const original = tls.connect
  const request = http.request
  let unsafe = false
  t.mock.method(dns, 'lookup', async () => [
    { address: '93.184.216.34', family: 4 },
    ...(unsafe ? [{ address: '127.0.0.1', family: 4 }] : []),
  ])
  t.mock.method(tls, 'connect', (options: tls.ConnectionOptions) => {
    assert.equal(options.rejectUnauthorized, true)
    if (!options.socket) assert.equal(options.host, '93.184.216.34')
    return original({
      ...options,
      ca: cert,
      ...(badDNSCert && options.servername === 'dns.google' ? { servername: 'wrong.invalid' } : {}),
      ...(!options.socket ? { host: '127.0.0.1', port: local.port } : {}),
    })
  })
  t.mock.method(http, 'request', (options: http.RequestOptions) => {
    assert.equal(options.hostname, '127.0.0.1')
    assert.equal(options.port, localRelay.port)
    assert.equal(options.method, 'CONNECT')
    return request(options)
  })
  syncBuiltinESMExports()
  const proxyUrl = 'http://127.0.0.1:' + localRelay.port
  for (const proxy of [undefined, proxyUrl]) {
    const send = publicSender(proxy)
    const callback = new URL('https://receiver.invalid/cb')
    const headers = { 'webhook-id': 'msg_verification_1' }
    const timeout = () => AbortSignal.timeout(3000)
    const result = await send(callback, 'one', headers, timeout())
    assert.equal(result.status, 200)
    assert.deepEqual(JSON.parse(result.body!), { challenge: 'echo' })
    const redirected = await send(new URL('/redirect', callback), 'two', headers, timeout())
    assert.equal(redirected.status, 302)
    await assert.rejects(
      send(callback, 'three', headers, timeout(), () => false),
      { code: -32015 },
    )
    await assert.rejects(send(new URL('https://wrong.invalid'), 'four', headers, timeout()), {
      code: 'ERR_TLS_CERT_ALTNAME_INVALID',
    })
    unsafe = true
    await assert.rejects(send(callback, 'five', headers, timeout()), { code: -32015 })
    unsafe = false
  }
  assert.equal(tunnels, 4)
  assert.deepEqual(received, ['one', 'two', 'one', 'two'])
  const fresh = () => publicSender(proxyUrl, 'google-doh')
  const send = fresh()
  const callback = new URL('https://connectors.api.openai.com/private/callback?hidden=1')
  const headers = { 'webhook-id': 'evt_test' }
  const timeout = () => AbortSignal.timeout(3000)
  const queries = dns.lookup as typeof dns.lookup & { mock: { callCount: () => number } }
  const before = queries.mock.callCount()
  await assert.rejects(send(new URL('https://receiver.invalid'), 'forbidden', headers, timeout()))
  assert.equal(addresses.length, 4)
  for (const body of ['event1', 'event2'])
    assert.equal((await send(callback, body, headers, timeout())).status, 200)
  assert.equal(lookups, 1)
  assert.deepEqual(addresses.slice(4), ['dns.google:443', '93.184.216.34:443', '93.184.216.34:443'])
  const uncached = fresh()
  ttl = 0
  await uncached(callback, 'event3', headers, timeout())
  answer = '10.0.0.1'
  await assert.rejects(uncached(callback, 'forbidden', headers, timeout()))
  answer = '93.184.216.34'
  redirect = true
  await assert.rejects(fresh()(callback, 'forbidden', headers, timeout()))
  redirect = false
  badDNSCert = true
  await assert.rejects(fresh()(callback, 'forbidden', headers, timeout()), {
    code: -32015,
    data: { reason: 'dns_failed' },
  })
  assert.deepEqual(addresses.slice(7), [
    'dns.google:443',
    '93.184.216.34:443',
    'dns.google:443',
    'dns.google:443',
    'dns.google:443',
  ])
  assert.equal(queries.mock.callCount(), before)
  rejectConnect = true
  await assert.rejects(publicSender(proxyUrl)(callback, 'no fallback', headers, timeout()), {
    code: -32015,
    data: { reason: 'proxy_failed' },
  })
  await assert.rejects(fresh()(callback, 'no fallback', headers, timeout()), {
    code: -32015,
    data: { reason: 'dns_failed' },
  })
  assert.equal(queries.mock.callCount(), before + 1)
  assert.deepEqual(received.slice(4), ['event1', 'event2', 'event3'])
})
