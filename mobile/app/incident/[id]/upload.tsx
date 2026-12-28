import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams, useNavigation } from 'expo-router'
import { api, ME, checkedSave, definiteRejection, isDemo, message } from '../../../src/client'
import { KINDS, type EvidenceKind, type PickedFile } from '../../../src/types'
import { pickDocument, pickCamera, release } from '../../../src/picker'
import {
  Button,
  C,
  ErrorBox,
  Field,
  I,
  Info,
  Loading,
  Page,
  S,
  Segments,
  cap,
  parseId,
  useResource,
} from '../../../src/ui'
export default function UploadRoute() {
  const id = parseId(useLocalSearchParams().id)
  return id ? (
    <Upload key={id} id={id} />
  ) : (
    <Page back title="Evidence">
      <ErrorBox error="Invalid incident" />
    </Page>
  )
}
function Upload({ id }: { id: number }) {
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
  const navigation = useNavigation(),
    [sourceType, setSourceType] = useState<'files' | 'camera'>('files'),
    [mode, setMode] = useState<'file' | 'metadata'>('file'),
    [file, setFile] = useState<PickedFile | null>(null),
    [name, setName] = useState(''),
    [kind, setKind] = useState<EvidenceKind>('file'),
    [source, setSource] = useState(''),
    [notes, setNotes] = useState(''),
    [hash, setHash] = useState(''),
    [busy, setBusy] = useState(false),
    [picking, setPicking] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [err, setErr] = useState<string | null>(null)
  const guard = useRef(false),
    mounted = useRef(true),
    chosen = useRef<PickedFile | null>(null),
    pickGuard = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (!guard.current) release(chosen.current)
    }
  }, [])
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !busy })
    const sub = BackHandler.addEventListener('hardwareBackPress', () => guard.current)
    return () => sub.remove()
  }, [busy, navigation])
  function replaceFile(next: PickedFile | null) {
    release(chosen.current)
    chosen.current = next
    setFile(next)
  }
  async function pick(camera = false) {
    if (guard.current || pickGuard.current || uncertain) return
    pickGuard.current = true
    setPicking(true)
    setErr(null)
    try {
      const f = await (camera ? pickCamera() : pickDocument())
      if (!mounted.current) {
        release(f)
        return
      }
      if (f) {
        replaceFile(f)
        setSourceType(camera ? 'camera' : 'files')
        setMode('file')
        setName(f.name)
        setKind(camera ? 'screenshot' : f.mimeType === 'text/csv' ? 'log' : 'file')
      }
    } catch (e) {
      if (mounted.current) setErr(message(e))
    } finally {
      pickGuard.current = false
      if (mounted.current) setPicking(false)
    }
  }
  function switchMode(next: 'file' | 'metadata') {
    if (busy || uncertain || picking) return
    setMode(next)
    setSourceType('files')
    replaceFile(null)
    setName('')
    setHash('')
    setKind(next === 'metadata' ? 'log' : 'file')
    setErr(null)
  }
  async function save() {
    if (guard.current || uncertain || !r.data || picking || !name.trim()) return
    if (mode === 'file' && !file) {
      setErr('Select a synthetic file first.')
      return
    }
    if (mode === 'metadata' && hash.trim() && !/^[a-fA-F0-9]{64}$/.test(hash.trim())) {
      setErr('Enter a 64-character SHA-256 or leave it blank.')
      return
    }
    guard.current = true
    setBusy(true)
    setErr(null)
    const selected = mode === 'file' ? file : null
    try {
      const draft = {
        name: name.trim(),
        kind,
        source: source.trim(),
        notes,
        sha256: mode === 'metadata' ? hash.trim().toLowerCase() || null : null,
        collected_by: ME,
      }
      const result = checkedSave(
        selected ? await api.upload(id, draft, selected) : await api.addMetadata(id, draft),
        id,
        selected,
      )
      if (!selected && result.has_file) throw Error('Unexpected metadata response')
      release(chosen.current)
      chosen.current = null
      if (mounted.current) {
        setFile(null)
        router.replace('/incident/' + id + '/evidence/' + result.id)
      }
    } catch (e) {
      if (mounted.current) {
        if (isDemo || definiteRejection(e)) setErr(message(e))
        else {
          setUncertain(true)
          setErr('Upload could not be confirmed. Return to the case and refresh before retrying.')
        }
      }
    } finally {
      guard.current = false
      if (!mounted.current) {
        release(chosen.current)
        chosen.current = null
      } else setBusy(false)
    }
  }
  const disabled = busy || uncertain || picking
  return (
    <Page
      back={!busy}
      title="Evidence"
      subtitle={r.data?.reference ?? 'Incident'}
      footer={
        <>
          <Button
            secondary
            title={mode === 'file' ? 'Metadata only' : 'Upload file'}
            disabled={disabled}
            onPress={() => switchMode(mode === 'file' ? 'metadata' : 'file')}
            style={{ flex: 1 }}
          />
          <Button
            title={busy ? 'Saving…' : mode === 'file' ? 'Upload file' : 'Add record'}
            icon="cloud-upload-outline"
            disabled={disabled || !name.trim() || !r.data || (mode === 'file' && !file)}
            onPress={() => void save()}
            style={{ flex: 1 }}
          />
        </>
      }
    >
      {r.error ? (
        <ErrorBox error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Loading />
      ) : (
        <>
          <Text style={S.eyebrow}>{r.data.reference} / EVIDENCE</Text>
          <Text style={S.h1}>Add evidence</Text>
          <Text style={S.sub}>Record a file and its provenance for the investigation.</Text>
          {mode === 'file' && (
            <>
              <View style={[S.row, { alignItems: 'stretch' }]}>
                {[
                  {
                    label: 'Files',
                    description: isDemo ? 'Choose demo file' : 'Choose a document',
                    icon: 'document-outline' as const,
                    camera: false,
                  },
                  {
                    label: 'Camera',
                    description: isDemo ? 'Simulated capture' : 'Capture evidence',
                    icon: 'camera-outline' as const,
                    camera: true,
                  },
                ].map((x) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={x.label}
                    disabled={disabled}
                    key={x.label}
                    onPress={() => void pick(x.camera)}
                    accessibilityState={{
                      selected: sourceType === (x.camera ? 'camera' : 'files'),
                      disabled,
                    }}
                    style={[
                      S.card,
                      S.grow,
                      sourceType === (x.camera ? 'camera' : 'files') && {
                        borderColor: C.blue,
                        backgroundColor: '#1b2b41',
                      },
                    ]}
                  >
                    <I name={x.icon} size={25} color={C.blue} />
                    <Text style={S.h3}>{x.label}</Text>
                    <Text style={S.muted}>{x.description}</Text>
                  </Pressable>
                ))}
              </View>
              {file ? (
                <View style={[S.card, S.row]}>
                  <I name="document-text-outline" color={C.blue} size={26} />
                  <View style={S.grow}>
                    <Text style={S.h3}>{file.name}</Text>
                    <Text style={S.muted}>
                      {file.size.toLocaleString()} bytes · {file.mimeType}
                    </Text>
                  </View>
                  <I name="checkmark" color={C.green} />
                </View>
              ) : (
                <Info text="Select a synthetic test document. Do not capture real evidence." />
              )}
            </>
          )}
          <Field
            label="Evidence name"
            value={name}
            onChangeText={setName}
            maxLength={255}
            editable={!disabled}
          />
          <Text style={S.label}>Type</Text>
          <Segments
            value={kind}
            onChange={(v) => {
              if (!disabled) setKind(v)
            }}
            items={KINDS.map((v) => ({ value: v, label: cap(v) }))}
          />
          <Field label="Source" value={source} onChangeText={setSource} editable={!disabled} />
          {mode === 'metadata' && (
            <Field
              label="SHA-256 (optional)"
              value={hash}
              onChangeText={setHash}
              maxLength={64}
              autoCapitalize="none"
              editable={!disabled}
            />
          )}
          <Field
            label="Collection notes"
            value={notes}
            onChangeText={setNotes}
            multiline
            editable={!disabled}
          />
          <Info
            text={
              isDemo
                ? 'Offline demo: sample files and verification are simulated; nothing is uploaded.'
                : 'The server calculates SHA-256 from stored bytes. Entries remain in the record. Synthetic files only.'
            }
          />
          {err && <ErrorBox error={err} />}
        </>
      )}
    </Page>
  )
}
