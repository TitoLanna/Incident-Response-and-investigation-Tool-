import { useCallback, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { api, ME, definiteRejection, isDemo, message } from '../../../src/client'
import { EVENT_KINDS, type EventKind } from '../../../src/types'
import {
  Button,
  ErrorBox,
  Field,
  Info,
  Loading,
  Page,
  S,
  Segments,
  cap,
  parseId,
  useResource,
} from '../../../src/ui'
export default function EventRoute() {
  const id = parseId(useLocalSearchParams().id)
  return id ? (
    <Form key={id} id={id} />
  ) : (
    <Page back title="Add event">
      <ErrorBox error="Invalid incident" />
    </Page>
  )
}
function Form({ id }: { id: number }) {
  const r = useResource(
    useCallback(
      async (s) => {
        const [incident, evidence] = await Promise.all([api.incident(id, s), api.evidence(id, s)])
        if (incident.id !== id || evidence.some((e) => e.incident_id !== id))
          throw Error('Unexpected case response')
        return { incident, evidence }
      },
      [id],
    ),
  )
  const [kind, setKind] = useState<Exclude<EventKind, 'status_change'>>('note'),
    [description, setDescription] = useState(''),
    [eid, setEid] = useState('none'),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    [uncertain, setUncertain] = useState(false),
    guard = useRef(false)
  async function save() {
    if (guard.current || uncertain || !description.trim() || !r.data) return
    guard.current = true
    setBusy(true)
    setErr(null)
    try {
      const e = await api.addEvent(id, {
        kind,
        description: description.trim(),
        author: ME,
        evidence_id: eid === 'none' ? null : Number(eid),
      })
      if (e.incident_id !== id || !Number.isSafeInteger(e.id)) throw Error('Unexpected event response')
      router.back()
    } catch (e) {
      if (isDemo || definiteRejection(e)) setErr(message(e))
      else {
        setUncertain(true)
        setErr('Save not confirmed. Return to the timeline and refresh before retrying.')
      }
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return (
    <Page
      title="Add event"
      back
      subtitle={r.data?.incident.reference ?? 'Incident'}
      footer={
        <Button
          title={busy ? 'Saving…' : 'Save event'}
          disabled={busy || uncertain || !description.trim() || !r.data}
          onPress={() => void save()}
          style={{ flex: 1 }}
        />
      }
    >
      {r.error ? (
        <ErrorBox error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Loading />
      ) : (
        <>
          <Text style={S.h1}>Add event</Text>
          <Text style={S.eyebrow}>{r.data.incident.reference}</Text>
          <Info text="The event is recorded now in UTC; reporter identity is not verified in this preview." />
          <Segments
            value={kind}
            onChange={setKind}
            items={EVENT_KINDS.map((v) => ({ value: v, label: cap(v) }))}
          />
          <Field
            label="Event description"
            value={description}
            onChangeText={setDescription}
            maxLength={5000}
            multiline
            editable={!busy && !uncertain}
          />
          <Text style={S.label}>Link evidence (optional)</Text>
          <Segments
            value={eid}
            onChange={setEid}
            items={[
              { value: 'none', label: 'None' },
              ...r.data.evidence.map((e) => ({ value: String(e.id), label: e.name })),
            ]}
          />
          {err && <ErrorBox error={err} />}
        </>
      )}
    </Page>
  )
}
