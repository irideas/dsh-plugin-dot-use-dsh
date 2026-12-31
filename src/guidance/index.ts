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
    const job = data.job_id || args.job_id || data.attention_job || data.latest_job?.job_id
    const work = args.work_id || data.work_id
    if (error) {
      if (
        name === 'harness_followup_task' &&
        error.code === 'REVISION_CHANGED' &&
        error.details.current_job_id
      )
        add(
          'harness_get_task',
          { job_id: error.details.current_job_id },
          error.details.current_archived
            ? '当前委派已归档，按编号查看原记录和最新修订。没有派发新的续做。'
            : '核对当前委派和最新修订。没有派发新的续做。',
        )
      else if (error.code === 'NOT_FOUND' || error.code === 'SCOPE_DENIED')
        add('harness_list_workspaces', {}, '按有权访问的工作区 ID 重新定位')
      else if (
        args.request_id &&
        ['ID_CONFLICT', 'EXECUTION_UNKNOWN', 'STORE_UNAVAILABLE'].includes(error.code)
      )
        add('harness_list_tasks', { request_id: args.request_id }, '核对受理记录，不要重新派发')
      else if (job) add('harness_get_task', { job_id: job }, '操作未确认，先核对原任务和当前修订')
      else add('harness_overview', work ? { work_id: work } : {}, '核对当前修订和权限，再决定下一步')
    } else {
      const current =
        name === 'harness_get_task'
          ? data
          : name === 'harness_list_tasks'
            ? data.items?.find((v: Data) => v.current_job_id && v.job_id !== v.current_job_id)
            : undefined
      if (current?.current_job_id && current.job_id !== current.current_job_id)
        add(
          'harness_get_task',
          { job_id: current.current_job_id },
          current.current_archived
            ? '本链最新有效委派已归档。按编号核对其状态和版本，不能用早期结果代替。'
            : '查看本链当前有效委派，核对状态和版本后再决定是否续做。',
        )
      if (name === 'harness_overview' && data.missing > 0)
        add(
          'harness_list_tasks',
          { work_id: data.work_id },
          '计划仍有未登记项。先核对已登记委派和排队项，归档记录另用 archived=true 查询。',
        )
      if (name === 'harness_overview') {
        const archived = data.roots?.find((root: Data) => root.archived)
        if (archived)
          add('harness_get_task', { job_id: archived.job_id }, '此链当前委派已归档，按编号核对原记录和版本。')
      }
      if (data.status === 'accepted' && data.items?.length) {
        add(
          'harness_overview',
          { work_id: work },
          '整组已受理。按工作订阅终态，需汇总时核对 group_finished 和缺项。',
        )
      } else if (data.status === 'waiting_input') {
        const question = data.interactions?.find((i: Data) => i.kind === 'question' && i.channel === 'dot')
        if (question) {
          add(
            'harness_answer_question',
            { job_id: job, interaction_id: question.interaction_id },
            '先向用户确认答案，补齐 answers 和新 request_id。审批只能在 DSH 处理。',
          )
        } else if (name !== 'harness_get_task')
          add('harness_get_task', { job_id: job }, '核对待处理事项和应答位置。')
      } else if (name === 'harness_wait_tasks') {
        for (const item of data.items ?? [])
          if (
            item.changed ||
            ['waiting_input', 'needs_check', 'completed', 'failed', 'cancelled'].includes(item.status)
          )
            add('harness_get_task', { job_id: item.job_id }, '核实本次变化、待处理事项和结果。')
      } else if (job && ['needs_check', 'cancel_requested'].includes(data.status))
        add('harness_get_task', { job_id: job }, '只读核实该次输入和残留影响，禁止重投')
      else if (
        job &&
        [
          'harness_start_task',
          'harness_followup_task',
          'harness_answer_question',
          'harness_cancel_task',
        ].includes(name)
      )
        add('harness_get_task', { job_id: job }, '查阅执行结果、工具输出与异常原因')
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
