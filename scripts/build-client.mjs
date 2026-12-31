import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { posix } from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'

const { name } = createRequire(import.meta.url)('../package.json')
const built = new Map()
const seeds = new Set(['react', 'zod'])

function build(id) {
  if (built.has(id)) return
  if (!/^client\/[a-zA-Z0-9_.-]+\.ts$/.test(id) && id !== 'src/admin/wire.ts')
    throw new Error('Unexpected browser dependency: ' + id)
  const source = readFileSync(id, 'utf8')
  const output = ts.transpileModule(source, {
    fileName: id,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      removeComments: true,
    },
    reportDiagnostics: true,
  })
  for (const d of output.diagnostics ?? [])
    if (d.category === ts.DiagnosticCategory.Error)
      throw new Error(id + ': ' + ts.flattenDiagnosticMessageText(d.messageText, '\n'))

  // DSH Web invokes a lazy CommonJS factory. React and Zod must use the host's instances.
  const deps = {}
  built.set(id, { code: output.outputText, deps })
  const parsed = ts.createSourceFile(id, output.outputText, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS)
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      const arg = node.arguments[0]
      if (!ts.isStringLiteral(arg)) throw new Error('Dynamic client module in ' + id)
      const spec = arg.text
      if (!seeds.has(spec)) {
        if (!spec.startsWith('.')) throw new Error('Unknown DSH dependency: ' + spec)
        const dep = posix.join(posix.dirname(id), spec).replace(/\.js$/, '.ts')
        deps[spec] = dep
        build(dep)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(parsed)
}

build('client/entry.ts')
const modules = [...built].map(
  ([id, { code, deps }]) =>
    JSON.stringify(id) +
    ':[' +
    JSON.stringify(deps) +
    ',function(module, exports, require){\n' +
    code +
    '\n}]',
)
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/client.js',
  `window.__ModuleLoader__.load({
  id:${JSON.stringify(name)},
  factory(require){
    const dotUseDshLogo = 'data:image/png;base64,${readFileSync('site/icon.png').toString('base64')}'
    const modules = {${modules.join(',\n')}}
    const cache = new Map()
    function load(id){
      if(cache.has(id))return cache.get(id).exports
      const [deps,run]=modules[id]
      const module={exports:{}}
      cache.set(id,module)
      run(module,module.exports,spec=>Object.hasOwn(deps,spec)?load(deps[spec]):require(spec))
      return module.exports
    }
    return load('client/entry.ts')
  }
});\n`,
)
