export type Status = { state: string; code?: string; retry_in_ms?: number; stage?: string }
export type Summary = {
  id: string
  name: string
  order: number
  disambiguator?: string
  scopeError?: string
  status: Status
  revision: string
  workspaceCount: number
  includeFuture: boolean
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
  capabilities?: { name: string; readOnly: boolean }[]
  dispatchPaused?: boolean
  targetDshVersion?: string
  check?: { at: string; ok: boolean; doctor: boolean; readable: boolean; code?: string }
}
export type Diagnostics = {
  clientVerifiedAt?: string
  lastSuccess?: Audit
  lastFailure?: Audit
  auditUnavailable?: boolean
}
type Route = number | 'direct' | 'invalid'
export type Network = { tunnelDefault: Route; callback: Route | 'internal'; site: boolean }
export type ConnectionDetail = {
  network?: Network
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
  group: 'attention' | 'missing' | 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'archived'
  phase: 'needs_check' | 'waiting_input' | 'running' | 'pending' | 'completed' | 'failed' | 'cancelled'
  archived: boolean
  jobCount: number
  rootCount: number
  expected?: number
  missing: number
  queued: number
  pending: number
  objectiveSource?: string
  objectiveTruncated: boolean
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
  rootJobId: string
  parentJobId?: string
  queuedAfter?: string
  currentJobId: string
  currentArchived: boolean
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
  checksTruncated: boolean
  checks: {
    tool: string
    exitCode: number
    status?: string
    revision?: string
    sourceRevision?: string
    matchesDelivery?: boolean
    isolated: boolean
  }[]
}
export type WorkDetail = Page<Job> & {
  work: Work
  originalObjective?: string
  originalSource?: string
  decisionsTruncated: boolean
  decisions: {
    kind: string
    text: string
    source: string
    suppliedRef?: string
    revision: number
  }[]
}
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
  scope: string
  subscription: string
  currentSubscription: string
  status: string
  requested?: string
  renewed?: string
  expires?: string
  nextAttempt?: string
  httpStatus?: number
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
  internal: boolean
  moreReceipts?: boolean
  moreDeliveries?: boolean
  receipts: { outcome: string; at?: string }[]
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
