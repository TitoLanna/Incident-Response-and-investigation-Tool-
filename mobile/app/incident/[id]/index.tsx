import { useCallback, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { api, isDemo, message, ME } from '../../../src/client'
import type { Event, Task } from '../../../src/types'
import { TRANSITIONS } from '../../../src/types'
import {
  Avatar,
  Button,
  C,
  Empty,
  ErrorBox,
  I,
  Info,
  Loading,
  Page,
  S,
  Section,
  Segments,
  SeverityBadge,
  StatusLabel,
  TaskRow,
  cap,
  clock,
  due,
  duration,
  parseId,
  useResource,
} from '../../../src/ui'
type Tab = 'overview' | 'timeline' | 'evidence' | 'tasks'
const eventsNewest = (events: Event[]) =>
  [...events].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
function Timeline({ events, id }: { events: Event[]; id: number }) {
  if (!events.length) return <Empty text="No events recorded yet" />
  return (
    <View style={{ gap: 10 }}>
      {events.map((e) => (
        <View key={e.id} style={[S.row, { alignItems: 'flex-start' }]}>
          <View
            style={{
              height: 11,
              width: 11,
              borderRadius: 6,
              marginTop: 4,
              marginLeft: 2,
              backgroundColor: e.kind === 'finding' ? C.green : C.blue,
            }}
          />
          <View style={[S.grow, { gap: 5, paddingBottom: 8, borderBottomWidth: 1, borderColor: C.stroke }]}>
            <View style={S.wrap}>
              <Text style={[S.eyebrow, S.grow]}>{cap(e.kind)}</Text>
              <Text style={S.muted}>{clock(e.occurred_at)}</Text>
            </View>
            <Text style={S.body}>{e.description}</Text>
            <Text style={S.muted}>{e.author} · reported actor</Text>
            {e.evidence_id !== null && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/incident/' + id + '/evidence/' + e.evidence_id)}
              >
                <Text style={{ color: C.blue, fontSize: 12 }}>View linked evidence ›</Text>
              </Pressable>
            )}
          </View>
        </View>
      ))}
    </View>
  )
}
export default function IncidentRoute() {
  const id = parseId(useLocalSearchParams().id)
  return id ? (
    <Workspace key={id} id={id} />
  ) : (
    <Page back title="Incident">
      <ErrorBox error="Invalid incident reference" />
    </Page>
  )
}
function Workspace({ id }: { id: number }) {
  const r = useResource(
    useCallback(
      async (signal) => {
        const [incident, events, evidence, tasks] = await Promise.all([
          api.incident(id, signal),
          api.timeline(id, signal),
          api.evidence(id, signal),
          api.tasks(id, signal),
        ])
        if (
          incident.id !== id ||
          events.some((e) => e.incident_id !== id) ||
          evidence.some((e) => e.incident_id !== id) ||
          tasks.some((t) => t.incident_id !== id)
        )
          throw Error('Unexpected case response')
        return { incident, events, evidence, tasks }
      },
      [id],
    ),
  )
  const [tab, setTab] = useState<Tab>('overview'),
    [taskErr, setTaskErr] = useState<string | null>(null),
    [saving, setSaving] = useState(false),
    guard = useRef(false)
  async function toggle(t: Task) {
    if (guard.current) return
    guard.current = true
    setSaving(true)
    setTaskErr(null)
    try {
      const updated = await api.setTaskStatus(t.id, t.status === 'done' ? 'todo' : 'done')
      if (updated.id !== t.id || updated.incident_id !== id) throw Error('Unexpected task response')
      r.setData((prev) =>
        prev ? { ...prev, tasks: prev.tasks.map((x) => (x.id === updated.id ? updated : x)) } : null,
      )
    } catch (e) {
      setTaskErr(message(e) + ' — refresh before retrying')
    } finally {
      guard.current = false
      setSaving(false)
    }
  }
  if (!r.data)
    return (
      <Page back title="Incident" refresh={r.busy} onRefresh={r.reload}>
        {r.error ? <ErrorBox error={r.error} retry={r.reload} /> : <Loading />}
      </Page>
    )
  const { incident: i, events, evidence, tasks } = r.data,
    next = tasks
      .filter((t) => t.status !== 'done')
      .sort(
        (a, b) =>
          Number(b.assignee === ME) - Number(a.assignee === ME) ||
          Date.parse(a.due_at ?? '9999-12-31') - Date.parse(b.due_at ?? '9999-12-31'),
      )[0]
  return (
    <Page
      back
      title="Incident"
      subtitle={i.reference + ' · Investigation'}
      refresh={r.busy}
      onRefresh={r.reload}
      footer={
        <>
          <Button
            title="Add event"
            icon="add"
            secondary
            style={{ flex: 1 }}
            onPress={() => router.push('/incident/' + id + '/event')}
          />
          <Button
            title="Update status"
            style={{ flex: 1 }}
            disabled={!TRANSITIONS[i.status]?.length}
            onPress={() => router.push('/incident/' + id + '/status')}
          />
        </>
      }
    >
      <View style={S.wrap}>
        <SeverityBadge value={i.severity} />
        <Text style={S.muted}>{i.reference}</Text>
        <View style={S.grow} />
        <StatusLabel value={i.status} />
      </View>
      <Text style={[S.h1, { fontSize: 25, lineHeight: 30 }]}>{i.title}</Text>
      <View style={[S.card, S.row]}>
        <Avatar name={i.commander} size={36} />
        <View style={S.grow}>
          <Text style={S.eyebrow}>INCIDENT COMMANDER</Text>
          <Text style={S.h3}>{i.commander}</Text>
        </View>
        <View>
          <Text style={S.eyebrow}>AGE</Text>
          <Text style={S.h3}>{duration(i.detected_at)}</Text>
        </View>
      </View>
      <Segments<Tab>
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview' },
          { value: 'timeline', label: 'Timeline ' + events.length },
          { value: 'evidence', label: 'Evidence ' + evidence.length },
          { value: 'tasks', label: 'Tasks ' + tasks.length },
        ]}
      />
      {tab === 'overview' && (
        <>
          {next ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTab('tasks')}
              style={[S.card, { backgroundColor: '#182535', borderColor: '#40556e' }]}
            >
              <View style={S.row}>
                <I name="flag-outline" color={C.blue} />
                <View style={S.grow}>
                  <Text style={S.eyebrow}>NEXT ACTION</Text>
                  <Text style={S.h3}>{next.title}</Text>
                </View>
              </View>
              <Text style={S.sub}>
                {next.assignee ?? 'Unassigned'} · {due(next)}
              </Text>
              <Text style={{ color: C.blue, fontWeight: '600', fontSize: 12 }}>Open task ›</Text>
            </Pressable>
          ) : (
            <Empty text="No open tasks" />
          )}
          <Section title="Situation" />
          <Text style={S.sub}>{i.summary || 'No summary recorded.'}</Text>
          <Section title="Recent activity" detail="UTC" />
          <Timeline events={eventsNewest(events).slice(0, 3)} id={id} />
        </>
      )}
      {tab === 'timeline' && (
        <>
          <Section title="Timeline" detail="Occurred time · UTC" />
          <Timeline events={eventsNewest(events)} id={id} />
        </>
      )}
      {tab === 'evidence' && (
        <>
          <View style={S.row}>
            <Text style={[S.h2, S.grow]}>Evidence records</Text>
            <Button
              title="Add evidence"
              icon="add"
              onPress={() => router.push('/incident/' + id + '/upload')}
            />
          </View>
          <Info text="Evidence entries are append-only. SHA-256 compares stored bytes, not authenticity." />
          {evidence.length ? (
            [...evidence]
              .sort((a, b) => Date.parse(b.collected_at) - Date.parse(a.collected_at))
              .map((e) => (
                <Pressable
                  key={e.id}
                  accessibilityRole="button"
                  onPress={() => router.push('/incident/' + id + '/evidence/' + e.id)}
                  style={S.card}
                >
                  <View style={S.row}>
                    <I name="document-text-outline" color={C.blue} size={25} />
                    <View style={S.grow}>
                      <Text style={S.h3}>{e.name}</Text>
                      <Text style={S.muted}>
                        {cap(e.kind)} ·{' '}
                        {e.has_file ? (isDemo ? 'Demo file' : 'Stored file') : 'Metadata only'}
                        {e.superseded ? ' · Superseded' : ''}
                      </Text>
                    </View>
                    <I name="chevron-forward" size={16} />
                  </View>
                  <Text style={S.sub}>{e.source || 'No source'}</Text>
                  <Text style={S.muted}>
                    {e.collected_by} · {clock(e.collected_at)}
                  </Text>
                </Pressable>
              ))
          ) : (
            <Empty text="No evidence collected yet" />
          )}
        </>
      )}
      {tab === 'tasks' && (
        <>
          <Section title="Tasks" detail={tasks.filter((t) => t.status === 'done').length + ' complete'} />
          {taskErr && (
            <ErrorBox
              error={taskErr}
              retry={() => {
                setTaskErr(null)
                r.reload()
              }}
            />
          )}
          {tasks.length ? (
            tasks.map((t) => <TaskRow key={t.id} task={t} busy={saving} onToggle={() => void toggle(t)} />)
          ) : (
            <Empty text="No tasks recorded yet" />
          )}
        </>
      )}
    </Page>
  )
}
