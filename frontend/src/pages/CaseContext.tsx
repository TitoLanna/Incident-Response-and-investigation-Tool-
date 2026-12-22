import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type AuditEntry, type IncidentLink } from '../api'
import { utcDateTime, utcTime } from '../format'
import { SeverityPill, StatusPill } from '../ui'

type LoadState<T> = { status: 'loading' } | { status: 'ready'; rows: T[] } | { status: 'error'; message: string }

// Each tab owns its request. Abort on refresh/unmount, and ignore stale results
// even if the transport cannot cancel a response.
function useCaseRows<T>(id: number, fetchRows: (id: number, signal: AbortSignal) => Promise<T[]>) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetchRows(id, controller.signal).then(
      rows => { if (!controller.signal.aborted) setState({ status: 'ready', rows }) },
      error => { if (!controller.signal.aborted) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }) },
    )
    return () => controller.abort()
  }, [id, fetchRows, revision])
  const refresh = () => {
    setState({ status: 'loading' })
    setRevision(n => n + 1)
  }
  return { state, refresh }
}

function PanelState<T>({ state, empty, refresh }: { state: LoadState<T>; empty: string; refresh: () => void }) {
  if (state.status === 'loading') return <div className="empty" role="status">Loading…</div>
  if (state.status === 'error') return (
    <div className="empty" role="alert">
      <span>Could not load this case data: {state.message}</span>
      <button className="btn sm" onClick={refresh}>Retry</button>
    </div>
  )
  if (!state.rows.length) return <div className="empty" role="status">{empty}</div>
  return null
}

const actionLabels = new Map([
  ['create', 'Created'], ['update', 'Updated'], ['delete', 'Removed'],
  ['approve', 'Approved'], ['request_changes', 'Requested changes'], ['publish', 'Published'],
  ['accept', 'Accepted'], ['discard', 'Discarded'],
])
const entityLabels = new Map([
  ['incidents', 'Incident'], ['timeline_events', 'Timeline event'], ['tasks', 'Task'],
  ['evidence', 'Evidence'], ['incident_links', 'Related incident link'], ['reviews', 'Review'],
  ['stakeholder_updates', 'Stakeholder update'], ['update_approvals', 'Approval'],
  ['summary_drafts', 'Summary draft'],
])
function displayValue(value: unknown) {
  if (value === undefined) return 'Not recorded'
  if (value === null) return 'None'
  if (typeof value === 'string') return value || '(empty)'
  return JSON.stringify(value)
}
function KeyChanges({ row }: { row: AuditEntry }) {
  const fields = ['severity', 'status', 'commander', 'assignee']
  const changes = fields.filter(field => row.before && row.after &&
    Object.hasOwn(row.before, field) && Object.hasOwn(row.after, field))
  if (!changes.length) return null
  return <div className="audit-key-changes">{changes.map(field => (
    <span key={field}><b>{field}:</b> {displayValue(row.before?.[field])} → {displayValue(row.after?.[field])}</span>
  ))}</div>
}

function AuditChanges({ row }: { row: AuditEntry }) {
  const before = row.before ?? {}
  const after = row.after ?? {}
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
  if (!fields.length) return <p className="secondary">No field details recorded.</p>
  return (
    <dl className="audit-fields">
      {fields.map(field => (
        <div key={field} className="audit-field">
          <dt>{field.replaceAll('_', ' ')}</dt>
          <dd>
            {Object.hasOwn(before, field) && <span><b>Before:</b> {displayValue(before[field])}</span>}
            {Object.hasOwn(after, field) && <span><b>After:</b> {displayValue(after[field])}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function HistoryPanel({ incidentId }: { incidentId: number }) {
  const { state, refresh } = useCaseRows(incidentId, api.audit)
  return (
    <section className="card context-panel" aria-label="Case history">
      <div className="card-head"><h3>History</h3><button className="btn sm" disabled={state.status === 'loading'} onClick={refresh}>Refresh history</button></div>
      <p className="context-note secondary">Latest 100 recorded changes, newest first. Actors are reported by the app; identity is not verified in this preview.</p>
      <PanelState state={state} empty="No recorded changes yet." refresh={refresh} />
      {state.status === 'ready' && (
        <ul className="context-list">
          {state.rows.map(row => (
            <li className="context-entry" key={row.id}>
              <div className="row context-meta">
                <strong>{actionLabels.get(row.action) ?? 'Unrecognized action'}</strong>
                <span className="chip">{entityLabels.get(row.entity_type) ?? row.entity_type}{row.entity_id != null ? ` #${row.entity_id}` : ''}</span>
                <span className="grow" />
                <time className="mono secondary" dateTime={row.at}>{utcDateTime(row.at).slice(0, 10)} {utcTime(row.at)} UTC</time>
              </div>
              <div className="secondary">Reported actor: {row.actor || 'Not recorded'}</div>
              {!actionLabels.has(row.action) && <div className="secondary">Action code: {row.action}</div>}
              <KeyChanges row={row} />
              <details>
                <summary>Field details</summary>
                <AuditChanges row={row} />
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function RelatedIncidentsPanel({ incidentId }: { incidentId: number }) {
  const { state, refresh } = useCaseRows<IncidentLink>(incidentId, api.links)
  return (
    <section className="card context-panel" aria-label="Related incidents">
      <div className="card-head"><h3>Related incidents</h3><button className="btn sm" disabled={state.status === 'loading'} onClick={refresh}>Refresh links</button></div>
      <p className="context-note secondary">Recorded case links. A relationship does not automatically merge or close either case.</p>
      <PanelState state={state} empty="No linked incidents yet." refresh={refresh} />
      {state.status === 'ready' && (
        <ul className="context-list">
          {state.rows.map(link => (
            <li className="context-entry" key={link.id}>
              <div className="row context-meta">
                <span className="chip">{link.label || 'Linked incident'}</span>
                <SeverityPill severity={link.incident.severity} />
                <StatusPill status={link.incident.status} />
              </div>
              <Link className="context-link" to={`/incidents/${link.incident.id}`}><span className="mono">{link.incident.reference}</span> {link.incident.title}</Link>
              <div className="secondary">Reason: {link.note || 'Not recorded'}</div>
              <div className="secondary">Commander: {link.incident.commander} · Linked by {link.created_by} · {utcDateTime(link.created_at)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
