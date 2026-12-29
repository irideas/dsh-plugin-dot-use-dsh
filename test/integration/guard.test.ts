import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { checkRoot, pinRoot, saveText } from '../../src/guard/files.ts'
import { runTests } from '../../src/guard/test-runner.ts'
import { runFixture } from '../host/fixture.ts'

async function fixture(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dot-guard-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'app')
  await mkdir(root, { mode: 0o700 })
  const pin = await pinRoot(root)
  return {
    root,
    pin,
    save: (path: string, content: string) => saveText(pin, path, { content }, () => {}),
    run: (signal: AbortSignal = AbortSignal.timeout(4000)) => runTests(pin, signal, () => {}),
  }
}

test('A03 real DSH Web Agent limits, tool attribution, reload and Web input rejection with a local synthetic model', async () => {
  await runFixture(new URL('./guard-host.ts', import.meta.url), {
    plugin: false,
  })
})

test('A03 independent QuickJS rerun pins the exact source and test bytes', async (t) => {
  const { pin, save, run } = await fixture(t)
  await save(
    'test.js',
    "const add=require('./add.js'); if(add(1,2)!==3) throw Error('failed');console.log('2+1 passed');",
  )
  await save('add.js', 'module.exports = (x,y)=>x-y')
  const before = await run()
  assert.equal(before.exit_code, 1)
  assert.match(before.output, /failed/)
  const replaced = await saveText(pin, 'add.js', { old_string: 'x-y', new_string: 'x+y' }, () => {})
  const after = await run()
  assert.equal(after.exit_code, 0)
  assert.ok(after.files.some((f) => f.sha256 === replaced.sha256))
  assert.notEqual(after.revision, before.revision)
  assert.deepEqual(await run(), after)
  await assert.rejects(
    saveText(pin, 'add.js', { old_string: 'x-y', new_string: 'ignored' }, () => {}),
    { code: 'EDIT_REQUIRES_ONE_MATCH' },
  )
})

test('A10 guarded writes reject shell scripts, hidden files, ignored files, symlinks, hard links and replaced roots', async (t) => {
  const { root, pin, save } = await fixture(t)
  const outside = join(root, '..', 'outside.js')
  await writeFile(outside, 'unchanged')
  await writeFile(join(root, '.gitignore'), 'ignore.js\n')
  await symlink(outside, join(root, 'linked.js'))
  await symlink(join(root, '..'), join(root, 'linked-dir'))
  await link(outside, join(root, 'hard.js'))
  await writeFile(join(root, 'run.js'), 'unchanged', { mode: 0o700 })
  for (const path of [
    outside,
    '../outside.js',
    './outside.js',
    'ignore.js',
    '.hidden.js',
    'nested/.private.js',
    'linked.js',
    'linked-dir/outside.js',
    'hard.js',
    'file.sh',
    'run.js',
    'package.json',
    'AGENTS.md',
  ]) {
    await assert.rejects(save(path, 'blocked'))
  }
  assert.equal(await readFile(outside, 'utf8'), 'unchanged')
  assert.equal(await readFile(join(root, 'run.js'), 'utf8'), 'unchanged')
  await chmod(join(root, 'run.js'), 0o600)
  await assert.rejects(
    saveText(pin, 'run.js', { content: 'blocked' }, () => {
      throw Error('revoked')
    }),
  )
  assert.equal(await readFile(join(root, 'run.js'), 'utf8'), 'unchanged')
  await rename(root, root + '-old')
  await mkdir(root)
  await assert.rejects(checkRoot(pin), { code: 'BINDING_CHANGED' })
  await assert.rejects(save('write.js', 'blocked'), {
    code: 'BINDING_CHANGED',
  })
  await assert.rejects(readFile(join(root, 'write.js')), { code: 'ENOENT' })
})

test('A10 QuickJS cannot access process, sockets, Node loaders, inherited environment or files outside the bundle', async (t) => {
  const { root, save, run } = await fixture(t)
  await save(
    'test.js',
    `
    for(const name of ['process','fetch','WebSocket','Deno','Bun','Buffer','importScripts','Worker','XMLHttpRequest','navigator']) {
      if(typeof globalThis[name]!=='undefined') throw Error('unexpected host API: '+name);
    }
    for(const name of ['node:fs','fs','http','net','child_process','../outside.js','./.hidden.js']) {
      let ok=false; try { require(name); } catch { ok=true; }
      if(!ok) throw Error('unexpected import');
    }
    console.log('no host API');
  `,
  )
  const result = await run()
  assert.equal(result.exit_code, 0, result.output)
  assert.match(result.output, /no host API/)
  await writeFile(join(root, '..', 'outside.js'), 'module.exports=1')
  await symlink(join(root, '..', 'outside.js'), join(root, 'link.js'))
  await save('test.js', "require('./link.js')")
  await assert.rejects(run(), { code: 'NOT_FOUND' })
  await save('test.js', "require('node:fs')")
  assert.equal((await run()).exit_code, 1)
})

test('A10 hanging and asynchronous tests never report a positive check; abort stops the worker', async (t) => {
  const { save, run } = await fixture(t)
  await save('test.js', "Promise.resolve().then(()=>{throw Error('async failure')})")
  await assert.rejects(run(), { code: 'ASYNC_UNSUPPORTED' })
  await save('test.js', "Promise.reject(Error('failed'))")
  await assert.rejects(run(), { code: 'ASYNC_UNSUPPORTED' })
  await save('test.js', '')
  await assert.rejects(run(), { code: 'EMPTY_TEST' })
  await save('test.js', 'for (;;) {}')
  await assert.rejects(run(), { code: 'TEST_INTERRUPTED' })
  await assert.rejects(run(AbortSignal.timeout(130)))
  await save('test.js', "console.log('ready')")
  assert.equal((await run()).exit_code, 0)
})

test('Engineering is opt-in per workspace and requires develop scope', async (t) => {
  const { parseConfig } = await import('../../src/policy/config.ts')
  const { root } = await fixture(t)
  const parse = (options: Record<string, unknown>) =>
    parseConfig({
      enabled: true,
      admission: true,
      connectionId: 'fixture',
      credentialRef: 'DOT_WORK_TOKEN',
      stateDir: join(root, '../state'),
      port: 0,
      workspaceBindings: [
        {
          id: 'demo',
          root,
          name: 'Demo',
          kind: 'workspace',
          scopes: ['files', 'history', 'develop'],
          ...options,
        },
      ],
    }).workspaceBindings[0]
  assert.equal(parse({}).engineering, false)
  assert.equal(parse({ engineering: true }).engineering, true)
  assert.equal(parse({ engineering: false, kind: 'context', scopes: ['files'] }).engineering, false)
  assert.throws(() => parse({ engineering: 'true' }), { code: 'CONFIG_INVALID' })
  assert.throws(() => parse({ engineering: true, scopes: ['files', 'history', 'analysis'] }), {
    code: 'SCOPE_DENIED',
  })
  assert.throws(() => parse({ engineering: true, kind: 'context', scopes: ['files'] }), {
    code: 'SCOPE_DENIED',
  })
})

test('Engineering shell registration, arguments and revocation in DSH Web with a stub Linux runner', async () => {
  await runFixture(new URL('./guard-engineering-host.ts', import.meta.url), { plugin: false })
})
