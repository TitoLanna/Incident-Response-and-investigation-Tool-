import { useCallback } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { api } from '../../src/client'
import { ACTIVE } from '../../src/types'
import { Button, Empty, ErrorBox, Info, Loading, Page, S, cap, clock, useResource } from '../../src/ui'
export default function Activity() {
  const r = useResource(
    useCallback(async (s) => {
      const list = (await api.incidents(s)).filter((i) => ACTIVE.includes(i.status)).slice(0, 10)
      const events = (
        await Promise.all(
          list.map(async (i) => (await api.timeline(i.id, s)).map((e) => ({ ...e, ref: i.reference }))),
        )
      ).flat()
      return events.sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)).slice(0, 30)
    }, []),
  )
  return (
    <Page refresh={r.busy} onRefresh={r.reload}>
      <Text style={S.eyebrow}>CASE ACTIVITY</Text>
      <Text style={S.h1}>Activity</Text>
      <Info text="Recent recorded events from active synthetic cases. Private push notifications are not enabled in this prototype." />
      {r.error ? (
        <ErrorBox error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Loading />
      ) : !r.data.length ? (
        <Empty text="No activity recorded yet" />
      ) : (
        r.data.map((e) => (
          <View key={e.incident_id + ':' + e.id} style={S.card}>
            <View style={S.row}>
              <Text style={[S.eyebrow, S.grow]}>
                {e.ref} · {cap(e.kind)}
              </Text>
              <Text style={S.muted}>{clock(e.occurred_at)}</Text>
            </View>
            <Text style={S.h3}>{e.description}</Text>
            <Text style={S.muted}>{e.author} · reported actor</Text>
            <Button secondary title="Open case" onPress={() => router.push('/incident/' + e.incident_id)} />
          </View>
        ))
      )}
    </Page>
  )
}
