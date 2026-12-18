// Times are always shown in UTC (design rule 1); hover titles show local time.

const pad = (n: number) => String(n).padStart(2, '0')

export function utcTime(iso: string, seconds = true): string {
  const d = new Date(iso)
  const t = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  return seconds ? `${t}:${pad(d.getUTCSeconds())}` : t
}

export function utcDateTime(iso: string): string {
  const d = new Date(iso)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${utcTime(iso, false)} UTC`
}

// datetime-local supplies wall-clock fields, so interpret them explicitly as UTC.
export function reviewedWindowLabel(start: string, end: string): string | null {
  if (!start && !end) return null
  if (!start || !end) throw new Error('Enter both the review start and end in UTC.')
  const parse = (value: string) => {
    const d = new Date(value + ':00Z')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 16) !== value) {
      throw new Error('Enter a valid date and time for both UTC fields.')
    }
    return d
  }
  const from = parse(start)
  const to = parse(end)
  if (to <= from) throw new Error('The review end must be after the start.')

  if (start.slice(0, 10) === end.slice(0, 10)) {
    return `Reviewed ${start.slice(0, 10)} ${utcTime(from.toISOString(), false)}–${utcTime(to.toISOString(), false)} UTC`
  }
  return `Reviewed ${utcDateTime(from.toISOString())} – ${utcDateTime(to.toISOString())}`
}

export function localTitle(iso: string): string {
  return `Local: ${new Date(iso).toLocaleString()}`
}

export function duration(fromIso: string, to: Date | string = new Date()): string {
  const end = typeof to === 'string' ? new Date(to) : to
  let mins = Math.max(0, Math.floor((end.getTime() - new Date(fromIso).getTime()) / 60000))
  const days = Math.floor(mins / 1440)
  mins -= days * 1440
  const hours = Math.floor(mins / 60)
  mins -= hours * 60
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`
  if (hours) return `${hours}h ${mins}m`
  return `${mins}m`
}

export function ago(iso: string | null): string {
  if (!iso) return '—'
  const d = duration(iso)
  return d === '0m' ? 'just now' : `${d} ago`
}

export function minutesLabel(mins: number | null): string {
  if (mins == null) return '—'
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  return h ? `${h}h ${m}m` : `${m}m`
}

export function initials(name: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function dueLabel(task: { due_at: string | null; status: string; overdue: boolean }): string {
  if (task.status === 'done') return 'Done'
  if (!task.due_at) return 'No due date'
  if (task.overdue) return `Overdue ${duration(task.due_at)}`
  const d = new Date(task.due_at)
  const now = new Date()
  const sameDay = d.toISOString().slice(0, 10) === now.toISOString().slice(0, 10)
  return sameDay ? `Due ${utcTime(task.due_at, false)} UTC` : `Due ${utcDateTime(task.due_at)}`
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' ')
