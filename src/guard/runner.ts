import { parentPort, workerData } from 'node:worker_threads'
import { getQuickJS } from 'quickjs-emscripten'

// The guest receives only strings. Never expose a native require, file handle, fetch or host callback.
const code = `
(() => {
  "use strict";
  const sources = new Map(${JSON.stringify(workerData)});
  const modules = new Map();
  let log = "";
  function print(...parts) {
    if (log.length < 4096) log += parts.map(String).join(" ").slice(0,4096)+"\\n";
  }
  const console = Object.freeze({ log: print, error: print, info: print, warn: print });
  function execute(path) {
    if (!sources.has(path)) throw new Error("Only bundled relative .js modules are available");
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports:{} };
    modules.set(path,module);
    function require(name) {
      if (typeof name !== 'string' || !name.startsWith("./")) throw new Error("Relative imports only");
      return execute(path.slice(0,path.lastIndexOf("/")+1) + name.slice(2));
    }
    const run = new Function("exports","module","require","console",sources.get(path));
    const result = run(module.exports,module,require,console);
    if (result !== undefined || typeof module.exports?.then === 'function')
      throw new Error("Only synchronous CommonJS modules are supported");
    return module.exports;
  }
  try {
    execute("test.js");
    return "0" + log.slice(0,4096);
  } catch (error) {
    return "1" + String(error).slice(0,2048) + "\\n" + log.slice(0,2048);
  }
})()
`

const vm = (await getQuickJS()).newContext()
let value: string
try {
  const deadline = Date.now() + 600
  vm.runtime.setMemoryLimit(16 * 1024 * 1024)
  vm.runtime.setMaxStackSize(512 * 1024)
  vm.runtime.setInterruptHandler(() => Date.now() >= deadline)
  const result = vm.evalCode(code, 'guard-tests.js', { type: 'global' })
  if (result.error) {
    result.error.dispose()
    throw new Error('Guest test interrupted')
  }
  value = vm.getString(result.value)
  result.value.dispose()
  if (vm.runtime.hasPendingJob()) throw new Error('Asynchronous tests are unsupported')
} finally {
  vm.dispose()
}
parentPort!.postMessage({
  exit_code: value[0] === '0' ? 0 : 1,
  output: value.slice(1, 4097),
})
