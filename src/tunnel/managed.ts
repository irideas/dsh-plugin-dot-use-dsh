import type { SubprocessHandle, SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { addAbortListener } from 'node:events'
import { constants, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { dirname, isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Data } from '../types.ts'

export type ManagedTunnelOptions = {
  getExecutable: () => Promise<string>
  runDirectory: RunDirectory
  tunnelId: string
  port: number
  token: string
  proxy?: string
  getKey: () => Promise<string>
}

type Attempt = { dir: string; key: string }
type RunDirectory = Readonly<{ path: string; identity: string }>
type State = 'connecting' | 'ready' | 'error' | 'retrying' | 'stopped'
class TunnelFault extends Error {}
const codeOf = (error: unknown) => (error instanceof TunnelFault ? error.message : 'TUNNEL_CLIENT_FAILED')

function privateDirectory(path: string) {
  const st = lstatSync(path, { bigint: true })
  if (
    !st.isDirectory() ||
    Number(st.uid) !== process.getuid?.() ||
    (st.mode & 0o777n) !== 0o700n ||
    realpathSync(path) !== path
  )
    throw new TunnelFault('TUNNEL_CLIENT_UNSAFE_PATH')
  return [st.dev, st.ino, st.birthtimeNs].join(':')
}

function checkDirectory(run: RunDirectory) {
  try {
    privateDirectory(dirname(run.path))
    if (privateDirectory(run.path) === run.identity) return
  } catch {}
  throw new TunnelFault('TUNNEL_CLIENT_UNSAFE_PATH')
}

export function prepareRunDirectory(root: string): RunDirectory {
  privateDirectory(root)
  const path = join(root, 'run')
  if (!lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { mode: 0o700 })
  const run = { path, identity: privateDirectory(path) }
  // A killed host cannot remove its profiles. Never reclaim a live or ambiguous owner's files.
  for (const name of readdirSync(path)) {
    const match = /^dwt-([1-9]\d{0,8})-[A-Za-z0-9]{6}$/.exec(name)
    if (!match) continue
    try {
      process.kill(Number(match[1]), 0)
      continue
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') continue
    }
    const dir = join(path, name)
    try {
      privateDirectory(dir)
      for (const file of ['mcp', 'runtime', 'tunnel.yaml', 'health']) {
        const target = join(dir, file)
        const st = lstatSync(target, { throwIfNoEntry: false })
        if (st?.isFile() && st.nlink === 1 && st.uid === process.getuid?.()) unlinkSync(target)
      }
      if (!readdirSync(dir).length) rmdirSync(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return run
}

async function interruptible<T>(operation: Promise<T>, signal: AbortSignal) {
  const { promise, reject } = Promise.withResolvers<never>()
  using _ = addAbortListener(signal, () => reject(new TunnelFault('TUNNEL_TIMEOUT')))
  return await Promise.race([operation, promise])
}

async function withProfile<T>(
  opts: ManagedTunnelOptions,
  signal: AbortSignal,
  use: (attempt: Attempt) => Promise<T>,
) {
  if (typeof opts.token !== 'string' || !/^[!-~]{32,512}$/.test(opts.token))
    throw new TunnelFault('TUNNEL_CONFIG_INVALID')
  const key = await interruptible(
    Promise.resolve().then(opts.getKey),
    AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  ).catch(() => undefined)
  if (
    typeof key !== 'string' ||
    !/^[!-~]{1,8192}$/.test(key) ||
    /^sk-admin-/i.test(key) ||
    key === opts.token
  )
    throw new TunnelFault('TUNNEL_KEY_UNAVAILABLE')
  signal.throwIfAborted()
  checkDirectory(opts.runDirectory)
  const dir = await mkdtemp(join(opts.runDirectory.path, 'dwt-' + process.pid + '-'))
  const identity = privateDirectory(dir)
  try {
    const tokenFile = join(dir, 'mcp')
    const runtimeFile = join(dir, 'runtime')
    const options = { flag: 'wx', mode: 0o600 }
    await writeFile(tokenFile, opts.token, options)
    await writeFile(runtimeFile, key, options)
    const launcher = '../../scripts/tunnel.mjs'
    const { profileFor } = await import(launcher)
    let profile: Data
    try {
      profile = profileFor({
        port: opts.port,
        tunnelId: opts.tunnelId,
        proxy: opts.proxy,
        tokenFile,
        runtimeFile,
      })
    } catch {
      throw new TunnelFault('TUNNEL_CONFIG_INVALID')
    }
    await writeFile(join(dir, 'tunnel.yaml'), JSON.stringify(profile), options)
    signal.throwIfAborted()
    return await use({ dir, key })
  } finally {
    checkDirectory(opts.runDirectory)
    if (privateDirectory(dir) !== identity) throw new TunnelFault('TUNNEL_CLIENT_UNSAFE_PATH')
    await rm(dir, { recursive: true, force: true })
  }
}

function environment(dir: string) {
  // DSH 0.2.2 merges explicit env over its scrubbed parent. Undefined removes inherited values.
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.keys(process.env).map((k) => [k, undefined]))
  for (const k of ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']) {
    env[k] = undefined
    env[k.toUpperCase()] = undefined
  }
  return { ...env, HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: dir } as NodeJS.ProcessEnv
}

async function ready(dir: string, signal: AbortSignal) {
  await using file = await open(
    join(dir, 'health'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((err) => {
    if (err.code !== 'ENOENT') throw new TunnelFault('TUNNEL_HEALTH_INVALID')
    return undefined
  })
  if (!file) return false
  const st = await file.stat()
  if (!st.isFile() || st.uid !== process.getuid?.() || st.nlink !== 1 || st.mode & 0o077 || st.size > 80)
    throw new TunnelFault('TUNNEL_HEALTH_INVALID')
  if (!st.size) return false
  const url = (await file.readFile('utf8')).trim()
  const port = Number(/^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/?$/.exec(url)?.[1])
  if (!(port >= 1024 && port <= 65535)) throw new TunnelFault('TUNNEL_HEALTH_INVALID')
  return new Promise<boolean>((resolve) => {
    const req = get(
      {
        host: '127.0.0.1',
        port,
        path: '/readyz',
        agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      },
      (res) => {
        resolve(res.statusCode === 200)
        res.destroy()
      },
    )
    req.once('error', () => resolve(false))
  })
}

async function terminate(child: SubprocessHandle) {
  try {
    child.terminate()
    const deadline = AbortSignal.timeout(8500)
    if (await interruptible(child.waitForExit(deadline), deadline)) return
  } catch {}
  throw new TunnelFault('TUNNEL_STOP_UNCONFIRMED')
}

function lookupCode(status: unknown) {
  switch (status) {
    case 401:
      return 'TUNNEL_KEY_INVALID'
    case 403:
      return 'TUNNEL_ACCESS_DENIED'
    case 404:
      return 'TUNNEL_NOT_FOUND'
    case 429:
      return 'TUNNEL_RATE_LIMITED'
    default:
      return 'TUNNEL_LOOKUP_FAILED'
  }
}

export class ManagedTunnel {
  #opts: ManagedTunnelOptions
  #ctx: Data
  #state: State = 'stopped'
  #code?: string
  #attempt = 0
  #retryAt?: number
  #run?: { controller: AbortController; task: Promise<void> }
  #checking?: { controller: AbortController; task: Promise<Data> }

  constructor(ctx: Data, opts: ManagedTunnelOptions) {
    this.#ctx = ctx
    this.#opts = { ...opts }
  }
  status(): Data {
    return {
      state: this.#state,
      ready: this.#state === 'ready',
      code: this.#code,
      attempt: this.#attempt,
      retry_in_ms: this.#retryAt ? Math.max(0, this.#retryAt - Date.now()) : undefined,
    }
  }
  start() {
    if (this.#run || this.#code === 'TUNNEL_STOP_UNCONFIRMED') return
    const controller = new AbortController()
    this.#attempt = 0
    const task = this.#supervise(controller.signal).finally(() => {
      this.#run = undefined
    })
    this.#run = { controller, task }
  }
  async stop() {
    const running = this.#run,
      checking = this.#checking
    running?.controller.abort()
    checking?.controller.abort()
    await Promise.all([running?.task, checking?.task])
    if (this.#code === 'TUNNEL_STOP_UNCONFIRMED') throw new TunnelFault(this.#code)
    if (!this.#run) this.#set('stopped')
  }
  #set(state: State, code?: string, retry?: number) {
    this.#state = state
    this.#code = code
    this.#retryAt = retry ? Date.now() + retry : undefined
  }
  async #spawn(kind: 'doctor' | 'run' | 'lookup', { dir, key }: Attempt, signal: AbortSignal) {
    signal.throwIfAborted()
    const provider: SubprocessRuntime = this.#ctx.subprocess
    if (!provider?.spawn) throw new TunnelFault('TUNNEL_SUBPROCESS_UNAVAILABLE')
    const { tunnelId, proxy, runDirectory } = this.#opts
    const executable = await this.#opts.getExecutable().catch(() => {
      throw new TunnelFault('TUNNEL_CLIENT_UNTRUSTED')
    })
    if (!isAbsolute(executable)) throw new TunnelFault('TUNNEL_CLIENT_UNTRUSTED')
    checkDirectory(runDirectory)
    signal.throwIfAborted()
    const argv =
      kind === 'lookup'
        ? [executable, 'admin', '--json', 'tunnels', 'get', tunnelId]
        : [
            executable,
            kind,
            '--profile-file',
            'tunnel.yaml',
            ...(kind === 'doctor' ? ['--json'] : ['--health.url-file', join(dir, 'health')]),
          ]
    const env = environment(dir)
    if (kind === 'lookup') {
      // v0.0.23's read-only admin get interprets file: as literal key material.
      env.CONTROL_PLANE_API_KEY = key
      if (proxy) env.HTTPS_PROXY = proxy
    }
    return provider.spawn({
      argv,
      cwd: dir,
      env,
      graceMs: 3000,
      signal,
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: kind === 'run' ? 4096 : 65536 },
        stderr: { maxBytes: 4096 },
      },
    })
  }
  async #supervise(signal: AbortSignal) {
    let retry = 1000
    while (!signal.aborted) {
      this.#attempt++
      this.#set('connecting')
      try {
        await withProfile(this.#opts, signal, async (attempt) => {
          const child = await this.#spawn('run', attempt, signal)
          const exited = new AbortController()
          const done = () => exited.abort()
          void child.done.then(done, done)
          const active = AbortSignal.any([signal, exited.signal])
          let unavailable = Date.now()
          try {
            while (!active.aborted) {
              const online = await ready(attempt.dir, active)
              if (active.aborted) break
              if (online) {
                this.#set('ready')
                retry = 1000
                unavailable = Date.now()
              } else {
                this.#set('connecting', 'TUNNEL_NOT_READY')
                if (Date.now() - unavailable >= 60000) throw new TunnelFault('TUNNEL_READY_TIMEOUT')
              }
              await delay(online ? 2000 : 500, undefined, { signal: active }).catch(() => {})
            }
            if (!signal.aborted) throw new TunnelFault('TUNNEL_CLIENT_EXITED')
          } finally {
            await terminate(child)
          }
        })
      } catch (error) {
        const code = codeOf(error)
        if (
          code === 'TUNNEL_STOP_UNCONFIRMED' ||
          (!signal.aborted &&
            [
              'TUNNEL_CONFIG_INVALID',
              'TUNNEL_KEY_UNAVAILABLE',
              'TUNNEL_SUBPROCESS_UNAVAILABLE',
              'TUNNEL_HEALTH_INVALID',
              'TUNNEL_CLIENT_UNSAFE_PATH',
              'TUNNEL_CLIENT_UNTRUSTED',
            ].includes(code))
        ) {
          this.#set('error', code)
          return
        }
        if (signal.aborted) return
        this.#set('retrying', code, retry)
        await delay(retry, undefined, { signal }).catch(() => {})
        retry = Math.min(60000, retry * 2)
      }
    }
  }
  async #probe(kind: 'doctor' | 'lookup', attempt: Attempt, signal: AbortSignal) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
    const child = await this.#spawn(kind, attempt, deadline)
    try {
      const outcome = await interruptible(child.done, deadline)
      const output = child.collected.stdout?.readFrom(0)
      let info: Data = {}
      try {
        if (output && !output.lossy) info = JSON.parse(output.text) ?? {}
      } catch {}
      if (kind === 'doctor')
        return outcome.exitCode === 0 && info.result === 'ok' ? undefined : 'TUNNEL_DOCTOR_FAILED'
      return outcome.exitCode === 0 && info.id === this.#opts.tunnelId
        ? undefined
        : lookupCode(info.error?.status_code)
    } finally {
      await terminate(child)
    }
  }
  check(): Promise<Data> {
    if (this.#checking) return this.#checking.task
    const controller = new AbortController()
    let doctor = false,
      readable = false
    const task = withProfile(this.#opts, controller.signal, async (attempt) => {
      const local = await this.#probe('doctor', attempt, controller.signal)
      doctor = !local
      const remote = await this.#probe('lookup', attempt, controller.signal)
      readable = !remote
      return remote ?? local
    })
      .catch(codeOf)
      .then((code) => ({
        state: this.#state,
        ok: doctor && readable,
        doctor,
        readable,
        code: controller.signal.aborted ? 'TUNNEL_CANCELLED' : code,
      }))
      .finally(() => {
        this.#checking = undefined
      })
    this.#checking = { controller, task }
    return task
  }
}
