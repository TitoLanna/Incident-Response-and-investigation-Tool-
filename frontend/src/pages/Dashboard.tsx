import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, type Task } from '../api'
import { dueLabel, duration, minutesLabel } from '../format'
import { useShell } from '../Shell'
import { ErrorNote, ME, Person, SeverityPill, StatusPill, useLoad } from '../ui'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export function TaskItem({ task, onToggle, showRef = true }: { task: Task; onToggle: (t: Task) => void; showRef?: boolean }) {
  const done = task.status === 'done'
  return (
    <div className={`task-row ${done ? 'done' : ''}`}>
      <input type="checkbox" className="check" checked={done} onChange={() => onToggle(task)} aria-label={`Mark "${task.title}" ${done ? 'not done' : 'done'}`} />
      <div className="grow">
        <div className="task-title">{task.title}</div>
        <div className="meta">
          {showRef && task.incident_reference && (
            <Link to={`/incidents/${task.incident_id}`} className="mono muted">{task.incident_reference}</Link>
          )}
          <span className={task.overdue ? 'danger' : 'secondary'}>{dueLabel(task)}</span>
        </div>
      </div>
    </div>
  )
}

export function Dashboard() {
  const { setCrumbs, refreshKey } = useShell()
  const navigate = useNavigate()
  const { data, error, reload, setData } = useLoad(() => api.dashboard(ME), [refreshKey])
  useEffect(() => setCrumbs(<span>Dashboard</span>), [setCrumbs])
  useEffect(() => {
    const t = setInterval(reload, 30_000) // keep ages and counts fresh during a live incident
    return () => clearInterval(t)
  }, [reload])

  async function toggle(task: Task) {
    const updated = await api.updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })
    setData((d) => d && { ...d, my_tasks: d.my_tasks.map((t) => (t.id === updated.id ? updated : t)) })
    void reload()
  }

  const s = data?.stats
  const myOverdue = data?.my_tasks.filter((t) => t.overdue).length ?? 0
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting()}, {ME.split(' ')[0]}</h1>
          <p>
            {s ? (s.high_severity_active ? `${s.high_severity_active} high-severity incident${s.high_severity_active > 1 ? 's' : ''} need attention` : 'No high-severity incidents active') : 'Loading…'}
          </p>
        </div>
      </div>
      <ErrorNote error={error} />
      <div className="tiles">
        <div className="card tile"><span className="label">Open incidents</span><span className="value">{s?.open_incidents ?? '–'}</span><small>Open, investigating or contained</small></div>
        <div className="card tile"><span className="label">SEV1 / SEV2 active</span><span className="value" style={{ color: s?.high_severity_active ? 'var(--sev1)' : undefined }}>{s?.high_severity_active ?? '–'}</span><small>{s ? `${s.sev1_active} SEV1 · ${s.sev2_active} SEV2` : ' '}</small></div>
        <div className="card tile"><span className="label">Mean time to resolve · 30d</span><span className="value">{s ? minutesLabel(s.mttr_minutes_30d) : '–'}</span><small>Detection to resolution</small></div>
        <div className="card tile"><span className="label">Tasks overdue</span><span className="value" style={{ color: s?.tasks_overdue ? 'var(--sev2)' : undefined }}>{s?.tasks_overdue ?? '–'}</span><small>{myOverdue} assigned to you</small></div>
      </div>
      <div className="dash-body">
        <section className="card">
          <div className="card-head"><h2>Active incidents</h2><Link to="/incidents" className="link">View all →</Link></div>
          {data && data.active_incidents.length === 0 ? (
            <div className="empty">No active incidents.</div>
          ) : (
            <div className="queue-table-scroll" tabIndex={0} role="region" aria-label="Active incidents">
              <table className="table roomy">
                <thead><tr><th>Sev</th><th>Ref</th><th>Title</th><th>Status</th><th>Commander</th><th>Age</th></tr></thead>
                <tbody>
                  {data?.active_incidents.map((i) => (
                    <tr key={i.id} onClick={() => navigate(`/incidents/${i.id}`)}>
                      <td><SeverityPill severity={i.severity} /></td>
                      <td className="mono secondary">{i.reference}</td>
                      <td className="title">{i.title}</td>
                      <td><StatusPill status={i.status} /></td>
                      <td><Person name={i.commander} /></td>
                      <td className="mono secondary">{duration(i.detected_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="card">
          <div className="card-head"><h2>My tasks</h2><Link to="/tasks" className="link">All</Link></div>
          {data?.my_tasks.length === 0 && <div className="empty">Nothing assigned to you.</div>}
          {data?.my_tasks.map((t) => <TaskItem key={t.id} task={t} onToggle={toggle} />)}
        </section>
      </div>
    </>
  )
}
