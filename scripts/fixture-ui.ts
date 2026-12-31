import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import {
  copyFile,
  mkdtemp,
  mkdtempDisposable,
  mkdir,
  readFile,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, delimiter, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { projectRoot } from '../test/host/fixture.ts'
import { exerciseUI } from '../test/host/ui-scenario.ts'

const { values: args } = parseArgs({
  options: {
    package: { type: 'string' },
    playwright: { type: 'string' },
    chromium: { type: 'string' },
    pnpm: { type: 'string' },
    output: { type: 'string' },
    help: { type: 'boolean' },
  },
})
if (args.help) {
  console.log(
    'node scripts/fixture-ui.ts [--package FILE.tgz] [--playwright /path/to/playwright-core/index.mjs] [--pnpm /path/to/pnpm] [--chromium /path/to/chromium] [--output NEW_DIR]',
  )
  console.log(
    'Requires Chromium. Install the matching headless shell with npx playwright-core install chromium --only-shell or use --chromium.',
  )
  process.exit()
}
const pwModule = args.playwright ? pathToFileURL(await realpath(args.playwright)).href : 'playwright-core'
const { chromium } = await import(pwModule)
const base = await realpath(tmpdir())
await using tmp = await mkdtempDisposable(join(base, 'dot-ui-'))
const cwd = tmp.path
const home = join(cwd, 'home')
const dshHome = join(cwd, 'dsh-home')
const bin = join(cwd, 'bin')
const output = args.output ? resolve(args.output) : await mkdtemp(join(base, 'dot-ui-evidence-'))
if (args.output) await mkdir(output, { mode: 0o700 })
for (const dir of [bin, home, dshHome]) await mkdir(dir, { mode: 0o700 })
if (args.pnpm) await symlink(await realpath(args.pnpm), join(bin, 'pnpm'))
const path = [
  bin,
  join(projectRoot, 'node_modules/.bin'),
  dirname(process.execPath),
  '/usr/bin',
  '/bin',
].join(delimiter)
const env = {
  PATH: path,
  HOME: home,
  DSH_HOME: dshHome,
  TMPDIR: cwd,
  TMP: cwd,
  TEMP: cwd,
  LANG: 'en_US.UTF-8',
  TZ: 'UTC',
  DSH_TELEMETRY_DISABLED: '1',
  COREPACK_ENABLE_NETWORK: '0',
  npm_config_update_notifier: 'false',
}
const dsh = join(projectRoot, 'node_modules/.bin/dsh')
const name = 'dot-use-dsh'
const pkg = join(cwd, 'test-package.tgz')
if (args.package) await copyFile(await realpath(args.package), pkg)
else {
  const file = execFileSync(
    'npm',
    ['pack', '--offline', '--ignore-scripts', '--pack-destination', cwd, '--silent'],
    {
      env,
      cwd: projectRoot,
      encoding: 'utf8',
    },
  ).trim()
  await copyFile(join(cwd, file), pkg)
}
const digest = createHash('sha256')
  .update(await readFile(pkg))
  .digest('hex')
console.log('UI fixture artifact SHA-256', digest)
console.log('UI evidence', output)
const dshCommand = (...cmd: string[]) =>
  execFileSync(process.execPath, [dsh, ...cmd], { cwd: home, env, encoding: 'utf8', timeout: 120000 })
assert.equal(dshCommand('--version').trim(), '0.2.2-rc.5')
console.log(
  'pnpm',
  execFileSync('pnpm', ['--version'], { cwd, env, encoding: 'utf8', timeout: 10000 }).trim(),
)
async function verifyInstalled(expected: boolean) {
  const p = JSON.parse(await readFile(join(dshHome, 'profiles/web/package.json'), 'utf8'))
  assert.equal(Boolean(p.dependencies?.[name]), expected)
  assert.equal(p.dsh.profile.bundles.filter((n: string) => n === name).length, expected ? 1 : 0)
  assert.equal(dshCommand('--profile', 'web', '--dump-config').includes(name), expected)
}
// DSH 0.2.2-rc.5 asks the OS for the real user's Documents path on first use, even with a private HOME.
const patch = join(cwd, 'isolated-documents.yml')
await writeFile(
  patch,
  JSON.stringify([{ id: 'workspace-controller', config: { documentsDirectory: home } }]),
  { mode: 0o600 },
)
const key = 'sk-fixture-' + randomBytes(32).toString('hex')
async function exercise() {
  const runtimeEnv = {
    ...env,
    SSH_CONNECTION: '127.0.0.1 51001 127.0.0.1 22',
    DOT_USE_DSH_TUNNEL_PROXY: 'http://127.0.0.1:8181',
    NODE_USE_ENV_PROXY: '1',
    HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1',
    NO_PROXY: '127.0.0.1,localhost',
  }
  const child = spawn(
    process.execPath,
    [dsh, '--profile', 'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'],
    {
      cwd: home,
      env: runtimeEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const closed = once(child, 'close')
  let log = ''
  let leaked = false
  const keep = (chunk: Buffer) => {
    log = (log + chunk.toString()).slice(-512000)
    leaked ||= log.includes(key)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const stop = () => child.kill('SIGTERM')
  process.on('exit', stop)
  try {
    const url = await new Promise<string>((ok, fail) => {
      const timer = setTimeout(() => fail(Error('DSH startup timeout')), 45000)
      const check = () => {
        const login = log.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+)\r?\n/)
        if (login) {
          clearTimeout(timer)
          child.stdout.off('data', check)
          ok(login[1])
        }
      }
      child.stdout.on('data', check)
      closed.then(() => {
        clearTimeout(timer)
        fail(Error('DSH exited before startup'))
      })
    })
    const origin = new URL(url).origin
    assert.equal((await fetch(origin, { redirect: 'manual' })).status, 401)
    const browser = await chromium.launch({
      headless: true,
      env: runtimeEnv,
      ...(args.chromium ? { executablePath: await realpath(args.chromium) } : {}),
    })
    try {
      console.log('Chromium', browser.version())
      const context = await browser.newContext({
        locale: 'zh-CN',
        viewport: { width: 1440, height: 1000 },
        serviceWorkers: 'block',
      })
      await context.route(
        (url: URL) => url.origin !== origin,
        (route: any) => route.abort(),
      )
      const page = await context.newPage()
      page.setDefaultTimeout(15000)
      const errors: string[] = []
      page.on('pageerror', (error: Error) => errors.push(error.message))
      page.on('console', (msg: any) => {
        if (msg.text().includes(key)) errors.push('Console exposed test key')
      })
      page.on('websocket', (ws: any) =>
        ws.on('framereceived', (event: any) => {
          if (event.payload.toString().includes(key)) errors.push('RPC disclosed test key')
        }),
      )
      await page.goto(url)
      await page.waitForURL(origin + '/')
      await exerciseUI(page, output, key, dshHome)
      assert.equal(errors.length, 0, 'Unexpected browser exceptions or unredacted data')
    } finally {
      await browser.close()
    }
  } catch (err) {
    const message = (err instanceof Error ? (err.stack ?? err.message) : String(err))
      .replace(/https?:\/\/\S+/g, '[url]')
      .replaceAll(key, '[redacted]')
      .slice(0, 1800)
    const failures = log
      .split('\n')
      .filter((x) => /error|failed|refused/i.test(x))
      .slice(-5)
      .join('\n')
    throw Error(
      message +
        '\n' +
        failures
          .replace(/https?:\/\/\S+/g, '[url]')
          .replaceAll(key, '[redacted]')
          .slice(-750),
    )
  } finally {
    process.off('exit', stop)
    stop()
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
    try {
      await closed
    } finally {
      clearTimeout(timer)
    }
    assert.ok(!leaked, 'Host logs exposed test key')
  }
}
dshCommand('plugin', '--profile', 'web', 'add', pkg)
try {
  await verifyInstalled(true)
  console.log('DSH CLI add OK')
  await exercise()
} finally {
  dshCommand('plugin', '--profile', 'web', 'remove', name)
  await verifyInstalled(false)
  console.log('DSH CLI remove OK')
}
