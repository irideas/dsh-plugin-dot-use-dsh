export type Data = Record<string, any>
export type Binding = {
  id: string
  root: string
  name: string
  kind: 'workspace' | 'context'
  agentPreset?: string
  permissionPreset?: string
  engineering?: boolean
  excludedNames?: string[]
  allowedModels?: string[]
}
export type Access = { connectionId: string; workspaceIds: string[] }
export type Status =
  | 'accepted'
  | 'starting'
  | 'running'
  | 'waiting_input'
  | 'cancel_requested'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'needs_check'
export type Job = Data & {
  job_id: string
  work_id: string
  work_revision: number
  root_job_id: string
  parent_job_id?: string
  connection_id: string
  workspace_id: string
  request_id: string
  session_id?: string
  rpc_id: string
  status: Status
  stage: string
  task: string
  writing?: boolean
  attempt_id: string
  created_at: string
  updated_at: string
  model_id?: string
  effort?: string
  constraints: string[]
  criteria: string[]
}
export type Observation = Data & {
  status?: Status
  stage?: string
  seq?: number
  turns?: number[]
  result?: Data
  interactions?: Data[]
  checks?: Data[]
  reason?: string
  changes?: Data[]
}
export type SearchHit = {
  kind: string
  id: string
  title: string
  source_ref: string
  updated_at: string
  excerpt?: string
  [k: string]: any
}
export interface NativeHost {
  verify(binding: Binding, dispatch?: boolean): Promise<void>
  listModels(binding: Binding, args: Data): Promise<Data>
  listSessions(binding: Binding, args: Data): Promise<Data>
  readResult?(binding: Binding, job: Job, args: Data): Promise<Data>
  readSession(binding: Binding, sessionId: string, args: Data): Promise<Data>
  searchMessages(binding: Binding, args: Data): Promise<Data>
  create(binding: Binding, job: Job): Promise<void>
  prompt(binding: Binding, job: Job, content: string): Promise<void>
  answerQuestion?(binding: Binding, job: Job, args: Data, usable: () => boolean): Promise<Data>
  observe(binding: Binding, job: Job): Promise<Observation>
  cancel(binding: Binding, job: Job): Promise<Observation>
}
export class Fault extends Error {
  code: string
  details: Data
  constructor(code: string, message: string = code, details: Data = {}) {
    super(message)
    this.code = code
    this.details = details
  }
}
