import { useMemo, useState } from 'react'
import type { Project, Plan, Task, LinkType } from './types.js'
import { Dialog } from './Panels.js'
import { patchTask } from './cells.js'
import { iso } from './dates.js'
import { availability, level } from './resources.js'
export type Operation =
  { type: 'Bulk edit' } | { type: 'Resource leveling'; day?: number; owner?: string; tasks?: Task[] }
export function Operations({
  operation: op,
  p,
  plan,
  selected,
  close,
  commit,
  busy,
  readOnly,
  edit,
}: {
  operation: Operation
  p: Project
  plan: Plan
  selected: Set<string>
  close: () => void
  commit: (p: Project) => Promise<boolean | undefined>
  busy: boolean
  readOnly: boolean
  edit: (t: Task) => void
}) {
  const [error, warn] = useState(''),
    [search, find] = useState(''),
    [item, choose] = useState(''),
    [assign, owner] = useState('')
  const tasks = useMemo(
    () =>
      op.type === 'Resource leveling'
        ? (op.tasks ?? p.tasks.filter((t) => plan.rows.get(t.id)?.over))
        : p.tasks.filter((t) => selected.has(t.id)),
    [op, p, selected, plan],
  )
  const resources = useMemo(
    () => (op.type === 'Resource leveling' ? availability(p, plan) : null),
    [op, p, plan],
  )
  const current = tasks.find((t) => t.id === item)
  const move = current && resources?.slot(current, current.owner ?? '')
  const alternatives = current && resources?.suggested(current)
  const preview = useMemo(() => {
    if (!current || !current.owner || (!assign && move === undefined)) return
    try {
      return level(p, plan, current.id, assign || undefined)
    } catch {
      return
    }
  }, [current, p, plan, assign, move])
  const apply = async (next: Project) => {
    if (await commit(next)) close()
  }
  const controls = (text: string, disabled = false) => (
    <footer>
      <button type="button" onClick={close}>
        Cancel
      </button>
      <button disabled={busy || disabled} className="ag-primary">
        {text}
      </button>
    </footer>
  )
  const options = p.tasks
    .filter(
      (t) =>
        !t.group &&
        !selected.has(t.id) &&
        (!search || t.name.toLowerCase().includes(search.toLowerCase())),
    )
    .slice(0, 200)
  return (
    <Dialog name={op.type} close={close}>
      {op.type === 'Bulk edit' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
            const { field, value, link, predecessor, lag, relationship, ...rest } = form
            const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== ''))
            if (field.trim()) patch[field.trim()] = value
            try {
              if (!Object.keys(patch).length && !link)
                throw Error('Choose at least one field to update.')
              if (link === 'add' && !predecessor) throw Error('Choose a predecessor.')
              const next = p.tasks.map((t) => {
                if (!selected.has(t.id)) return t
                const out = patchTask(p, t, plan.rows.get(t.id)!, patch)
                if (link === 'remove') out.links = []
                if (link === 'add')
                  out.links = [
                    ...(t.links ?? []).filter((l) => l.from !== predecessor),
                    { from: predecessor, type: relationship as LinkType, lag: +lag },
                  ]
                return out
              })
              void apply({ ...p, tasks: next })
            } catch (e) {
              warn((e as Error).message)
            }
          }}
        >
          <div className="ag-form">
            <p>
              Only filled values change across {tasks.length} selected tasks. Undo restores the full
              batch.
            </p>
            <label>
              Owner
              <input name="Owner" data-initial placeholder="Keep current owners" />
            </label>
            <div className="ag-pair">
              {['Progress', 'Load', 'Start', 'Duration', 'Due', 'Actual'].map((k) => (
                <label key={k}>
                  {k === 'Load'
                    ? 'Allocation (%)'
                    : k === 'Progress'
                      ? 'Progress (%)'
                      : k === 'Actual'
                        ? 'Actual finish'
                        : k}
                  <input name={k} type={['Start', 'Due', 'Actual'].includes(k) ? 'date' : 'number'} />
                </label>
              ))}
            </div>
            <div className="ag-pair">
              <label>
                Custom field
                <input name="field" maxLength={50} placeholder="Priority" />
              </label>
              <label>
                New value
                <input name="value" maxLength={500} />
              </label>
            </div>
            <label>
              Dependencies
              <select name="link" onChange={(e) => choose(e.target.value)}>
                <option value="">Keep links</option>
                <option value="add">Add or update predecessor</option>
                <option value="remove">Clear incoming links</option>
              </select>
            </label>
            {item === 'add' && (
              <>
                {p.tasks.length > 200 && (
                  <input
                    placeholder="Find predecessor"
                    value={search}
                    onChange={(e) => find(e.target.value)}
                  />
                )}
                <label>
                  Predecessor
                  <select name="predecessor" required>
                    <option value="">Choose a task</option>
                    {options.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ag-pair">
                  <label>
                    Relationship
                    <select name="relationship">
                      {['FS', 'SS', 'FF', 'SF'].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Lag
                    <input type="number" name="lag" defaultValue="0" />
                  </label>
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="ag-error">
                {error}
              </p>
            )}
          </div>
          {controls('Update ' + tasks.length + ' tasks', readOnly)}
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (preview) void apply(preview.project)
          }}
        >
          <div className="ag-form">
            {op.day !== undefined ? (
              <>
                <strong>
                  {op.owner} · {iso(op.day)}
                </strong>
                <p>
                  {tasks.reduce((s, t) => s + (t.allocation ?? 100), 0)}% allocated across {tasks.length}{' '}
                  assignments.
                </p>
              </>
            ) : (
              <p>
                {tasks.length
                  ? tasks.length.toLocaleString() +
                    ' overloaded tasks. Choose an assignment to review available capacity.'
                  : 'No overloaded assignments in this schedule.'}
              </p>
            )}
            {tasks.length > 10 && (
              <input
                placeholder="Search assignments"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            )}
            {tasks
              .filter(
                (t) =>
                  !search ||
                  [t.name, t.owner, t.id].join(' ').toLowerCase().includes(search.toLowerCase()),
              )
              .slice(0, 100)
              .map((t) => (
                <div className="ag-assignment" key={t.id} data-current={item === t.id}>
                  <button
                    type="button"
                    onClick={() => {
                      choose(t.id)
                      owner('')
                    }}
                  >
                    <strong>{t.name}</strong>
                    <small>
                      {t.owner || 'Unassigned'} · {t.allocation ?? 100}% ·{' '}
                      {iso(plan.rows.get(t.id)!.start!)}
                    </small>
                  </button>
                  <button type="button" onClick={() => edit(t)}>
                    Details
                  </button>
                </div>
              ))}
            {current && !readOnly && (
              <>
                <strong>Resolve {current.name}</strong>
                <label>
                  Suggested change
                  <select value={assign} onChange={(e) => owner(e.target.value)}>
                    <option value="">
                      {move === undefined
                        ? 'No open date'
                        : move === plan.rows.get(item)?.start
                          ? 'Keep dates'
                          : 'Move to ' + iso(move)}
                    </option>
                    {alternatives?.map((person) => (
                      <option key={person} value={person}>
                        Assign to {person} · keep dates
                      </option>
                    ))}
                  </select>
                </label>
                {preview ? (
                  <div className="ag-proposal">
                    <b>
                      {plan.overloaded} → {preview.after.overloaded} overloaded tasks
                    </b>
                    <p>
                      {preview.changes.length} tasks move · {preview.after.conflicts} date conflicts
                    </p>
                    <p>
                      Project finish {iso(plan.last)} → {iso(preview.after.last)}
                    </p>
                    {preview.changes.slice(0, 15).map((t) => (
                      <p key={t.id}>
                        {t.name} · {iso(preview.after.rows.get(t.id)!.start!)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p>Adjust the allocation or review the task constraints.</p>
                )}
              </>
            )}
          </div>
          {!readOnly &&
            controls('Apply change', !preview || (!assign && move === plan.rows.get(item)?.start))}
        </form>
      )}
    </Dialog>
  )
}
