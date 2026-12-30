import React, { useRef, useState, useEffect } from 'react'
import {
  parseValue,
  rangeStats,
  fillRows,
  type Field,
  type RecordBase,
  type Value,
} from '@v3r3v/advanced-table/editing'
import { day, iso, calendarTools } from './dates.js'
import type { Task, Plan, Project, Row } from './types.js'
import type { Actions } from './Timeline.js'

type Cell = { i: number; j: number }
type RecordRow = RecordBase & Record<string, Value>
const isDate = (key: string) => ['Start', 'Finish', 'Due', 'Actual'].includes(key)
const numeric = (key: string) => ['Load', 'Duration', 'Progress', 'Float', 'Variance'].includes(key)
function column(key: string): Field<RecordRow> {
  return {
    key,
    label: key,
    editable: !['Float', 'Variance'].includes(key),
    type: numeric(key) ? 'number' : isDate(key) ? 'date' : 'text',
  }
}
const date = (v?: number) => (v === undefined ? '' : iso(v))
function raw(t: Task, r: Row, k: string, base?: number[]) {
  switch (k) {
    case 'Owner':
      return t.owner || ''
    case 'Progress':
      return r.progress
    case 'Start':
      return date(r.start)
    case 'Finish':
      return date(r.end)
    case 'Duration':
      return r.duration
    case 'Due':
      return date(t.due)
    case 'Actual':
      return date(t.actualEnd)
    case 'Float':
      return r.slack ?? ''
    case 'Variance':
      return r.end === undefined
        ? ''
        : base
          ? (t.actualEnd ?? r.end) - base[1]
          : t.actualEnd === undefined
            ? ''
            : t.actualEnd - r.end
    case 'Load':
      return t.owner ? (t.allocation ?? 100) : ''
    default:
      return t.fields?.[k] ?? ''
  }
}
export function patchTask(p: Project, t: Task, r: Row, patch: Record<string, Value>) {
  if (t.group) throw Error('Group dates and progress are calculated. Select individual tasks.')
  const out = { ...t }
  for (const [key, v] of Object.entries(patch)) {
    const input = String(v).trim()
    const value = parseValue(column(key), numeric(key) ? input.replace(/[%d]$/, '') : input, {
      id: t.id,
      revision: 0,
    })
    switch (key) {
      case 'Owner':
        out.owner = input || undefined
        break
      case 'Load':
        out.allocation = +value
        break
      case 'Progress':
        out.progress = +value
        break
      case 'Duration':
        out.duration = +value
        break
      case 'Start':
        out.start = input ? day(input) : undefined
        break
      case 'Finish':
        break
      case 'Actual':
        out.actualEnd = input ? day(input) : undefined
        break
      case 'Due':
        out.due = input ? day(input) : undefined
        break
      default:
        out.fields = { ...t.fields, [key]: input }
    }
  }
  if ('Finish' in patch) {
    const start = 'Start' in patch ? out.start : r.start,
      finish = day(String(patch.Finish).trim())
    if (start === undefined || finish < start) throw Error('Finish must be on or after the task start')
    const cal = calendarTools(p.calendar)
    if (!cal.open(finish)) throw Error('Choose a working day for the finish')
    if (!out.duration) out.start = finish
    else {
      out.start = start
      out.duration = cal.length(start, finish)
    }
  }
  if (out.progress < 0 || out.progress > 100) throw Error('Progress must be between 0 and 100')
  if (!Number.isInteger(out.duration) || out.duration < 0 || out.duration > 36500)
    throw Error('Use a whole duration between 0 and 36,500 workdays')
  if (out.allocation !== undefined && (out.allocation < 0 || out.allocation > 1000))
    throw Error('Use an allocation from 0 to 1,000%')
  return out
}
export function useCells(
  p: Project,
  plan: Plan,
  list: Task[],
  fields: string[],
  a: Actions,
  readOnly: boolean,
  busy: boolean,
  base: Record<string, number[]> | undefined,
  box: React.RefObject<HTMLDivElement | null>,
  rowHeight: number,
  allowCopy: boolean,
) {
  const [active, set] = useState<Cell>(),
    [edge, extend] = useState<Cell>(),
    [editing, edit] = useState<Cell & { draft: string }>()
  const [fill, destination] = useState<number>(),
    [drag, dragging] = useState(false)
  const cancel = useRef(false)
  useEffect(() => {
    set(undefined)
    extend(undefined)
    edit(undefined)
  }, [fields.join('|')])
  useEffect(() => {
    function stop() {
      dragging(false)
      destination(undefined)
    }
    window.addEventListener('blur', stop)
    window.addEventListener('pointerup', stop)
    return () => {
      window.removeEventListener('blur', stop)
      window.removeEventListener('pointerup', stop)
    }
  }, [])
  const cols = fields.map(column)
  const current = edge ?? active
  const bounds =
    active &&
    current &&
    current.i < list.length &&
    active.i < list.length &&
    cols[current.j] &&
    cols[active.j]
      ? {
          top: Math.min(active.i, current.i),
          bottom: Math.max(active.i, current.i),
          left: Math.min(active.j, current.j),
          right: Math.max(active.j, current.j),
        }
      : undefined
  const row = (i: number) => {
    const t = list[i]
    if (!t) return
    const r = plan.rows.get(t.id)!
    return {
      id: t.id,
      revision: 0,
      ...Object.fromEntries(fields.map((k) => [k, raw(t, r, k, base?.[t.id])])),
    } as RecordRow
  }
  const stats = React.useMemo(
    () =>
      bounds && (bounds.right !== bounds.left || bounds.top !== bounds.bottom)
        ? rangeStats(bounds, cols, row)
        : '',
    [bounds?.top, bounds?.bottom, bounds?.left, bounds?.right, list, plan, base, fields.join('|')],
  )
  function focus(i: number, j: number, shift = false) {
    if (!list[i] || !cols[j]) return
    if (!shift) set({ i, j })
    extend({ i, j })
    const el = box.current
    if (!el) return
    if (el.scrollTop > i * rowHeight) el.scrollTop = i * rowHeight
    else if ((i + 1) * rowHeight + 62 > el.scrollTop + el.clientHeight)
      el.scrollTop = (i + 1) * rowHeight + 62 - el.clientHeight
    requestAnimationFrame(() =>
      el.querySelector<HTMLElement>('[data-cell="' + i + '-' + j + '"]')?.focus(),
    )
  }
  function apply(items: { i: number; patch: Record<string, Value> }[]) {
    if (readOnly || busy) return
    try {
      const map = new Map<string, Task>()
      for (const { i, patch } of items) {
        const t = list[i]
        if (!t) throw Error('Paste within existing rows')
        try {
          map.set(t.id, patchTask(p, t, plan.rows.get(t.id)!, patch))
        } catch (e) {
          throw Error('Row ' + (i + 1) + ' · ' + (e as Error).message)
        }
      }
      void a.batch(map)
    } catch (e) {
      a.warn((e as Error).message)
    }
  }
  function repeat(until: number, down = false) {
    if (!bounds || readOnly) return
    const b = down ? { ...bounds, bottom: bounds.top } : bounds
    try {
      const changes = fillRows(b, until, cols, row)
      const first = Math.min(until, b.bottom + 1)
      if (changes.length) apply(changes.map(({ patch }, n) => ({ i: first + n, patch })))
    } catch (e) {
      a.warn((e as Error).message)
    }
  }
  function copy(e: React.ClipboardEvent) {
    if (!bounds || !allowCopy || editing) return
    e.preventDefault()
    const lines = []
    for (let i = bounds.top; i <= bounds.bottom; i++) {
      const r = row(i)!
      lines.push(
        fields
          .slice(bounds.left, bounds.right + 1)
          .map((k) => {
            const v = String(r[k]).replace(/[\r\n\t]/g, ' ')
            return !numeric(k) && /^[=+@-]/.test(v) ? "'" + v : v
          })
          .join('\t'),
      )
    }
    e.clipboardData.setData('text/plain', lines.join('\n'))
  }
  function paste(e: React.ClipboardEvent) {
    if (!active || editing || readOnly) return
    e.preventDefault()
    const data = e.clipboardData
      .getData('text/plain')
      .replace(/\r/g, '')
      .replace(/\n$/, '')
      .split('\n')
      .map((s) => s.split('\t'))
    if (
      data.length > 500 ||
      data.some((r) => r.length !== data[0].length || active.j + r.length > cols.length)
    )
      return a.warn('Paste a rectangle of up to 500 rows within the visible columns.')
    apply(
      data.map((line, n) => ({
        i: active.i + n,
        patch: Object.fromEntries(line.map((v, j) => [fields[active.j + j], v])),
      })),
    )
  }
  function cell(i: number, k: string, j: number, content: React.ReactNode, title: string) {
    const t = list[i],
      selected = bounds && i >= bounds.top && i <= bounds.bottom && j >= bounds.left && j <= bounds.right
    const canEdit = !t.group && cols[j].editable && !readOnly && !busy
    function begin(draft?: string) {
      if (!canEdit) return a.warn(t.group ? 'Group values are calculated' : k + ' is read-only')
      cancel.current = false
      edit({ i, j, draft: draft ?? String(row(i)![k]) })
    }
    if (editing?.i === i && editing.j === j)
      return (
        <input
          key={k}
          className="ag-cellinput"
          autoFocus
          aria-label={'Edit ' + k}
          type={isDate(k) ? 'date' : numeric(k) ? 'number' : 'text'}
          defaultValue={editing.draft}
          onFocus={(e) => {
            if (e.target.type === 'text') e.target.select()
          }}
          onKeyDown={(e) => {
            if (!['Escape', 'Enter', 'Tab'].includes(e.key)) return
            e.preventDefault()
            e.stopPropagation()
            cancel.current = e.key === 'Escape'
            e.currentTarget.blur()
            const dir = e.shiftKey ? -1 : 1
            focus(
              e.key === 'Enter' && list[i + dir] ? i + dir : i,
              e.key === 'Tab' && cols[j + dir] ? j + dir : j,
            )
          }}
          onBlur={(e) => {
            const v = e.target.value
            edit(undefined)
            if (!cancel.current && v !== String(row(i)?.[k])) apply([{ i, patch: { [k]: v } }])
          }}
        />
      )
    return (
      <button
        key={k}
        data-cell={i + '-' + j}
        className="ag-field"
        aria-label={t.name + ' ' + k}
        title={title + (canEdit ? ' · Double-click to edit' : '')}
        data-range={!!selected}
        data-fill={
          fill !== undefined &&
          bounds &&
          j >= bounds.left &&
          j <= bounds.right &&
          i >= Math.min(fill, bounds.top) &&
          i <= Math.max(fill, bounds.bottom)
        }
        onPointerDown={(e) => {
          if (e.button !== 0) return
          if (!e.shiftKey || !active) set({ i, j })
          extend({ i, j })
          dragging(true)
        }}
        onPointerEnter={(e) => {
          if (!e.buttons) return
          if (fill !== undefined) destination(i)
          else if (drag) extend({ i, j })
        }}
        onPointerUp={() => {
          if (fill !== undefined) {
            repeat(i)
            destination(undefined)
          }
          dragging(false)
        }}
        onDoubleClick={() => begin()}
        onCopy={copy}
        onPaste={paste}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
            e.preventDefault()
            if (bounds) repeat(bounds.bottom, true)
            return
          }
          if (e.ctrlKey || e.metaKey || e.altKey) return
          if (e.key === 'Escape') {
            e.stopPropagation()
            set(undefined)
            extend(undefined)
            return
          }
          if (e.key === 'Enter' || e.key === 'F2') {
            e.preventDefault()
            begin()
            return
          }
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            focus(
              i + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
              j + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
              e.shiftKey,
            )
            return
          }
          if (e.key.length === 1 && canEdit) {
            e.preventDefault()
            begin(e.key)
          }
        }}
        onFocus={() => {
          if (!active) {
            set({ i, j })
            extend({ i, j })
          }
        }}
      >
        {content}
        {canEdit && bounds?.bottom === i && bounds.right === j && (
          <span
            className="ag-fill"
            title="Drag to fill"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              destination(i)
            }}
          />
        )}
      </button>
    )
  }
  return {
    cell,
    stats,
    clear: () => {
      set(undefined)
      extend(undefined)
    },
  }
}
