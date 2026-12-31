import { channel } from 'node:diagnostics_channel'
import type { AuditRecorder } from '../audit/store.ts'
import type { AuthChannel } from '../audit/metadata.ts'
import { callbackError, published } from '../events/protocol.ts'
import { toolNames } from './catalog.ts'
import type { Data } from '../types.ts'

const trace = channel('dot-use-dsh.mcp.observation')
const methods = new Set([
  'server/discover',
  'initialize',
  'notifications/initialized',
  'tools/list',
  'tools/call',
  'resources/list',
  'resources/read',
  'resources/templates/list',
  'prompts/list',
  'prompts/get',
  'events/list',
  'events/subscribe',
  'events/unsubscribe',
  'ping',
])
const codes = new Set([
  'BINARY_FILE',
  'BINDING_CHANGED',
  'BUSY',
  'CURSOR_EXPIRED',
  'EXECUTION_UNKNOWN',
  'HOST_UNAVAILABLE',
  'ID_CONFLICT',
  'INTERNAL_ERROR',
  'INVALID_ARGUMENT',
  'INTERACTION_EXPIRED',
  'CANCELLED',
  'LIMIT_EXCEEDED',
  'MODEL_UNAVAILABLE',
  'NOT_FOUND',
  'PAUSED',
  'RESPONSE_TOO_LARGE',
  'RESULT_UNAVAILABLE',
  'REVISION_CHANGED',
  'SCOPE_DENIED',
  'SHARED_TURN',
  'STORE_UNAVAILABLE',
])
const states = new Set([
  'accepted',
  'starting',
  'running',
  'waiting_input',
  'cancel_requested',
  'completed',
  'failed',
  'cancelled',
  'needs_check',
])

export function observe(
  request: Data,
  started: number,
  status: number,
  content: string,
  audit?: AuditRecorder,
  authChannel: AuthChannel = 'unknown',
) {
  if ((!audit && !trace.hasSubscribers) || !methods.has(request.method)) return
  const name = request.params?.name
  const tool = request.method === 'tools/call' && toolNames.includes(name) ? name : undefined
  const event =
    (request.method === 'events/subscribe' || request.method === 'events/unsubscribe') &&
    typeof name === 'string' &&
    Object.hasOwn(published, name)
      ? name
      : undefined
  const frame = content.startsWith('{')
    ? content
    : content
        .split('\n')
        .find((line) => line.startsWith('data: '))
        ?.slice(6)
  let message: Data = {}
  try {
    if (frame) message = JSON.parse(frame) ?? {}
  } catch {
    message = { error: true }
  }
  const result = message.result
  const data = result?.structuredContent ?? {}
  const ids = Object.fromEntries(
    ['work_id', 'job_id', 'request_id', 'session_id']
      .filter((k) => typeof data[k] === 'string' && /^[0-9A-Za-z_.:-]{1,256}$/.test(data[k]))
      .map((k) => [k, data[k]]),
  )
  const endpointFailure =
    (request.method === 'events/subscribe' || request.method === 'events/unsubscribe') &&
    message.error?.code === -32015
  const info = {
    started,
    method: request.method,
    tool,
    event,
    status,
    bytes: Buffer.byteLength(content),
    code: endpointFailure
      ? callbackError(message.error.data?.reason)
      : codes.has(data.code)
        ? data.code
        : undefined,
    isError: !!(message.error || result?.isError || status >= 400),
    rpcCode: Number.isSafeInteger(message.error?.code) ? message.error.code : undefined,
    ids,
    run_status: states.has(data.status) ? data.status : undefined,
    work_revision: Number.isSafeInteger(data.work_revision) ? data.work_revision : undefined,
    seq: Number.isSafeInteger(data.seq) ? data.seq : undefined,
    truncated: data.truncated === true,
    tool_count: Array.isArray(result?.tools) ? result.tools.length : undefined,
  }
  if (audit) audit.record(info, request.params?.arguments ?? {}, data, authChannel)
  if (trace.hasSubscribers && (tool || request.method !== 'tools/call')) trace.publish(info)
}
