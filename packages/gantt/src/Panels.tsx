import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  X,
  Plus,
  Trash2,
  GitBranch,
  Layers,
  CalendarDays,
  SlidersHorizontal,
  Bookmark,
  Clock3,
  Keyboard,
  LockKeyhole,
  Download,
  ListTree,
  Flag,
  FilePlus2,
  ChevronRight,
  Copy,
} from 'lucide-react'
import type { Task, Link, Layout, Plan, Project, Workspace, Saved, EventRecord } from './types.js'
import { day, iso, today, standard, allDays } from './dates.js'
import { capture, schedule } from './engine.js'
import { short, colors } from './Timeline.js'
import { download, readTasks, printSchedule } from './files.js'

export type Panel = { type: string; task?: Task; link?: Link }
type Props = {
  panel: Panel
  p: Project
  plan: Plan
  v: Layout
  open: (p: Panel) => void
  close: () => void
  commit: (p: Project) => Promise<boolean | undefined>
  set: (v: Partial<Layout>) => void
  workspace?: Workspace
  allowExport: boolean
  onExport?: (s: string) => Promise<void>
  sectionMode?: boolean
  readOnly: boolean
  editable: boolean
  read: boolean
  lock: (v: boolean) => void
  busy: boolean
  go: (step: number, target: number) => void
  warn: (s: string) => void
}
const relations = {
  FS: 'Finish to start',
  SS: 'Start to start',
  FF: 'Finish to finish',
  SF: 'Start to finish',
}
function DateBox({
  value,
  set,
  title,
  required = false,
}: {
  value?: number
  set: (d?: number) => void
  title: string
  required?: boolean
}) {
  return (
    <label>
      {title}
      <input
        type="date"
        required={required}
        value={value === undefined ? '' : iso(value)}
        onChange={(e) => set(e.target.value ? day(e.target.value) : undefined)}
      />
    </label>
  )
}
function Toggle({
  children,
  on,
  change,
}: {
  children: React.ReactNode
  on: boolean
  change: () => void
}) {
  return (
    <label className="ag-toggle">
      <input type="checkbox" checked={on} onChange={change} />
      {children}
    </label>
  )
}
export function Dialog({
  name,
  children,
  close,
}: {
  name: string
  children: React.ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement
    const root = ref.current!
    const el = root.querySelector<HTMLElement>('[data-initial]') || root.querySelector('button')
    el?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        close()
      }
      if (e.key === 'Tab') {
        const els = [
          ...root.querySelectorAll<HTMLElement>(
            'button:enabled,select:enabled,input:enabled,textarea:enabled,summary',
          ),
        ].filter((el) => el.offsetParent)
        if (e.shiftKey && document.activeElement === els[0]) {
          e.preventDefault()
          els.at(-1)?.focus()
        } else if (!e.shiftKey && document.activeElement === els.at(-1)) {
          e.preventDefault()
          els[0]?.focus()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className="ag-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div ref={ref} role="dialog" aria-modal="true" aria-label={name} className="ag-panel">
        <header>
          {name}
          <button aria-label="Close" type="button" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}
export function Panels(props: Props) {
  const {
    p,
    v,
    panel,
    close,
    open,
    commit,
    plan,
    set,
    readOnly,
    sectionMode,
    editable,
    lock,
    read,
    workspace,
    allowExport,
    onExport,
    go,
    busy,
  } = props
  const { task, type, link } = panel
  const [t, edit] = useState(task || ({ id: '', name: '', duration: 1, progress: 0 } as Task))
  const [confirm, ask] = useState(false),
    [err, fail] = useState(''),
    [waiting, wait] = useState(false)
  const [title, name] = useState(''),
    [field, fieldName] = useState(''),
    [term, search] = useState('')
  const [layout, arrange] = useState(v),
    [config, configure] = useState(p),
    [shared, share] = useState(false)
  const [data, importing] = useState<Task[]>([]),
    [events, history] = useState<EventRecord[]>([]),
    [views, list] = useState<Saved[]>([])
  const [rangeEnd, setRangeEnd] = useState<number>()
  const [date, pick] = useState<number | undefined>(today())
  const [rel, relation] = useState<Link>(link || { from: '', type: 'FS', lag: 0 })
  const [destination, target] = useState(t.id)
  const byId = useMemo(() => new Map(p.tasks.map((x) => [x.id, x])), [p.tasks])
  const { groups, choices } = useMemo(() => {
    const groups: Task[] = [],
      choices: Task[] = [],
      q = term.trim().toLowerCase()
    for (const x of p.tasks) {
      const matches = x.group ? groups : choices
      if (matches.length >= 200 || (x.group && x.id === t.id)) continue
      if (!q || x.name.toLowerCase().includes(q) || x.id.toLowerCase().includes(q)) matches.push(x)
      if (groups.length >= 200 && choices.length >= 200) break
    }
    return { groups, choices }
  }, [p.tasks, term, t.id])
  const existing = !!task && byId.has(task.id)
  const oldLink = task?.links?.some((l) => l.from === link?.from)
  const row = plan.rows.get(t.id)
  const change = (patch: Partial<Task>) => edit({ ...t, ...patch })
  const calendar = config.calendar
  const cal = (patch: Partial<Project['calendar']>) =>
    configure({ ...config, calendar: { ...calendar, ...patch } })
  const preference = (patch: Partial<Layout>) => arrange({ ...layout, ...patch })
  const handle = async (fn: () => Promise<unknown>) => {
    wait(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (type === 'Views' && workspace) void handle(async () => list(await workspace.list()))
    if (type === 'Audit history' && workspace?.history)
      void handle(async () => history(await workspace.history!()))
  }, [])
  const tools: [string, React.ReactNode][] = [
    ['Display', <SlidersHorizontal />],
    ['Views', <Bookmark />],
    ['Calendar & scheduling', <CalendarDays />],
    ['Baselines', <Layers />],
    ['Timeline markers', <Flag />],
    ['Project templates', <FilePlus2 />],
    ['Keyboard shortcuts', <Keyboard />],
  ]
  if (workspace?.history) tools.push(['Audit history', <Clock3 />])
  if (allowExport) tools.push(['Import & export', <Download />])
  const nameOf = (id: string) => byId.get(id)?.name || id
  const options = (active: string) =>
    [...new Set([active, ...choices.map((x) => x.id)].filter(Boolean))].map((id) => (
      <option key={id} value={id}>
        {nameOf(id)}
      </option>
    ))
  const status = err ? (
    <p className="ag-error" role="alert">
      {err}
    </p>
  ) : waiting ? (
    <p>Working…</p>
  ) : null
  const controls = (label: string, disabled = false, extra?: React.ReactNode) => (
    <footer>
      {extra}
      <span className="ag-space" />
      <button type="button" onClick={close}>
        Cancel
      </button>
      <button className="ag-primary" disabled={disabled || waiting || busy}>
        {label}
      </button>
    </footer>
  )
  function remove() {
    const gone = new Set([t.id])
    const children = new Map<string, string[]>()
    for (const x of p.tasks)
      if (x.parent) {
        if (!children.has(x.parent)) children.set(x.parent, [])
        children.get(x.parent)!.push(x.id)
      }
    for (const id of gone) for (const c of children.get(id) || []) gone.add(c)
    void commit({
      ...p,
      tasks: p.tasks
        .filter((x) => !gone.has(x.id))
        .map((x) =>
          x.links?.some((l) => gone.has(l.from))
            ? { ...x, links: x.links.filter((l) => !gone.has(l.from)) }
            : x,
        ),
    })
  }
  function linkFields(l: Link, update: (r: Link) => void) {
    return (
      <div className="ag-pair">
        <label>
          Relationship
          <select
            value={l.type}
            onChange={(e) => update({ ...l, type: e.target.value as Link['type'] })}
          >
            {Object.entries(relations).map(([k, value]) => (
              <option key={k} value={k}>
                {k} · {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lag (days)
          <input
            type="number"
            value={l.lag}
            min={-36500}
            max={36500}
            onChange={(e) => update({ ...l, lag: +e.target.value })}
          />
        </label>
      </div>
    )
  }
  const searchBox = (
    <input
      type="search"
      aria-label="Search tasks by name"
      placeholder="Search by task name or ID"
      value={term}
      onChange={(e) => search(e.target.value)}
    />
  )
  const commitTask = () => {
    const out = { ...t, name: t.name.trim() }
    if (!out.name) {
      fail('Enter a task name.')
      return
    }
    void commit({
      ...p,
      tasks: existing ? p.tasks.map((x) => (x.id === t.id ? out : x)) : [...p.tasks, out],
    })
  }
  let body: React.ReactNode
  if (type === 'Task actions')
    body = (
      <div className="ag-form ag-menu">
        <strong>{t.name}</strong>
        <button onClick={() => open({ type: 'Task', task: t })}>
          <ListTree />
          {readOnly ? 'View details' : 'Edit details'}
        </button>
        {row?.start !== undefined && (
          <button
            onClick={() => {
              go(0, row.start!)
              close()
            }}
          >
            <CalendarDays />
            Go to start
          </button>
        )}
        {!readOnly && (
          <>
            {!sectionMode && (
              <button
                onClick={() =>
                  open({
                    type: 'Task',
                    task: {
                      id: 't' + crypto.randomUUID(),
                      parent: t.group ? t.id : t.parent,
                      name: '',
                      duration: 1,
                      progress: 0,
                      start: row?.start ?? today(),
                    },
                  })
                }
              >
                <Plus />
                {t.group ? 'Add subtask' : 'Add sibling task'}
              </button>
            )}
            {!t.group && (
              <>
                <button onClick={() => open({ type: 'Dependency', task: t })}>
                  <GitBranch />
                  Add dependency
                </button>
                {!sectionMode && (
                  <button
                    onClick={() =>
                      open({
                        type: 'Task',
                        task: {
                          ...t,
                          id: 't' + crypto.randomUUID(),
                          name: (t.name + ' copy').slice(0, 180),
                          progress: 0,
                          actualStart: undefined,
                          actualEnd: undefined,
                        },
                      })
                    }
                  >
                    <Copy />
                    Duplicate task
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    void commit({
                      ...p,
                      tasks: p.tasks.map((x) =>
                        x.id === t.id ? { ...x, progress: t.progress === 100 ? 0 : 100 } : x,
                      ),
                    })
                  }
                >
                  <Flag />
                  {t.progress === 100 ? 'Reopen task' : 'Mark complete'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    )
  else if (type === 'Task')
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          commitTask()
        }}
      >
        <div className="ag-form">
          <fieldset disabled={readOnly || busy}>
            <label>
              Name
              <input
                data-initial
                required
                maxLength={180}
                placeholder="Task or group name"
                value={t.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <div className="ag-pair">
              <label>
                Type
                <select
                  value={t.group ? 'group' : t.duration ? 'task' : 'milestone'}
                  disabled={sectionMode || (!!t.group && p.tasks.some((x) => x.parent === t.id))}
                  onChange={(e) =>
                    change({
                      group: e.target.value === 'group',
                      duration: e.target.value === 'task' ? Math.max(1, t.duration) : 0,
                      links: e.target.value === 'group' ? [] : t.links,
                    })
                  }
                >
                  <option value="task">Task</option>
                  <option value="milestone">Milestone</option>
                  <option value="group">Group</option>
                </select>
              </label>
              <label>
                Parent group
                <select
                  disabled={sectionMode}
                  value={t.parent || ''}
                  onChange={(e) => change({ parent: e.target.value || undefined })}
                >
                  <option value="">Top level</option>
                  {t.parent && !groups.some((g) => g.id === t.parent) && (
                    <option value={t.parent}>{nameOf(t.parent)}</option>
                  )}
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {p.tasks.length > 200 && searchBox}
            {!t.group && (
              <>
                <div className="ag-pair">
                  <DateBox value={t.start} title="Planned start" set={(start) => change({ start })} />
                  {t.duration ? (
                    <label>
                      Duration (workdays)
                      <input
                        required
                        type="number"
                        min={1}
                        max={36500}
                        value={t.duration}
                        onChange={(e) => change({ duration: Math.max(1, +e.target.value) })}
                      />
                    </label>
                  ) : (
                    <span>Milestone · 0 days</span>
                  )}
                </div>
                {row && (
                  <p>
                    Scheduled {short(row.start)} – {short(row.end)} · {row.slack ?? '—'} days float
                  </p>
                )}
                <div className="ag-pair">
                  <label>
                    Owner
                    <input
                      list="ag-people"
                      maxLength={80}
                      value={t.owner || ''}
                      onChange={(e) => change({ owner: e.target.value })}
                    />
                    <datalist id="ag-people">
                      {[
                        ...new Set(
                          p.tasks
                            .slice(0, 1000)
                            .map((x) => x.owner)
                            .filter(Boolean),
                        ),
                      ].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </datalist>
                  </label>
                  <label>
                    Allocation (%)
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={t.allocation ?? 100}
                      onChange={(e) => change({ allocation: +e.target.value })}
                    />
                  </label>
                </div>
                <div className="ag-pair">
                  <label>
                    Progress (%)
                    <input
                      type="number"
                      required
                      min={0}
                      max={100}
                      value={t.progress}
                      onChange={(e) => change({ progress: +e.target.value })}
                    />
                  </label>
                  <DateBox title="Due date" value={t.due} set={(due) => change({ due })} />
                </div>
                <div className="ag-pair">
                  <DateBox
                    title="Actual start"
                    value={t.actualStart}
                    set={(actualStart) => change({ actualStart })}
                  />
                  <DateBox
                    title="Actual finish"
                    value={t.actualEnd}
                    set={(actualEnd) => change({ actualEnd })}
                  />
                </div>
                <div className="ag-line">
                  Bar color{' '}
                  {colors.map((c, i) => (
                    <button
                      className="ag-swatch"
                      key={c}
                      type="button"
                      data-color={c}
                      aria-pressed={i === (t.color ?? 0)}
                      aria-label={c}
                      onClick={() => change({ color: i })}
                    />
                  ))}
                </div>
                <details>
                  <summary>Date constraints</summary>
                  <div className="ag-pair">
                    <DateBox
                      title="Start no earlier than"
                      value={t.earliest}
                      set={(earliest) => change({ earliest })}
                    />
                    <DateBox
                      title="Finish no later than"
                      value={t.latest}
                      set={(latest) => change({ latest })}
                    />
                  </div>
                </details>
                <details open={!!t.links?.length}>
                  <summary>Dependencies ({t.links?.length || 0})</summary>
                  {t.links?.map((l, i) => (
                    <div key={l.from} className="ag-link-editor">
                      <div className="ag-line">
                        <strong>{nameOf(l.from)}</strong>
                        <span className="ag-space" />
                        <button
                          type="button"
                          aria-label="Remove link"
                          onClick={() => change({ links: t.links!.filter((x) => x !== l) })}
                        >
                          <X />
                        </button>
                      </div>
                      {linkFields(l, (r) =>
                        change({ links: t.links!.map((x, j) => (j === i ? r : x)) }),
                      )}
                    </div>
                  ))}
                  <label>
                    Depends on
                    <select
                      value=""
                      onChange={(e) =>
                        change({
                          links: [...(t.links || []), { from: e.target.value, type: 'FS', lag: 0 }],
                        })
                      }
                    >
                      <option value="" disabled>
                        Add predecessor…
                      </option>
                      {choices
                        .filter((x) => x.id !== t.id && !t.links?.some((l) => l.from === x.id))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </details>
              </>
            )}
            <details>
              <summary>Custom fields</summary>
              {Object.entries(t.fields || {}).map(([k, val]) => (
                <div key={k} className="ag-line">
                  <label>
                    {k}
                    <input
                      maxLength={500}
                      value={val}
                      onChange={(e) => change({ fields: { ...t.fields, [k]: e.target.value } })}
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={'Remove ' + k}
                    onClick={() => {
                      const fields = { ...t.fields }
                      delete fields[k]
                      change({ fields })
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              <div className="ag-line">
                <input
                  placeholder="New field name"
                  maxLength={50}
                  value={field}
                  onChange={(e) => fieldName(e.target.value)}
                />
                <button
                  type="button"
                  disabled={!field.trim() || Object.hasOwn(t.fields || {}, field.trim())}
                  onClick={() => {
                    change({ fields: { ...t.fields, [field.trim()]: '' } })
                    fieldName('')
                  }}
                >
                  Add field
                </button>
              </div>
            </details>
          </fieldset>
          {confirm && <p className="ag-error">Remove this item, its descendants and their links?</p>}
          {status}
        </div>
        {!readOnly &&
          controls(
            existing ? 'Save changes' : 'Create task',
            !t.name.trim(),
            existing && !sectionMode ? (
              <button
                type="button"
                className="ag-danger"
                onClick={() => (confirm ? remove() : ask(true))}
              >
                {confirm ? 'Confirm removal' : 'Delete'}
              </button>
            ) : null,
          )}
      </form>
    )
  else if (type === 'Dependency')
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const tasks = p.tasks.map((x) => {
            let links = x.links || []
            if (oldLink && x.id === t.id) links = links.filter((l) => l.from !== link?.from)
            if (x.id === destination) links = [...links, rel]
            return links === x.links || (!x.links && !links.length) ? x : { ...x, links }
          })
          void commit({ ...p, tasks })
        }}
      >
        <div className="ag-form">
          <fieldset disabled={readOnly}>
            {p.tasks.length > 200 && searchBox}
            <label>
              From task
              <select
                required
                value={rel.from}
                onChange={(e) => relation({ ...rel, from: e.target.value })}
              >
                <option value="">Choose a task</option>
                {options(rel.from)}
              </select>
            </label>
            <label>
              To task
              <select required value={destination} onChange={(e) => target(e.target.value)}>
                {options(destination)}
              </select>
            </label>
            {linkFields(rel, relation)}
            <p>
              Negative lag allows overlap. Linked dates update together when automatic scheduling is
              enabled.
            </p>
          </fieldset>
          {status}
        </div>
        {!readOnly &&
          controls(
            'Save link',
            !rel.from || rel.from === destination,
            oldLink ? (
              <button
                className="ag-danger"
                type="button"
                onClick={() =>
                  void commit({
                    ...p,
                    tasks: p.tasks.map((x) =>
                      x.id === t.id ? { ...x, links: t.links?.filter((l) => l.from !== link?.from) } : x,
                    ),
                  })
                }
              >
                Remove link
              </button>
            ) : null,
          )}
      </form>
    )
  else if (type === 'Project tools')
    body = (
      <div className="ag-form ag-menu">
        {sectionMode && (
          <p>Open the full project to change its structure, calendar, markers or baselines.</p>
        )}
        {tools
          .filter(
            ([key]) =>
              !sectionMode ||
              !['Calendar & scheduling', 'Baselines', 'Timeline markers', 'Project templates'].includes(
                key,
              ),
          )
          .map(([key, svg]) => (
            <button key={key} onClick={() => open({ type: key })}>
              {svg}
              {key}
              <span className="ag-space" />
              <ChevronRight />
            </button>
          ))}
        <button
          onClick={() => {
            set({ fold: v.fold.length ? [] : p.tasks.filter((x) => x.group).map((x) => x.id) })
            close()
          }}
        >
          <ListTree />
          {v.fold.length ? 'Expand all' : 'Collapse all'}
        </button>
        {editable && (
          <button
            onClick={() => {
              lock(!read)
              close()
            }}
          >
            <LockKeyhole />
            {read ? 'Enable editing' : 'Read only'}
          </button>
        )}
      </div>
    )
  else if (type === 'Display')
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          set({
            ...layout,
            grid: Math.max(200, layout.grid + 90 * (layout.columns.length - v.columns.length)),
          })
          close()
        }}
      >
        <div className="ag-form">
          {(
            [
              ['compact', 'Compact rows'],
              ['critical', 'Critical path'],
              ['showLinks', 'Dependencies'],
              ['showMarkers', 'Timeline markers'],
            ] as const
          ).map(([k, n]) => (
            <Toggle key={k} on={layout[k]} change={() => preference({ [k]: !layout[k] })}>
              {n}
            </Toggle>
          ))}
          <label>
            Baseline
            <select
              aria-label="Baseline"
              value={layout.baseline}
              onChange={(e) => preference({ baseline: e.target.value })}
            >
              <option value="">None</option>
              {p.baselines.map((b) => (
                <option key={b.name}>{b.name}</option>
              ))}
            </select>
          </label>
          <strong>Task columns</strong>
          <div className="ag-pair">
            {[
              ...new Set([
                'Owner',
                'Progress',
                'Start',
                'Finish',
                'Duration',
                'Due',
                'Actual',
                'Float',
                'Variance',
                'Load',
                ...p.tasks.flatMap((t) => Object.keys(t.fields || {})),
              ]),
            ].map((k) => (
              <Toggle
                key={k}
                on={layout.columns.includes(k)}
                change={() =>
                  preference({
                    columns: layout.columns.includes(k)
                      ? layout.columns.filter((x) => x !== k)
                      : [...layout.columns, k],
                  })
                }
              >
                {k}
              </Toggle>
            ))}
          </div>
          <p>Drag the divider to widen the grid. Tasks view shows all schedule columns.</p>
        </div>
        {controls('Apply display')}
      </form>
    )
  else if (type === 'Go to date')
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (date !== undefined) {
            go(0, date)
            close()
          }
        }}
      >
        <div className="ag-form">
          <DateBox required value={date} title="Date" set={pick} />
        </div>
        {controls('Go to date')}
      </form>
    )
  else if (type === 'Calendar & scheduling')
    body = (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void commit(config)
        }}
      >
        <div className="ag-form">
          <fieldset disabled={readOnly}>
            <label>
              Project name
              <input
                required
                value={config.name}
                onChange={(e) => configure({ ...config, name: e.target.value })}
              />
            </label>
            <Toggle on={config.auto} change={() => configure({ ...config, auto: !config.auto })}>
              Move linked tasks automatically
            </Toggle>
            <strong>Working days</strong>
            <div className="ag-line">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d, i) => (
                <button
                  key={d}
                  type="button"
                  className={'ag-day ' + (calendar.weekdays.includes(i) ? 'is-on' : '')}
                  onClick={() =>
                    cal({
                      weekdays: calendar.weekdays.includes(i)
                        ? calendar.weekdays.filter((x) => x !== i)
                        : [...calendar.weekdays, i],
                    })
                  }
                >
                  {d}
                </button>
              ))}
            </div>
            <div className="ag-line">
              <button
                type="button"
                className="ag-button"
                onClick={() => cal({ weekdays: standard().weekdays })}
              >
                Mon – Fri
              </button>
              <button
                type="button"
                className="ag-button"
                onClick={() => cal({ weekdays: allDays().weekdays })}
              >
                Every day
              </button>
            </div>
            <div className="ag-line">
              <DateBox title="Nonworking holiday" value={date} set={pick} />
              <button
                type="button"
                className="ag-button"
                disabled={date === undefined || calendar.holidays.includes(date)}
                onClick={() => cal({ holidays: [...calendar.holidays, date!] })}
              >
                Add holiday
              </button>
            </div>
            {calendar.holidays.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => cal({ holidays: calendar.holidays.filter((i) => i !== d) })}
              >
                {iso(d)} <X />
              </button>
            ))}
            <p>
              Start dates snap to a working day. Durations, dependency lag and float use working days.
            </p>
          </fieldset>
        </div>
        {!readOnly && controls('Save calendar', !calendar.weekdays.length)}
      </form>
    )
  else if (type === 'Timeline markers' || type === 'Baselines') {
    const marks = type === 'Timeline markers'
    body = (
      <div className="ag-form">
        {marks
          ? p.markers.map((m, i) => (
              <div className="ag-line" key={i}>
                {m.name} · {iso(m.day)} {m.end !== undefined && '– ' + iso(m.end)}
                <span className="ag-space" />
                {!readOnly && (
                  <button
                    aria-label="Remove marker"
                    onClick={() => void commit({ ...p, markers: p.markers.filter((x) => x !== m) })}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            ))
          : p.baselines.map((b) => (
              <div className="ag-line" key={b.name}>
                <button
                  onClick={() => {
                    set({ baseline: v.baseline === b.name ? '' : b.name })
                    close()
                  }}
                >
                  {b.name} · {v.baseline === b.name ? 'Hide' : 'Compare'}
                </button>
                <span className="ag-space" />
                {!readOnly && (
                  <button
                    aria-label="Remove baseline"
                    onClick={() => void commit({ ...p, baselines: p.baselines.filter((x) => x !== b) })}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
        {!readOnly && (
          <>
            <label>
              {marks ? 'Marker' : 'Baseline'} name
              <input data-initial value={title} maxLength={80} onChange={(e) => name(e.target.value)} />
            </label>
            {marks && (
              <div className="ag-pair">
                <DateBox title="Date" value={date} set={pick} />
                <DateBox title="Through (optional)" value={rangeEnd} set={setRangeEnd} />
              </div>
            )}
            <button
              className="ag-primary"
              disabled={
                !title.trim() ||
                (marks
                  ? date === undefined
                  : p.baselines.length >= 10 || p.baselines.some((b) => b.name === title.trim()))
              }
              onClick={async () => {
                if (marks) {
                  if (
                    await commit({
                      ...p,
                      markers: [...p.markers, { name: title.trim(), day: date!, end: rangeEnd }],
                    })
                  )
                    set({ showMarkers: true })
                } else if (
                  await commit({ ...p, baselines: [...p.baselines, capture(plan, title.trim())] })
                )
                  set({ baseline: title.trim() })
              }}
            >
              {marks ? 'Add marker' : 'Capture baseline'}
            </button>
          </>
        )}
        {!marks && (
          <p>
            Compare up to ten snapshots against the current schedule. Variance shows finish differences
            in calendar days.
          </p>
        )}
      </div>
    )
  } else if (type === 'Views')
    body = (
      <div className="ag-form">
        {views.map((x) => (
          <div className="ag-line" key={x.id}>
            <button
              onClick={() => {
                set(x.layout)
                close()
              }}
            >
              {x.name} · {x.mine ? (x.shared ? 'Shared' : 'Private') : x.owner}
            </button>
            <span className="ag-space" />
            {x.mine && (
              <button
                aria-label={'Remove ' + x.name}
                onClick={() => handle(async () => list(await workspace!.remove(x.id)))}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        <label>
          View name
          <input value={title} maxLength={60} onChange={(e) => name(e.target.value)} />
        </label>
        {workspace?.share && (
          <Toggle on={shared} change={() => share(!shared)}>
            Share layout and filters with my team
          </Toggle>
        )}
        <button
          className="ag-primary"
          disabled={!workspace || waiting || !title.trim()}
          onClick={() =>
            handle(async () => {
              list(await workspace!.save(title.trim(), shared, v))
              name('')
              share(false)
            })
          }
        >
          Save view
        </button>
        <p>
          {workspace
            ? 'Includes the time scale, density, columns, hidden groups and search criteria.'
            : 'Connect a workspace to save layouts.'}
        </p>
        {status}
      </div>
    )
  else if (type === 'Audit history')
    body = (
      <div className="ag-form">
        {status}
        {!waiting && !events.length && <p>No recorded events.</p>}
        {events.map((e, i) => (
          <details key={i}>
            <summary>
              {e.actor} · {e.action} · {new Date(e.at).toLocaleString()}
            </summary>
            <pre>{e.details}</pre>
          </details>
        ))}
      </div>
    )
  else if (type === 'Keyboard shortcuts')
    body = (
      <div className="ag-form">
        {[
          ['Navigate rows', '↑ / ↓'],
          ['Open editor', 'Enter'],
          ['Rename', 'F2'],
          ['Edit a cell', 'Double-click / F2'],
          ['Select a range', 'Shift + arrows'],
          ['Copy / paste', 'Ctrl + C / V'],
          ['Fill down', 'Ctrl + D'],
          ['Select row', 'Space'],
          ['Enter timeline', '→'],
          ['Return to grid', 'Ctrl + ←'],
          ['Move bar', '← / →'],
          ['Resize finish', 'Shift + ← / →'],
          ['Resize start', 'Ctrl + Shift + ← / →'],
          ['Progress', '↑ / ↓'],
          ['Reorder', 'Alt + ↑ / ↓'],
          ['Indent or outdent', 'Alt + → / ←'],
          ['Add dependency', 'L'],
          ['Insert task', 'Insert'],
          ['Undo / redo', 'Ctrl + Z / Ctrl + Shift + Z'],
          ['Cancel drag', 'Esc'],
        ].map(([n, k]) => (
          <div className="ag-line" key={n}>
            {n}
            <span className="ag-space" />
            <kbd>{k}</kbd>
          </div>
        ))}
      </div>
    )
  else if (type === 'Project templates')
    body = (
      <div className="ag-form">
        <p>
          Save the structure, durations, owners and links as a reusable project file. Applying a template
          replaces the current project and resets progress.
        </p>
        {allowExport && (
          <button
            className="ag-button"
            onClick={() =>
              handle(async () => {
                await onExport?.('template')
                download(p, plan, 'template')
              })
            }
          >
            <Copy />
            Download template
          </button>
        )}
        {!readOnly && (
          <>
            <DateBox title="New start date" set={pick} value={date} />
            <label>
              Open template
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file)
                    void handle(async () => {
                      if (file.size > 32000000) throw Error('Template exceeds 32 MB')
                      const raw: Project = JSON.parse(await file.text())
                      if (!Array.isArray(raw.tasks) || !raw.tasks.length) throw Error('No tasks found')
                      schedule(raw)
                      configure(raw)
                      ask(true)
                    })
                }}
              />
            </label>
            {confirm && (
              <button
                className="ag-primary"
                disabled={date === undefined}
                onClick={() => {
                  const first = config.tasks.reduce((a, t) => Math.min(a, t.start ?? Infinity), Infinity)
                  const delta = date! - (Number.isFinite(first) ? first : today())
                  const shift = (n?: number) => (n === undefined ? undefined : n + delta)
                  void commit({
                    ...config,
                    tasks: config.tasks.map((t) => ({
                      ...t,
                      progress: 0,
                      start: shift(t.start),
                      earliest: shift(t.earliest),
                      latest: shift(t.latest),
                      due: shift(t.due),
                      actualStart: undefined,
                      actualEnd: undefined,
                    })),
                    baselines: [],
                    markers: config.markers.map((m) => ({
                      ...m,
                      day: m.day + delta,
                      end: shift(m.end),
                    })),
                  })
                }}
              >
                Replace with {config.tasks.length} tasks
              </button>
            )}
          </>
        )}
        {status}
      </div>
    )
  else if (type === 'Import & export')
    body = (
      <div className="ag-form">
        {allowExport && (
          <>
            <strong>Export the project</strong>
            {['Excel', 'CSV', 'PDF', 'Print'].map((format) => (
              <button
                key={format}
                className="ag-button"
                disabled={waiting}
                onClick={() =>
                  handle(async () => {
                    await onExport?.(format)
                    if (format === 'Print') printSchedule(p, plan)
                    else download(p, plan, format)
                  })
                }
              >
                <Download />
                {format}
              </button>
            ))}
          </>
        )}
        {!sectionMode && !readOnly && (
          <>
            <label>
              Import CSV or Excel
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  importing([])
                  if (f) void handle(async () => importing(await readTasks(f)))
                }}
              />
            </label>
            <p>
              Use the exported column headings. Import replaces the task list and resets baselines. You
              can undo the change.
            </p>
            {data.length > 0 && (
              <button
                className="ag-primary"
                disabled={busy}
                onClick={() => void commit({ ...p, tasks: data, baselines: [] })}
              >
                Replace with {data.length} tasks
              </button>
            )}
          </>
        )}
        {status}
      </div>
    )
  return (
    <Dialog
      name={type === 'Task' ? (readOnly ? 'Task details' : existing ? 'Edit task' : 'Add task') : type}
      close={close}
    >
      {body}
    </Dialog>
  )
}
