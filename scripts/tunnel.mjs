import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { request } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const runtimeRef = 'env:OPENAI_API_KEY'
const localId = 'tunnel_' + '2'.repeat(32)
const fail = (msg) => {
  throw new Error(msg)
}
const privateFile = (file) => {
  if (typeof file !== 'string' || file.startsWith('env:')) fail('Expected a credential file path')
  const path = resolve(file)
  const st = lstatSync(path)
  const dir = lstatSync(dirname(path))
  if (
    !st.isFile() ||
    st.nlink !== 1 ||
    st.uid !== process.getuid() ||
    (st.mode & 0o077) !== 0 ||
    st.size < 1 ||
    st.size > 8192 ||
    !dir.isDirectory() ||
    dir.uid !== process.getuid() ||
    (dir.mode & 0o022) !== 0 ||
    /[\r\n\0]/.test(path)
  )
    fail('Require a private, nonempty, single-link owner-only file in an owner-controlled directory')
  return 'file:' + realpathSync(path)
}
export function profileFor({ port, tokenFile, runtimeFile, tunnelId, proxy }) {
  if (!/^[1-9]\d{3,4}$/.test(String(port)) || Number(port) < 1024 || Number(port) > 65535)
    fail('Invalid HTTP port')
  if (!/^tunnel_[a-zA-Z0-9_-]{8,128}$/.test(tunnelId)) fail('Invalid tunnel ID')
  const token = privateFile(tokenFile)
  const runtime = runtimeFile === runtimeRef ? runtimeRef : privateFile(runtimeFile)
  if (runtime === token) fail('Credentials must use separate files')
  const proxyPort = proxy?.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/)?.[1]
  if (proxy !== undefined && (!proxyPort || Number(proxyPort) > 65535 || Number(proxyPort) === Number(port)))
    fail('Only a dedicated HTTP proxy on IPv4 loopback is supported')
  const headers = { 'X-Internal-Auth': token }
  return {
    config_version: 1,
    control_plane: {
      tunnel_id: tunnelId,
      api_key: runtime,
      ...(proxy ? { http_proxy: proxy } : {}),
    },
    mcp: {
      server_urls: [{ channel: 'main', url: 'http://127.0.0.1:' + port + '/mcp' }],
      oauth_discovery: 'disabled',
      extra_headers: headers,
      discovery_extra_headers: headers,
    },
    health: { listen_addr: '127.0.0.1:0' },
    admin_ui: { enabled: false, open_browser: false },
    log: { level: 'warn', format: 'json' },
  }
}
async function rpc(socketPath, id, method, params) {
  const data = JSON.stringify({ jsonrpc: '2.0', id, method, params })
  const req = request({
    socketPath,
    path: '/v1/mcp/' + localId,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-11-25',
    },
    signal: AbortSignal.timeout(8000),
  })
  req.end(data)
  const [res] = await once(req, 'response')
  let raw = ''
  res.setEncoding('utf8')
  for await (const chunk of res) {
    raw += chunk
    if (raw.length > 1024 * 1024) {
      res.destroy()
      fail('MCP response oversized')
    }
  }
  if (res.statusCode !== 200) fail('MCP ' + method + ' HTTP ' + res.statusCode)
  const body =
    raw.startsWith('event:') || raw.startsWith('data:')
      ? raw
          .split('\n')
          .find((s) => s.startsWith('data:'))
          ?.slice(5)
      : raw
  const msg = JSON.parse(body)
  if (msg.id !== id || msg.error || !msg.result || msg.result.isError) fail('MCP ' + method + ' failed')
  return msg.result
}
async function localProbe(child, dir) {
  for (let i = 0; !existsSync(join(dir, 'ready.json')); i++) {
    if (i > 150 || !child.pid || child.exitCode !== null || child.signalCode)
      fail('Local tunnel proxy did not become ready')
    await delay(100)
  }
  const path = join(dir, 'proxy.sock')
  const init = await rpc(path, 3, 'initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'dot-use-dsh-offline-probe', version: '0.6.0' },
  })
  const events = Boolean(init.capabilities?.events)
  const available = events ? (await rpc(path, 4, 'events/list', {})).events : []
  if (!Array.isArray(available)) fail('Invalid event metadata')
  const listing = await rpc(path, 1, 'tools/list', {})
  const tools = listing.tools.map((t) => t.name)
  if (!tools.includes('harness_status')) fail('Missing harness_status')
  const result = await rpc(path, 2, 'tools/call', {
    name: 'harness_status',
    arguments: {},
  })
  if (!result.structuredContent || !result.content?.length) fail('Missing MCP status output')
  return {
    mode: 'offline',
    tools: tools.length,
    harness_status: 'ok',
    events_advertised: events,
    events_listed: available.length,
    hosted: false,
  }
}
function healthOutput(path, credentials) {
  if (path === undefined) return
  if (resolve(path) !== path || basename(path) !== 'health' || /[\x00-\x1f\x7f]/.test(path))
    fail('Expected an absolute tunnel health path ending in /health')
  const dir = dirname(path)
  const initial = lstatSync(dir)
  const directory = () => {
    const st = lstatSync(dir)
    if (!st.isDirectory() || !sameOwnerOnly(initial, st, 0o700) || realpathSync(dir) !== dir)
      fail('Invalid tunnel runtime directory')
  }
  function sameOwnerOnly(expected, st, mode) {
    return (
      st &&
      st.uid === process.getuid() &&
      (st.mode & 0o7777) === mode &&
      st.dev === expected.dev &&
      st.ino === expected.ino
    )
  }
  directory()
  if (credentials.some((ref) => ref.startsWith('file:') && dirname(ref.slice(5)) === dir))
    fail('Tunnel health and credential directories must be separate')
  if (lstatSync(path, { throwIfNoEntry: false })) fail('Tunnel health location already in use')
  let fd, published, stamp
  function ownsFile() {
    const st = lstatSync(path, { throwIfNoEntry: false })
    return (
      st?.isFile() &&
      st.nlink === 1 &&
      sameOwnerOnly(fstatSync(fd), st, 0o600) &&
      fstatSync(fd, { bigint: true }).ctimeNs === stamp
    )
  }
  return {
    publish(url) {
      directory()
      if (fd === undefined) {
        fd = openSync(path, 'wx', 0o600)
        published = url
        writeFileSync(fd, url + '\n')
        stamp = fstatSync(fd, { bigint: true }).ctimeNs
      }
      if (!ownsFile() || published !== url) fail('Tunnel health file changed')
    },
    close() {
      if (fd === undefined) return
      try {
        directory()
        if (ownsFile()) unlinkSync(path)
      } finally {
        closeSync(fd)
      }
    },
  }
}

function healthUrl(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1 || st.uid !== process.getuid() || st.mode & 0o077 || st.size > 80)
      fail('Invalid client health file')
    const url = readFileSync(fd, 'utf8').trim()
    const port = Number(/^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/?$/.exec(url)?.[1])
    if (!(port >= 1024 && port <= 65535)) fail('Invalid client health URL')
    return url
  } finally {
    closeSync(fd)
  }
}

async function checkOnline(child, path, output) {
  let state
  while (child.pid && child.exitCode === null && !child.signalCode) {
    if (lstatSync(path, { throwIfNoEntry: false })) {
      const url = healthUrl(path)
      output?.publish(url)
      const ready = await fetch(new URL('/readyz', url), {
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      }).then(
        (r) => {
          void r.body?.cancel().catch(() => {})
          return r.ok
        },
        () => false,
      )
      if (state !== ready) {
        console.log(JSON.stringify({ mode: 'hosted', ready }))
        state = ready
      }
    }
    await delay(2000, undefined, { ref: false })
  }
}
async function execute(command, client, dir, profile) {
  const auth = profile.control_plane.api_key
  const env = { HOME: dir, PATH: '/usr/bin:/bin' }
  if (auth === runtimeRef) {
    if (!process.env.OPENAI_API_KEY) fail('OPENAI_API_KEY is not provided')
    env.OPENAI_API_KEY = process.env.OPENAI_API_KEY
  }
  const health = join(dir, 'health')
  const outputFile =
    command === 'run'
      ? healthOutput(process.env.DOT_USE_DSH_TUNNEL_HEALTH_FILE, [
          auth,
          profile.mcp.extra_headers['X-Internal-Auth'],
        ])
      : undefined
  const args =
    command === 'probe'
      ? [
          'dev',
          'proxy',
          '--profile-file',
          'tunnel.yaml',
          '--duration',
          '45s',
          '--listen-unix-socket',
          'proxy.sock',
          '--url-file',
          'ready.json',
        ]
      : [
          command,
          '--profile-file',
          'tunnel.yaml',
          ...(command === 'doctor' ? ['--json'] : ['--health.url-file', health]),
        ]
  const child = spawn(resolve(client), args, {
    cwd: dir,
    env,
    stdio: ['ignore', command === 'doctor' ? 'pipe' : 'ignore', 'ignore'],
    timeout: command === 'doctor' ? 30000 : 0,
  })
  const ended = once(child, 'close')
  let output = ''
  child.stdout?.on('data', (c) => {
    output += c
  })
  let stopping = false
  const stop = () => {
    stopping = true
    child.kill('SIGTERM')
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    if (command === 'probe' || command === 'run') {
      const activity = command === 'probe' ? localProbe(child, dir) : checkOnline(child, health, outputFile)
      return await Promise.race([
        activity,
        ended.then(() => {
          if (!stopping) fail('tunnel-client exited before completion')
        }),
      ])
    }
    const [code] = await ended
    const status = JSON.parse(output)
    if (code !== 0 || status.result !== 'ok')
      fail('Doctor failed: ' + (status.failed_checks ?? []).filter((x) => /^[a-z_]+$/.test(x)).join(','))
    return { doctor: 'ok', hosted: false }
  } finally {
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
    if (child.exitCode === null && !child.signalCode) stop()
    const force = setTimeout(() => child.kill('SIGKILL'), 4000)
    try {
      await ended
    } finally {
      clearTimeout(force)
      outputFile?.close()
    }
  }
}
export async function cli(argv) {
  const [command, client, port, tokenFile, tunnelId, runtimeFile, proxy] = argv
  if (
    command === 'probe'
      ? argv.length !== 4
      : !['run', 'doctor'].includes(command) || ![6, 7].includes(argv.length)
  )
    fail(
      'Usage: node scripts/tunnel.mjs probe CLIENT PORT MCP_TOKEN_FILE | doctor/run CLIENT PORT MCP_TOKEN_FILE TUNNEL_ID RUNTIME_REF [LOOPBACK_PROXY]',
    )
  const dir = mkdtempSync('/tmp/dtw-')
  try {
    const fake = join(dir, 'offline')
    if (command === 'probe') writeFileSync(fake, 'local-only-placeholder', { mode: 0o600 })
    const profile = profileFor({
      port,
      tokenFile,
      runtimeFile: runtimeFile ?? fake,
      tunnelId: tunnelId ?? localId,
      proxy,
    })
    writeFileSync(join(dir, 'tunnel.yaml'), JSON.stringify(profile), {
      mode: 0o600,
    })
    return await execute(command, client, dir, profile)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
if (import.meta.main) {
  cli(process.argv.slice(2))
    .then((info) => {
      if (info) console.log(JSON.stringify(info))
    })
    .catch((e) => {
      console.error(
        e instanceof SyntaxError || e.code
          ? 'Tunnel client setup error. Check paths, binary version and local MCP listener.'
          : e.message,
      )
      process.exitCode = 1
    })
}
