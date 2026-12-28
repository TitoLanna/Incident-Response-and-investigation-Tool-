import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  api, ApiError, STATUSES, TRANSITIONS,
  type EventKind, type Evidence, type EvidenceKind, type Incident, type Status, type Task, type TimelineEvent,
} from '../api'
import { cap, duration, localTitle, utcDateTime, utcTime, reviewedWindowLabel } from '../format'
import { useShell } from '../Shell'
import { Avatar, ErrorNote, ME, Person, SeverityPill, StatusPill, cssVar, kindColor, sevColor } from '../ui'
import { TaskItem } from './Dashboard'
import { HistoryPanel, RelatedIncidentsPanel } from './CaseContext'
import { EvidenceIntegrity } from './EvidenceIntegrity'

type Tab = 'timeline' | 'evidence' | 'tasks' | 'summary' | 'history' | 'related'
const KINDS: EventKind[] = ['action', 'finding', 'communication', 'detection', 'note']
const EV_KINDS: EvidenceKind[] = ['log', 'file', 'screenshot', 'ioc', 'url', 'other']

function Stepper({ status }: { status: Status }) {
  const idx = STATUSES.indexOf(status)
  return (
    <div className="stepper" aria-label={`Status: ${status}`}>
      {STATUSES.map((s, i) => (
        <span key={s} style={{ display: 'contents' }}>
          <span className={`step ${i < idx ? 'done' : i === idx ? 'current' : ''}`}><span className="dot" />{cap(s)}</span>
          {i < STATUSES.length - 1 && <span className={`step-line ${i < idx ? 'done' : ''}`} />}
        </span>
      ))}
    </div>
  )
}

function Hash({ value }: { value: string | null }) {
  const [copied, setCopied] = useState(false)
  if (!value) return <span className="muted">—</span>
  return (
    <span className="hash" title={value}>
      {value.slice(0, 8)}…{value.slice(-4)}
      <button
        onClick={async (e) => {
          e.stopPropagation()
          await navigator.clipboard?.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        }}
        aria-label="Copy SHA-256"
      >{copied ? 'copied' : 'copy'}</button>
    </span>
  )
}

export function IncidentDetail() {
  const id = Number(useParams().id)
  // A case change unmounts the old workspace, including pending request results.
  return <IncidentWorkspace key={id} id={id} />
}

function IncidentWorkspace({ id }: { id: number }) {
  const { setCrumbs } = useShell()
  const [incident, setIncident] = useState<Incident | null>(null)
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('timeline')
  const [statusMenu, setStatusMenu] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const composerRef = useRef<HTMLInputElement>(null)
  const addEvidenceRef = useRef<HTMLButtonElement>(null)
  const statusTrigger = useRef<HTMLButtonElement>(null)

  const load = useCallback(async () => {
    try {
      const [i, e, ev, t] = await Promise.all([api.incident(id), api.timeline(id), api.evidence(id), api.tasks(id)])
      setIncident(i); setEvents(e); setEvidence(ev); setTasks(t); setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [id])
  useEffect(() => { void load() }, [load])

  useEffect(() => {
    setCrumbs(<><Link to="/incidents">Incidents</Link><span className="sep">/</span><span className="mono" style={{ color: 'var(--text)' }}>{incident?.reference ?? '…'}</span></>)
  }, [setCrumbs, incident?.reference])

  // E focuses the timeline composer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (!sheet && !document.querySelector('dialog[open]') && e.key === 'e' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault(); setTab('timeline'); setTimeout(() => composerRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 2500) }

  async function patch(data: Parameters<typeof api.updateIncident>[1]) {
    try {
      setIncident(await api.updateIncident(id, data))
      setEvents(await api.timeline(id))
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err))
    }
  }

  if (error) return <ErrorNote error={error} />
  if (!incident) return <div className="muted">Loading…</div>

  const evById = new Map(evidence.map((e) => [e.id, e]))
  const open = tasks.filter((t) => t.status !== 'done')

  return (
    <>
      <section className="card inc-header">
        <span className="inc-stripe" style={cssVar('--c', sevColor(incident.severity))} />
        <div className="inc-header-body">
          <div className="row incident-heading">
            <SeverityPill severity={incident.severity} />
            <span className="mono secondary">{incident.reference}</span>
            <input
              className="inc-title"
              defaultValue={incident.title}
              key={incident.title}
              aria-label="Incident title"
              onBlur={(e) => e.target.value.trim() !== incident.title && e.target.value.trim().length >= 3 && patch({ title: e.target.value.trim(), actor: ME })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <button className="btn" onClick={() => { setTab('timeline'); composerRef.current?.focus() }} title="Shortcut: E">Add event</button>
            <div className="menu status-menu" onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setStatusMenu(false)
            }} onKeyDown={(e) => {
              if (e.key === 'Escape' && statusMenu) { e.stopPropagation(); setStatusMenu(false); statusTrigger.current?.focus() }
            }}>
              <button ref={statusTrigger} className="btn primary" onClick={() => setStatusMenu((o) => !o)} disabled={!TRANSITIONS[incident.status].length} aria-expanded={statusMenu}>Update status</button>
              {statusMenu && (
                <div className="menu-pop status-options">
                  {TRANSITIONS[incident.status].map((s) => (
                    <button type="button" className="status-option" key={s} onClick={() => { setStatusMenu(false); statusTrigger.current?.focus(); void patch({ status: s, actor: ME }) }}>
                      <StatusPill status={s} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="row incident-meta" style={{ gap: 24 }}>
            <Stepper status={incident.status} />
            <span className="grow" />
            <span className="person"><span className="muted">Commander</span><Avatar name={incident.commander} /><span style={{ color: 'var(--text)', fontWeight: 500 }}>{incident.commander}</span></span>
            <span className="secondary" style={{ fontSize: 13 }} title={localTitle(incident.created_at)}>Declared {duration(incident.created_at)} ago</span>
          </div>
        </div>
      </section>

      <div className="cols">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <nav className="tabs" role="tablist">
            {([['timeline', 'Timeline', events.length], ['evidence', 'Evidence', evidence.length], ['tasks', 'Tasks', tasks.length], ['summary', 'Summary', null], ['history', 'History', null], ['related', 'Related incidents', null]] as const).map(([k, l, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>
                {l}{n !== null && <small>{n}</small>}
              </button>
            ))}
          </nav>

          {tab === 'timeline' && (
            <>
              <Composer key={id} inputRef={composerRef} evidence={evidence} onAdd={async (data) => { await api.addEvent(id, data); setEvents(await api.timeline(id)) }} />
              <section className="card">
                {events.map((e) => (
                  <div key={e.id} className="event" style={cssVar('--c', kindColor[e.kind])}>
                    <div className="event-time" title={localTitle(e.occurred_at)}>{utcTime(e.occurred_at)}<small>{utcDateTime(e.occurred_at).slice(0, 10)} UTC</small></div>
                    <span className="event-dot" />
                    <div className="event-body">
                      <div className="row" style={{ gap: 8 }}>
                        <span className="kind-tag">{e.kind.replace('_', ' ').toUpperCase()}</span>
                        <span className="muted" style={{ fontSize: 12 }}>by {e.author}</span>
                      </div>
                      <div className="event-description">{e.description}</div>
                      {e.evidence_id && evById.get(e.evidence_id) && (
                        <button className="ev-chip" onClick={() => setTab('evidence')}>{evById.get(e.evidence_id)!.name}</button>
                      )}
                    </div>
                  </div>
                ))}
                {!events.length && <div className="empty">No timeline events yet.</div>}
              </section>
            </>
          )}

          {tab === 'evidence' && (
            <section className="card">
              <div className="card-head"><h3>Evidence</h3><span className="muted" style={{ fontSize: 12 }}>Append-only — items can be superseded, never deleted</span><button ref={addEvidenceRef} className="btn sm" onClick={() => setSheet(true)}>Add evidence</button></div>
              <p className="context-note secondary">Verification compares the stored file with its recorded hash. It does not establish collection identity or authenticity. Results reflect this view only.</p>
              <p className="table-scroll-hint secondary">Scroll the evidence table horizontally to see all fields and actions.</p>
              <div className="evidence-table-scroll" tabIndex={0} role="region" aria-label="Evidence records">
              <table className="table evidence-table" role="table">
                <colgroup><col style={{ width: '19%' }} /><col style={{ width: '8%' }} /><col style={{ width: '13%' }} /><col style={{ width: '20%' }} /><col style={{ width: '13%' }} /><col style={{ width: '15%' }} /><col style={{ width: '12%' }} /></colgroup>
                <thead role="rowgroup"><tr role="row"><th role="columnheader">Name</th><th role="columnheader">Kind</th><th role="columnheader">Source</th><th role="columnheader">SHA-256 / integrity</th><th role="columnheader">Collected by</th><th role="columnheader">Collected at</th><th role="columnheader">Actions</th></tr></thead>
                <tbody role="rowgroup">
                  {evidence.map((ev) => (
                    <tr key={ev.id} role="row" className={ev.superseded ? 'superseded' : ''} style={{ cursor: 'default' }} title={ev.notes || undefined}>
                      <td role="cell" className="mono" style={{ color: 'var(--text)' }}><span>{ev.name}</span>{ev.superseded && <span className="muted"> (superseded)</span>}
                        {ev.has_file && ev.size_bytes !== null && <div className="evidence-file-size secondary">{fileSize(ev.size_bytes)} · Stored file</div>}</td>
                      <td role="cell"><span className="evidence-cell-label" aria-hidden="true">Kind</span><span className="chip">{ev.kind}</span></td>
                      <td role="cell" className="secondary"><span className="evidence-cell-label" aria-hidden="true">Source</span>{ev.source || '—'}</td>
                      <td role="cell"><span className="evidence-cell-label" aria-hidden="true">SHA-256 / integrity</span><div className="evidence-hash-cell"><Hash value={ev.sha256} /><EvidenceIntegrity key={`${id}:${ev.id}:${ev.sha256}`} evidence={ev} /></div></td>
                      <td role="cell" className="secondary"><span className="evidence-cell-label" aria-hidden="true">Collected by</span>{ev.collected_by}</td>
                      <td role="cell" className="mono secondary" title={localTitle(ev.collected_at)}><span className="evidence-cell-label" aria-hidden="true">Collected at</span>{utcDateTime(ev.collected_at)}</td>
                      <td role="cell">
                        {!ev.superseded && (
                          <button className="btn ghost sm" onClick={async () => {
                            if (!window.confirm(`Mark ${ev.name} as superseded? It stays in the record.`)) return
                            await api.annotateEvidence(id, ev.id, { superseded: true }); setEvidence(await api.evidence(id))
                          }}>Supersede</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              {!evidence.length && <div className="empty">No evidence collected yet.</div>}
            </section>
          )}

          {tab === 'tasks' && <TasksTab tasks={tasks} onChange={async () => setTasks(await api.tasks(id))} incidentId={id} />}

          {tab === 'history' && <HistoryPanel incidentId={id} />}
          {tab === 'related' && <RelatedIncidentsPanel incidentId={id} />}

          {tab === 'summary' && (
            <section className="card summary">
              <dl>
                <div><dt>Detected</dt><dd>{utcDateTime(incident.detected_at)}</dd></div>
                <div><dt>Contained</dt><dd>{incident.contained_at ? utcDateTime(incident.contained_at) : '—'}</dd></div>
                <div><dt>Resolved</dt><dd>{incident.resolved_at ? utcDateTime(incident.resolved_at) : '—'}</dd></div>
                <div><dt>Duration</dt><dd>{duration(incident.detected_at, incident.resolved_at ?? new Date())}</dd></div>
              </dl>
              <label className="field">
                <span>Summary</span>
                <textarea className="textarea" style={{ minHeight: 160 }} defaultValue={incident.summary} key={incident.updated_at}
                  onBlur={(e) => e.target.value !== incident.summary && patch({ summary: e.target.value, actor: ME }).then(() => flash('Summary saved'))} />
              </label>
            </section>
          )}
        </div>

        <aside className="case-facts" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card facts">
            <h3 style={{ margin: 0, fontSize: 14 }}>Key facts</h3>
            <div className="fact"><span>Severity</span>
              <select className="select" style={{ width: 'auto', padding: '2px 8px' }} value={incident.severity} onChange={(e) => patch({ severity: e.target.value as Incident['severity'], actor: ME })} aria-label="Severity">
                {['SEV1', 'SEV2', 'SEV3', 'SEV4'].map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="fact"><span>Status</span><StatusPill status={incident.status} /></div>
            <div className="fact"><span>Commander</span><Person name={incident.commander} /></div>
            <div className="fact"><span>Detected</span><span className="mono" title={localTitle(incident.detected_at)}>{utcDateTime(incident.detected_at)}</span></div>
            <div className="fact"><span>Time to contain</span><span className="mono">{incident.contained_at ? duration(incident.detected_at, incident.contained_at) : '—'}</span></div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{incident.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div>
          </section>
          <section className="card">
            <div className="card-head"><h3>Open tasks</h3><span className="muted" style={{ fontSize: 12 }}>{open.length} of {tasks.length}</span></div>
            {open.slice(0, 4).map((t) => (
              <div key={t.id} className="mini-row" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
                <Avatar name={t.assignee} />
                <span className={`mono ${t.overdue ? 'danger' : 'secondary'}`} style={{ fontSize: 12 }}>{t.due_at ? utcTime(t.due_at, false) : '—'}</span>
              </div>
            ))}
            {!open.length && <div className="mini-row muted">All tasks done.</div>}
          </section>
          <section className="card">
            <div className="card-head"><h3>Recent evidence</h3></div>
            {evidence.slice(0, 3).map((ev) => (
              <div key={ev.id} className="mini-row">
                <div className="row" style={{ gap: 8 }}><span className="mono">{ev.name}</span><span className="chip">{ev.kind}</span></div>
                <Hash value={ev.sha256} />
                <span className="secondary" style={{ fontSize: 12 }}>Collected by {ev.collected_by} · {utcTime(ev.collected_at, false)} UTC</span>
              </div>
            ))}
            {!evidence.length && <div className="mini-row muted">None yet.</div>}
          </section>
        </aside>
      </div>

      {sheet && <EvidenceSheet onClose={() => setSheet(false)} onSave={async (data, file) => {
        const saved = file ? await api.uploadEvidence(id, file, data) : await api.addEvidence(id, data)
        // Use the confirmed POST result instead of refreshing and risking a duplicate
        // upload if the write succeeded but the follow-up GET failed.
        if (saved.incident_id !== id || !Number.isInteger(saved.id) ||
          (file && (!saved.has_file || !/^[a-f0-9]{64}$/.test(saved.sha256 ?? '') || saved.size_bytes !== file.size))) {
          throw new Error('Unexpected save response')
        }
        setEvidence((current) => [...current.filter((ev) => ev.id !== saved.id), saved])
        setSheet(false)
        flash(file ? 'File stored. SHA-256 recorded.' : 'Evidence added')
      }} returnFocus={addEvidenceRef} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

function Composer({ onAdd, evidence, inputRef }: {
  onAdd: (d: { kind: EventKind; description: string; author: string; occurred_at?: string; evidence_id?: number | null }) => Promise<void>
  evidence: Evidence[]
  inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const [kind, setKind] = useState<EventKind>('action')
  const [text, setText] = useState('')
  const [time, setTime] = useState('')
  const [evId, setEvId] = useState<string>('')
  const [reviewStart, setReviewStart] = useState('')
  const [reviewEnd, setReviewEnd] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy || !text.trim()) return
    let description = text.trim()
    try {
      const reviewed = reviewedWindowLabel(reviewStart, reviewEnd)
      if (reviewed) description += '\n' + reviewed
      if (description.length > 5000) throw new Error('Keep the event description and reviewed window within 5,000 characters.')
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error))
      return
    }
    let occurred_at: string | undefined
    if (time) {
      // HH:MM interpreted as today in UTC
      const [h, m] = time.split(':').map(Number)
      const d = new Date()
      d.setUTCHours(h, m, 0, 0)
      occurred_at = d.toISOString()
    }
    setBusy(true); setErr(null)
    try {
      await onAdd({ kind, description, author: ME, occurred_at, evidence_id: evId ? Number(evId) : null })
      setText(''); setTime(''); setEvId(''); setReviewStart(''); setReviewEnd('')
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="composer">
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as EventKind)} aria-label="Event kind">
          {KINDS.map((k) => <option key={k} value={k}>{cap(k)}</option>)}
        </select>
        <input ref={inputRef} className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe what happened…" aria-label="Event description" />
        {evidence.length > 0 && (
          <select className="select" style={{ width: 150 }} value={evId} onChange={(e) => setEvId(e.target.value)} aria-label="Link evidence">
            <option value="">No evidence</option>
            {evidence.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
          </select>
        )}
        <input className="input time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time (UTC), defaults to now" title="UTC — leave empty for now" />
        <button className="btn" disabled={busy || !text.trim()}>Add</button>
      </div>
      <details className="review-window">
        <summary>Reviewed time window ({reviewStart || reviewEnd ? 'draft' : 'optional'})</summary>
        <p className="secondary">Record the UTC range you checked. Use Link evidence above to add a source.</p>
        <div className="review-window-fields">
          <label className="field"><span>Review start (UTC)</span><input className="input" type="datetime-local" value={reviewStart} onChange={(e) => setReviewStart(e.target.value)} /></label>
          <label className="field"><span>Review end (UTC)</span><input className="input" type="datetime-local" value={reviewEnd} onChange={(e) => setReviewEnd(e.target.value)} /></label>
          {(reviewStart || reviewEnd) && <button className="btn ghost sm" type="button" onClick={() => { setReviewStart(''); setReviewEnd(''); setErr(null) }}>Clear window</button>}
        </div>
      </details>
      {err && <div role="alert" className="error" style={{ padding: '0 12px 12px' }}>{err}</div>}
    </form>
  )
}

function TasksTab({ tasks, onChange, incidentId }: { tasks: Task[]; onChange: () => Promise<void>; incidentId: number }) {
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState(ME)
  const groups: [string, Task[]][] = [
    ['In progress', tasks.filter((t) => t.status === 'in_progress')],
    ['To do', tasks.filter((t) => t.status === 'todo')],
    ['Done', tasks.filter((t) => t.status === 'done')],
  ]
  return (
    <section className="card">
      <form className="composer" onSubmit={async (e) => {
        e.preventDefault()
        if (!title.trim()) return
        await api.addTask(incidentId, { title: title.trim(), assignee: assignee.trim() || null })
        setTitle(''); await onChange()
      }}>
        <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New task…" aria-label="Task title" />
        <input className="input" style={{ width: 180 }} value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assignee" />
        <button className="btn" disabled={!title.trim()}>Add task</button>
      </form>
      {groups.map(([label, list]) => list.length > 0 && (
        <div key={label} className="task-group">
          <h4 className="label">{label}</h4>
          {list.map((t) => (
            <div key={t.id} className="case-task-item">
              <div className="grow"><TaskItem task={t} showRef={false} onToggle={async () => { await api.updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' }); await onChange() }} /></div>
              <div className="case-task-assignee" style={{ padding: '0 16px', borderTop: '1px solid var(--border)', alignSelf: 'stretch', display: 'flex', alignItems: 'center' }}><Person name={t.assignee} /></div>
            </div>
          ))}
        </div>
      ))}
      {!tasks.length && <div className="empty">No tasks yet.</div>}
    </section>
  )
}

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

type EvidenceDraft = { name: string; kind: EvidenceKind; source: string; sha256: string | null; collected_by: string; notes: string }

function EvidenceSheet({ onClose, onSave, returnFocus }: {
  onClose: () => void
  onSave: (data: EvidenceDraft, file: File | null) => Promise<void>
  returnFocus: React.RefObject<HTMLButtonElement | null>
}) {
  const [mode, setMode] = useState<'file' | 'metadata'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [f, setF] = useState({ name: '', kind: 'file' as EvidenceKind, source: '', sha256: '', notes: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const submitting = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((old) => ({ ...old, [k]: e.target.value }))
  useEffect(() => {
    const panel = dialog.current
    const trigger = returnFocus.current
    panel?.showModal()
    return () => { panel?.close(); trigger?.focus() }
  }, [returnFocus])
  function changeMode(next: 'file' | 'metadata') {
    if (next === mode) return
    setMode(next); setFile(null); setErr(null)
    setF((old) => ({ ...old, name: '', kind: next === 'file' ? 'file' : 'log', sha256: '' }))
  }

  return (
    <dialog ref={dialog} className="sheet evidence-sheet" aria-labelledby="evidence-sheet-title"
      onCancel={(e) => { e.preventDefault(); if (!submitting.current) onClose() }}
      onKeyDown={(e) => e.stopPropagation()}>
      <form onSubmit={async (e) => {
        e.preventDefault()
        if (submitting.current || uncertain) return
        setErr(null)
        if (!f.name.trim()) { setErr('Enter an evidence name.'); return }
        if (mode === 'file' && (!file || !file.size)) { setErr('Choose a non-empty file.'); return }
        submitting.current = true; setBusy(true)
        try {
          await onSave({ ...f, name: f.name.trim(), sha256: mode === 'metadata' ? f.sha256.trim() || null : null, collected_by: ME }, mode === 'file' ? file : null)
        } catch (e2) {
          // A network/server failure may follow a successful append. Do not retry
          // an ambiguous write without reviewing the case.
          if (e2 instanceof ApiError && [400, 401, 403, 404, 413, 422].includes(e2.status)) {
            setErr(e2.message)
          } else {
            setErr('Save could not be confirmed. Close and reload the case to check whether evidence was added before retrying.')
            setUncertain(true)
          }
        } finally {
          submitting.current = false; setBusy(false)
        }
      }}>
        <div className="modal-head"><h2 id="evidence-sheet-title">Add evidence</h2><p>Recorded as collected by {ME}, now. Evidence can't be deleted once added.</p></div>
        <fieldset className="modal-body evidence-form-fields" disabled={busy || uncertain}>
          <fieldset className="evidence-mode">
            <legend>Evidence entry</legend>
            <label className={mode === 'file' ? 'selected' : ''}><input type="radio" name="evidence-mode" checked={mode === 'file'} onChange={() => changeMode('file')} /> Upload file</label>
            <label className={mode === 'metadata' ? 'selected' : ''}><input type="radio" name="evidence-mode" checked={mode === 'metadata'} onChange={() => changeMode('metadata')} /> Metadata only</label>
          </fieldset>
          {mode === 'file' && <div className="evidence-upload-box">
            <label className="field"><span>Evidence file</span><input required className="input evidence-file-input" type="file" onChange={(e) => {
              const next = e.target.files?.[0] ?? null
              setFile(next); setErr(null)
              setF((old) => ({ ...old, name: next ? next.name.slice(0, 255) : '' }))
            }} /></label>
            {file && <div className="evidence-selected secondary" role="status">{file.name} · {fileSize(file.size)}</div>}
            <p className="secondary">The server computes SHA-256 from the stored bytes. Use synthetic files only in this preview.</p>
          </div>}
          <label className="field"><span>Name</span><input className="input" required maxLength={255} value={f.name} onChange={set('name')} placeholder="auth-success-export.csv" /></label>
          <label className="field"><span>Kind</span><select className="select" value={f.kind} onChange={set('kind')}>{EV_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label className="field"><span>Source</span><input className="input" maxLength={255} value={f.source} onChange={set('source')} placeholder="Where it came from" /></label>
          {mode === 'metadata' && <label className="field"><span>SHA-256 (optional, supplied by analyst)</span><input className="input mono" value={f.sha256} onChange={set('sha256')} placeholder="64 hex characters" pattern="[0-9a-fA-F]{64}" /></label>}
          <label className="field"><span>Notes</span><textarea className="textarea" value={f.notes} onChange={set('notes')} /></label>
        </fieldset>
        {err && <p className="evidence-form-message error" role="alert">{err}</p>}
        {busy && <p className="evidence-form-message secondary" role="status">{mode === 'file' ? 'Uploading and hashing file…' : 'Saving evidence…'}</p>}
        <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={onClose} disabled={busy}>{uncertain ? 'Close' : 'Cancel'}</button><button className="btn primary" disabled={busy || uncertain}>{busy ? 'Saving…' : mode === 'file' ? 'Upload evidence' : 'Add evidence'}</button></div>
      </form>
    </dialog>
  )
}
