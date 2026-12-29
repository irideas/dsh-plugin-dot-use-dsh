import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { Events } from '../../src/events/index.ts'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eventProxyPort, parseDnsResponse } from '../../src/events/google-doh.ts'
import { isPublic, publicSender } from '../../src/events/webhook.ts'
import { parseConfig } from '../../src/policy/config.ts'

const host = 'connectors.api.openai.com'
const alias = 'example.invalid'
const question = { name: host + '.', type: 1 }
const cname = { name: host + '.', type: 5, TTL: 60, data: alias + '.' }
const addr = { type: 1, name: alias, TTL: 120, data: '93.184.216.34' }
const Answer = [cname, addr]
const response = { Status: 0, TC: false, Question: [question], Answer }
const parse = (v: unknown) => parseDnsResponse(v, isPublic)

test('DoH requires an explicit loopback proxy, exact domain and probe mode', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dw-dns-test-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'workspace'))
  const events = {
    mode: 'probe',
    callbackHosts: [host],
    proxy: 'http://127.0.0.1:3030',
    keyRef: 'DOT_WORK_EVENTS',
    dns: 'google-doh',
  }
  const config = {
    enabled: true,
    admission: false,
    stateDir: join(root, 'state'),
    port: 0,
    connectionId: 'private',
    credentialRef: 'DOT_WORK_MCP',
    workspaceBindings: [
      { id: 'ws', root: join(root, 'workspace'), name: 'fixture', kind: 'context', scopes: ['files'] },
    ],
  }
  assert.deepEqual(parseConfig({ ...config, events }).events, events)
  for (const patch of [
    { proxy: undefined },
    { mode: 'internal' },
    { dns: 'other' },
    { callbackHosts: [host, alias] },
    { callbackHosts: [alias] },
  ]) {
    assert.throws(() => parseConfig({ ...config, events: { ...events, ...patch } }), {
      code: 'CONFIG_INVALID',
    })
  }
  assert.throws(() => publicSender(undefined, 'google-doh'))
  const direct = { ...events, proxy: undefined, dns: undefined }
  assert.equal(parseConfig({ ...config, events: direct }).events?.proxy, undefined)
  for (const port of [1, 80, 8080, 18000, 65535]) {
    const proxy = 'http://127.0.0.1:' + port
    assert.equal(eventProxyPort(proxy), port)
    for (const dns of [undefined, 'google-doh'] as const) {
      assert.equal(parseConfig({ ...config, events: { ...events, proxy, dns } }).events?.proxy, proxy)
      assert.doesNotThrow(() => publicSender(proxy, dns))
    }
  }
  for (const proxy of [
    '',
    'http://127.0.0.1',
    'https://127.0.0.1:8000',
    'http://localhost:8080',
    'http://[::1]:8000',
    'http://10.0.0.1:8000',
    'http://proxy.invalid:8000',
    'http://8.8.8.8:8000',
    'http://127.1:8000',
    'http://127.0.0.1:8080@proxy.invalid',
    'http://user:pass@127.0.0.1:8000',
    'http://2130706433:8000',
    ...[
      '0',
      '080',
      '65536',
      '900000',
      '+99',
      '8080/',
      '8080/api',
      '8080?x',
      '8080#fragment',
      '8080\n',
      '8080\t',
      '8080 ',
      '8080.5',
    ].map((suffix) => 'http://127.0.0.1:' + suffix),
  ]) {
    for (const dns of [undefined, 'google-doh'] as const) {
      assert.throws(() => parseConfig({ ...config, events: { ...events, proxy, dns } }), {
        code: 'CONFIG_INVALID',
      })
      assert.throws(() => publicSender(proxy, dns), { code: -32015 })
    }
  }
})

test('DoH limits cache lifetime, validates questions, CNAME chain and all addresses', () => {
  assert.equal(parse(response).ttl, 30)
  assert.equal(parse({ ...response, Answer: [addr, { ...cname, TTL: 2 }] }).ttl, 2)
  assert.deepEqual(parse({ ...response, Answer: [{ ...addr, name: host, TTL: 0 }] }), {
    ttl: 0,
    ips: [{ address: addr.data, family: 4 }],
  })
  for (const patch of [
    { TC: true },
    { Status: 3 },
    { Question: [] },
    { Question: [{ name: alias, type: 1 }] },
    { Question: [{ name: host, type: 28 }] },
    { Answer: [] },
    { Answer: [addr] },
    { Answer: [cname] },
    { Answer: [cname, { ...addr, name: host }] },
    { Answer: [...Answer, { ...addr, data: '127.0.0.1' }] },
    { Answer: [...Answer, { ...addr, data: '0.0.0.0' }] },
    { Answer: [...Answer, { ...addr, data: '::1' }] },
    { Answer: [...Answer, { ...addr, type: 28 }] },
    { Answer: [cname, { ...cname, name: alias, data: host }, { ...addr, name: host }] },
    { Answer: [...Answer, { ...cname, name: 'different.invalid' }] },
  ]) {
    assert.throws(() => parse({ ...response, ...patch }), /DNS_UNAVAILABLE/)
  }
})

test('event adapters cannot bypass proxy policy or widen the DoH callback scope', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const policy = {
    mode: 'probe' as const,
    callbackHosts: [host],
    key: Buffer.alloc(32),
    authorize: () => true,
  }
  const adapter = { send: async () => ({ status: 204 }) }
  const proxy = 'http://127.0.0.1:3128'
  const dns = 'google-doh' as const
  for (const patch of [
    { proxy: 'http://127.0.0.1:3128/' },
    { proxy: 'http://proxy.invalid:3128' },
    { proxy, dns, callbackHosts: [alias] },
    { proxy, dns, callbackHosts: [host, alias] },
    { proxy, mode: 'internal' as const },
    { dns },
  ]) {
    assert.throws(() => new Events(db, { ...policy, ...patch }, adapter), /Invalid event probe configuration/)
  }
  new Events(db, { ...policy, proxy, dns }, adapter).close()
})
