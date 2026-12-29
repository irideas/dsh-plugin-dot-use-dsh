import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { mkdir, writeFile, readFile, symlink } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { channel } from 'node:diagnostics_channel'
import { startModel } from './model.ts'

if (process.env.DOT_FIXTURE_EVENT_HOST)
  channel('dot-work-with-dsh.events.rejected-host').subscribe((host) =>
    process.send?.({ rejectedHost: host }),
  )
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
const credentials = process.env.DOT_WORK_TOKEN!
const bootModule = '@deepseek-ai/dsh/lib/profile-boot.js'
const { runProfile }: typeof import('@deepseek-ai/dsh/lib/types/profile-boot.js') = await import(bootModule)
const { loadLayeredEnv } = await import('@deepseek-ai/dsh-app-boot')
const engineering = new URL(scenario).searchParams.get('engineering') === '1'
const { server, requests, baseURL } = engineering
  ? await (await import(scenario)).startEngineeringModel()
  : await startModel()
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = (socket.address() as AddressInfo).port
socket.close()
await once(socket, 'close')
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
    assert.equal(name, 'dot-work-with-dsh')
    manifest.dependencies[name] = version
    manifest.dsh.profile.bundles.push(name)
    await mkdir(join(profile, 'node_modules'), { recursive: true })
    await symlink(pkg, join(profile, 'node_modules', name), 'dir')
    await writeFile(join(profile, 'package.json'), JSON.stringify(manifest))
  }
  if (stage === 'plugin' || stage === 'restart') {
    const cfg = {
      enabled: true,
      ...(process.env.DOT_FIXTURE_EVENT_HOST
        ? {
            events: {
              mode: 'probe',
              callbackHosts: process.env.DOT_FIXTURE_EVENT_HOST.split(','),
              ...(process.env.DOT_FIXTURE_EVENT_PROXY ? { proxy: process.env.DOT_FIXTURE_EVENT_PROXY } : {}),
              keyRef: 'DOT_WORK_EVENT_KEY',
            },
          }
        : {}),
      admission: true,
      stateDir: join(base, 'state'),
      port,
      credentialRef: 'DOT_WORK_TOKEN',
      connectionId: 'dot-test',
      workspaceBindings: [
        {
          id: workspaceId,
          root,
          name: 'Demo',
          kind: 'workspace',
          scopes: ['history', 'files', 'analysis', 'develop'],
          agentPreset: 'dot-work-guard',
          ...(engineering ? { engineering: true } : {}),
        },
      ],
    }
    await writeFile(process.env.DOT_WORK_CONFIG!, JSON.stringify(cfg), { mode: 0o600 })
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
    if (stage === 'plugin' || stage === 'restart') {
      assert(ctx.get('profileContext')?.startedBundles.includes('dot-work-with-dsh'))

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
      for (let attempt = 0; attempt < 40; attempt++) {
        const status = await fetch('http://127.0.0.1:' + port + '/mcp', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(1000),
        }).catch(() => null)
        await status?.body?.cancel()
        if (status?.status === 401) break
        await new Promise((r) => setTimeout(r, 75))
      }
    }
    const { fixtureScenario } = await import(scenario)
    await fixtureScenario({
      stage,
      ctx,
      workspaceId: workspaceId!,
      root,
      requests,
      endpoint: `http://127.0.0.1:${port}/mcp`,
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
