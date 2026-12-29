import type { Data } from './types.ts'

// A partial word at a page boundary can look like a credential. Only pages sliced
// from the already redacted native message may preserve that exact byte range.
export const redactedSlice = Symbol('redactedSlice')

const secretName =
  /^(authorization|password|passwd|token|secret|api[_-]?key|credential|private[_-]?key|cookie|signing[_-]?secret|headers|raw_event|reasoning_content|thinking)$/i

export function redact(text: string): string {
  return text
    .replace(
      /-----BEGIN [^\r\n-]*(?:PRIVATE KEY|CERTIFICATE)-----[\s\S]*?(?:-----END [^\r\n-]+-----|$)/gi,
      '[redacted]',
    )
    .replace(/(?:https?|ssh|postgres(?:ql)?|mysql|redis):\/\/[^\s<>"]+/gi, '[url]')
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|whsec_|AKIA)[\w.-]{6,}/gi, '[redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]')
    .replace(/\b(?:bearer|basic)\s+[^\s,;"']+/gi, '[redacted]')
    .replace(
      /\b(?:[a-zA-Z0-9_]*?(?:password|passwd|secret|api[-_]?key|access[-_]?key|token|authorization|cookie))["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '[redacted]',
    )
    .replace(
      /(^|[\s=(>"'])(\/(?:home|root|srv|Users|etc|var|opt|private|tmp|mnt|proc|run|Volumes)\/[^\s"']*)/g,
      '$1[private-path]',
    )
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
}

export function sanitize<T>(value: T, depth = 0): T {
  if (depth > 16) return '[truncated]' as T
  if (typeof value === 'string') return redact(value) as T
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1)) as T
  const clean: Data = Object.create(null)
  const page = (value as Record<symbol, unknown>)[redactedSlice] === true
  if (page) Object.defineProperty(clean, redactedSlice, { value: true, enumerable: true })
  for (const [key, entry] of Object.entries(value)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key) || secretName.test(key)) continue
    clean[key] = page && key === 'text' && typeof entry === 'string' ? entry : sanitize(entry, depth + 1)
  }
  return clean as T
}
