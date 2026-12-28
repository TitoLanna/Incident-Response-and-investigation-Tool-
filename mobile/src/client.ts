import {
  type Client,
  type Incident,
  type Severity,
  type Status,
  type Event,
  type Evidence,
  type EvidenceDraft,
  type PickedFile,
  type Task,
  type VerifyResult,
} from './types'
import { demoClient, DEMO_USER } from './demo'
import { Platform } from 'react-native'

// Preview only. No real accounts, secrets or public deployment. Local API mode
// is explicitly enabled at build time; default is isolated in-memory demo.
const configured = process.env.EXPO_PUBLIC_CASEFILE_API_URL?.trim()
function localBase(value: string | undefined): string | null {
  if (!value) return null
  if (value === '/api' && Platform.OS === 'web') {
    try {
      if (localBase(globalThis.location.origin + '/api')) return '/api'
    } catch {
      /* unavailable during bundling */
    }
    return null
  }
  try {
    const url = new URL(value),
      h = url.hostname
    const ipv4 = h.split('.').map(Number)
    const privateIP =
      ipv4.length === 4 &&
      ipv4.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
      (ipv4[0] === 10 ||
        ipv4[0] === 127 ||
        (ipv4[0] === 192 && ipv4[1] === 168) ||
        (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31))
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(h === 'localhost' || h === '[::1]' || privateIP) ||
      url.pathname.replace(/\/$/, '') !== '/api'
    )
      return null
    return url.href.replace(/\/$/, '')
  } catch {
    return null
  }
}
export const baseUrl = localBase(configured)
export const isDemo = !baseUrl
export const modeLabel = isDemo ? 'Offline synthetic demo' : 'Local synthetic API'
export const invalidConfig = !!configured && !baseUrl
export const ME = DEMO_USER
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!baseUrl) throw new Error('Local API is not configured')
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const res = await fetch(baseUrl + path, { ...init, headers })
  if (!res.ok) {
    let message = 'Request failed (' + res.status + ')'
    try {
      const b = await res.json()
      message = typeof b.detail === 'string' ? b.detail : (b.detail?.[0]?.msg ?? message)
    } catch {
      /* non JSON response */
    }
    throw new ApiError(res.status, message)
  }
  return res.json() as Promise<T>
}
const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) })
const httpClient: Client = {
  incidents: (signal) => request<Incident[]>('/incidents', { signal }),
  incident: (id, signal) => request<Incident>('/incidents/' + id, { signal }),
  declare: (d) => request<Incident>('/incidents', json('POST', d)),
  status: (id, status) => request<Incident>('/incidents/' + id, json('PATCH', { status, actor: ME })),
  timeline: (id, signal) => request<Event[]>('/incidents/' + id + '/timeline', { signal }),
  addEvent: (id, d) => request<Event>('/incidents/' + id + '/timeline', json('POST', d)),
  evidence: (id, signal) => request<Evidence[]>('/incidents/' + id + '/evidence', { signal }),
  addMetadata: (id, d) => request<Evidence>('/incidents/' + id + '/evidence', json('POST', d)),
  upload: (id, d, file) => {
    const form = new FormData()
    if (Platform.OS === 'web') {
      if (!file.webFile) throw new Error('Select a browser file again')
      form.append('file', file.webFile, file.name)
    } else {
      if (!file.uri) throw new Error('Select a local file again')
      // React Native's multipart adapter accepts the native URI/name/type object.
      form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob)
    }
    for (const key of ['name', 'kind', 'source', 'collected_by', 'notes'] as const) form.append(key, d[key])
    return request<Evidence>('/incidents/' + id + '/evidence/upload', { method: 'POST', body: form })
  },
  verify: (id, eid, signal) =>
    request<VerifyResult>('/incidents/' + id + '/evidence/' + eid + '/verify', { method: 'POST', signal }),
  tasks: (id, signal) => request<Task[]>('/incidents/' + id + '/tasks', { signal }),
  myTasks: (signal) =>
    request<Task[]>('/tasks?assignee=' + encodeURIComponent(ME) + '&include_done=true', { signal }),
  setTaskStatus: (id, status) => request<Task>('/tasks/' + id, json('PATCH', { status, actor: ME })),
}
export const api = isDemo ? demoClient : httpClient
export function checkedVerify(result: VerifyResult, record: Evidence) {
  if (
    result.evidence_id !== record.id ||
    result.sha256 !== record.sha256 ||
    typeof result.intact !== 'boolean' ||
    (result.computed_sha256 !== null && !/^[a-f0-9]{64}$/.test(result.computed_sha256)) ||
    result.intact !== (result.sha256 === result.computed_sha256)
  )
    throw new Error('Unexpected verification response.')
  return result.computed_sha256 === null ? 'missing' : result.intact ? 'match' : 'mismatch'
}
export function checkedSave(result: Evidence, id: number, file: PickedFile | null) {
  if (
    result.incident_id !== id ||
    !Number.isInteger(result.id) ||
    (file &&
      (!result.has_file ||
        !result.sha256 ||
        !/^[a-f0-9]{64}$/.test(result.sha256) ||
        result.size_bytes !== file.size))
  )
    throw new Error('Unexpected save response')
  return result
}
export function definiteRejection(err: unknown) {
  return err instanceof ApiError && [400, 401, 403, 404, 409, 413, 422].includes(err.status)
}
export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
