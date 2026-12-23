import { useEffect, useRef, useState } from 'react'
import { api, type Evidence } from '../api'
import { utcDateTime } from '../format'

type State =
  | { status: 'idle' | 'checking' }
  | { status: 'match' | 'mismatch' | 'missing'; checkedAt: string }
  | { status: 'error'; message: string }

export function EvidenceIntegrity({ evidence }: { evidence: Evidence }) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => {
    pending.current?.abort()
    pending.current = null
  }, [])

  async function verify() {
    if (pending.current || !evidence.has_file || !evidence.sha256) return
    const controller = new AbortController()
    pending.current = controller
    setState({ status: 'checking' })
    try {
      const result = await api.verifyEvidence(evidence.incident_id, evidence.id, controller.signal)
      if (controller.signal.aborted) return
      // Do not attribute an inconsistent/misrouted result to this evidence.
      if (result.evidence_id !== evidence.id || result.sha256 !== evidence.sha256 ||
          typeof result.intact !== 'boolean' ||
          (result.computed_sha256 !== null && !/^[a-f0-9]{64}$/.test(result.computed_sha256)) ||
          result.intact !== (result.computed_sha256 === result.sha256)) {
        throw new Error('Unexpected verification response.')
      }
      const checkedAt = new Date().toISOString()
      setState({ status: result.computed_sha256 === null ? 'missing' : result.intact ? 'match' : 'mismatch', checkedAt })
    } catch (error) {
      if (!controller.signal.aborted) setState({
        status: 'error', message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }

  if (!evidence.has_file || !evidence.sha256) return <span className="integrity-note secondary">No stored file</span>

  const outcome = state.status === 'match' || state.status === 'mismatch' || state.status === 'missing'
  const buttonLabel = state.status === 'checking' ? 'Checking…' : state.status === 'error' ? 'Retry verification' : outcome ? 'Verify again' : 'Verify'
  return (
    <div className="integrity-control">
      <button type="button" className="btn ghost sm integrity-button"
        aria-label={`${buttonLabel}: ${evidence.name}`}
        disabled={state.status === 'checking'} onClick={verify}>{buttonLabel}</button>
      <div className="integrity-note" role="status" aria-live="polite" aria-atomic="true">
        {state.status === 'idle' && <span className="secondary">Not checked</span>}
        {state.status === 'checking' && <span className="secondary">Checking stored file…</span>}
        {state.status === 'match' && <strong className="integrity-match">Hash matches</strong>}
        {state.status === 'mismatch' && <strong className="integrity-warning">Hash mismatch</strong>}
        {state.status === 'missing' && <strong className="integrity-warning">Stored file missing</strong>}
        {state.status === 'error' && <span className="integrity-warning">Could not verify: {state.message}</span>}
        {outcome && <span className="secondary integrity-time">Checked {utcDateTime(state.checkedAt)} · this view</span>}
      </div>
    </div>
  )
}
