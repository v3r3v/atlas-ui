import React, { useState, useMemo, useEffect, useRef } from 'react'
import {
  ChartGantt,
  PanelLeftClose,
  PanelLeftOpen,
  Scan,
  Search,
  SlidersHorizontal,
  Plus,
  Minus,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  ListChecks,
  Users,
  Maximize2,
  Minimize2,
  Filter,
  RefreshCw,
  Ellipsis,
  X,
  GitBranch,
  Keyboard,
  Bookmark,
  ChevronDown,
  TriangleAlert,
} from 'lucide-react'
import { Timeline, Avatar, scales, titleMonth, short, type Actions } from './Timeline.js'
import { Operations, type Operation } from './Operations.js'
import { Panels, type Panel } from './Panels.js'
import { calendarTools, today } from './dates.js'
import { taskIndex } from './navigation.js'
import { createScheduler } from './engine.js'
import type { GanttProps, Layout, Task, Project, Plan, Scale } from './types.js'

export const defaults: Layout = {
  scale: 'Week',
  columns: ['Owner'],
  grid: 302,
  timelineOnly: false,
  compact: false,
  critical: false,
  showLinks: true,
  showMarkers: true,
  fold: [],
  zoom: 1,
  baseline: '',
  filter: 'All tasks',
  search: '',
}
const blank: Plan = {
  rows: new Map(),
  first: today(),
  last: today(),
  duration: 0,
  critical: 0,
  conflicts: 0,
  overloaded: 0,
  recomputed: 0,
}
function usePlanner() {
  const prior = useRef<Plan | null>(null)
  const calc = useMemo(() => createScheduler(), [])
  const worker = useRef<Worker | null>(null),
    last = useRef<Project | null>(null),
    seq = useRef(0)
  const results = useRef(new Map<number, { ok: (p: Plan) => void; fail: (e: Error) => void }>())
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
      last.current = null
      results.current.clear()
    },
    [],
  )
  return async (p: Project): Promise<Plan> => {
    if (p.tasks.length < 1500 || typeof Worker === 'undefined') return calc(p)
    if (!worker.current) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
      worker.current = w
      w.onmessage = ({ data }) => {
        const job = results.current.get(data.id)
        if (!job) return
        results.current.delete(data.id)
        if (data.error) {
          job.fail(Error(data.error))
          return
        }
        if (data.partial && prior.current) {
          const rows = new Map(prior.current.rows)
          for (const [id, row] of data.plan.rows) rows.set(id, row)
          data.plan.rows = rows
        }
        prior.current = data.plan
        job.ok(data.plan)
      }
      w.onerror = () => {
        for (const job of results.current.values()) job.fail(Error('Schedule worker unavailable'))
        results.current.clear()
        w.terminate()
        worker.current = null
        last.current = null
      }
    }
    const prev = last.current
    const id = ++seq.current
    // Send only the replacements and their positions when order and settings are stable.
    let patch: Map<number, Task> | undefined
    if (
      prev &&
      !results.current.size &&
      prev.tasks.length === p.tasks.length &&
      prev.name === p.name &&
      prev.auto === p.auto &&
      prev.calendar === p.calendar &&
      prev.baselines === p.baselines &&
      prev.markers === p.markers
    ) {
      patch = new Map()
      for (let i = 0; i < p.tasks.length; i++) {
        if (p.tasks[i] === prev.tasks[i]) continue
        if (p.tasks[i].id !== prev.tasks[i].id) {
          patch = undefined
          break
        }
        patch.set(i, p.tasks[i])
      }
    }
    const plan = await new Promise<Plan>((ok, fail) => {
      results.current.set(id, { ok, fail })
      worker.current!.postMessage({ id, project: patch ? undefined : p, changes: patch })
    })
    last.current = p
    return plan
  }
}
export function Gantt({
  project,
  onChange,
  allowExport = true,
  workspace,
  toolbar,
  saving,
  sectionMode,
  onReload,
  onExport,
  loadChildren,
  lazyGroups,
  initialLayout,
  height = '72vh',
  onLayoutChange,
}: GanttProps) {
  const [p, update] = useState(project),
    [plan, show] = useState<Plan>(blank)
  const [v, layout] = useState<Layout>({ ...defaults, ...initialLayout })
  const [selected, select] = useState(new Set<string>())
  const [mode, tab] = useState('Timeline'),
    [panel, open] = useState<Panel>(),
    [busy, working] = useState(true),
    [message, notify] = useState('')
  const [full, fullscreen] = useState(false),
    [read, lock] = useState(false)
  const [nav, navigate] = useState<{ step: number; target?: number; key: number }>({
      step: 0,
      key: 0,
      target: today(),
    }),
    [period, month] = useState(today())
  const [span, setSpan] = useState('')
  const [operation, operate] = useState<Operation>()
  const [loaded, seen] = useState(new Set<string>())
  const undo = useRef<Project[]>([]),
    redo = useRef<Project[]>([]),
    ref = useRef<HTMLElement>(null)
  const calculate = usePlanner(),
    active = useRef(p),
    inFlight = useRef(false)
  const readOnly = read || !onChange || !!loadChildren
  const warn = (s: string) => notify(s)
  const error = (e: unknown) => warn((e as Error).message || 'Could not save')
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => notify(''), 5200)
    return () => clearTimeout(id)
  }, [message])
  useEffect(() => {
    if (project === active.current && plan.rows.size) return
    let live = true
    working(true)
    calculate(project)
      .then((next) => {
        if (!live) return
        active.current = project
        update(project)
        show(next)
        undo.current = []
        redo.current = []
        select(new Set())
      })
      .catch(error)
      .finally(() => {
        if (live) working(false)
      })
    return () => {
      live = false
    }
  }, [project])
  function set(patch: Partial<Layout>) {
    const next = { ...v, ...patch }
    if (
      ((patch.search !== undefined && patch.search !== v.search) ||
        (patch.filter && patch.filter !== v.filter)) &&
      !patch.fold &&
      !loadChildren
    )
      next.fold = []
    layout(next)
    onLayoutChange?.(next)
  }
  function fit() {
    let start = Infinity,
      end = -Infinity
    for (const id of selected) {
      const r = plan.rows.get(id)
      if (r?.start !== undefined) {
        start = Math.min(start, r.start)
        end = Math.max(end, r.end!)
      }
    }
    if (start === Infinity) {
      start = plan.first
      end = plan.last
    }
    const box = ref.current?.querySelector<HTMLElement>('.ag-scroll')
    if (!box) return
    const free = box.clientWidth - (box.querySelector('.ag-grid')?.clientWidth || 0)
    const px = (free - 32) / (end - start + 3)
    const scale: Scale =
      px >= 52 ? 'Day' : px >= 23 ? 'Week' : px >= 8 ? 'Month' : px >= 3 ? 'Quarter' : 'Year'
    set({ scale, zoom: Math.min(2.5, Math.max(0.05, px / scales[scale])) })
    navigate((x) => ({ step: 0, key: x.key + 1, target: start, fit: true }))
  }
  function go(step = 0, target?: number) {
    if (mode === 'Workload') {
      month((d) => target ?? d + 21 * step)
      return
    }
    navigate((x) => ({ step, target, key: x.key + 1 }))
  }
  async function commit(next: Project, action = 'edit') {
    if ((readOnly && action !== 'load') || inFlight.current || busy) return
    working(true)
    inFlight.current = true
    try {
      const computed = await calculate(next)
      active.current = next
      update(next)
      show(computed)
      if (action !== 'load') await onChange?.(next)
      const back = undo.current,
        future = redo.current
      if (action === 'undo') {
        back.pop()
        future.push(p)
      } else if (action === 'redo') {
        future.pop()
        back.push(p)
      } else if (action !== 'load') {
        back.push(p)
        if (back.length > (p.tasks.length > 10000 ? 8 : 50)) back.shift()
        redo.current = []
      }
      if (action !== 'load') {
        open(undefined)
        select(new Set())
      }
      if (action === 'undo' || action === 'redo')
        notify(action === 'undo' ? 'Change undone' : 'Change restored')
      return true
    } catch (e) {
      active.current = p
      update(p)
      show(plan)
      error(e)
      return false
    } finally {
      inFlight.current = false
      working(false)
    }
  }
  function travel(forward: boolean) {
    const next = (forward ? redo : undo).current.at(-1)
    if (next) void commit(next, forward ? 'redo' : 'undo')
  }

  const lastIndex = useRef<ReturnType<typeof taskIndex>['tree'] | undefined>(undefined)
  const hasRows = !!plan.rows.size
  const index = useMemo(() => taskIndex(hasRows ? p.tasks : [], lastIndex.current), [p.tasks, hasRows])
  React.useLayoutEffect(() => {
    lastIndex.current = index.tree
  }, [index])
  const query = React.useDeferredValue(v.search)
  const list = useMemo(
    () => (plan.rows.size ? index.view(plan, v.fold, v.filter, query) : []),
    [index, plan, v.fold, v.filter, query],
  )
  function reorder(id: string, target: string, inside: boolean) {
    const t = p.tasks.find((x) => x.id === id),
      dest = p.tasks.find((x) => x.id === target)
    if (!t || !dest || id === target) return
    const arr = p.tasks.filter((x) => x.id !== id)
    const before = p.tasks.indexOf(t) < p.tasks.indexOf(dest)
    arr.splice(arr.indexOf(dest) + (before || inside ? 1 : 0), 0, {
      ...t,
      parent: inside ? target : dest.parent,
    })
    void commit({ ...p, tasks: arr })
  }
  function change(t: Task) {
    return commit({ ...p, tasks: p.tasks.map((x) => (x.id === t.id ? t : x)) })
  }
  function add(parent?: string) {
    open({
      type: 'Task',
      task: {
        name: '',
        id: 't' + crypto.randomUUID(),
        parent,
        start: today(),
        duration: 3,
        progress: 0,
      },
    })
  }
  const a: Actions = {
    batch: (changes) => commit({ ...p, tasks: p.tasks.map((t) => changes.get(t.id) ?? t) }),
    insert: (t) => commit({ ...p, tasks: [...p.tasks, t] }),
    change,
    context: (t) => open({ type: 'Task actions', task: t }),
    edit: (t) => open({ type: 'Task', task: t }),
    add,
    link: (target, link) => open({ type: 'Dependency', task: target, link }),
    warn,
    reorder,
    indent(t, dir) {
      const i = list.indexOf(t)
      if (dir < 0) {
        if (t.parent) change({ ...t, parent: p.tasks.find((x) => x.id === t.parent)?.parent })
        return
      }
      const group = list
        .slice(0, i)
        .reverse()
        .find((x) => x.group && x.parent === t.parent)
      if (group) change({ ...t, parent: group.id })
      else warn('Create a group above the task first.')
    },
    move(t, by) {
      const i = list.indexOf(t)
      if (list[i + by]) reorder(t.id, list[i + by].id, false)
    },
    async fold(id) {
      if (loadChildren && lazyGroups?.includes(id) && !loaded.has(id)) {
        try {
          const tasks = await loadChildren(id)
          if (await commit({ ...p, tasks: [...p.tasks, ...tasks] }, 'load')) {
            seen(new Set([...loaded, id]))
            set({ fold: v.fold.filter((k) => k !== id) })
          }
        } catch (e) {
          error(e)
        }
      } else set({ fold: v.fold.includes(id) ? v.fold.filter((k) => k !== id) : [...v.fold, id] })
    },
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        panel ||
        operation ||
        !ref.current?.contains(document.activeElement) ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)
      )
        return
      if (e.key === 'Escape') {
        if (selected.size) select(new Set())
        else fullscreen(false)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        travel(e.shiftKey)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function shift(dir: number) {
    const cal = calendarTools(p.calendar)
    const tasks = p.tasks.map((t) => {
      const r = plan.rows.get(t.id)
      return selected.has(t.id) && r?.start !== undefined ? { ...t, start: cal.add(r.start, dir) } : t
    })
    void commit({ ...p, tasks })
  }
  const resource = useMemo(() => {
    const teams = new Map<string, Task[]>()
    if (mode === 'Workload')
      for (const t of v.search.trim() || v.filter !== 'All tasks' ? list : p.tasks)
        if (!t.group) {
          const owner = t.owner || 'Unassigned'
          if (!teams.has(owner)) teams.set(owner, [])
          teams.get(owner)!.push(t)
        }
    return teams
  }, [p.tasks, mode, list, v.search, v.filter])
  const icon = (name: string, svg: React.ReactNode, click: () => void, disabled = false, on = false) => (
    <button
      className={'ag-icon ' + (on ? 'is-on' : '')}
      title={name}
      aria-label={name}
      onClick={click}
      disabled={disabled}
    >
      {svg}
    </button>
  )
  const btn = (type: Panel['type'], svg: React.ReactNode) => icon(type, svg, () => open({ type }))
  return (
    <section
      ref={ref}
      aria-label={p.name + ' Gantt'}
      className={'ag ' + (full ? 'ag-full' : '')}
      style={{ height }}
      data-read={readOnly}
    >
      <div className="ag-top">
        <div className="ag-tabs">
          {[
            ['Timeline', <ChartGantt />],
            ['Tasks', <ListChecks />],
            ['Workload', <Users />],
          ].map(([name, svg]) => (
            <button
              key={String(name)}
              aria-label={String(name)}
              aria-pressed={mode === name}
              onClick={() => tab(String(name))}
            >
              {svg}
              <span>{name}</span>
            </button>
          ))}
        </div>
        <span className="ag-space" />
        {!readOnly && (
          <>
            {icon('Undo', <Undo2 />, () => travel(false), busy || !undo.current.length)}
            {icon('Redo', <Redo2 />, () => travel(true), busy || !redo.current.length)}
            <i className="ag-div" />
          </>
        )}
        {toolbar}
        {btn('Views', <Bookmark />)}

        {btn('Project tools', <Ellipsis />)}
        {icon(full ? 'Exit fullscreen' : 'Fullscreen', full ? <Minimize2 /> : <Maximize2 />, () =>
          fullscreen(!full),
        )}
        {!readOnly && !sectionMode && (
          <button className="ag-primary" onClick={() => add()} disabled={busy}>
            <Plus />
            Add task
          </button>
        )}
      </div>
      <div className="ag-toolbar">
        <label className="ag-search">
          <Search />
          <input
            aria-label="Search tasks"
            placeholder="Search"
            value={v.search}
            onChange={(e) => set({ search: e.target.value })}
          />
          {v.search && (
            <button aria-label="Clear search" onClick={() => set({ search: '' })}>
              <X />
            </button>
          )}
        </label>
        <label className={'ag-button ' + (v.filter !== 'All tasks' ? 'is-on' : '')}>
          <Filter />
          <span>{v.filter === 'All tasks' ? 'Filter' : v.filter}</span>
          <select
            aria-label="Filter tasks"
            value={v.filter}
            onChange={(e) => set({ filter: e.target.value })}
          >
            {['All tasks', 'Incomplete', 'Critical', 'At risk', 'Milestones', 'Backlog'].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        {mode === 'Workload' ? (
          <button className="ag-button" onClick={() => operate({ type: 'Resource leveling' })}>
            Level resources
          </button>
        ) : (
          btn('Display', <SlidersHorizontal />)
        )}
        {mode === 'Tasks' && (
          <span className="ag-hint">
            Double-click to edit · Shift + arrows to select · Ctrl + D to fill
          </span>
        )}
        {mode !== 'Tasks' && (
          <>
            <i className="ag-div" />
            <div className="ag-date">
              <button className="ag-button" onClick={() => go(0, today())}>
                Today
              </button>
              {icon('Previous period', <ChevronLeft />, () => go(-1))}
              {icon('Next period', <ChevronRight />, () => go(1))}
              <button
                className="ag-month"
                title="Go to a date"
                onClick={() => open({ type: 'Go to date' })}
              >
                {mode === 'Timeline' ? span || titleMonth(period) : titleMonth(period)} <ChevronDown />
              </button>
            </div>
            <span className="ag-space" />
            {mode === 'Timeline' && (
              <>
                {icon(
                  v.timelineOnly ? 'Show task list' : 'Hide task list',
                  v.timelineOnly ? <PanelLeftOpen /> : <PanelLeftClose />,
                  () => set({ timelineOnly: !v.timelineOnly }),
                  false,
                  !!v.timelineOnly,
                )}
                {icon(selected.size ? 'Fit selection' : 'Fit project', <Scan />, fit, !list.length)}
                {icon(
                  'Critical path',
                  <GitBranch />,
                  () => set({ critical: !v.critical }),
                  false,
                  v.critical,
                )}
                <div className="ag-zoom">
                  {icon(
                    'Zoom out',
                    <Minus />,
                    () => set({ zoom: Math.max(0.05, v.zoom - 0.25) }),
                    v.zoom <= 0.05,
                  )}
                  <label className="ag-button">
                    {v.scale}
                    <ChevronDown />
                    <select
                      aria-label="Time scale"
                      value={v.scale}
                      onChange={(e) => set({ scale: e.target.value as Scale, zoom: 1 })}
                    >
                      {Object.keys(scales).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  {icon(
                    'Zoom in',
                    <Plus />,
                    () => set({ zoom: Math.min(2.5, v.zoom + 0.25) }),
                    v.zoom >= 2.5,
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
      {mode === 'Workload' ? (
        <Workload {...{ resource, p, period, a, plan, operate }} />
      ) : (
        <Timeline
          allowCopy={allowExport}
          {...{ plan, index, list, selected, select, set, readOnly, sectionMode, nav, mode, busy }}
          project={p}
          layout={v}
          actions={a}
          period={month}
          range={setSpan}
        />
      )}
      <footer className="ag-footer">
        <span>
          <b>{busy && !list.length ? '…' : list.length.toLocaleString()}</b>{' '}
          {list.length === 1 ? 'row' : 'rows'}
        </span>
        <span>{plan.duration} working days</span>
        <button
          onClick={() =>
            set({
              critical: v.filter !== 'Critical',
              filter: v.filter === 'Critical' ? 'All tasks' : 'Critical',
            })
          }
        >
          <i className="ag-dot" />
          {plan.critical.toLocaleString()} critical
        </button>
        <button onClick={() => set({ filter: v.filter === 'At risk' ? 'All tasks' : 'At risk' })}>
          {plan.conflicts + plan.overloaded > 0 && <TriangleAlert />}
          {plan.conflicts} conflicts · {plan.overloaded.toLocaleString()} overloaded tasks
        </button>
        <span className="ag-space" />
        {onReload && icon('Refresh project', <RefreshCw />, onReload, busy || saving)}
        <span>
          {saving
            ? 'Saving…'
            : busy
              ? 'Calculating…'
              : readOnly
                ? 'Read only'
                : p.auto
                  ? 'Auto scheduling'
                  : 'Manual scheduling'}
        </span>
        {btn('Keyboard shortcuts', <Keyboard />)}
      </footer>
      {!!selected.size && (
        <div className="ag-bulk">
          {selected.size} selected{' '}
          {!readOnly && (
            <>
              <button onClick={() => operate({ type: 'Bulk edit' })}>Bulk edit</button>
              <button onClick={() => shift(-1)}>
                <ArrowLeft />
                Earlier
              </button>
              <button onClick={() => shift(1)}>
                Later
                <ArrowRight />
              </button>
            </>
          )}
          {icon('Clear selection', <X />, () => select(new Set()))}
        </div>
      )}
      {operation && (
        <Operations
          operation={operation}
          {...{ p, plan, selected, commit, busy, readOnly }}
          edit={(t) => {
            operate(undefined)
            a.edit(t)
          }}
          close={() => operate(undefined)}
        />
      )}
      {panel && (
        <Panels
          key={panel.type + (panel.task?.id || '')}
          {...{
            panel,
            p,
            plan,
            v,
            open,
            commit,
            set,
            workspace,
            allowExport,
            onExport,
            lock,
            read,
            readOnly,
            sectionMode,
            busy,
            go,
            warn,
          }}
          editable={!!onChange && !loadChildren}
          close={() => open(undefined)}
        />
      )}
      {message && (
        <button role="status" className="ag-message" onClick={() => notify('')}>
          {message}
          <X />
        </button>
      )}
    </section>
  )
}
function Workload({
  resource,
  p,
  period,
  a,
  plan,
  operate,
}: {
  operate: (op: Operation) => void
  resource: Map<string, Task[]>
  p: Project
  period: number
  a: Actions
  plan: Plan
}) {
  const cal = calendarTools(p.calendar)
  const [offset, set] = useState(0)
  useEffect(() => set(0), [resource])
  const days = Array.from({ length: 21 }, (_, i) => period - 7 + i)
  return (
    <div className="ag-load">
      <div>
        <button onClick={() => set(Math.max(0, offset - 50))} disabled={!offset}>
          Previous
        </button>{' '}
        {resource.size ? offset + 1 : 0} – {Math.min(offset + 50, resource.size)} of {resource.size}{' '}
        people{' '}
        <button disabled={offset + 50 >= resource.size} onClick={() => set(offset + 50)}>
          Next
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Daily allocation</th>
            {days.map((d) => (
              <th key={d}>{short(d)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...resource].slice(offset, offset + 50).map(([person, tasks]) => (
            <tr key={person}>
              <th>
                <Avatar name={person} /> {person}
              </th>
              {days.map((d) => {
                const work = cal.open(d)
                  ? tasks.filter((t) => {
                      const r = plan.rows.get(t.id)
                      return r && r.start !== undefined && t.duration && r.start <= d && r.end! >= d
                    })
                  : []
                const sum = work.reduce((n, t) => n + (t.allocation ?? 100), 0)
                return (
                  <td key={d} data-load={sum > 100 ? 'over' : sum ? 'active' : 'empty'}>
                    <button
                      title={work
                        .slice(0, 8)
                        .map((t) => t.name)
                        .join(', ')}
                      disabled={!work.length}
                      onClick={() =>
                        work.length === 1 && sum <= 100
                          ? a.edit(work[0])
                          : operate({ type: 'Resource leveling', owner: person, day: d, tasks: work })
                      }
                    >
                      {sum ? sum + '%' : '—'}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
