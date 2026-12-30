import React, { useState, useEffect } from 'react'
import type { Source, Field, RecordBase, Rule, Query } from './types.js'
import { match } from './source.js'
import { Dialog } from './Panels.js'
import { Search, Trash2, Check } from 'lucide-react'

export {rangeStats,fillRows} from './editing.js'
export function ValuesPanel<T extends RecordBase>({
  source,
  field,
  base,
  save,
  close,
}: {
  source: Source<T>
  field: Field<T>
  base: Query
  save: (values?: string[]) => void
  close: () => void
}) {
  const [search, set] = useState(''),
    [list, show] = useState<string[]>([]),
    [busy, loading] = useState(true)
  const [chosen, choose] = useState(new Set(base.selections?.[field.key] || []))
  const [more, limit] = useState(false),
    [error, fail] = useState('')
  useEffect(() => {
    const c = new AbortController()
    const selections = { ...base.selections }
    delete selections[field.key]
    loading(true)
    fail('')
    const timer = setTimeout(
      () =>
        source.distinct!({ ...base, selections }, field.key, search, c.signal)
          .then((r) => {
            if (!c.signal.aborted) {
              show(r.values)
              limit(r.more)
            }
          })
          .catch((e) => {
            if (!c.signal.aborted) fail(e.message)
          })
          .finally(() => {
            if (!c.signal.aborted) loading(false)
          }),
      140,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [source, base, field.key, search])
  const all = !!list.length && list.every((x) => chosen.has(x))
  function toggle(values: string[], checked: boolean) {
    const next = new Set(chosen)
    for (const x of values)
      if (checked) next.add(x)
      else next.delete(x)
    choose(next)
  }
  return (
    <Dialog title={'Filter ' + field.label} close={close}>
      <div className="at-form">
        <label className="at-search">
          <Search />
          <input
            autoFocus
            aria-label="Search values"
            value={search}
            maxLength={120}
            onChange={(e) => set(e.target.value)}
            placeholder="Search values…"
          />
        </label>
        <div className="at-line">
          <label>
            <input
              type="checkbox"
              checked={all}
              disabled={busy || !list.length}
              onChange={(e) => toggle(list, e.target.checked)}
            />
            Select visible
          </label>
          <button className="at-plain" onClick={() => choose(new Set())}>
            Clear selection
          </button>
        </div>
        <div className="at-values">
          {busy
            ? 'Loading values…'
            : error ||
              (!list.length
                ? 'No matches'
                : list.map((x) => (
                    <label key={x}>
                      <input
                        type="checkbox"
                        checked={chosen.has(x)}
                        onChange={(e) => toggle([x], e.target.checked)}
                      />
                      {x || '(Blank)'}
                    </label>
                  )))}
        </div>
        <p>
          {chosen.size} selected {more ? ' · First 150 shown. Search to narrow the list.' : ''}
        </p>
      </div>
      <footer>
        <button onClick={() => save()}>Clear filter</button>
        <button
          className="at-primary"
          disabled={!chosen.size || chosen.size > 500}
          onClick={() => save([...chosen])}
        >
          Apply values
        </button>
      </footer>
    </Dialog>
  )
}
const operators = {
  eq: 'equals',
  ne: 'does not equal',
  gt: 'greater than',
  gte: 'at least',
  lt: 'less than',
  lte: 'at most',
  contains: 'contains',
  starts: 'starts with',
}
const tones = ['mint', 'amber', 'rose', 'blue'] as const
export function RulesPanel<T>({
  fields,
  rules,
  apply,
  close,
  initial,
}: {
  fields: Field<T>[]
  rules: Rule[]
  apply: (r: Rule[]) => void
  close: () => void
  initial?: string
}) {
  const [list, change] = useState(rules)
  const [field, select] = useState(
    fields.find((c) => c.key === initial) ||
      fields.find((f) => f.type === 'number' && f.key !== 'id') ||
      fields[0],
  )
  const [op, operator] = useState<Rule['op']>(field.type === 'number' ? 'gte' : 'eq')
  const [tone, color] = useState<Rule['tone']>('mint')
  const [value, set] = useState(field.options?.[0] || '')
  const draft: Rule = { field: field.key, op, tone, value }
  return (
    <Dialog title="Conditional formatting" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value) {
            change([...list, draft])
            set('')
          }
        }}
      >
        <div className="at-form">
          {list.map((r, i) => (
            <div className="at-line" key={i}>
              <span className="at-rule" data-tone={r.tone}>
                {fields.find((x) => x.key === r.field)?.label} {operators[r.op]} {r.value}
              </span>
              <button
                type="button"
                aria-label="Remove rule"
                onClick={() => change(list.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <label>
            Column
            <select
              value={field.key}
              onChange={(e) => {
                const f = fields.find((c) => c.key === e.target.value)!
                select(f)
                operator(f.type === 'number' ? 'gte' : 'eq')
                set(f.options?.[0] || '')
              }}
            >
              {fields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Condition
            <select value={op} onChange={(e) => operator(e.target.value as Rule['op'])}>
              {Object.entries(operators)
                .filter(
                  ([k]) =>
                    ['eq', 'ne'].includes(k) ||
                    (['number', 'date'].includes(field.type || '')
                      ? !['contains', 'starts'].includes(k)
                      : ['contains', 'starts'].includes(k)),
                )
                .map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Value
            {field.options ? (
              <select value={value} onChange={(e) => set(e.target.value)}>
                <option value="">Choose…</option>
                {field.options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : (
              <input
                maxLength={200}
                type={field.type || 'text'}
                step="any"
                value={value}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </label>
          <div className="at-line">
            Highlight{' '}
            {tones.map((t) => (
              <button
                aria-pressed={t === tone}
                type="button"
                className="at-rule"
                key={t}
                data-tone={t}
                aria-label={t}
                onClick={() => color(t)}
              >
                {tone === t ? <Check /> : t}
              </button>
            ))}
          </div>
          <button disabled={!value || list.length >= 12} className="at-option">
            Add rule
          </button>
          <p>The first matching rule sets the cell color.</p>
        </div>
        <footer>
          <button
            type="button"
            onClick={() => {
              change([])
              set('')
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className="at-primary"
            disabled={!!value && list.length >= 12}
            onClick={() => apply(value ? [...list, draft] : list)}
          >
            Apply rules
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
export function toneFor(row: object, key: string, rules?: Rule[]) {
  return rules?.find((r) => r.field === key && match(row, r))?.tone
}
