import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { api, isDemo, checkedVerify, message } from '../../../../src/client'
import {
  Button,
  C,
  ErrorBox,
  I,
  Info,
  Loading,
  Page,
  S,
  Section,
  cap,
  clock,
  parseId,
  utc,
  useResource,
} from '../../../../src/ui'
import type { Evidence } from '../../../../src/types'
type Check = {
  state: 'idle' | 'checking' | 'match' | 'mismatch' | 'missing' | 'error'
  at?: string
  message?: string
}
export default function RecordRoute() {
  const p = useLocalSearchParams(),
    id = parseId(p.id),
    eid = parseId(p.evidenceId)
  return id && eid ? (
    <Record key={id + ':' + eid} id={id} eid={eid} />
  ) : (
    <Page back title="Evidence">
      <ErrorBox error="Invalid evidence reference" />
    </Page>
  )
}
function Record({ id, eid }: { id: number; eid: number }) {
  const r = useResource(
    useCallback(
      async (s) => {
        const [i, list] = await Promise.all([api.incident(id, s), api.evidence(id, s)])
        const e = list.find((x) => x.id === eid && x.incident_id === id)
        if (i.id !== id || !e) throw Error('Evidence record not available for this incident.')
        return { incident: i, evidence: e }
      },
      [id, eid],
    ),
  )
  const [check, setCheck] = useState<Check>({ state: 'idle' }),
    [copied, setCopied] = useState(false),
    pending = useRef<AbortController | null>(null)
  const hash = r.data?.evidence.sha256
  useEffect(() => {
    pending.current?.abort()
    pending.current = null
    setCheck({ state: 'idle' })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [id, eid, hash])
  async function verify(e: Evidence) {
    if (pending.current || !e.has_file || !e.sha256) return
    const c = new AbortController()
    pending.current = c
    setCheck({ state: 'checking' })
    try {
      const result = await api.verify(id, eid, c.signal)
      if (!c.signal.aborted) setCheck({ state: checkedVerify(result, e), at: new Date().toISOString() })
    } catch (err) {
      if (!c.signal.aborted) setCheck({ state: 'error', message: message(err) })
    } finally {
      if (pending.current === c) pending.current = null
    }
  }
  if (!r.data)
    return (
      <Page back title="Evidence details">
        {r.error ? <ErrorBox error={r.error} retry={r.reload} /> : <Loading />}
      </Page>
    )
  const { incident, evidence: e } = r.data
  const labels = {
    idle: e.has_file ? 'Not checked' : 'No stored file',
    checking: 'Checking…',
    match: isDemo ? 'Demo match' : 'Hash matches',
    mismatch: 'Hash mismatch',
    missing: 'Stored file missing',
    error: 'Could not verify',
  }
  const outcome = ['match', 'mismatch', 'missing'].includes(check.state),
    good = check.state === 'match',
    warning = ['mismatch', 'missing', 'error'].includes(check.state)
  return (
    <Page
      back
      title="Evidence details"
      subtitle={incident.reference + ' · Investigation'}
      footer={
        e.has_file && e.sha256 ? (
          <Button
            title={
              check.state === 'checking'
                ? 'Checking…'
                : outcome
                  ? 'Verify again'
                  : check.state === 'error'
                    ? 'Retry verification'
                    : 'Verify integrity'
            }
            icon="shield-checkmark-outline"
            disabled={check.state === 'checking'}
            onPress={() => void verify(e)}
            style={{ flex: 1 }}
          />
        ) : undefined
      }
    >
      <Text style={S.eyebrow}>{incident.reference} / EVIDENCE RECORD</Text>
      <View style={S.row}>
        <View style={[S.card, { backgroundColor: '#253b55' }]}>
          <I name="document-text-outline" size={29} color={C.blue} />
        </View>
        <View style={S.grow}>
          <Text style={[S.h1, { fontSize: 22, lineHeight: 27 }]}>{e.name}</Text>
          <Text style={S.muted}>
            {e.size_bytes !== null ? e.size_bytes.toLocaleString() + ' bytes · ' : ''}
            {cap(e.kind)}
            {e.superseded ? ' · Superseded' : ''}
          </Text>
        </View>
      </View>
      <View
        accessibilityLiveRegion="polite"
        style={[
          S.card,
          {
            padding: 16,
            borderColor: good ? '#3a6755' : warning ? '#6d4931' : C.stroke,
            backgroundColor: good ? '#132a22' : warning ? '#2b211a' : C.surface,
          },
        ]}
      >
        <View style={S.row}>
          <I
            name="shield-checkmark-outline"
            color={good ? C.green : warning ? C.orange : C.muted}
            size={32}
          />
          <View style={S.grow}>
            <Text style={S.eyebrow}>FILE INTEGRITY</Text>
            <Text
              style={{ fontSize: 23, fontWeight: '800', color: good ? C.green : warning ? C.orange : C.text }}
            >
              {labels[check.state]}
            </Text>
          </View>
        </View>
        <Text style={S.sub}>
          {good
            ? isDemo
              ? 'Simulated result; no file was rehashed in offline demo.'
              : 'Stored bytes match the recorded SHA-256.'
            : warning
              ? (check.message ?? 'The stored evidence needs review.')
              : e.has_file
                ? isDemo
                  ? 'Simulate an integrity check on the sample record.'
                  : 'Compare the stored file against its recorded hash.'
                : 'Only metadata is recorded; there is no file to rehash.'}
        </Text>
        {check.at && <Text style={S.muted}>Checked {clock(check.at)} · This view</Text>}
      </View>
      <Section title="Recorded SHA-256" />
      <View style={[S.card, S.row, { alignItems: 'flex-start' }]}>
        <Text
          selectable
          style={[S.grow, { fontFamily: 'monospace', fontSize: 13, color: C.secondary, lineHeight: 20 }]}
        >
          {e.sha256 ?? 'No hash recorded'}
        </Text>
        {e.sha256 && (
          <Button
            secondary
            title={copied ? 'Copied' : 'Copy'}
            icon="copy-outline"
            onPress={() =>
              void Clipboard.setStringAsync(e.sha256!)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          />
        )}
      </View>
      <Section title="Provenance" />
      <View style={S.card}>
        {[
          ['Source', e.source || '—'],
          ['Collected by', e.collected_by + ' · reported'],
          ['Collected at', utc(e.collected_at)],
          ['Record status', e.has_file ? (isDemo ? 'Demo file' : 'Stored file') : 'Metadata only'],
          ['Notes', e.notes || '—'],
        ].map(([k, v]) => (
          <View
            style={[
              S.row,
              { alignItems: 'flex-start', paddingVertical: 7, borderBottomWidth: 1, borderColor: C.stroke },
            ]}
            key={k}
          >
            <Text style={S.muted}>{k}</Text>
            <Text style={[S.body, S.grow, { textAlign: 'right' }]}>{v}</Text>
          </View>
        ))}
      </View>
      <Info text="A hash match checks integrity, not collection identity or authenticity." />
    </Page>
  )
}
