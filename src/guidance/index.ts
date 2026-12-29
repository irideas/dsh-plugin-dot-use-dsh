import { Fault, type Data } from '../types.ts'
export class Guidance {
  private readonly seen = new Map<string, number>()
  for(name: string, args: Data, data: Data, allowed: string[], error?: Fault) {
    const suggestions: Data[] = []
    const add = (action: string, fields: Data, reason: string) => {
      if (!allowed.includes(action) || suggestions.length >= 3) return
      const key = JSON.stringify([action, fields, reason, data.status, data.work_revision, error?.code])
      if ((this.seen.get(key) ?? 0) > Date.now()) return
      if (this.seen.size >= 512) this.seen.delete(this.seen.keys().next().value!)
      this.seen.set(key, Date.now() + 30_000)
      suggestions.push({ action, args: fields, reason })
    }
    const job = args.job_id || data.job_id || data.attention_job || data.latest_job?.job_id
    const work = args.work_id || data.work_id
    if (error) {
      if (error.code === 'NOT_FOUND' || error.code === 'SCOPE_DENIED')
        add('harness_list_workspaces', {}, '按有权访问的工作区 ID 重新定位')
      else if (
        args.request_id &&
        ['ID_CONFLICT', 'EXECUTION_UNKNOWN', 'STORE_UNAVAILABLE'].includes(error.code)
      )
        add('harness_list_tasks', { request_id: args.request_id }, '核对受理记录，不要重新派发')
      else if (job) add('harness_get_task', { job_id: job }, '操作未确认，先核对原任务和当前修订')
      else add('harness_overview', work ? { work_id: work } : {}, '核对当前修订和权限，再决定下一步')
    } else {
      if (data.status === 'waiting_input')
        add('harness_get_task', { job_id: job }, '需要在 DSH Web 对应会话处理，不能用普通续做代替审批')
      else if (job && ['needs_check', 'cancel_requested'].includes(data.status))
        add('harness_get_task', { job_id: job }, '只读核实该次输入和残留影响，禁止重投')
      else if (job && name !== 'harness_get_task' && name !== 'harness_read_result')
        add('harness_get_task', { job_id: job }, '查阅原生执行结果及其验收缺口')
      if (name === 'harness_get_task' && data.result?.preview_truncated && data.result?.read_more)
        add(
          'harness_read_result',
          data.result.read_more.arguments,
          '预览不完整。读结尾用 mode=tail，全文从 head 逐页读到 has_more=false',
        )
      if (name === 'harness_get_task' && job && data.result?.changed?.length)
        add('harness_list_changes', { job_id: job }, '核对本次文件变更及版本')
      if (data.next_offset != null)
        add(
          name,
          {
            ...args,
            offset: data.next_offset,
            ...(data.revision &&
            ['harness_list_directory', 'harness_read_file', 'harness_read_diff'].includes(name)
              ? { revision: data.revision }
              : {}),
          },
          '继续读取下一段',
        )
      if (
        name === 'harness_read_result' ||
        (name === 'harness_read_session' && args.message_seq !== undefined)
      ) {
        const target = job ? { job_id: job } : { session_id: args.session_id, message_seq: args.message_seq }
        if (data.next_cursor) add(name, { ...target, cursor: data.next_cursor }, '从当前正文末尾向后续读')
        if (data.previous_cursor) add(name, { ...target, cursor: data.previous_cursor }, '向前读取上一段正文')
      } else if (data.next_cursor && (name !== 'harness_overview' || (data.items && data.truncated)))
        add(
          name,
          { ...args, [name === 'harness_overview' ? 'since' : 'cursor']: data.next_cursor },
          '继续查询相同范围',
        )
      if (data.ambiguous) add('harness_list_workspaces', {}, '存在同名候选，需确认唯一工作区 ID 后才能委派')
    }
    return suggestions
  }
}
