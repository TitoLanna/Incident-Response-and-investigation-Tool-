import { useCallback, useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { api, ME } from '../../src/client'
import { ACTIVE, SEVERITIES, type Severity } from '../../src/types'
import {
  Button,
  C,
  Empty,
  ErrorBox,
  I,
  IconButton,
  IncidentCard,
  Loading,
  Page,
  S,
  Section,
  Segments,
  useResource,
} from '../../src/ui'

type Filter = 'active' | 'mine' | 'closed'
export default function Inbox() {
  const r = useResource(useCallback((s) => api.incidents(s), []))
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState<Filter>('active'),
    [sev, setSev] = useState<Severity | 'all'>('all'),
    [filters, setFilters] = useState(false)
  const all = r.data ?? [],
    active = all.filter((i) => ACTIVE.includes(i.status)),
    high = active.filter((i) => ['SEV1', 'SEV2'].includes(i.severity)).length
  const shown = useMemo(
    () =>
      all
        .filter(
          (i) =>
            (filter === 'closed' ? !ACTIVE.includes(i.status) : ACTIVE.includes(i.status)) &&
            (filter !== 'mine' || i.commander === ME) &&
            (sev === 'all' || i.severity === sev) &&
            [i.title, i.reference, i.commander, ...i.tags]
              .join(' ')
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        )
        .sort(
          (a, b) =>
            a.severity.localeCompare(b.severity) || Date.parse(b.updated_at) - Date.parse(a.updated_at),
        ),
    [all, filter, sev, query],
  )
  return (
    <Page
      right={
        <IconButton name="notifications-outline" label="Activity" onPress={() => router.push('/activity')} />
      }
      refresh={r.busy}
      onRefresh={r.reload}
    >
      <View style={S.row}>
        <View style={S.grow}>
          <Text style={S.eyebrow}>RESPONSE WORKSPACE</Text>
          <Text style={S.h1}>Incidents</Text>
          <Text style={S.muted}>Priority queue · UTC timestamps</Text>
        </View>
        <Button
          title="Declare"
          icon="add"
          onPress={() => router.push('/declare')}
          style={{ paddingHorizontal: 10 }}
        />
      </View>
      <View style={[S.row, { alignItems: 'stretch' }]}>
        {[
          ['Open cases', active.length, 'Across your queue'],
          ['SEV1 / SEV2', high, 'Needs attention'],
        ].map(([label, count, detail], idx) => (
          <View key={String(label)} style={[S.card, S.grow, { gap: 4 }]}>
            <Text style={S.label}>{label}</Text>
            <Text
              style={{ fontSize: 30, letterSpacing: -1, fontWeight: '800', color: idx ? C.orange : C.text }}
            >
              {String(count).padStart(2, '0')}
            </Text>
            <Text style={S.muted}>{detail}</Text>
          </View>
        ))}
      </View>
      <View style={[S.row, S.card, { paddingVertical: 0, paddingHorizontal: 11 }]}>
        <I name="search-outline" />
        <TextInput
          accessibilityLabel="Search incidents"
          value={query}
          onChangeText={setQuery}
          placeholder="Search incidents"
          placeholderTextColor={C.muted}
          style={[S.grow, { minHeight: 46, color: C.text, fontSize: 14 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Severity filters"
          onPress={() => setFilters((v) => !v)}
          style={{ padding: 10 }}
        >
          <I name="options-outline" />
        </Pressable>
      </View>
      {filters && (
        <Segments
          value={sev}
          onChange={setSev}
          items={[
            { value: 'all', label: 'All severities' },
            ...SEVERITIES.map((v) => ({ value: v, label: v })),
          ]}
        />
      )}
      <Segments<Filter>
        value={filter}
        onChange={setFilter}
        items={[
          { value: 'active', label: 'All active ' + active.length },
          { value: 'mine', label: 'Assigned to me ' + active.filter((i) => i.commander === ME).length },
          { value: 'closed', label: 'Closed' },
        ]}
      />
      <Section title="Priority queue" detail={r.busy ? 'Refreshing…' : shown.length + ' incidents'} />
      {r.error ? (
        <ErrorBox error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Loading />
      ) : shown.length ? (
        shown.map((incident) => (
          <IncidentCard
            key={incident.id}
            incident={incident}
            onPress={() => router.push('/incident/' + incident.id)}
          />
        ))
      ) : (
        <Empty text="No matching incidents" />
      )}
    </Page>
  )
}
