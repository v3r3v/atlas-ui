import { useState, useMemo, useEffect, useRef } from 'react'
import {
  Gantt,
  today,
  Portfolio,
  Scenario,
  WorkspaceDialog,
  measure,
  type Project,
  type Section,
} from '@v3r3v/gantt'
import { exampleG, examplesG, childTasks, initial } from './projects'
import { CalendarDays, ChevronDown, Database, FolderKanban, GitCompareArrows } from 'lucide-react'
import { post, type Session } from './service'
import { sqlViews, localViews, load, store, portfolio, sections, type Remote } from './remote'
import '@v3r3v/gantt/style.css'

export function Schedule(session: Session) {
  const { user, playground } = session
  const [landing, browse] = useState(location.hash === '#portfolio')
  const [n, choose] = useState(playground && !landing && location.hash !== '#sql-gantt' ? 0 : 8)
  const sql = n === 8,
    canWrite = !!user.write.length
  const [remote, receive] = useState<Remote>(),
    [pending, wait] = useState(sql),
    [error, fail] = useState('')
  const [key, switchKey] = useState('main'),
    [section, focus] = useState<Section>()
  const [revision, refresh] = useState(0)
  const [stash] = useState(() => new Map<number, Project>())
  const [localNames, rename] = useState([...examplesG])
  const [libraries] = useState(() => examplesG.map(() => localViews()))
  const [project, setProject] = useState<Project>()
  const [draft, stage] = useState<Project>()
  const [dialog, panel] = useState<'Portfolio' | 'Scenario' | undefined>(
    landing ? 'Portfolio' : undefined,
  )
  const [saving, writing] = useState(false),
    [saveError, reject] = useState('')
  const acknowledged = useRef<Remote | undefined>(undefined),
    queue = useRef<Project | undefined>(undefined)
  const running = useRef(false)
  const local = useMemo(() => (sql ? undefined : (stash.get(n) ?? exampleG(n))), [n, sql, revision])
  const workspace = useMemo(
    () => (sql && !draft ? sqlViews(session, key) : draft ? undefined : libraries[n]),
    [sql, user, key, n, !!draft],
  )
  const approved = sql ? remote?.project : (project ?? local)
  const p = draft ?? approved
  function switchTo(k: number, id = 'main', branch?: Section) {
    if (running.current || saveError || draft) return
    browse(false)
    panel(undefined)
    choose(k)
    switchKey(id)
    focus(branch)
    receive(undefined)
    setProject(stash.get(k))
    fail('')
    wait(k === 8)
    refresh((i) => i + 1)
    if (k === 8) location.hash = 'sql-gantt'
    else if (location.hash === '#sql-gantt' || location.hash === '#portfolio') location.hash = 'gantt'
  }
  useEffect(() => {
    function sync() {
      if (location.hash === '#portfolio' && !draft && !saving && !saveError) {
        if (!sql) {
          choose(8)
          browse(true)
          receive(undefined)
        }
        panel('Portfolio')
      }
      if (landing && location.hash !== '#portfolio') {
        switchTo(playground && location.hash === '#gantt' ? 0 : 8)
        return
      }
      if (!playground) return
      if (location.hash === '#sql-gantt' && !sql) switchTo(8)
      if (location.hash === '#gantt' && sql) switchTo(0)
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  })
  useEffect(() => {
    if (!saving && !saveError && !draft) return
    function before(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [saving, saveError, draft])
  useEffect(() => {
    if (!sql || landing) return
    const c = new AbortController()
    wait(true)
    fail('')
    load(c.signal, key, section?.sectionKey)
      .then((next) => {
        if (c.signal.aborted) return
        acknowledged.current = next
        receive(next)
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
      .finally(() => {
        if (!c.signal.aborted) wait(false)
      })
    return () => c.abort()
  }, [sql, key, revision, section, landing])
  async function create() {
    wait(true)
    fail('')
    try {
      const saved = await store(
        playground ? { ...exampleG(0), name: 'Team launch' } : initial('Team schedule'),
      )
      acknowledged.current = saved
      receive(saved)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function reload() {
    if (running.current) return
    queue.current = undefined
    reject('')
    focus(undefined)
    refresh((x) => x + 1)
  }
  // Coalesce rapid edits behind one revision-checked write. Never acknowledge an older snapshot over newer edits.
  async function flush() {
    if (running.current) return
    running.current = true
    writing(true)
    reject('')
    try {
      while (queue.current) {
        const next = queue.current
        const saved = await store(next, acknowledged.current)
        acknowledged.current = saved
        if (queue.current === next) queue.current = undefined
        receive({ ...saved, project: queue.current ?? saved.project })
      }
    } catch (e) {
      receive(acknowledged.current)
      reject((e as Error).message)
    } finally {
      writing(false)
      running.current = false
    }
  }
  function persist(next: Project) {
    if (draft) {
      stage(next)
      return
    }
    if (sql) {
      if (section && remote) {
        const { tasks, ...cfg } = remote.project,
          { tasks: updated, ...settings } = next
        if (
          tasks.length !== updated.length ||
          JSON.stringify(cfg) !== JSON.stringify(settings) ||
          tasks.some(
            (t, i) =>
              t.id !== updated[i].id || t.group !== updated[i].group || t.parent !== updated[i].parent,
          )
        )
          throw Error('Open the full project to edit structure and settings.')
      }
      queue.current = next
      receive({ ...remote!, project: next })
      void flush()
    } else {
      stash.set(n, next)
      setProject(next)
    }
  }
  function localProjects() {
    return localNames.flatMap((label, i) => {
      if (i === 7 || i === 8 || (i >= 3 && i <= 6 && i !== n && !stash.has(i))) return []
      const data = stash.get(i) ?? exampleG(i)
      return [{ projectKey: String(i), name: data.name || label, revision: 0, stats: measure(data) }]
    })
  }
  function closeDialog() {
    if (landing) switchTo(8)
    else {
      panel(undefined)
      if (location.hash === '#portfolio') location.hash = sql ? 'sql-gantt' : 'gantt'
    }
  }
  async function saveCopy() {
    if (!queue.current || section || running.current) return
    const next = { ...queue.current, name: queue.current.name.slice(0, 110) + ' (copy)' }
    const id = crypto.randomUUID()
    running.current = true
    writing(true)
    try {
      const saved = await store(next, undefined, id)
      queue.current = undefined
      acknowledged.current = saved
      receive(saved)
      switchKey(id)
      reject('')
    } catch (e) {
      reject((e as Error).message)
    } finally {
      running.current = false
      writing(false)
    }
  }
  const actionDisabled = saving || !!saveError
  const tools = (
    <>
      {n !== 7 && !draft && (
        <button
          className="ag-icon"
          title="Portfolio"
          aria-label="Portfolio"
          disabled={actionDisabled}
          onClick={() => panel('Portfolio')}
        >
          <FolderKanban />
        </button>
      )}
      {n !== 7 && (!section || draft) && canWrite && (
        <button
          className={draft ? 'ag-button is-on' : 'ag-icon'}
          title="What-if scenario"
          aria-label="What-if scenario"
          disabled={actionDisabled}
          onClick={() => panel('Scenario')}
        >
          <GitCompareArrows />
          {draft ? 'Compare' : ''}
        </button>
      )}
    </>
  )

  return (
    <>
      <header className="page-title">
        <div>
          <h1>{p?.name || 'Team schedule'}</h1>
          <span className="backend">
            {draft ? 'Scenario · draft' : sql ? 'SQL Server' : n === 7 ? 'Lazy hierarchy' : 'In memory'}
            {sql && remote ? ' · Revision ' + remote.revision : ''}
            {saving ? ' · Saving…' : ''}
          </span>
          {section && (
            <button className="picker" disabled={actionDisabled} onClick={() => switchTo(8, key)}>
              Section · {section.name} · Open full project
            </button>
          )}
        </div>
        {playground && (
          <label className="picker">
            {sql ? <Database size={16} /> : <CalendarDays size={16} />}
            {localNames[n]}
            <ChevronDown size={14} />
            <select
              aria-label="Project example"
              value={n}
              disabled={!!draft || actionDisabled || landing}
              onChange={(e) => switchTo(+e.target.value)}
            >
              {localNames.map((name, i) => (
                <option value={i} key={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {saveError && (
        <div className="save-warning" role="alert">
          {saveError} The last saved revision is shown.{' '}
          <button disabled={saving} onClick={() => void flush()}>
            Retry
          </button>
          {!section && (
            <button disabled={saving} onClick={() => void saveCopy()}>
              Save as new project
            </button>
          )}
          <button
            disabled={saving}
            onClick={() => {
              stage(queue.current)
              queue.current = undefined
              reject('')
            }}
          >
            Recover as scenario
          </button>
          <button disabled={saving} onClick={reload}>
            Discard edits and refresh
          </button>
        </div>
      )}
      {landing ? null : sql && (pending || error || !p) ? (
        <section className="ag-sql">
          <Database />
          {!pending && <button onClick={() => panel('Portfolio')}>Portfolio</button>}
          <h2>{pending ? 'Loading project…' : error || 'Your SQL workspace is ready'}</h2>
          {!pending &&
            (!error && canWrite ? (
              <button onClick={create}>Create team schedule</button>
            ) : (
              <button onClick={reload}>Refresh</button>
            ))}
          {!pending && !error && !canWrite && (
            <p>An editor can create the first schedule for this team and region.</p>
          )}
        </section>
      ) : (
        p && (
          <Gantt
            key={[n, key, revision, !!draft].join('-')}
            project={p}
            height="calc(100dvh - 135px)"
            onChange={canWrite && n !== 7 && !saveError ? persist : undefined}
            allowExport={user.export}
            toolbar={tools}
            saving={saving}
            sectionMode={!!section}
            workspace={workspace}
            onReload={sql && !draft && !saveError ? reload : undefined}
            onExport={
              sql ? (format) => post<void>('gantt/export', { format, projectKey: key }) : undefined
            }
            lazyGroups={n === 7 ? p.tasks.map((t) => t.id) : undefined}
            loadChildren={n === 7 ? async (id) => childTasks(id, today() - 6, 99) : undefined}
            initialLayout={n === 7 ? { fold: p.tasks.map((t) => t.id) } : undefined}
          />
        )
      )}
      {dialog && (
        <WorkspaceDialog label={dialog} close={closeDialog}>
          {dialog === 'Portfolio' ? (
            <Portfolio
              {...{ portfolio, sections, canWrite }}
              source={sql ? 'sql' : 'local'}
              current={sql ? key : String(n)}
              local={localProjects}
              close={() => panel(undefined)}
              open={(id, branch) => (sql ? switchTo(8, id, branch) : switchTo(+id))}
              create={async (name) => {
                if (sql) {
                  const id = crypto.randomUUID()
                  await store(initial(name), undefined, id)
                  switchTo(8, id)
                } else {
                  const k = localNames.length
                  stash.set(k, initial(name))
                  libraries[k] = localViews()
                  rename([...localNames, name])
                  switchTo(k)
                }
              }}
            />
          ) : (
            approved && (
              <Scenario
                {...{ approved, draft, canWrite }}
                start={() => {
                  stage(approved)
                  panel(undefined)
                }}
                discard={() => {
                  stage(undefined)
                  panel(undefined)
                }}
                apply={() => {
                  if (!draft) return
                  if (sql) {
                    queue.current = draft
                    receive({ ...remote!, project: draft })
                    void flush()
                  } else {
                    stash.set(n, draft)
                    setProject(draft)
                  }
                  stage(undefined)
                  panel(undefined)
                }}
              />
            )
          )}
        </WorkspaceDialog>
      )}
    </>
  )
}
