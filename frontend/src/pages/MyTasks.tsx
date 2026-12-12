import { useEffect, useState } from 'react'
import { api, type Task } from '../api'
import { useShell } from '../Shell'
import { ErrorNote, ME, useLoad } from '../ui'
import { TaskItem } from './Dashboard'

export function MyTasks() {
  const { setCrumbs } = useShell()
  const [showDone, setShowDone] = useState(false)
  const { data, error, reload } = useLoad(() => api.myTasks(ME, showDone), [showDone])
  useEffect(() => setCrumbs(<span>My tasks</span>), [setCrumbs])

  async function toggle(t: Task) {
    await api.updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' })
    void reload()
  }

  return (
    <>
      <div className="page-head">
        <h1 className="grow">My tasks</h1>
        <label className="toggle"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />Show completed</label>
      </div>
      <ErrorNote error={error} />
      <section className="card" style={{ maxWidth: 720 }}>
        {data?.length === 0 && <div className="empty">Nothing assigned to you.</div>}
        {data?.map((t) => <TaskItem key={t.id} task={t} onToggle={toggle} />)}
      </section>
    </>
  )
}
