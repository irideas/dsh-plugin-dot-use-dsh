import type { Data } from '../types.ts'

/** Union of successful server response ranges within the selected audit window. */
export function coverage(calls: Data[]) {
  const groups = new Map<string, { source: Data; ranges: [number, number][] }>()
  for (const row of calls) {
    if (
      row.is_error !== false ||
      row.status !== 200 ||
      !['harness_read_result', 'harness_read_session'].includes(row.tool)
    )
      continue
    const {
      connection_id,
      auth_channel,
      job_id,
      session_id,
      message_seq,
      revision,
      start_byte,
      end_byte,
      total_bytes,
    } = row
    if (
      !session_id ||
      !revision ||
      ![message_seq, start_byte, end_byte, total_bytes].every(Number.isSafeInteger) ||
      start_byte < 0 ||
      start_byte >= end_byte ||
      end_byte > total_bytes ||
      row.content_bytes !== end_byte - start_byte
    )
      continue
    const source = { connection_id, auth_channel, job_id, session_id, message_seq, revision, total_bytes }
    const key = JSON.stringify(source)
    if (!groups.has(key)) groups.set(key, { source, ranges: [] })
    groups.get(key)!.ranges.push([start_byte, end_byte])
  }
  return [...groups.values()].map(({ source, ranges }) => {
    let end = 0,
      covered_bytes = 0
    const gaps: number[][] = []
    for (const [a, b] of ranges.sort(([a], [b]) => a - b)) {
      if (a > end) gaps.push([end, a])
      covered_bytes += Math.max(0, b - Math.max(end, a))
      end = Math.max(end, b)
    }
    if (end < source.total_bytes) gaps.push([end, source.total_bytes])
    return { ...source, pages: ranges.length, covered_bytes, gaps, complete: gaps.length === 0 }
  })
}
