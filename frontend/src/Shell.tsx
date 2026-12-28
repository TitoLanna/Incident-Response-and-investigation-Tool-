import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { DeclareModal } from './DeclareModal'
import { Avatar, ME } from './ui'

type ShellCtx = { setCrumbs: (c: React.ReactNode) => void; refreshKey: number }
const Ctx = createContext<ShellCtx>({ setCrumbs: () => {}, refreshKey: 0 })
export const useShell = () => useContext(Ctx)

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/incidents', label: 'Incidents' },
  { to: '/tasks', label: 'My tasks' },
]

function isTyping(el: EventTarget | null) {
  return el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

export function Shell() {
  const [declaring, setDeclaring] = useState(false)
  const [crumbs, setCrumbs] = useState<React.ReactNode>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const pendingG = useRef(false)

  // Keyboard shortcuts from the design brief: N, /, ⌘K, G then I.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog.evidence-sheet[open]')) { pendingG.current = false; return }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (pendingG.current) {
        pendingG.current = false
        if (e.key === 'i') navigate('/incidents')
        if (e.key === 'd') navigate('/')
        return
      }
      if (e.key === 'n') { e.preventDefault(); setDeclaring(true) }
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus() }
      else if (e.key === 'g') { pendingG.current = true; setTimeout(() => (pendingG.current = false), 1000) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <Ctx.Provider value={{ setCrumbs, refreshKey }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="logo"><span className="logo-mark" />Casefile</div>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <span className="nav-icon" />{n.label}
            </NavLink>
          ))}
          <div className="sidebar-user">
            <Avatar name={ME} />
            <div>{ME}<small>Incident commander</small></div>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <div className="crumbs">{crumbs}</div>
            <div className="spacer" />
            <form
              className="search"
              onSubmit={(e) => {
                e.preventDefault()
                navigate(`/incidents?q=${encodeURIComponent(query)}`)
                searchRef.current?.blur()
              }}
            >
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search incidents by title, reference or tag…" aria-label="Search" />
              <span className="kbd">⌘K</span>
            </form>
            <button className="btn primary" onClick={() => setDeclaring(true)} title="Shortcut: N">Declare incident</button>
          </header>
          <main className="content">
            <Outlet />
          </main>
        </div>
      </div>
      {declaring && (
        <DeclareModal
          onClose={() => setDeclaring(false)}
          onCreated={(id) => {
            setDeclaring(false)
            setRefreshKey((k) => k + 1)
            navigate(`/incidents/${id}`)
          }}
        />
      )}
    </Ctx.Provider>
  )
}
