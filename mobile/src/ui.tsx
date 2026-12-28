import React, { ReactNode, useCallback, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { router, useFocusEffect } from 'expo-router'
import { isDemo, invalidConfig, modeLabel, message } from './client'
import type { Incident, Severity, Status, Task } from './types'

export const C = {
  canvas: '#0d1117',
  surface: '#151b24',
  raised: '#1b2430',
  stroke: '#283442',
  muted: '#9baabc',
  secondary: '#b7c3d0',
  text: '#f0f4fa',
  blue: '#74a9ff',
  primary: '#276bed',
  green: '#52d6a0',
  orange: '#ffae66',
  red: '#ff737e',
}
export const S = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.canvas },
  content: { padding: 18, paddingTop: 19, gap: 13, paddingBottom: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  h1: { fontSize: 30, lineHeight: 34, fontWeight: '800', letterSpacing: -0.9, color: C.text },
  h2: { fontSize: 16, fontWeight: '700', color: C.text },
  h3: { fontSize: 16, fontWeight: '700', color: C.text },
  body: { fontSize: 14, lineHeight: 20, color: C.text },
  sub: { fontSize: 13, lineHeight: 18, color: C.secondary },
  muted: { fontSize: 12, lineHeight: 17, color: C.muted },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1.1, color: C.muted },
  card: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.stroke,
    borderRadius: 12,
    padding: 13,
    gap: 9,
  },
  input: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.stroke,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 46,
    color: C.text,
    fontSize: 14,
  },
  btn: {
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 11,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: C.primary,
  },
  btnText: { fontWeight: '700', fontSize: 14, color: 'white', flexShrink: 1, textAlign: 'center' },
  label: { fontSize: 12, fontWeight: '600', color: C.secondary },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 11,
    borderBottomWidth: 1,
    borderColor: C.stroke,
    backgroundColor: C.canvas,
  },
  bottom: {
    backgroundColor: '#121922',
    borderTopWidth: 1,
    borderColor: C.stroke,
    padding: 12,
    paddingHorizontal: 18,
    flexDirection: 'row',
    gap: 9,
  },
  token: {
    borderWidth: 1,
    borderColor: C.stroke,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: C.raised,
  },
})
export type IconName = React.ComponentProps<typeof Ionicons>['name']
export const I = ({
  name,
  size = 21,
  color = C.secondary,
}: {
  name: IconName
  size?: number
  color?: string
}) => <Ionicons name={name} size={size} color={color} accessible={false} />
export const cap = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
export const utc = (s: string | null) =>
  s ? new Date(s).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—'
export const clock = (s: string | null) => (s ? new Date(s).toISOString().slice(11, 16) + ' UTC' : '—')
export function age(s: string | null) {
  if (!s) return '—'
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 60000))
  return m < 1
    ? 'just now'
    : m < 60
      ? m + 'm ago'
      : m < 1440
        ? Math.floor(m / 60) + 'h ago'
        : Math.floor(m / 1440) + 'd ago'
}
export function duration(s: string) {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 60000))
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'
}
export function due(t: Task) {
  if (t.status === 'done') return t.completed_at ? 'Completed ' + clock(t.completed_at) : 'Completed'
  if (!t.due_at) return 'No due time'
  const m = Math.round((Date.parse(t.due_at) - Date.now()) / 60000),
    n = Math.abs(m)
  return (m < 0 ? 'Overdue ' : 'Due in ') + (n >= 60 ? Math.floor(n / 60) + 'h ' + (n % 60) + 'm' : n + 'm')
}
export const sevColor = (s: Severity) =>
  ({ SEV1: C.red, SEV2: C.orange, SEV3: '#f6d374', SEV4: '#84b9f1' })[s]
export const statusColor = (s: Status) =>
  ({ open: C.secondary, investigating: C.blue, contained: C.orange, resolved: C.green, closed: C.muted })[s]
export function SeverityBadge({ value }: { value: Severity }) {
  return (
    <View style={[S.row, S.token, { borderColor: sevColor(value), backgroundColor: C.surface }]}>
      <View style={{ width: 6, height: 6, borderRadius: 6, backgroundColor: sevColor(value) }} />
      <Text style={{ color: sevColor(value), fontWeight: '700', fontSize: 11 }}>{value}</Text>
    </View>
  )
}
export function StatusLabel({ value }: { value: Status }) {
  return <Text style={{ fontSize: 12, fontWeight: '600', color: statusColor(value) }}>{cap(value)}</Text>
}
export function Avatar({ name, size = 25 }: { name: string | null; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#293d58',
        borderWidth: 1,
        borderColor: '#385473',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontSize: size * 0.35, fontWeight: '700', color: '#c5ddff' }}>
        {(name ?? '?')
          .split(' ')
          .slice(0, 2)
          .map((s) => s[0])
          .join('')
          .toUpperCase()}
      </Text>
    </View>
  )
}
export function Button({
  title,
  onPress,
  icon,
  secondary = false,
  disabled = false,
  style,
}: {
  title: string
  onPress: () => void
  icon?: IconName
  secondary?: boolean
  disabled?: boolean
  style?: ViewStyle
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        S.btn,
        secondary && { backgroundColor: C.raised, borderColor: C.stroke },
        disabled && { opacity: 0.45 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {icon && <I name={icon} color="white" size={19} />}
      <Text style={S.btnText}>{title}</Text>
    </Pressable>
  )
}
export function IconButton({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        borderWidth: 1,
        borderColor: C.stroke,
        borderRadius: 10,
        backgroundColor: C.surface,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <I name={name} />
    </Pressable>
  )
}
export function Header({
  title = 'Casefile',
  subtitle = 'SECURITY OPERATIONS',
  back = false,
  right,
}: {
  title?: string
  subtitle?: string
  back?: boolean
  right?: ReactNode
}) {
  return (
    <View style={S.header}>
      {back ? (
        <IconButton
          name="chevron-back"
          label="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      ) : (
        <View
          style={{
            width: 27,
            height: 27,
            borderRadius: 8,
            backgroundColor: '#4788ff',
            borderWidth: 4,
            borderColor: '#275eb7',
          }}
        />
      )}
      <View style={S.grow}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: C.text }}>{title}</Text>
        <Text style={{ fontSize: 11, color: C.muted }}>{subtitle}</Text>
      </View>
      {right}
    </View>
  )
}
export function Page({
  children,
  title,
  subtitle,
  back = false,
  right,
  footer,
  refresh,
  onRefresh,
  compact = false,
}: {
  children: ReactNode
  title?: string
  subtitle?: string
  back?: boolean
  right?: ReactNode
  footer?: ReactNode
  refresh?: boolean
  onRefresh?: () => void
  compact?: boolean
}) {
  return (
    <SafeAreaView edges={back ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']} style={S.safe}>
      <Header title={title} subtitle={subtitle} back={back} right={right} />
      <View
        style={{
          paddingHorizontal: 18,
          paddingVertical: 5,
          borderBottomColor: C.stroke,
          borderBottomWidth: 1,
          backgroundColor: '#162234',
        }}
      >
        <Text style={{ fontSize: 10, fontWeight: '600', color: C.blue }}>
          {invalidConfig ? 'Invalid API URL — offline demo' : modeLabel + ' · No real evidence'}
        </Text>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[S.content, compact && { gap: 9, paddingTop: 13 }]}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={!!refresh} onRefresh={onRefresh} tintColor={C.blue} />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      {footer && <View style={S.bottom}>{footer}</View>}
    </SafeAreaView>
  )
}
export function Section({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={S.row}>
      <Text style={[S.h2, S.grow]}>{title}</Text>
      {detail && <Text style={S.muted}>{detail}</Text>}
    </View>
  )
}
export function Info({ text, warning = false }: { text: string; warning?: boolean }) {
  return (
    <View
      style={[
        S.row,
        S.card,
        {
          alignItems: 'flex-start',
          borderColor: warning ? '#674434' : '#29463b',
          backgroundColor: warning ? '#2a201a' : '#14231f',
        },
      ]}
    >
      <I
        name={warning ? 'alert-circle-outline' : 'shield-checkmark-outline'}
        color={warning ? C.orange : C.green}
      />
      <Text style={[S.sub, S.grow, { color: warning ? '#f5ccb0' : '#b3d8c7' }]}>{text}</Text>
    </View>
  )
}
export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <View style={[S.card, { borderColor: C.red }]} accessibilityLiveRegion="polite">
      <Text style={{ color: C.red, fontSize: 14 }}>{error}</Text>
      {retry && <Button secondary title="Retry" onPress={retry} />}
    </View>
  )
}
export function Empty({ text }: { text: string }) {
  return (
    <View style={[S.card, { padding: 22, alignItems: 'center' }]}>
      <I name="file-tray-outline" size={27} />
      <Text style={[S.sub, { textAlign: 'center' }]}>{text}</Text>
    </View>
  )
}
export function Loading() {
  return <ActivityIndicator size="large" color={C.blue} style={{ margin: 32 }} />
}
export function Field({ label, multiline, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={S.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.muted}
        {...props}
        multiline={multiline}
        style={[S.input, multiline && { minHeight: 86, textAlignVertical: 'top' }, props.style]}
      />
    </View>
  )
}
export function Segments<T extends string>({
  items,
  value,
  onChange,
}: {
  items: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View
      style={[
        S.wrap,
        {
          padding: 4,
          gap: 4,
          borderWidth: 1,
          borderColor: C.stroke,
          backgroundColor: C.surface,
          borderRadius: 10,
        },
      ]}
    >
      {items.map((i) => (
        <Pressable
          key={i.value}
          accessibilityRole="button"
          accessibilityLabel={i.label}
          accessibilityState={{ selected: i.value === value }}
          onPress={() => onChange(i.value)}
          style={{
            flexGrow: 1,
            minHeight: 42,
            minWidth: 62,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 8,
            borderRadius: 7,
            backgroundColor: i.value === value ? '#27374d' : 'transparent',
          }}
        >
          <Text
            style={{
              color: i.value === value ? C.text : C.muted,
              fontWeight: '600',
              fontSize: 12,
              textAlign: 'center',
            }}
          >
            {i.label}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}
export function IncidentCard({ incident, onPress }: { incident: Incident; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={incident.reference + ' ' + incident.title}
      onPress={onPress}
      style={({ pressed }) => [
        S.card,
        { borderLeftWidth: 3, borderLeftColor: sevColor(incident.severity), opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={S.wrap}>
        <SeverityBadge value={incident.severity} />
        <Text style={S.muted}>{incident.reference}</Text>
        <View style={S.grow} />
        <StatusLabel value={incident.status} />
      </View>
      <Text style={S.h3}>{incident.title}</Text>
      <View style={S.row}>
        <Avatar name={incident.commander} />
        <Text style={[S.muted, S.grow]}>{incident.commander}</Text>
        <Text style={S.muted}>{age(incident.last_event_at ?? incident.updated_at)}</Text>
        <I name="chevron-forward" size={16} />
      </View>
    </Pressable>
  )
}
export function TaskRow({
  task,
  onToggle,
  onOpen,
  busy = false,
}: {
  task: Task
  onToggle: () => void
  onOpen?: () => void
  busy?: boolean
}) {
  return (
    <View style={[S.card, S.row]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={'Mark ' + task.title + ' ' + (task.status === 'done' ? 'not done' : 'done')}
        accessibilityState={{ checked: task.status === 'done', disabled: busy }}
        disabled={busy}
        onPress={onToggle}
        style={{ width: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
      >
        <View
          style={{
            width: 23,
            height: 23,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: task.status === 'done' ? C.green : C.muted,
            backgroundColor: task.status === 'done' ? '#245543' : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {task.status === 'done' && <I name="checkmark" size={17} color={C.green} />}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole={onOpen ? 'button' : undefined}
        disabled={!onOpen}
        onPress={onOpen}
        style={[S.grow, { gap: 4, minHeight: 44, justifyContent: 'center' }]}
      >
        <Text style={S.h3}>{task.title}</Text>
        <Text style={[S.muted, task.overdue && { color: C.red }]}>
          {task.incident_reference ?? ''} · {due(task)}
        </Text>
      </Pressable>
      {onOpen && <I name="chevron-forward" size={16} />}
    </View>
  )
}
// A focused route owns its request; aborted/late results cannot replace a newer route.
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(true)
  const serial = useRef(0),
    controller = useRef<AbortController | null>(null)
  const reload = useCallback(() => {
    controller.current?.abort()
    const c = new AbortController()
    controller.current = c
    const n = ++serial.current
    setBusy(true)
    setError(null)
    void load(c.signal)
      .then((d) => {
        if (!c.signal.aborted && n === serial.current) setData(d)
      })
      .catch((e) => {
        if (!c.signal.aborted && n === serial.current) {
          setData(null)
          setError(message(e))
        }
      })
      .finally(() => {
        if (!c.signal.aborted && n === serial.current) setBusy(false)
      })
  }, [load])
  useFocusEffect(
    useCallback(() => {
      reload()
      return () => {
        controller.current?.abort()
        ++serial.current
      }
    }, [reload]),
  )
  return { data, error, busy, reload, setData }
}
export function parseId(x: string | string[] | undefined) {
  const s = Array.isArray(x) ? x[0] : x
  return s && /^\d+$/.test(s) && Number(s) > 0 && Number.isSafeInteger(Number(s)) ? Number(s) : null
}
