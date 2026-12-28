import { useRef, useState } from 'react'
import { Text } from 'react-native'
import { router } from 'expo-router'
import { api, ME, definiteRejection, isDemo, message } from '../src/client'
import { SEVERITIES, type Severity } from '../src/types'
import { Button, ErrorBox, Field, Info, Page, S, Segments } from '../src/ui'
export default function Declare() {
  const [title, setTitle] = useState(''),
    [summary, setSummary] = useState(''),
    [commander, setCommander] = useState(ME),
    [severity, setSeverity] = useState<Severity>('SEV2'),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [err, setErr] = useState<string | null>(null),
    guard = useRef(false)
  async function save() {
    if (guard.current || uncertain || title.trim().length < 3 || !commander.trim()) return
    guard.current = true
    setBusy(true)
    setErr(null)
    try {
      const i = await api.declare({
        title: title.trim(),
        summary,
        commander: commander.trim(),
        severity,
        tags: [],
      })
      if (!Number.isSafeInteger(i.id)) throw Error('Unexpected response')
      router.replace('/incident/' + i.id)
    } catch (e) {
      if (isDemo || definiteRejection(e)) setErr(message(e))
      else {
        setUncertain(true)
        setErr('Creation could not be confirmed. Return to the incident queue and refresh before retrying.')
      }
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return (
    <Page
      back
      title="Declare incident"
      subtitle="Synthetic preview"
      footer={
        <Button
          title={busy ? 'Declaring…' : 'Declare incident'}
          disabled={busy || uncertain || title.trim().length < 3 || !commander.trim()}
          onPress={() => void save()}
          style={{ flex: 1 }}
        />
      }
    >
      <Text style={S.h1}>Declare incident</Text>
      <Info text="Synthetic cases only. The commander is a reported name until authenticated accounts are implemented." />
      <Field
        label="Incident title"
        value={title}
        onChangeText={setTitle}
        maxLength={200}
        editable={!busy && !uncertain}
      />
      <Text style={S.label}>Severity</Text>
      <Segments
        value={severity}
        onChange={setSeverity}
        items={SEVERITIES.map((v) => ({ value: v, label: v }))}
      />
      <Field
        label="Commander"
        value={commander}
        onChangeText={setCommander}
        maxLength={120}
        editable={!busy && !uncertain}
      />
      <Field
        label="Summary"
        value={summary}
        onChangeText={setSummary}
        multiline
        editable={!busy && !uncertain}
      />
      {err && <ErrorBox error={err} />}
    </Page>
  )
}
