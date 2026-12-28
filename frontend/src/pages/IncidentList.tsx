import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ACTIVE, api, SEVERITIES, STATUSES, type Severity, type Status } from '../api'
import { ago, cap, duration } from '../format'
import { useShell } from '../Shell'
import { ErrorNote, ME, Person, SeverityPill, StatusPill, useLoad } from '../ui'

function MultiSelect<T extends string>({ label, options, value, onChange, render }: {
  label: string; options: T[]; value: T[]; onChange: (v: T[]) => void; render?: (v: T) => string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="menu">
      <button type="button" className="chip" onClick={() => setOpen((o) => !o)} aria-expanded={open}>+ {label}</button>
      {open && (
        <div className="menu-pop" onMouseLeave={() => setOpen(false)}>
          {options.map((o) => (
            <label key={o}>
              <input type="checkbox" checked={value.includes(o)} onChange={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])} />
              {render ? render(o) : o}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export function IncidentList() {
  const { setCrumbs, refreshKey } = useShell()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [severity, setSeverity] = useState<Severity[]>([])
  const [status, setStatus] = useState<Status[]>([])
  const [mine, setMine] = useState(false)

  useEffect(() => setCrumbs(<span>Incidents</span>), [setCrumbs])
  useEffect(() => setQ(params.get('q') ?? ''), [params])

  const [debounced, setDebounced] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200)
    return () => clearTimeout(t)
  }, [q])

  const { data, error } = useLoad(
    () => api.incidents({ q: debounced, severity, status, commander: mine ? ME : undefined }),
    [debounced, severity.join(), status.join(), mine, refreshKey],
  )
  const active = data?.filter((i) => ACTIVE.includes(i.status)).length ?? 0
  const filtered = Boolean(q || severity.length || status.length || mine)

  return (
    <>
      <div className="page-head">
        <h1 className="grow">Incidents</h1>
        <span className="secondary" style={{ fontSize: 13 }}>{data ? `${data.length} incidents · ${active} active` : ''}</span>
      </div>
      <div className="filters">
        <input
          className="input"
          value={q}
          onChange={(e) => { setQ(e.target.value); setParams(e.target.value ? { q: e.target.value } : {}, { replace: true }) }}
          placeholder="Search title, reference or tag"
          aria-label="Filter incidents"
        />
        {severity.length > 0 && <span className="chip active">Severity: {severity.join(', ')} <button onClick={() => setSeverity([])} aria-label="Clear severity">×</button></span>}
        {status.length > 0 && <span className="chip active">Status: {status.map(cap).join(', ')} <button onClick={() => setStatus([])} aria-label="Clear status">×</button></span>}
        <MultiSelect label="Severity" options={SEVERITIES} value={severity} onChange={setSeverity} />
        <MultiSelect label="Status" options={STATUSES} value={status} onChange={setStatus} render={cap} />
        <span className="grow" />
        <label className="toggle"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only mine</label>
      </div>
      <ErrorNote error={error} />
      <section className="card">
        {data && data.length === 0 ? (
          <div className="empty">
            {filtered ? 'No incidents match these filters.' : 'No incidents yet.'}
          </div>
        ) : (
          <div className="queue-table-scroll" tabIndex={0} role="region" aria-label="Incident queue">
            <table className="table">
              <thead><tr><th>Sev</th><th>Ref</th><th>Title</th><th>Status</th><th>Commander</th><th>Age</th><th>Updated</th></tr></thead>
              <tbody>
                {data?.map((i) => (
                  <tr key={i.id} onClick={() => navigate(`/incidents/${i.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/incidents/${i.id}`)}>
                    <td><SeverityPill severity={i.severity} /></td>
                    <td className="mono secondary">{i.reference}</td>
                    <td className="title">{i.title}</td>
                    <td><StatusPill status={i.status} /></td>
                    <td><Person name={i.commander} /></td>
                    <td className="mono secondary">{duration(i.detected_at, i.resolved_at ?? new Date())}</td>
                    <td className="muted">{ago(i.last_event_at ?? i.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
