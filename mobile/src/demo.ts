import {
  ACTIVE,
  TRANSITIONS,
  type Client,
  type Incident,
  type Evidence,
  type Event,
  type Task,
  type Severity,
  type Status,
} from './types'
export const DEMO_USER = 'Matthias Otoo'
export const FIXTURE_NAME = 'synthetic-signin-export.csv'
export const FIXTURE_HASH = '751046b17fd11d36915b283074f04af3a76719044c5d28e9500b5437ec4b0d78'
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString()
const future = (minutes: number) => ago(-minutes)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const row = (
  id: number,
  reference: string,
  title: string,
  severity: Severity,
  status: Status,
  commander: string,
  minutes: number,
): Incident => ({
  id,
  reference,
  title,
  severity,
  status,
  commander,
  tags: [],
  summary: 'Synthetic investigation exercise. No real customer data.',
  detected_at: ago(minutes),
  contained_at: null,
  resolved_at: null,
  created_at: ago(minutes),
  updated_at: ago(2 * id),
  open_tasks: 0,
  evidence_count: 0,
  last_event_at: ago(2 * id),
})
let incidents = [
  row(8, 'INC-0045', 'Payment API returning 502s', 'SEV1', 'investigating', 'Priya Shah', 47),
  row(5, 'INC-0042', 'Credential stuffing against customer login', 'SEV2', 'investigating', DEMO_USER, 192),
  row(7, 'INC-0044', 'Suspicious OAuth app granted org-wide scopes', 'SEV2', 'contained', 'Dana Kim', 340),
  row(6, 'INC-0043', 'Phishing campaign targeting finance team', 'SEV3', 'contained', 'Lee Okafor', 1440),
  row(4, 'INC-0041', 'Elevated error rate in search indexer', 'SEV3', 'open', 'Sam Rivera', 1800),
  row(3, 'INC-0040', 'Expired TLS certificate on staging status page', 'SEV4', 'open', DEMO_USER, 2500),
  row(2, 'INC-0039', 'API key exposure exercise', 'SEV2', 'closed', DEMO_USER, 4000),
]
incidents[1].summary =
  'Suspicious login activity is under investigation. Affected sessions have been revoked; review remaining evidence before containment.'
let events: Event[] = [
  {
    id: 1,
    incident_id: 5,
    occurred_at: ago(13),
    created_at: ago(12),
    kind: 'finding',
    description: 'Successful sign-ins reviewed.',
    author: DEMO_USER,
    evidence_id: 1,
  },
  {
    id: 2,
    incident_id: 5,
    occurred_at: ago(30),
    created_at: ago(29),
    kind: 'action',
    description: 'Affected sessions revoked.',
    author: 'Priya Shah',
    evidence_id: null,
  },
  {
    id: 3,
    incident_id: 5,
    occurred_at: ago(192),
    created_at: ago(192),
    kind: 'detection',
    description: 'Synthetic authentication alert received.',
    author: 'Demo monitoring',
    evidence_id: null,
  },
]
let evidence: Evidence[] = [
  {
    id: 1,
    incident_id: 5,
    name: FIXTURE_NAME,
    kind: 'log',
    source: 'Synthetic identity provider export',
    sha256: FIXTURE_HASH,
    collected_by: DEMO_USER,
    collected_at: ago(13),
    notes: 'Sample metadata for demonstration only.',
    superseded: false,
    has_file: true,
    size_bytes: 36,
    content_type: 'text/csv',
  },
]
let tasks: Task[] = [
  {
    id: 1,
    incident_id: 7,
    incident_reference: 'INC-0044',
    title: 'Review OAuth app audit log',
    assignee: DEMO_USER,
    status: 'todo',
    due_at: ago(60),
    completed_at: null,
    overdue: true,
  },
  {
    id: 2,
    incident_id: 5,
    incident_reference: 'INC-0042',
    title: 'Rotate session signing keys',
    assignee: DEMO_USER,
    status: 'in_progress',
    due_at: future(32),
    completed_at: null,
    overdue: false,
  },
  {
    id: 3,
    incident_id: 5,
    incident_reference: 'INC-0042',
    title: 'Draft customer communications',
    assignee: DEMO_USER,
    status: 'todo',
    due_at: future(360),
    completed_at: null,
    overdue: false,
  },
  {
    id: 4,
    incident_id: 5,
    incident_reference: 'INC-0042',
    title: 'Confirm MFA enrolment prompt',
    assignee: DEMO_USER,
    status: 'done',
    due_at: null,
    completed_at: ago(45),
    overdue: false,
  },
  {
    id: 5,
    incident_id: 5,
    incident_reference: 'INC-0042',
    title: 'Notify legal of exposure',
    assignee: DEMO_USER,
    status: 'done',
    due_at: null,
    completed_at: ago(90),
    overdue: false,
  },
]
const nextId = (rows: { id: number }[]) => Math.max(0, ...rows.map((r) => r.id)) + 1
const get = (id: number) => {
  const i = incidents.find((x) => x.id === id)
  if (!i) throw new Error('Incident not found')
  return i
}
const enriched = (i: Incident) => ({
  ...i,
  open_tasks: tasks.filter((t) => t.incident_id === i.id && t.status !== 'done').length,
  evidence_count: evidence.filter((e) => e.incident_id === i.id).length,
})
export const demoClient: Client = {
  async incidents() {
    return clone(incidents.map(enriched))
  },
  async incident(id) {
    return clone(enriched(get(id)))
  },
  async declare(data) {
    const id = nextId(incidents),
      now = new Date().toISOString()
    const i = {
      ...row(
        id,
        'INC-' + String(46 + id - 9).padStart(4, '0'),
        data.title,
        data.severity,
        'open',
        data.commander,
        0,
      ),
      ...data,
      created_at: now,
      updated_at: now,
    }
    incidents = [i, ...incidents]
    return clone(enriched(i))
  },
  async status(id, status) {
    const i = get(id)
    if (!TRANSITIONS[i.status].includes(status)) throw new Error('Invalid status transition')
    const now = new Date().toISOString()
    const prev = i.status
    i.status = status
    i.updated_at = now
    events.unshift({
      id: nextId(events),
      incident_id: id,
      occurred_at: now,
      created_at: now,
      kind: 'status_change',
      description: 'Status changed from ' + prev + ' to ' + status,
      author: DEMO_USER,
      evidence_id: null,
    })
    return clone(enriched(i))
  },
  async timeline(id) {
    get(id)
    return clone(events.filter((e) => e.incident_id === id))
  },
  async addEvent(id, data) {
    get(id)
    const now = new Date().toISOString()
    const e: Event = {
      id: nextId(events),
      incident_id: id,
      created_at: now,
      occurred_at: now,
      ...data,
      evidence_id: data.evidence_id ?? null,
    }
    events.unshift(e)
    return clone(e)
  },
  async evidence(id) {
    get(id)
    return clone(evidence.filter((e) => e.incident_id === id))
  },
  async addMetadata(id, data) {
    get(id)
    const e: Evidence = {
      id: nextId(evidence),
      incident_id: id,
      ...data,
      sha256: data.sha256 ?? null,
      collected_at: new Date().toISOString(),
      superseded: false,
      has_file: false,
      size_bytes: null,
      content_type: null,
    }
    evidence.unshift(e)
    return clone(e)
  },
  async upload(id, data, file) {
    get(id)
    if (!file.synthetic) throw new Error('Use the sample file in offline demo mode.')
    const e: Evidence = {
      id: nextId(evidence),
      incident_id: id,
      ...data,
      sha256: FIXTURE_HASH,
      collected_at: new Date().toISOString(),
      superseded: false,
      has_file: true,
      size_bytes: file.size,
      content_type: file.mimeType,
    }
    evidence.unshift(e)
    return clone(e)
  },
  async verify(id, eid) {
    const e = evidence.find((e) => e.id === eid && e.incident_id === id)
    if (!e?.has_file || !e.sha256) throw new Error('No stored demo file')
    return {
      evidence_id: e.id,
      sha256: e.sha256,
      computed_sha256: e.sha256,
      intact: true,
      detail: 'Simulated demonstration only',
    }
  },
  async tasks(id) {
    get(id)
    return clone(tasks.filter((t) => t.incident_id === id))
  },
  async myTasks() {
    return clone(tasks.filter((t) => t.assignee === DEMO_USER))
  },
  async setTaskStatus(id, status) {
    const t = tasks.find((t) => t.id === id)
    if (!t) throw new Error('Task not found')
    t.status = status
    t.completed_at = status === 'done' ? new Date().toISOString() : null
    t.overdue = status !== 'done' && !!t.due_at && Date.parse(t.due_at) < Date.now()
    return clone(t)
  },
}
