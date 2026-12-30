import { ChartGantt } from 'lucide-react'
import React, { useState, useMemo, useEffect } from 'react'
import type { View } from '@v3r3v/advanced-table'
import { columns, views, example, money, type Order } from './orders'
import { BookOpen, Table2, Moon, Sun, Database, ChevronDown } from 'lucide-react'
import { post, service, type Session } from './service'
import './app.css'

const Schedule = React.lazy(() => import('./Schedule').then(({ Schedule }) => ({ default: Schedule })))
const Docs = React.lazy(() => import('./Docs').then(({ Docs }) => ({ default: Docs })))
const AdvancedTable = React.lazy(() => import('./Table')) as typeof import('./Table').default

const examples = ['SQL Server', 'Local rows', 'Grouped rows', 'Tree rows']
function Details({ row: r, columns }: { row: Order; columns: typeof import('./orders').columns }) {
  return (
    <div className="detail">
      {columns.map((c) => (
        <div key={c.key}>
          <small>{c.label}</small>
          {c.format?.(r[c.key] as number) ?? String(r[c.key] || '—')}
        </div>
      ))}
    </div>
  )
}
const samples: Record<string, { id: number; view: View }> = {
  scroll: { id: 0, view: { ...views[0], name: 'Virtual scroll', mode: 'Virtual scroll' } },
  sheet: {
    id: 1,
    view: { ...views[0], name: 'Spreadsheet', mode: 'Spreadsheet', style: 'Dense', bands: true },
  },
  groups: { id: 2, view: { ...views[0], name: 'By status', group: 'status' } },
  tree: { id: 3, view: { name: 'Order tree', hidden: ['notes', 'owner'] } },
}
export default function App() {
  const [session, set] = useState<Session | null>()
  const [error, message] = useState('')
  const [busy, loading] = useState(false)
  useEffect(() => {
    const expired = () => set(null)
    window.addEventListener('atlas-expired', expired)
    post<Session>('session')
      .then(set)
      .catch((e) => {
        set(null)
        if (e.status !== 401) message(e.message)
      })
    return () => window.removeEventListener('atlas-expired', expired)
  }, [])
  if (session === undefined) return <main aria-busy>Opening Atlas…</main>
  if (session)
    return (
      <Ledger
        {...session}
        logout={async () => {
          try {
            await post('logout')
            message('')
            set(null)
          } catch {
            alert('Sign out failed. Please try again.')
          }
        }}
      />
    )
  return (
    <main>
      <form
        className="signin"
        onSubmit={async (e) => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          loading(true)
          message('')
          try {
            set(await post<Session>('login', Object.fromEntries(fields)))
          } catch (err) {
            message((err as Error).message)
          } finally {
            loading(false)
          }
        }}
      >
        <img src="/mark.svg" alt="" width="35" />
        <h1>Sign in to Atlas</h1>
        <label>
          Account
          <input required name="name" autoComplete="username" />
        </label>
        <label>
          Password
          <input name="password" required type="password" autoComplete="current-password" />
        </label>
        {error && <div role="alert">{error}</div>}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  )
}
function Ledger({ user, playground, logout }: Session & { logout: () => void }) {
  const allowed = useMemo(
    () =>
      columns
        .filter((c) => user.read.includes(c.key))
        .map((c) => ({ ...c, editable: !!c.editable && user.write.includes(c.key) })),
    [user],
  )
  const presets = useMemo(() => {
    const keep = (keys: string[]) => keys.filter((k) => user.read.includes(k))
    return views
      .filter((v) => v.filters?.every((f) => user.read.includes(f.field)) ?? true)
      .map((v) => ({
        ...v,
        hidden: keep(v.hidden || []),
        pinned: { left: keep(v.pinned?.left || []), right: keep(v.pinned?.right || []) },
      }))
  }, [user])
  const [route, page] = useState(location.hash.slice(1))
  const docs = playground && route === 'docs'
  const gantt = !route || route === 'gantt' || route === 'sql-gantt' || route === 'portfolio'
  const sample = playground && Object.hasOwn(samples, route) ? samples[route] : undefined
  const [theme, toggle] = useState(localStorage.getItem('atlas-theme') || 'light')
  const [choice, select] = useState(0)
  const id = sample?.id ?? choice
  const source = useMemo(() => (id === 0 ? service(user) : example(id === 3)), [id, user])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('atlas-theme', theme)
  }, [theme])
  useEffect(() => {
    function show() {
      page(location.hash.slice(1))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', show)
    return () => window.removeEventListener('hashchange', show)
  }, [])
  return (
    <>
      <nav aria-label="Main">
        <div className="brand">
          <img src="/mark.svg" alt="" />
          Atlas UI
        </div>
        <div className="topnav">
          <button className={gantt ? 'on' : ''} onClick={() => (location.hash = 'gantt')}>
            <ChartGantt size={16} />
            Gantt
          </button>
          <button className={!docs && !gantt ? 'on' : ''} onClick={() => (location.hash = 'playground')}>
            <Table2 size={16} />
            Advanced Table
          </button>
          {playground && (
            <button className={docs ? 'on' : ''} onClick={() => (location.hash = 'docs')}>
              <BookOpen size={16} />
              Docs
            </button>
          )}
        </div>
        <div className="links">
          {!playground && (
            <>
              <span>
                {user.name} · {user.role}
              </span>
              {!user.windows && <button onClick={logout}>Sign out</button>}
            </>
          )}
          <button
            className="icon"
            title="Toggle theme"
            aria-label="Toggle theme"
            onClick={() => toggle(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </nav>
      <main>
        {gantt ? (
          <React.Suspense fallback={<p role="status">Opening schedule…</p>}>
            <Schedule user={user} playground={playground} />
          </React.Suspense>
        ) : docs ? (
          <React.Suspense fallback={<p role="status">Opening guides…</p>}>
            <Docs />
          </React.Suspense>
        ) : (
          <>
            <header className="page-title">
              <div>
                <h1>Order ledger</h1>
                <span className="backend">
                  {id === 0 ? 'SQL Server' : 'In memory'} ·{' '}
                  {playground ? 'Sample data' : user.region || 'All regions'}
                </span>
              </div>
              {playground && (
                <label className="picker">
                  <Database size={16} />
                  {examples[id]}
                  <ChevronDown size={14} />
                  <select
                    aria-label="Data example"
                    value={id}
                    onChange={(e) => {
                      select(+e.target.value)
                      location.hash = 'playground'
                    }}
                  >
                    {examples.map((n, i) => (
                      <option key={n} value={i}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </header>
            <React.Suspense fallback={<p role="status">Opening orders…</p>}>
              <AdvancedTable<Order>
                key={sample ? route : id}
                label="Orders"
                storageKey={sample ? undefined : playground ? 'atlas-playground-' + id : undefined}
                columns={allowed}
                views={
                  !playground
                    ? presets
                    : sample
                      ? id === 3
                        ? [sample.view]
                        : [sample.view, ...views]
                      : id === 2
                        ? [{ name: 'By status', group: 'status', limit: 100 }, ...views]
                        : id === 3
                          ? [{ name: 'Order tree', hidden: ['notes', 'owner'] }]
                          : views
                }
                source={source}
                childrenOf={id === 3 ? (r) => r.lines : undefined}
                detail={id !== 3 ? (r) => <Details row={r} columns={allowed} /> : undefined}
                summarizeSelection={
                  user.read.includes('amount')
                    ? (rows) => money(rows.reduce((n, r) => n + r.amount, 0))
                    : undefined
                }
              />
            </React.Suspense>
          </>
        )}
      </main>
    </>
  )
}
