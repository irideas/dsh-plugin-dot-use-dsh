import { Worker } from 'node:worker_threads'
import { posix } from 'node:path'
import { Fault } from '../types.ts'
import { redact } from '../redact.ts'
import { plainSource, checkRoot, type Pin } from './files.ts'
import { digest } from '../files/tree.ts'

type Run = { exit_code: number; output: string }

async function execute(bundle: Map<string, string>, signal: AbortSignal): Promise<Run> {
  signal.throwIfAborted()
  const url = new URL(import.meta.url.endsWith('.ts') ? './runner.ts' : './runner.js', import.meta.url)
  const worker = new Worker(url, {
    workerData: [...bundle],
    env: {},
    execArgv: [],
    stdin: false,
    stdout: true,
    stderr: true,
    resourceLimits: {
      maxOldGenerationSizeMb: 64,
      maxYoungGenerationSizeMb: 8,
      stackSizeMb: 4,
    },
  })
  const stop = () => {
    void worker.terminate()
  }
  signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, 3000)
  try {
    return await new Promise<Run>((resolve, reject) => {
      const fail = () => reject(new Fault('TEST_INTERRUPTED'))
      worker.once('message', resolve)
      worker.once('exit', fail)
      worker.once('error', fail)
    })
  } finally {
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
    await worker.terminate()
  }
}

/** Run only the fixed test.js entry in QuickJS, with no host module loader or ambient credentials. */
export async function runTests(pin: Pin, signal: AbortSignal, authorize: () => void) {
  const sources = new Map<string, string>()
  const queue = new Set(['test.js'])
  let total = 0
  for (const path of queue) {
    authorize()
    await checkRoot(pin)
    const { text } = await plainSource(pin.root, path)
    if (path === 'test.js' && !text.trim()) throw new Fault('EMPTY_TEST')
    // This runner cannot attest asynchronous work, including unhandled promise rejections without pending jobs.
    if (/\b(?:async|await|Promise|queueMicrotask)\b/.test(text)) throw new Fault('ASYNC_UNSUPPORTED')
    total += Buffer.byteLength(text)
    if (total > 256 * 1024) throw new Fault('LIMIT_EXCEEDED')
    sources.set(path, text)
    for (const match of text.matchAll(/\brequire\s*\(\s*(['"])\.\/([\w\-/]+\.js)\1\s*\)/g)) {
      const child = match[2]
      if (child.startsWith('/') || child.includes('//')) throw new Fault('INVALID_ARGUMENT')
      queue.add(posix.join(posix.dirname(path), child))
      if (queue.size > 32) throw new Fault('LIMIT_EXCEEDED')
    }
  }
  const files = [...sources.keys()].sort().map((path) => ({ path, sha256: digest(sources.get(path)!) }))
  const revision = digest(JSON.stringify(files))
  await checkRoot(pin)
  authorize()
  const { exit_code, output } = await execute(sources, signal)
  signal.throwIfAborted()
  authorize()
  return {
    kind: 'guard_test',
    exit_code,
    output: redact(output),
    revision,
    files,
  }
}
