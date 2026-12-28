import { useCallback, useRef, useState } from 'react'
import { Text } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { api, message } from '../../../src/client'
import { TRANSITIONS, type Status } from '../../../src/types'
import {
  Button,
  ErrorBox,
  Info,
  Loading,
  Page,
  S,
  Segments,
  StatusLabel,
  cap,
  parseId,
  useResource,
} from '../../../src/ui'
export default function StatusRoute() {
  const id = parseId(useLocalSearchParams().id)
  return id ? (
    <Form key={id} id={id} />
  ) : (
    <Page back title="Update status">
      <ErrorBox error="Invalid incident" />
    </Page>
  )
}
function Form({ id }: { id: number }) {
  const r = useResource(
    useCallback(
      async (s) => {
        const i = await api.incident(id, s)
        if (i.id !== id) throw Error('Unexpected incident response')
        return i
      },
      [id],
    ),
  )
  const [status, setStatus] = useState<Status | ''>(''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    guard = useRef(false)
  const options = r.data ? (TRANSITIONS[r.data.status] ?? []) : []
  async function save() {
    if (guard.current || !status || !options.includes(status)) return
    guard.current = true
    setBusy(true)
    setErr(null)
    try {
      const i = await api.status(id, status)
      if (i.id !== id || i.status !== status) throw Error('Unexpected status response')
      router.back()
    } catch (e) {
      setErr(message(e) + ' — refresh to confirm the current status')
      r.reload()
      setStatus('')
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return (
    <Page
      back
      title="Update status"
      subtitle={r.data?.reference ?? 'Incident'}
      footer={
        <Button
          title={busy ? 'Updating…' : 'Confirm status'}
          disabled={busy || !status || !options.includes(status)}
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
          <Text style={S.h1}>Update status</Text>
          <Text style={S.h3}>{r.data.title}</Text>
          <StatusLabel value={r.data.status} />
          <Info text="Choose a valid next state. The backend records a corresponding timeline entry." />
          <Segments<Status | ''>
            value={status}
            onChange={setStatus}
            items={options.map((v) => ({ value: v, label: cap(v) }))}
          />
          {!options.length && <Text style={S.sub}>No allowed transitions.</Text>}
          {err && <ErrorBox error={err} />}
        </>
      )}
    </Page>
  )
}
