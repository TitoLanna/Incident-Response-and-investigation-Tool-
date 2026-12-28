// Typed client for the Casefile API. Types mirror backend/app/schemas.py.

export type Severity = 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4'
export type Status = 'open' | 'investigating' | 'contained' | 'resolved' | 'closed'
export type EventKind = 'detection' | 'action' | 'communication' | 'finding' | 'status_change' | 'note'
export type EvidenceKind = 'log' | 'file' | 'screenshot' | 'ioc' | 'url' | 'other'
export type TaskStatus = 'todo' | 'in_progress' | 'done'

export const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4']
export const STATUSES: Status[] = ['open', 'investigating', 'contained', 'resolved', 'closed']
export const ACTIVE: Status[] = ['open', 'investigating', 'contained']

// Mirrors TRANSITIONS in backend/app/models.py
export const TRANSITIONS: Record<Status, Status[]> = {
  open: ['investigating', 'contained', 'resolved'],
  investigating: ['contained', 'resolved'],
  contained: ['investigating', 'resolved'],
  resolved: ['investigating', 'closed'],
  closed: [],
}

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

export interface TimelineEvent {
  id: number
  incident_id: number
  occurred_at: string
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

export interface EvidenceVerifyResult {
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

export interface AuditEntry {
  id: number
  at: string
  actor: string
  action: string
  entity_type: string
  entity_id: number | null
  incident_id: number | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export interface IncidentLink {
  id: number
  kind: string
  direction: string
  label: string
  incident: Pick<Incident, 'id' | 'reference' | 'title' | 'severity' | 'status' | 'commander'>
  note: string
  created_by: string
  created_at: string
}

export interface Dashboard {
  stats: {
    open_incidents: number
    high_severity_active: number
    sev1_active: number
    sev2_active: number
    mttr_minutes_30d: number | null
    tasks_overdue: number
  }
  active_incidents: Incident[]
  my_tasks: Task[]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  // The browser must supply the multipart boundary for a FormData upload.
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`/api${path}`, { ...init, headers })
  if (!res.ok) {
    let msg = res.statusText
    try {
      const body = await res.json()
      msg = typeof body.detail === 'string' ? body.detail : body.detail?.[0]?.msg ?? msg
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

const qs = (params: Record<string, string | string[] | boolean | undefined>) => {
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue
    for (const item of Array.isArray(v) ? v : [String(v)]) u.append(k, item)
  }
  const s = u.toString()
  return s ? `?${s}` : ''
}

const body = (data: unknown) => JSON.stringify(data)

export const api = {
  dashboard: (me: string) => request<Dashboard>(`/dashboard${qs({ me })}`),
  incidents: (f: { q?: string; severity?: Severity[]; status?: Status[]; commander?: string } = {}) =>
    request<Incident[]>(`/incidents${qs(f)}`),
  incident: (id: number) => request<Incident>(`/incidents/${id}`),
  declare: (data: { title: string; severity: Severity; summary: string; commander: string; tags: string[]; detected_at?: string }) =>
    request<Incident>('/incidents', { method: 'POST', body: body(data) }),
  updateIncident: (id: number, data: Partial<Pick<Incident, 'title' | 'severity' | 'status' | 'summary' | 'commander' | 'tags'>> & { actor: string }) =>
    request<Incident>(`/incidents/${id}`, { method: 'PATCH', body: body(data) }),
  audit: (id: number, signal?: AbortSignal) =>
    request<AuditEntry[]>(`/incidents/${id}/audit?limit=100`, { signal }),
  links: (id: number, signal?: AbortSignal) =>
    request<IncidentLink[]>(`/incidents/${id}/links`, { signal }),
  timeline: (id: number) => request<TimelineEvent[]>(`/incidents/${id}/timeline`),
  addEvent: (id: number, data: { kind: EventKind; description: string; author: string; occurred_at?: string; evidence_id?: number | null }) =>
    request<TimelineEvent>(`/incidents/${id}/timeline`, { method: 'POST', body: body(data) }),
  evidence: (id: number) => request<Evidence[]>(`/incidents/${id}/evidence`),
  addEvidence: (id: number, data: { name: string; kind: EvidenceKind; source: string; sha256?: string | null; collected_by: string; notes: string }) =>
    request<Evidence>(`/incidents/${id}/evidence`, { method: 'POST', body: body(data) }),
  uploadEvidence: (id: number, file: File, data: { name: string; kind: EvidenceKind; source: string; collected_by: string; notes: string }) => {
    const form = new FormData()
    form.append('file', file)
    for (const key of ['name', 'kind', 'source', 'collected_by', 'notes'] as const) form.append(key, data[key])
    return request<Evidence>(`/incidents/${id}/evidence/upload`, { method: 'POST', body: form })
  },
  verifyEvidence: (id: number, evidenceId: number, signal?: AbortSignal) =>
    request<EvidenceVerifyResult>(`/incidents/${id}/evidence/${evidenceId}/verify`, { method: 'POST', signal }),
  annotateEvidence: (id: number, evidenceId: number, data: { notes?: string; superseded?: boolean }) =>
    request<Evidence>(`/incidents/${id}/evidence/${evidenceId}`, { method: 'PATCH', body: body(data) }),
  tasks: (id: number) => request<Task[]>(`/incidents/${id}/tasks`),
  myTasks: (assignee: string, includeDone = false) => request<Task[]>(`/tasks${qs({ assignee, include_done: includeDone || undefined })}`),
  addTask: (id: number, data: { title: string; assignee?: string | null; due_at?: string | null }) =>
    request<Task>(`/incidents/${id}/tasks`, { method: 'POST', body: body(data) }),
  updateTask: (taskId: number, data: Partial<Pick<Task, 'title' | 'assignee' | 'status' | 'due_at'>>) =>
    request<Task>(`/tasks/${taskId}`, { method: 'PATCH', body: body(data) }),
}
