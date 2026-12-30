import React, { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, X } from 'lucide-react'
import { parseValue } from './edit.js'
import type { Field, View, Filter, Mode, Style, Change } from './types.js'
export type Panel =
  | 'Filter'
  | 'Sort'
  | 'Columns'
  | 'Group'
  | 'Display'
  | 'Save view'
  | 'Export'
  | 'Shortcuts'
  | 'Move row'
  | 'Bulk edit'
  | 'Column'
  | 'Format'
  | 'Values'
  | 'History'
  | 'Tools'
export function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement
    el.showModal()
    if (
      !trigger ||
      !trigger.closest('.atlas') ||
      trigger.closest('dialog') ||
      window.innerWidth < 660 ||
      trigger.getAttribute('role') === 'grid'
    )
      return () => el.close()
    const position = () => {
      const r = trigger.getBoundingClientRect()
      const below = r.bottom + 7
      el.classList.add('at-pop')
      const h = Math.min(el.scrollHeight + 2, window.innerHeight - 24)
      const top =
        below + h < window.innerHeight - 8
          ? below
          : r.top > h + 14
            ? r.top - h - 7
            : Math.max(8, window.innerHeight - h - 12)
      el.style.top = top + 'px'
      el.style.left =
        Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, r.right - el.offsetWidth)) + 'px'
    }
    position()
    const obs = new ResizeObserver(position)
    obs.observe(el)
    window.addEventListener('resize', position)
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', position)
      el.close()
    }
  }, [])
  return (
    <dialog
      className={'at-dialog' + (wide ? ' at-wide' : '')}
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <strong>{title}</strong>
          <button aria-label="Close" className="at-icon" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
type Update = (patch: Partial<View>) => void
type Params<T> = { fields: Field<T>[]; v: View; apply: Update; close: () => void }
const ops = {
  eq: 'is',
  ne: 'is not',
  contains: 'contains',
  starts: 'starts with',
  gt: 'greater than',
  lt: 'less than',
  gte: 'at least',
  lte: 'at most',
}
function initial<T>(field: Field<T>): Filter {
  return {
    field: field.key,
    op: !field.type || field.type === 'text' ? 'contains' : 'eq',
    value: field.options?.[0] ?? '',
  }
}
function choices<T>(fields: Field<T>[]) {
  return fields.map((c) => (
    <option key={c.key} value={c.key}>
      {c.label}
    </option>
  ))
}
export function FilterPanel<T>({ fields, v, apply, close }: Params<T>) {
  const [logic, setLogic] = useState(v.logic || 'and'),
    [list, set] = useState(
      v.filters?.length ? v.filters : [initial(fields.find((f) => !f.type && f.editable) || fields[0])],
    )
  const change = (i: number, p: Partial<Filter>) =>
    set(list.map((f, j) => (i === j ? { ...f, ...p } : f)))
  return (
    <Dialog title="Filter rows" close={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          apply({ logic, filters: list })
          close()
        }}
      >
        <div className="at-form">
          <label>
            Match{' '}
            <select
              aria-label="Condition logic"
              value={logic}
              onChange={(e) => setLogic(e.target.value as 'and' | 'or')}
            >
              <option value="and">all conditions</option>
              <option value="or">any condition</option>
            </select>
          </label>
          {list.map((f, i) => {
            const field = fields.find((c) => c.key === f.field)!
            const valid =
              field.type === 'select'
                ? ['eq', 'ne']
                : field.type === 'number' || field.type === 'date'
                  ? ['eq', 'ne', 'gt', 'lt', 'gte', 'lte']
                  : ['contains', 'eq', 'ne', 'starts']
            return (
              <div className="at-condition" key={i}>
                <select
                  aria-label="Column"
                  value={f.field}
                  onChange={(e) => change(i, initial(fields.find((c) => c.key === e.target.value)!))}
                >
                  {choices(fields)}
                </select>
                <select
                  aria-label="Operator"
                  value={f.op}
                  onChange={(e) => change(i, { op: e.target.value as Filter['op'] })}
                >
                  {valid.map((k) => (
                    <option key={k} value={k}>
                      {ops[k as Filter['op']]}
                    </option>
                  ))}
                </select>
                {field.options ? (
                  <select
                    aria-label="Value"
                    value={f.value}
                    onChange={(e) => change(i, { value: e.target.value })}
                  >
                    {field.options.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label="Value"
                    type={field.type || 'text'}
                    required
                    step="any"
                    value={f.value}
                    placeholder="Value"
                    onChange={(e) => change(i, { value: e.target.value })}
                  />
                )}
                <button
                  className="at-icon"
                  type="button"
                  aria-label="Remove condition"
                  onClick={() => set(list.filter((_, j) => j !== i))}
                >
                  <X />
                </button>
              </div>
            )
          })}
          <button
            type="button"
            className="at-plain"
            disabled={list.length >= 12}
            onClick={() => set([...list, initial(fields[0])])}
          >
            <Plus />
            Add condition
          </button>
        </div>
        <footer>
          <button
            type="button"
            onClick={() => {
              apply({ filters: [] })
              close()
            }}
          >
            Clear all
          </button>
          <button className="at-primary">Apply filters</button>
        </footer>
      </form>
    </Dialog>
  )
}
export function SortPanel<T>({ fields, v, apply, close }: Params<T>) {
  const [list, set] = useState(v.sort?.length ? v.sort : [{ id: fields[0].key, desc: false }])
  const unused = fields.filter((c) => !list.some((s) => s.id === c.key))
  return (
    <Dialog title="Sort rows" close={close}>
      <div className="at-form">
        {list.map((s, i) => (
          <div key={i} className="at-line">
            <select
              aria-label="Sort field"
              value={s.id}
              onChange={(e) => set(list.map((v, j) => (i === j ? { ...v, id: e.target.value } : v)))}
            >
              {choices(fields.filter((c) => c.key === s.id || unused.includes(c)))}
            </select>
            <select
              aria-label="Sort direction"
              value={s.desc ? 'desc' : 'asc'}
              onChange={(e) =>
                set(list.map((v, j) => (i === j ? { ...v, desc: e.target.value === 'desc' } : v)))
              }
            >
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
            <button
              className="at-icon"
              aria-label="Remove sort"
              onClick={() => set(list.filter((_, j) => i !== j))}
            >
              <X />
            </button>
          </div>
        ))}
        <button
          className="at-plain"
          disabled={!unused.length || list.length >= 6}
          onClick={() => set([...list, { id: unused[0].key, desc: false }])}
        >
          <Plus />
          Then sort by
        </button>
      </div>
      <footer>
        <button
          onClick={() => {
            apply({ sort: [] })
            close()
          }}
        >
          Clear sort
        </button>
        <button
          className="at-primary"
          onClick={() => {
            apply({ sort: list })
            close()
          }}
        >
          Apply sort
        </button>
      </footer>
    </Dialog>
  )
}
export function ColumnsPanel<T>({ fields, v, apply, close }: Params<T>) {
  const [order, setOrder] = useState(v.order || fields.map((f) => f.key as string))
  const [hidden, hide] = useState(v.hidden || []),
    [pins, pin] = useState(v.pinned || { left: [], right: [] })
  const [q, search] = useState('')
  const drag = useRef(-1)
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= order.length) return
    const n = order.slice()
    n.splice(to, 0, ...n.splice(from, 1))
    setOrder(n)
  }
  return (
    <Dialog title="Columns" close={close}>
      <div className="at-form">
        <input
          aria-label="Find a column"
          placeholder="Find a column"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {(['left', '', 'right'] as const).map((side) => {
          const list = order.filter(
            (k) => (pins.left.includes(k) ? 'left' : pins.right.includes(k) ? 'right' : '') === side,
          )
          return (
            <div key={side} className="at-column-section">
              <strong>
                {side ? 'Pinned ' + side : 'Scrollable'} · {list.length}
              </strong>
              {list.map((key, position) => {
                const i = order.indexOf(key)
                const f = fields.find((f) => f.key === key)
                if (!f || !f.label.toLowerCase().includes(q.toLowerCase())) return null
                return (
                  <div
                    className="at-line at-choices"
                    key={key}
                    draggable
                    onDragStart={() => (drag.current = i)}
                    onDragEnd={() => (drag.current = -1)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      const k = order[drag.current]
                      if (!k) return
                      move(drag.current, i)
                      pin({
                        left: order.filter((id) =>
                          id === k ? side === 'left' : pins.left.includes(id),
                        ),
                        right: order.filter((id) =>
                          id === k ? side === 'right' : pins.right.includes(id),
                        ),
                      })
                    }}
                  >
                    <GripVertical size={15} />
                    <label>
                      <input
                        type="checkbox"
                        checked={!hidden.includes(key)}
                        disabled={hidden.length === order.length - 1 && !hidden.includes(key)}
                        onChange={() =>
                          hide(hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key])
                        }
                      />
                      {f.label}
                    </label>
                    <select
                      aria-label={'Pin ' + f.label}
                      value={pins.left.includes(key) ? 'left' : pins.right.includes(key) ? 'right' : ''}
                      onChange={(e) => {
                        const side = e.target.value
                        pin({
                          left: order.filter((k) =>
                            k === key ? side === 'left' : pins.left.includes(k),
                          ),
                          right: order.filter((k) =>
                            k === key ? side === 'right' : pins.right.includes(k),
                          ),
                        })
                      }}
                    >
                      <option value="">Unpinned</option>
                      <option value="left">Pin left</option>
                      <option value="right">Pin right</option>
                    </select>
                    <button
                      className="at-icon"
                      aria-label={'Move ' + f.label + ' up'}
                      disabled={!position}
                      onClick={() => move(i, order.indexOf(list[position - 1]))}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="at-icon"
                      aria-label={'Move ' + f.label + ' down'}
                      disabled={position === list.length - 1}
                      onClick={() => move(i, order.indexOf(list[position + 1]))}
                    >
                      <ArrowDown />
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      <footer>
        <button
          onClick={() => {
            apply({
              hidden: [],
              pinned: { left: [], right: [] },
              sizes: {},
              order: fields.map((f) => f.key),
            })
            close()
          }}
        >
          Reset columns
        </button>
        <button
          className="at-primary"
          onClick={() => {
            apply({
              order,
              hidden,
              pinned: {
                left: order.filter((k) => pins.left.includes(k)),
                right: order.filter((k) => pins.right.includes(k)),
              },
            })
            close()
          }}
        >
          Apply columns
        </button>
      </footer>
    </Dialog>
  )
}
export function DisplayPanel({
  v,
  apply,
  close,
  reset,
  tree,
}: {
  tree: boolean
  v: View
  apply: Update
  close: () => void
  reset: () => void
}) {
  const [prefs, set] = useState(v)
  return (
    <Dialog title="Display" close={close}>
      <div className="at-form">
        <label>
          Layout
          <select
            aria-label="Layout"
            value={prefs.mode || 'Pages'}
            onChange={(e) => set({ ...prefs, mode: e.target.value as Mode })}
          >
            {(tree ? ['Pages', 'Spreadsheet'] : ['Pages', 'Virtual scroll', 'Spreadsheet']).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Table style
          <select
            aria-label="Table style"
            value={prefs.style || 'Default'}
            onChange={(e) => set({ ...prefs, style: e.target.value as Style })}
          >
            {['Default', 'Dense', 'Striped', 'Bordered', 'Borderless', 'Card'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!prefs.bands}
            onChange={(e) => set({ ...prefs, bands: e.target.checked })}
          />
          Grouped column headers
        </label>
        <label>
          <input
            type="checkbox"
            checked={prefs.totals !== false}
            onChange={(e) => set({ ...prefs, totals: e.target.checked })}
          />
          Column totals
        </label>
        <p>
          Virtual scroll loads blocks on demand. Spreadsheet mode shows raw values and row numbers. Use
          double-click or Enter to edit.
        </p>
      </div>
      <footer>
        <button
          onClick={() => {
            reset()
            close()
          }}
        >
          Reset view
        </button>
        <button
          className="at-primary"
          onClick={() => {
            apply(prefs)
            close()
          }}
        >
          Apply display
        </button>
      </footer>
    </Dialog>
  )
}
export function ViewPanel({
  names,
  team,
  sharedNames,
  save,
  remove,
  close,
}: {
  names: string[]
  team?: boolean
  sharedNames: string[]
  save: (s: string, shared: boolean) => void
  remove: (s: string) => void
  close: () => void
}) {
  const [name, set] = useState('')
  const [share, publish] = useState(false)
  const [saving, pending] = useState(false)
  return (
    <Dialog title="Save view" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !saving) {
            pending(true)
            save(name.trim(), share)
          }
        }}
      >
        <div className="at-form">
          <label>
            View name
            <input
              aria-label="View name"
              required
              maxLength={40}
              value={name}
              onChange={(e) => {
                set(e.target.value)
                publish(sharedNames.includes(e.target.value.trim()))
              }}
              placeholder="e.g. Open orders"
            />
          </label>
          <p>
            {team === undefined
              ? 'Save this layout and its filters for this session.'
              : 'Save this layout, filters and formatting on your server.'}
          </p>
          {team && (
            <label className="at-line">
              <input type="checkbox" checked={share} onChange={(e) => publish(e.target.checked)} />
              Share with my team
            </label>
          )}
          {names.map((x) => (
            <div key={x} className="at-line">
              <b>
                {x}
                {sharedNames.includes(x) ? ' · Shared' : ''}
              </b>
              <button
                type="button"
                className="at-icon"
                aria-label={'Remove ' + x}
                onClick={() => remove(x)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="at-primary" disabled={saving || !name.trim()}>
            {saving ? 'Saving…' : names.includes(name.trim()) ? 'Update view' : 'Save view'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
export function BulkPanel<T>({
  fields,
  rows,
  apply,
  close,
}: {
  fields: Field<T>[]
  rows: T[]
  apply: (items: { row: T; patch: Change['patch'] }[]) => void
  close: () => void
}) {
  const [field, choose] = useState(fields[0])
  const [value, set] = useState(field.options?.[0] ?? '')
  const [error, fail] = useState('')
  return (
    <Dialog title="Edit selected rows" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          try {
            const items = rows.map((row) => ({
              row,
              patch: { [field.key]: parseValue(field, value, row) },
            }))
            apply(items)
            close()
          } catch (err) {
            fail((err as Error).message)
          }
        }}
      >
        <div className="at-form">
          <p>
            Set one value for {rows.length} selected {rows.length === 1 ? 'row' : 'rows'}, including
            selections on other pages.
          </p>
          <label>
            Column
            <select
              aria-label="Column"
              value={field.key}
              onChange={(e) => {
                const f = fields.find((item) => item.key === e.target.value)!
                choose(f)
                set(f.options?.[0] ?? '')
                fail('')
              }}
            >
              {choices(fields)}
            </select>
          </label>
          <label>
            New value
            {field.options ? (
              <select aria-label="New value" value={value} onChange={(e) => set(e.target.value)}>
                {field.options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : (
              <input
                aria-label="New value"
                required
                type={field.type || 'text'}
                step="any"
                value={value}
                onChange={(e) => {
                  set(e.target.value)
                  fail('')
                }}
              />
            )}
          </label>
          {error && <span role="alert">{error}</span>}
        </div>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="at-primary">
            Update {rows.length} {rows.length === 1 ? 'row' : 'rows'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
