import { useCallback, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { api, message } from '../../src/client'
import { C, Empty, ErrorBox, Loading, Page, S, Section, Segments, TaskRow, useResource } from '../../src/ui'
import type { Task } from '../../src/types'
type Filter = 'open' | 'all' | 'done'
export default function Tasks() {
  const r = useResource(useCallback((s) => api.myTasks(s), [])),
    [filter, setFilter] = useState<Filter>('all'),
    [saving, setSaving] = useState<number | null>(null),
    [err, setErr] = useState<string | null>(null)
  const guard = useRef(false),
    all = r.data ?? [],
    open = all.filter((t) => t.status !== 'done'),
    done = all.length - open.length,
    pct = all.length ? Math.round((done / all.length) * 100) : 0
  const shown = all.filter(
    (t) => filter === 'all' || (filter === 'done' ? t.status === 'done' : t.status !== 'done'),
  )
  const groups = [
    { title: 'Overdue', items: shown.filter((t) => t.status !== 'done' && t.overdue) },
    { title: 'Open tasks', items: shown.filter((t) => t.status !== 'done' && !t.overdue) },
    { title: 'Recently completed', items: shown.filter((t) => t.status === 'done') },
  ]
  async function toggle(t: Task) {
    if (guard.current) return
    guard.current = true
    setSaving(t.id)
    setErr(null)
    try {
      const updated = await api.setTaskStatus(t.id, t.status === 'done' ? 'todo' : 'done')
      if (updated.id !== t.id) throw Error('Unexpected task response')
      r.setData((old) => old?.map((x) => (x.id === updated.id ? updated : x)) ?? null)
    } catch (e) {
      setErr(message(e) + ' — refresh before retrying')
    } finally {
      guard.current = false
      setSaving(null)
    }
  }
  return (
    <Page refresh={r.busy} onRefresh={r.reload}>
      <Text style={S.eyebrow}>YOUR SHIFT</Text>
      <Text style={S.h1}>My tasks</Text>
      <Text style={S.muted}>
        {open.length} open · {done} completed
      </Text>
      <View style={S.card}>
        <View style={S.row}>
          <View style={S.grow}>
            <Text style={S.eyebrow}>TASK PROGRESS</Text>
            <Text style={S.h2}>
              {done} of {all.length} complete
            </Text>
          </View>
          <Text style={{ fontSize: 26, fontWeight: '800', color: C.blue }}>{pct}%</Text>
        </View>
        <View style={{ height: 6, backgroundColor: C.stroke, borderRadius: 4 }}>
          <View style={{ width: pct + '%', height: 6, backgroundColor: C.blue, borderRadius: 4 }} />
        </View>
      </View>
      <Segments<Filter>
        value={filter}
        onChange={setFilter}
        items={[
          { value: 'open', label: 'Open ' + open.length },
          { value: 'all', label: 'All' },
          { value: 'done', label: 'Completed' },
        ]}
      />
      {err && (
        <ErrorBox
          error={err}
          retry={() => {
            setErr(null)
            r.reload()
          }}
        />
      )}
      {r.error ? (
        <ErrorBox error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Loading />
      ) : !shown.length ? (
        <Empty text="No tasks in this filter" />
      ) : (
        groups
          .filter((g) => g.items.length)
          .map((g) => (
            <View key={g.title} style={{ gap: 9 }}>
              <Section title={g.title} detail={g.items.length + ' tasks'} />
              {g.items.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  busy={saving !== null}
                  onToggle={() => void toggle(task)}
                  onOpen={() => router.push('/incident/' + task.incident_id)}
                />
              ))}
            </View>
          ))
      )}
    </Page>
  )
}
