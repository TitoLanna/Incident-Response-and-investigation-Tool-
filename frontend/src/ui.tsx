import { useCallback, useEffect, useState } from 'react'
import type { EventKind, Severity, Status } from './api'
import { cap, initials } from './format'

// No sign-in yet: the current user is fixed until auth is added.
export const ME = 'Matthias Otoo'

const sevVar: Record<Severity, string> = { SEV1: 'var(--sev1)', SEV2: 'var(--sev2)', SEV3: 'var(--sev3)', SEV4: 'var(--sev4)' }
export const sevColor = (s: Severity) => sevVar[s]
const statusVar = (s: Status) => `var(--st-${s})`

export const kindColor: Record<EventKind, string> = {
  detection: 'var(--sev1)',
  action: 'var(--accent)',
  communication: 'var(--text-2)',
  finding: 'var(--st-resolved)',
  status_change: 'var(--st-contained)',
  note: 'var(--text-muted)',
}

type CSSVars = React.CSSProperties & Record<`--${string}`, string>

export function SeverityPill({ severity }: { severity: Severity }) {
  return <span className="pill" style={{ '--c': sevColor(severity) } as CSSVars}>{severity}</span>
}

export function StatusPill({ status }: { status: Status }) {
  return <span className="pill" style={{ '--c': statusVar(status) } as CSSVars}>{cap(status)}</span>
}

export function Avatar({ name }: { name: string | null }) {
  return <span className="avatar" title={name ?? 'Unassigned'}>{initials(name)}</span>
}

export function Person({ name }: { name: string | null }) {
  return (
    <span className="person">
      <Avatar name={name} />
      {name ?? 'Unassigned'}
    </span>
  )
}

export function cssVar(name: string, value: string): CSSVars {
  return { [name]: value } as CSSVars
}

/** Load data, expose reload, and keep loading/error state. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(fn, deps)
  const reload = useCallback(async () => {
    try {
      setData(await load())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [load])
  useEffect(() => {
    setLoading(true)
    void reload()
  }, [reload])
  return { data, error, loading, reload, setData }
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null
  return <div className="card" style={{ padding: 16 }}><span className="error">Couldn't reach the API: {error}</span></div>
}
