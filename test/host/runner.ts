import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { mkdir, writeFile, readFile, symlink } from 'node:fs/promises'
import { Server } from 'node:http'
import { channel } from 'node:diagnostics_channel'
import { startModel } from './model.ts'

if (process.env.DOT_FIXTURE_EVENT_HOST)
  channel('dot-use-dsh.events.rejected-host').subscribe((host) => process.send?.({ rejectedHost: host }))
const [stage, scenario] = process.argv.slice(2)
assert(
  process.send &&
    process.env.DOT_FIXTURE_PACKAGE &&
    ['register', 'plugin', 'bare', 'resume', 'restart'].includes(stage),
)
const home = process.env.HOME!
const dshHome = process.env.DSH_HOME!
const base = dirname(home)
assert(base === dirname(dshHome) && home === process.cwd() && base.includes('dot-dsh-web-'))
const root = join(home, 'calculator')
const profile = join(dshHome, 'profiles/web')
const binding = join(base, 'binding.json')
const credentials = process.env.DOT_USE_DSH_TOKEN!
const bootModule = '@deepseek-ai/dsh/lib/profile-boot.js'
const { runProfile }: typeof import('@deepseek-ai/dsh/lib/types/profile-boot.js') = await import(bootModule)
const { loadLayeredEnv } = await import('@deepseek-ai/dsh-app-boot')
const engineering = new URL(scenario).searchParams.get('engineering') === '1'
const { server, requests, baseURL } = engineering
  ? await (await import(scenario)).startEngineeringModel()
  : await startModel()
const listeners = channel('tracing:net.server.listen:asyncEnd')
const mcpReady = Promise.withResolvers<string>()
let probeFailure: unknown
function listening(message: unknown) {
  const { server } = message as { server: Server }
  if (!(server instanceof Server)) return
  const address = server.address()
  if (!address || typeof address === 'string' || address.address !== '127.0.0.1') return
  const url = `http://127.0.0.1:${address.port}/mcp`
  void fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000) })
    .then(async (res) => {
      if (res.status !== 401) return res.body?.cancel()
      const body = await res.json()
      if (body.jsonrpc === '2.0' && body.error?.code === -32001 && server.listening) mcpReady.resolve(url)
    })
    .catch((error) => {
      probeFailure = error
    })
}
const withPlugin = stage === 'plugin' || stage === 'restart'
let workspaceId: string
if (stage === 'register' || stage === 'bare') {
  await mkdir(root, { mode: 0o700 })
  await writeFile(join(root, 'calculator.js'), 'function add(a,b){return a-b}\nmodule.exports={add}\n')
  await writeFile(
    join(root, 'test.js'),
    "const {add}=require('./calculator.js')\nif(add(4,2)!==6) throw Error('sum failure')\n",
  )
} else {
  workspaceId = JSON.parse(await readFile(binding, 'utf8')).id
  if (stage === 'plugin') {
    const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
    const pkg = process.env.DOT_FIXTURE_PACKAGE
    const { name, version } = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
    assert.equal(name, 'dot-use-dsh')
    manifest.dependencies[name] = version
    manifest.dsh.profile.bundles.push(name)
    await mkdir(join(profile, 'node_modules'), { recursive: true })
    await symlink(pkg, join(profile, 'node_modules', name), 'dir')
    await writeFile(join(profile, 'package.json'), JSON.stringify(manifest))
  }
  if (withPlugin) {
    const cfg = {
      enabled: true,
      ...(process.env.DOT_FIXTURE_EVENT_HOST
        ? {
            events: {
              mode: 'probe',
              callbackHosts: process.env.DOT_FIXTURE_EVENT_HOST.split(','),
              ...(process.env.DOT_FIXTURE_EVENT_PROXY ? { proxy: process.env.DOT_FIXTURE_EVENT_PROXY } : {}),
              keyRef: 'DOT_USE_DSH_EVENT_KEY',
            },
          }
        : {}),
      admission: true,
      stateDir: join(base, 'state'),
      port: 0,
      credentialRef: 'DOT_USE_DSH_TOKEN',
      connectionId: 'dot-test',
      workspaceBindings: [
        {
          id: workspaceId,
          root,
          name: 'Demo',
          kind: 'workspace',
          agentPreset: 'dot-work-guard',
          ...(engineering ? { engineering: true } : {}),
        },
      ],
    }
    await writeFile(process.env.DOT_USE_DSH_CONFIG!, JSON.stringify(cfg), { mode: 0o600 })
  }
}
const modelPatch = join(base, 'models.yml')
const selected = process.env.FIXTURE_LIVE_MODEL
const models = (selected ? [selected] : ['fixture-default', 'fixture-alt']).map((id) => ({
  id,
  name: id,
  input: ['text'],
  contextWindow: 128000,
  reasoningEfforts: { medium: 'medium', high: 'high' },
}))
await writeFile(
  modelPatch,
  JSON.stringify([
    { id: 'session-title-llm', disabled: true },
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          fixture: {
            baseURL: selected ? process.env.FIXTURE_BASE_URL : baseURL,
            api: selected ? 'openai-responses' : 'openai-completions',
            apiKeyEnv: 'FIXTURE_API_KEY',
            models,
            ...(selected ? {} : { compat: { supportsReasoningEffort: true } }),
            retryPolicy: { mode: 'normal', maxRetries: 0 },
          },
        },
      },
    },
    {
      id: 'agent-default-model',
      config: { provider: 'fixture', model: selected ?? 'fixture-default', reasoningEffort: 'medium' },
    },
  ]),
)
let runtime
try {
  if (withPlugin) listeners.subscribe(listening)
  runtime = await runProfile({
    environment: loadLayeredEnv('dsh'),
    profile: 'web',
    patchFiles: [modelPatch],
    args: ['--no-open', '--host', '127.0.0.1', '--port', '0'],
  })
  const ctx = runtime.ctx
  const registry = ctx.get('workspaceRegistry')
  assert(registry)
  if (stage === 'register' || stage === 'bare') {
    const workspace = await registry.create(root, 'Demo')
    workspaceId = workspace.id
    assert.equal(typeof workspaceId, 'string')
    await writeFile(binding, JSON.stringify({ id: workspaceId }))
  }
  if (stage !== 'register') {
    let endpoint: string | undefined
    if (withPlugin) {
      assert(ctx.get('profileContext')?.startedBundles.includes('dot-use-dsh'))

      for (const name of [
        'sessionController',
        'agents',
        'sessions',
        'sessionQuery',
        'workspaceRegistry',
        'llm',
        'agentPresets',
        'permissionPresets',
        'typert',
        'typertGateway',
        'workingDirectory',
        'tools',
      ])
        assert(ctx.get(name), name)
      const timeout = setTimeout(
        () =>
          mcpReady.reject(new Error('Fixture MCP did not return the expected 401', { cause: probeFailure })),
        10000,
      )
      try {
        endpoint = await mcpReady.promise
      } finally {
        clearTimeout(timeout)
        listeners.unsubscribe(listening)
      }
    }
    const { fixtureScenario } = await import(scenario)
    await fixtureScenario({
      stage,
      ctx,
      workspaceId: workspaceId!,
      root,
      requests,
      endpoint,
      token: credentials,
      dshHome,
    })
  }
  await runtime.shutdown.shutdown(0)
  if (process.connected)
    process.send!('passed', () => {
      if (process.connected) process.disconnect()
    })
} catch (error) {
  console.error(error)
  await runtime?.shutdown.shutdown(1)
  process.exitCode = 1
} finally {
  server.closeAllConnections()
  server.close()
}
