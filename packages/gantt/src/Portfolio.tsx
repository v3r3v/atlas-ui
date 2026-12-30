import { useState, useMemo, useEffect } from 'react'
import { ArrowLeft, ArrowRight, Layers, Plus, GitCompareArrows, X } from 'lucide-react'
import { iso } from './dates.js'
import { schedule } from './engine.js'
import type { Project } from './types.js'
export type Summary = {
  count: number
  progress: number
  first: number
  last: number
  critical: number
  overloaded: number
  conflicts: number
}
export type PortfolioItem = { projectKey: string; name: string; revision: number; stats: Summary | null }
export type Section = { sectionKey: string; name: string; total: number }

export function measure(p: Project, plan = schedule(p)): Summary {
  const items = p.tasks.filter((t) => !t.group)
  return {
    count: items.length,
    progress: items.reduce((n, t) => n + t.progress, 0),
    first: plan.first,
    last: plan.last,
    critical: plan.critical,
    overloaded: plan.overloaded,
    conflicts: plan.conflicts,
  }
}
const percent = (s: Summary) => Math.round(s.progress / Math.max(1, s.count)) + '%'
const metrics: [string, (s: Summary) => string | number][] = [
  ['Tasks', (s) => s.count.toLocaleString()],
  ['Progress', percent],
  ['Start', (s) => iso(s.first)],
  ['Finish', (s) => iso(s.last)],
  ['Critical tasks', (s) => s.critical],
  ['Overloaded tasks', (s) => s.overloaded],
  ['Conflicts', (s) => s.conflicts],
]
function Compare({ a, b }: { a: PortfolioItem; b: PortfolioItem }) {
  if (!a.stats || !b.stats) return <p>Save both projects once to calculate the comparison.</p>
  return (
    <div className="pf-compare">
      <b>Measure</b>
      <b>{a.name}</b>
      <b>{b.name}</b>
      {metrics.map(([name, read]) => (
        <div key={name}>
          <span>{name}</span>
          <strong>{read(a.stats!)}</strong>
          <strong>{read(b.stats!)}</strong>
        </div>
      ))}
    </div>
  )
}

export function Portfolio({
  portfolio,
  sections,
  source,
  current,
  local,
  open,
  create,
  close,
  canWrite,
}: {
  portfolio: () => Promise<PortfolioItem[]>
  sections: (key: string, revision: number) => Promise<Section[]>
  source: 'sql' | 'local'
  current: string
  local: () => PortfolioItem[]
  open: (key: string, section?: Section) => void
  create: (name: string) => Promise<void>
  close: () => void
  canWrite: boolean
}) {
  const [items, list] = useState<PortfolioItem[]>(),
    [selected, select] = useState<string[]>([]),
    [newName, name] = useState(''),
    [busy, wait] = useState(false),
    [err, error] = useState('')
  const [branches, show] = useState<Section[]>(),
    [target, choose] = useState<PortfolioItem>(),
    [term, filter] = useState('')
  useEffect(() => {
    if (source === 'sql')
      portfolio()
        .then(list)
        .catch((e) => error(e.message))
    else list(local())
  }, [])
  const compare = selected.map((key) => items?.find((i) => i.projectKey === key)!)
  const begin = items?.reduce((n, item) => Math.min(n, item.stats?.first ?? Infinity), Infinity) ?? 0
  const end = items?.reduce((n, item) => Math.max(n, item.stats?.last ?? -Infinity), -Infinity) ?? 0
  const length = Math.max(1, end - begin + 1)
  const results = branches?.filter((s) => s.name.toLowerCase().includes(term.toLowerCase()))
  return (
    <div className="pf-body">
      <h3>{source === 'sql' ? 'SQL Server · Team portfolio' : 'Local portfolio'}</h3>
      {target ? (
        <>
          <button
            className="pf-action"
            onClick={() => {
              choose(undefined)
              show(undefined)
              filter('')
            }}
          >
            <ArrowLeft />
            All projects
          </button>
          <h2>{target.name}</h2>
          <p>
            Open a connected section to edit its tasks. Dependencies stay together. Capacity and critical
            path reflect only the loaded section.
          </p>
          <button className="pf-action" onClick={() => open(target.projectKey)}>
            Open full project <ArrowRight />
          </button>
          <input value={term} onChange={(e) => filter(e.target.value)} placeholder="Find a section" />
          {results?.slice(0, 100).map((s) => (
            <button key={s.sectionKey} className="pf-section" onClick={() => open(target.projectKey, s)}>
              <Layers />
              {s.name}
              <span>{s.total.toLocaleString()} rows</span>
              <ArrowRight />
            </button>
          ))}
          {results && results.length > 100 && (
            <p>Showing the first 100 results. Narrow your search to see more.</p>
          )}
          {!results?.length && (
            <p>
              {!results
                ? 'Reading sections…'
                : 'No matching sections. For older schedules, save the full project once to index sections.'}
            </p>
          )}
        </>
      ) : (
        <>
          <h2>Projects</h2>
          <p>Select two projects to compare delivery dates, progress and resource pressure.</p>
          {!items && !err && <p>Loading portfolio…</p>}
          {items?.map((item) => {
            const s = item.stats,
              k = item.projectKey
            return (
              <div className="pf-row" data-current={current === k} key={k}>
                <input
                  type="checkbox"
                  aria-label={'Compare ' + item.name}
                  checked={selected.includes(k)}
                  disabled={selected.length === 2 && !selected.includes(k)}
                  onChange={() =>
                    select(selected.includes(k) ? selected.filter((id) => id !== k) : [...selected, k])
                  }
                />
                <button onClick={() => open(k)}>
                  <strong>{item.name}</strong>
                  <small>
                    {s
                      ? s.count.toLocaleString() + ' tasks · ' + percent(s) + ' complete'
                      : 'Open project'}
                  </small>
                </button>
                {s && (
                  <div className="pf-period">
                    <span>
                      {iso(s.first)} – {iso(s.last)}
                    </span>
                    <div>
                      <i
                        style={{
                          left: (100 * (s.first - begin)) / length + '%',
                          width: (100 * (s.last - s.first + 1)) / length + '%',
                        }}
                      >
                        <b style={{ width: percent(s) }} />
                      </i>
                    </div>
                  </div>
                )}
                {source === 'sql' && (
                  <button
                    title="Browse sections"
                    aria-label={'Sections of ' + item.name}
                    onClick={() => {
                      choose(item)
                      sections(k, item.revision)
                        .then(show)
                        .catch((e) => error(e.message))
                    }}
                  >
                    <Layers />
                  </button>
                )}
                <button aria-label={'Open ' + item.name} onClick={() => open(k)}>
                  <ArrowRight />
                </button>
              </div>
            )
          })}
          {compare.length === 2 && <Compare a={compare[0]} b={compare[1]} />}
          {canWrite && (
            <form
              className="pf-new"
              onSubmit={async (e) => {
                e.preventDefault()
                wait(true)
                try {
                  await create(newName.trim())
                  close()
                } catch (e) {
                  error((e as Error).message)
                } finally {
                  wait(false)
                }
              }}
            >
              <input
                required
                maxLength={120}
                placeholder="Project name"
                aria-label="Project name"
                value={newName}
                onChange={(e) => name(e.target.value)}
              />
              <button className="pf-action" disabled={busy || !newName.trim()}>
                <Plus />
                New project
              </button>
            </form>
          )}
        </>
      )}
      {err && <p role="alert">{err}</p>}
    </div>
  )
}
export function Scenario({
  approved,
  draft,
  start,
  apply,
  discard,
  canWrite,
}: {
  approved: Project
  draft?: Project
  start: () => void
  apply: () => void
  discard: () => void
  canWrite: boolean
}) {
  const [confirm, ask] = useState(false)
  const diff = useMemo(() => {
    if (!draft) return
    const a = schedule(approved),
      b = schedule(draft),
      original = new Map(approved.tasks.map((t) => [t.id, t]))
    const rows = []
    for (const t of draft.tasks) {
      const prev = original.get(t.id),
        before = a.rows.get(t.id),
        after = b.rows.get(t.id)!
      if (
        !prev ||
        JSON.stringify(t) !== JSON.stringify(prev) ||
        before?.start !== after.start ||
        before?.end !== after.end
      )
        rows.push({
          name: t.name,
          before: before?.start,
          after: after.start,
          kind: !prev ? 'New' : 'Edited',
        })
      original.delete(t.id)
    }
    for (const t of original.values())
      rows.push({ name: t.name, before: a.rows.get(t.id)?.start, after: undefined, kind: 'Removed' })
    return { a: measure(approved, a), b: measure(draft, b), rows }
  }, [approved, draft])
  return (
    <div className="pf-body">
      <h3>What-if planning</h3>
      <h2>{draft ? 'Compare scenario' : 'Test a schedule change'}</h2>
      {diff ? (
        <>
          <Compare
            a={{ projectKey: 'a', revision: 0, name: 'Approved', stats: diff.a }}
            b={{ projectKey: 'b', revision: 0, name: 'Scenario', stats: diff.b }}
          />
          <p>
            {diff.rows.length} changed rows including linked moves. Applying replaces the active project
            after revision checks.
          </p>
          {diff.rows.slice(0, 60).map((r, i) => (
            <div className="pf-diff" key={i}>
              <strong>{r.name}</strong>
              <small>{r.kind}</small>
              {r.before !== undefined ? iso(r.before) : '—'} →{' '}
              {r.after !== undefined ? iso(r.after) : '—'}
            </div>
          ))}
          {diff.rows.length > 60 && <p>Showing the first 60 changes.</p>}
          <div className="pf-new">
            <button className="pf-action" onClick={discard}>
              Discard scenario
            </button>
            {canWrite && (
              <button className="pf-action" onClick={() => (confirm ? apply() : ask(true))}>
                {confirm ? 'Confirm replacement' : 'Apply scenario'}
                <ArrowRight />
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            Experiment with staffing, calendars and dependencies on a private in-memory copy. The
            approved project stays unchanged until you apply the scenario. Leaving this workspace clears
            the draft.
          </p>
          <button className="pf-action" onClick={start}>
            <GitCompareArrows />
            Start scenario
          </button>
        </>
      )}
    </div>
  )
}
export function WorkspaceDialog({
  children,
  close,
  label,
}: {
  children: React.ReactNode
  close: () => void
  label: string
}) {
  const [dialog] = useState(() => ({ current: null as HTMLDialogElement | null }))
  useEffect(() => {
    dialog.current?.showModal()
    return () => dialog.current?.close()
  }, [])
  return (
    <dialog
      className="pf-dialog"
      ref={dialog}
      aria-label={label}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button className="pf-close" onClick={close} aria-label="Close workspace">
        <X />
      </button>
      {children}
    </dialog>
  )
}
