import { randomBytes } from 'node:crypto'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { parseConfig } from '../dist/policy/config.js'

const { values: args } = parseArgs({
  options: {
    dir: { type: 'string' },
    workspace: { type: 'string' },
    id: { type: 'string' },
    port: { type: 'string', default: '19661' },
    help: { type: 'boolean' },
  },
})
const usage =
  'node scripts/setup.mjs --dir NEW_PRIVATE_DIR --workspace DIRECTORY --id DSH_WORKSPACE_ID [--port PORT]'
if (args.help) {
  console.log(usage)
  process.exit(0)
}
const { dir, workspace: root, id } = args
if (!dir || !root || !id || !/^[1-9]\d{0,4}$/.test(args.port)) throw Error(usage)
if (
  !isAbsolute(dir) ||
  resolve(dir) !== dir ||
  realpathSync(dirname(dir)) !== dirname(dir) ||
  root === dir ||
  dir.startsWith(root + sep) ||
  root.startsWith(dir + sep)
)
  throw Error('Use a new absolute directory outside the workspace with a canonical parent')
const config = parseConfig({
  enabled: true,
  admission: false,
  port: Number(args.port),
  stateDir: join(dir, 'state'),
  credentialRef: 'DOT_WORK_TOKEN',
  connectionId: 'local-' + randomBytes(8).toString('hex'),
  workspaceBindings: [{ id, name: basename(root), kind: 'workspace', root, scopes: ['history'] }],
  events: { mode: 'internal' },
})
mkdirSync(dir, { mode: 0o700 })
const files = { flag: 'wx', mode: 0o600 }
writeFileSync(join(dir, 'mcp-token'), randomBytes(32).toString('hex') + '\n', files)
writeFileSync(join(dir, 'config.json'), JSON.stringify(config, null, 2) + '\n', files)
console.log('Created config.json and mcp-token. History only. Check the workspace ID in DSH before starting.')
