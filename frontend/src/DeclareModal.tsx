import { useEffect, useRef, useState } from 'react'
import { api, SEVERITIES, type Severity } from './api'
import { ME, SeverityPill, cssVar, sevColor } from './ui'

const MEANING: Record<Severity, string> = {
  SEV1: 'Critical — customer-wide outage or confirmed breach',
  SEV2: 'Major — significant impact or an active attack',
  SEV3: 'Minor — limited impact, workaround exists',
  SEV4: 'Low — no customer impact',
}

export function DeclareModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [title, setTitle] = useState('')
  const [severity, setSeverity] = useState<Severity>('SEV2')
  const [summary, setSummary] = useState('')
  const [commander, setCommander] = useState(ME)
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
    titleRef.current?.focus()
    return () => { dialog?.close(); trigger?.focus() }
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      const inc = await api.declare({
        title,
        severity,
        summary,
        commander: commander.trim() || ME,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      })
      onCreated(inc.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="modal declare-dialog" aria-labelledby="declare-title"
      onCancel={(e) => { e.preventDefault(); if (!submitting.current) onClose() }}
      onKeyDown={(e) => e.stopPropagation()}>
      <form onSubmit={submit}>
        <div className="modal-head">
          <h2 id="declare-title">Declare incident</h2>
          <p>Opens a new incident with you as commander unless you choose someone else.</p>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Title</span>
            <input ref={titleRef} className="input" required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is happening?" />
          </label>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <span>Severity</span>
            {SEVERITIES.map((s) => (
              <label key={s} className={`sev-option ${severity === s ? 'on' : ''}`} style={cssVar('--c', sevColor(s))}>
                <input type="radio" name="severity" checked={severity === s} onChange={() => setSeverity(s)} />
                <SeverityPill severity={s} />
                {MEANING[s]}
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>Summary</span>
            <textarea className="textarea" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What do we know so far?" />
          </label>
          <div className="row">
            <label className="field grow">
              <span>Commander</span>
              <input className="input" value={commander} onChange={(e) => setCommander(e.target.value)} />
            </label>
            <label className="field grow">
              <span>Tags</span>
              <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comma, separated" />
            </label>
          </div>
          {error && <span className="error">{error}</span>}
        </div>
        <div className="modal-foot">
          <span className="muted grow" style={{ fontSize: 12 }}>Esc to cancel</span>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy || title.trim().length < 3}>
            {busy ? 'Declaring…' : 'Declare incident'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
