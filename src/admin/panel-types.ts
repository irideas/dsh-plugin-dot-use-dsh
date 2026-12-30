export type Status = { state: string; code?: string; retry_in_ms?: number; stage?: string }
export type Summary = {
  id: string
  name: string
  order: number
  status: Status
  revision: string
  scopeLabel: string
  attention: number | null
  workRevision: number | null
  updatedAt?: string
}
export type SummaryList = { connections: Summary[]; observedAt: string }
export type Workspace = { id: string; name: string; path: string }
export type Connection = Summary & {
  tunnelId: string
  source: 'dedicated' | 'dsh'
  scope: 'selected' | 'all'
  workspaceIds: string[]
  includeFuture: boolean
  engineering: boolean
  autoStart: boolean
  enabled: boolean
  attached: boolean
  proxy?: string
  existing?: string
  hasKey: boolean
  keyUnavailable?: boolean
  active: number
  subscriptions: number
  tools: number
  check?: { at: string; ok: boolean; doctor: boolean; readable: boolean; code?: string }
}
export type Diagnostics = {
  clientVerifiedAt?: string
  mcp: 'attached' | 'detached'
  lastSuccess?: Audit
  lastFailure?: Audit
  auditUnavailable?: boolean
  eventsEnabled: boolean
  verifiedAt?: string
  receivedAt?: string
  processedAt?: string
  userVisible: 'unknown'
}
export type ConnectionDetail = {
  connection?: Connection
  workspaces: Workspace[]
  key: { configured: boolean; source?: string; unavailable?: boolean }
  platform: string
  clientVersion: string
  version: string
  auditDisabled: boolean
  observedAt: string
  diagnostics?: Diagnostics
}
export type Page<T> = { items: T[]; nextCursor?: string; observedAt: string }
export type Work = {
  workId: string
  workspaceId: string
  workspaceName: string
  title: string
  objective: string
  revision: number
  updatedAt: string
  group: 'attention' | 'running' | 'completed' | 'failed' | 'cancelled' | 'archived'
  phase: 'needs_check' | 'waiting_input' | 'running' | 'pending' | 'completed' | 'failed' | 'cancelled'
  archived: boolean
  jobCount: number
  rootCount: number
  expected?: number
  groupFinished: boolean
  finished: number
  completed: number
  failed: number
  cancelled: number
  blocked: number
  running: number
  gaps: string[]
  reportPolicy?: string
}
export type Question = {
  id: string
  question: string
  options: { label: string; description?: string }[]
  detail?: string
  multiple: boolean
  allowCustom: boolean
}
export type Interaction = {
  kind: string
  interactionId?: string
  expiresAt?: string
  questions?: Question[]
}
export type Answer = { id: string; selected: string[]; custom?: string }
export type Job = {
  jobId: string
  workId: string
  workspaceId: string
  sessionId?: string
  title: string
  status: string
  stage: string
  reason?: string
  createdAt: string
  updatedAt: string
  archived: boolean
  revision?: string
  contentRevision?: string
  preview?: string
  truncated?: boolean
  interactions: Interaction[]
  checks: { tool: string; exitCode: number; revision?: string; isolated: boolean }[]
}
export type WorkDetail = Page<Job> & { work: Work; decisions: { kind: string; text: string }[] }
export type Artifact = {
  artifactId: string
  revision: string
  jobId: string
  workId: string
  workspaceId: string
  sessionId?: string
  title: string
  workTitle: string
  kind: string
  summary?: string
  path?: string
  bytes?: number
  source?: string
  availability: string
  readable: boolean
  createdAt: string
}
export type ArtifactRead = {
  artifactId: string
  revision: string
  availability: string
  text?: string
  start?: number
  end?: number
  total?: number
  nextOffset?: number
}
export type Delivery = {
  subscription: string
  status: string
  verified?: string
  activated?: string
  queued?: string
  sent?: string
  received?: string
  attempts: number
  catchUp: boolean
  error?: string
}
export type Event = {
  eventId: string
  event: string
  revision: number
  jobId: string
  workId: string
  workspaceId: string
  title: string
  occurred: string
  deliveries: Delivery[]
  truncated: boolean
  receipt?: { outcome: string; at: string }
  userVisible: 'unknown'
  reportPolicy?: string
}
export type Audit = {
  channel?: 'internal' | 'bearer' | 'unknown'
  id: number
  tool: string
  at: string
  status: number
  failed: boolean
  duration: number
  code?: string
  event?: string
  rpcCode?: number
  jobId?: string
  workId?: string
  sessionId?: string
  seq?: number
  start?: number
  end?: number
  total?: number
  more?: boolean
  truncated?: boolean
  priorWriteErrors?: number
}
