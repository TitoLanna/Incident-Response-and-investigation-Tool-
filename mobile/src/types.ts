// Deliberately mirror the existing FastAPI contract; no web UI dependencies.
export type Severity = 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4'
export type Status = 'open' | 'investigating' | 'contained' | 'resolved' | 'closed'
export type EventKind = 'detection' | 'action' | 'communication' | 'finding' | 'status_change' | 'note'
export type EvidenceKind = 'log' | 'file' | 'screenshot' | 'ioc' | 'url' | 'other'
export type TaskStatus = 'todo' | 'in_progress' | 'done'
export const ACTIVE: Status[] = ['open', 'investigating', 'contained']
export const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4']
export const TRANSITIONS: Record<Status, Status[]> = {
  open: ['investigating', 'contained', 'resolved'],
  investigating: ['contained', 'resolved'],
  contained: ['investigating', 'resolved'],
  resolved: ['investigating', 'closed'],
  closed: [],
}
export const KINDS: EvidenceKind[] = ['log', 'file', 'screenshot', 'ioc', 'url', 'other']
export const EVENT_KINDS: Exclude<EventKind, 'status_change'>[] = [
  'note',
  'finding',
  'action',
  'communication',
  'detection',
]
export interface Incident {
  id: number
  reference: string
  title: string
  summary: string
  severity: Severity
  status: Status
  commander: string
  tags: string[]
  detected_at: string
  contained_at: string | null
  resolved_at: string | null
  created_at: string
  updated_at: string
  open_tasks: number
  evidence_count: number
  last_event_at: string | null
}
export interface Event {
  id: number
  incident_id: number
  occurred_at: string
  created_at: string
  kind: EventKind
  description: string
  author: string
  evidence_id: number | null
}
export interface Evidence {
  id: number
  incident_id: number
  name: string
  kind: EvidenceKind
  source: string
  sha256: string | null
  collected_by: string
  collected_at: string
  notes: string
  superseded: boolean
  has_file: boolean
  size_bytes: number | null
  content_type: string | null
}
export interface VerifyResult {
  evidence_id: number
  sha256: string
  computed_sha256: string | null
  intact: boolean
  detail: string
}
export interface Task {
  id: number
  incident_id: number
  incident_reference: string | null
  title: string
  assignee: string | null
  status: TaskStatus
  due_at: string | null
  completed_at: string | null
  overdue: boolean
}
export interface IncidentDraft {
  title: string
  severity: Severity
  summary: string
  commander: string
  tags: string[]
}
export interface EvidenceDraft {
  name: string
  kind: EvidenceKind
  source: string
  collected_by: string
  notes: string
  sha256?: string | null
}
export interface EventDraft {
  kind: Exclude<EventKind, 'status_change'>
  description: string
  author: string
  evidence_id?: number | null
}
export interface PickedFile {
  name: string
  mimeType: string
  size: number
  uri?: string
  webFile?: Blob
  synthetic?: boolean
}
export interface Client {
  incidents: (signal?: AbortSignal) => Promise<Incident[]>
  incident: (id: number, signal?: AbortSignal) => Promise<Incident>
  declare: (data: IncidentDraft) => Promise<Incident>
  status: (id: number, status: Status) => Promise<Incident>
  timeline: (id: number, signal?: AbortSignal) => Promise<Event[]>
  addEvent: (id: number, data: EventDraft) => Promise<Event>
  evidence: (id: number, signal?: AbortSignal) => Promise<Evidence[]>
  addMetadata: (id: number, data: EvidenceDraft) => Promise<Evidence>
  upload: (id: number, data: EvidenceDraft, file: PickedFile) => Promise<Evidence>
  verify: (id: number, evidenceId: number, signal?: AbortSignal) => Promise<VerifyResult>
  tasks: (id: number, signal?: AbortSignal) => Promise<Task[]>
  myTasks: (signal?: AbortSignal) => Promise<Task[]>
  setTaskStatus: (id: number, status: TaskStatus) => Promise<Task>
}
