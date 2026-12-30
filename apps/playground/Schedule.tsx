import { useState, useMemo, useEffect } from 'react'
import { Gantt, today, type Project } from '@v3r3v/gantt'
import { exampleG, examplesG, childTasks, initial } from './projects'
import { CalendarDays, ChevronDown, Database } from 'lucide-react'
import { post, type Session } from './service'
import { sqlViews, localViews, load, store, type Remote } from './remote'
import '@v3r3v/gantt/style.css'
export function Schedule(session: Session) {
  const { user, playground } = session
  const [n, choose] = useState(playground && location.hash !== '#sql-gantt' ? 0 : 8)
  const [remote, receive] = useState<Remote>(),
    [pending, wait] = useState(false),
    [error, fail] = useState('')
  const [revision, refresh] = useState(0)
  const [changed, save] = useState<Project>()
  const [stash] = useState(new Map<number, Project>())
  useEffect(() => {
    if (!playground) return
    const sync = () => {
      if (location.hash === '#sql-gantt') choose(8)
      else if (location.hash === '#gantt') choose((i) => (i === 8 ? 0 : i))
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [playground])
  const sample = useMemo(() => exampleG(n === 8 ? 0 : n), [n])
  const [libraries] = useState(() => examplesG.map(() => localViews()))
  const workspace = useMemo(() => (n === 8 ? sqlViews(session) : libraries[n]), [user, n])
  useEffect(() => {
    if (n !== 8) {
      save(stash.get(n))
      return
    }
    const c = new AbortController()
    wait(true)
    fail('')
    load(c.signal)
      .then((next) => {
        if (!c.signal.aborted) receive(next)
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
      .finally(() => {
        if (!c.signal.aborted) wait(false)
      })
    return () => c.abort()
  }, [n, revision])
  const p = n === 8 ? remote?.project : changed || sample
  async function create() {
    wait(true)
    fail('')
    try {
      receive(await store(playground ? { ...sample, name: 'Team launch' } : initial('Team schedule')))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const reload = () => refresh(revision + 1)
  async function persist(next: Project) {
    if (n === 8) {
      receive(await store(next, remote))
    } else {
      stash.set(n, next)
      save(next)
    }
  }
  return (
    <>
      <header className="page-title">
        <div>
          <h1>{p?.name || 'Team schedule'}</h1>
          <span className="backend">
            {n === 8 ? 'SQL Server' : n === 7 ? 'Lazy hierarchy' : 'In memory'}
            {n === 8 && remote ? ' · Revision ' + remote.revision : ''}
          </span>
        </div>
        {playground && (
          <label className="picker">
            {n === 8 ? <Database size={16} /> : <CalendarDays size={16} />}
            {examplesG[n]}
            <ChevronDown size={14} />
            <select
              aria-label="Project example"
              value={n}
              onChange={(e) => {
                const k = +e.target.value
                save(stash.get(k))
                choose(k)
                if (k === 8) location.hash = 'sql-gantt'
                else if (location.hash === '#sql-gantt') location.hash = 'gantt'
              }}
            >
              {examplesG.map((x, i) => (
                <option value={i} key={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {n === 8 && (pending || error || !p) ? (
        <section className="ag-sql">
          <Database />
          <h2>{pending ? 'Loading project…' : error || 'Your SQL workspace is ready'}</h2>
          {!pending &&
            (!error && user.write.length ? (
              <button onClick={create}>Create team schedule</button>
            ) : (
              <button onClick={reload}>Refresh</button>
            ))}
          {!pending && !error && !user.write.length && (
            <p>An editor can create the first schedule for this team and region.</p>
          )}
        </section>
      ) : (
        p && (
          <Gantt
            key={n + '-' + revision}
            project={p}
            height="calc(100dvh - 135px)"
            onChange={user.write.length && n !== 7 ? persist : undefined}
            allowExport={user.export}
            workspace={workspace}
            onReload={n === 8 ? reload : undefined}
            onExport={n === 8 ? (format) => post<void>('gantt/export', { format }) : undefined}
            lazyGroups={n === 7 ? p.tasks.map((t) => t.id) : undefined}
            loadChildren={n === 7 ? async (id) => childTasks(id, today() - 6, 99) : undefined}
            initialLayout={n === 7 ? { fold: p.tasks.map((t) => t.id) } : undefined}
          />
        )
      )}
    </>
  )
}
