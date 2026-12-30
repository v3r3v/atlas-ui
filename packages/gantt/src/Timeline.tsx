import React, { useLayoutEffect, useRef, useState, useMemo } from 'react'
import { useCells } from './cells.js'
import {
  Plus,
  ChevronDown,
  ChevronRight,
  Check,
  GripVertical,
  TriangleAlert,
  Diamond,
} from 'lucide-react'
import { clamp, windowRange } from '@v3r3v/core'
import { iso, weekday, today, DAY, calendarTools } from './dates.js'
import { impact, movedTasks, type TaskIndex } from './navigation.js'
import type { Task, Row, Link, Plan, Project, Layout } from './types.js'

export const scales = { Day: 76, Week: 36, Month: 13, Quarter: 5, Year: 2 }
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const short = (d?: number) => (d === undefined ? '—' : dateLabel.format(d * DAY))
const periodFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const dateRange = (a: number, b: number) =>
  titleMonth(a) === titleMonth(b)
    ? titleMonth(a)
    : periodFmt.formatRange(new Date(a * DAY), new Date(b * DAY))
function rounded(points: number[][]) {
  const toward = (a: number[], b: number[]) =>
    a.map((v, i) => v + Math.sign(b[i] - v) * Math.min(5, Math.abs(b[i] - v) / 2)).join(' ')
  return (
    'M' +
    points[0].join(' ') +
    points
      .slice(1, -1)
      .map((p, i) => ' L' + toward(p, points[i]) + ' Q' + p.join(' ') + ' ' + toward(p, points[i + 2]))
      .join('') +
    ' L' +
    points.at(-1)!.join(' ')
  )
}
export const titleMonth = (d: number) => monthLabel.format(d * DAY)
const month = (d: number) => new Date(d * DAY).getUTCMonth()
const week = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const full = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const colors = ['mint', 'indigo', 'blue', 'amber', 'rose', 'sky']
export function Avatar({ name }: { name: string }) {
  return (
    <span
      className="ag-avatar"
      data-color={colors[Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % colors.length]}
      title={name}
    >
      {name
        .split(' ')
        .map((w) => w[0])
        .slice(0, 2)
        .join('')}
    </span>
  )
}
const columnWidths: Record<string, number> = {
  Owner: 62,
  Progress: 81,
  Start: 92,
  Finish: 92,
  Duration: 78,
  Float: 62,
  Due: 84,
  Actual: 96,
  Variance: 82,
  Load: 58,
}
export function value(t: Task, r: Row, k: string, baseline?: number[]) {
  switch (k) {
    case 'Owner':
      return t.owner || ''
    case 'Progress':
      return r.progress + '%'
    case 'Start':
      return short(r.start)
    case 'Finish':
      return short(r.end)
    case 'Duration':
      return r.duration + 'd'
    case 'Due':
      return short(t.due)
    case 'Actual':
      return short(t.actualEnd)
    case 'Float':
      return r.slack === undefined ? '—' : r.slack + 'd'
    case 'Variance': {
      const actual = t.actualEnd ?? r.end,
        reference = baseline?.[1] ?? (t.actualEnd !== undefined ? r.end : undefined)
      return actual === undefined || reference === undefined
        ? '—'
        : (actual > reference ? '+' : '') + (actual - reference) + 'd'
    }
    case 'Load':
      return !t.group && t.owner ? (t.allocation ?? 100) + '%' : ''
    default:
      return t.fields?.[k] || ''
  }
}
export type Actions = {
  context: (task: Task) => void
  batch: (changes: Map<string, Task>) => Promise<boolean | undefined>
  insert: (t: Task) => Promise<boolean | undefined>
  change: (t: Task) => Promise<boolean | undefined>
  edit: (t: Task) => void
  add: (parent?: string) => void
  warn: (message: string) => void
  link: (target: Task, l?: Link) => void
  reorder: (id: string, target: string, inside: boolean) => void
  indent: (t: Task, dir: number) => void
  move: (t: Task, by: number) => void
  fold: (id: string) => void
}
export type Navigation = { step: number; fit?: boolean; target?: number; key: number }
type Props = {
  index: TaskIndex
  project: Project
  plan: Plan
  list: Task[]
  layout: Layout
  set: (v: Partial<Layout>) => void
  actions: Actions
  selected: Set<string>
  select: (s: Set<string>) => void
  sectionMode?: boolean
  allowCopy: boolean
  readOnly: boolean
  nav: Navigation
  range: (s: string) => void
  period: (d: number) => void
  mode: string
  busy: boolean
}
export function Timeline({
  project,
  plan,
  list,
  layout: v,
  index,
  set,
  actions: a,
  selected,
  select,
  readOnly,
  sectionMode,
  allowCopy,
  nav,
  period,
  range,
  mode,
  busy,
}: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [vp, viewport] = useState({ x: 0, y: 0, w: 1200, h: 520 })
  const [draft, paint] = useState<{
    task: Task
    plan?: Plan
    edits?: Map<string, Task>
    label?: string
  }>()
  const [highlight, hover] = useState(''),
    [pinned, pin] = useState(''),
    [quick, adding] = useState('')
  const trace = useMemo(
    () => (pinned || highlight ? index.trace(pinned || highlight) : undefined),
    [pinned, highlight, index],
  )
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The bar and its actions share one timer. Entering either cancels a pending close.
  function hoverEvents(id: string) {
    function enter() {
      clearTimeout(hoverTimer.current)
      if (highlight !== id) hoverTimer.current = setTimeout(() => hover(id), 160)
    }
    function deferLeave() {
      clearTimeout(hoverTimer.current)
      if (highlight) hoverTimer.current = setTimeout(() => hover(''), 180)
    }
    return { onMouseEnter: enter, onMouseLeave: deferLeave, onFocus: enter, onBlur: deferLeave }
  }
  function leave() {
    clearTimeout(hoverTimer.current)
    hover('')
  }
  React.useEffect(() => () => clearTimeout(hoverTimer.current), [])
  React.useEffect(() => {
    leave()
    pin('')
    adding('')
  }, [project, mode, v.filter, v.search])
  const [line, draw] = useState<{ x: number; y: number; u: number; v: number }>()
  const [drop, over] = useState('')
  const [dragWidth, stretch] = useState(0)
  const [rename, renameTo] = useState('')
  const cal = useMemo(() => calendarTools(project.calendar), [project.calendar])
  const base = project.baselines.find((b) => b.name === v.baseline)?.dates
  const taskMode = mode === 'Tasks'
  const px = scales[v.scale] * v.zoom
  const h = v.compact ? 35 : 44
  const header = 62
  const now = today()
  const small = vp.w < 700
  const focus = !taskMode && v.timelineOnly
  const width = (k: string) => columnWidths[k] || 110
  const pane = clamp(
    dragWidth || v.grid,
    Math.min(175, vp.w * 0.45),
    Math.max(140, vp.w * (small ? 0.5 : 0.68)),
  )
  let space = pane - 189
  const fields = taskMode
    ? Array.from(
        new Set([
          'Owner',
          'Progress',
          'Start',
          'Duration',
          'Finish',
          'Load',
          'Due',
          'Actual',
          'Float',
          'Variance',
          ...v.columns,
        ]),
      )
    : small || focus
      ? []
      : v.columns.filter((k) => {
          if (width(k) > space) return false
          space -= width(k)
          return true
        })
  const cols = fields.reduce((n, k) => n + width(k), 0)
  const left = focus ? 0 : taskMode ? Math.max(vp.w, cols + 252) : pane
  const taskWidth = left - cols
  const [center, setCenter] = useState(now)
  const span = Math.max(300, Math.ceil(vp.w / px) * 4)
  const min = Math.min(now, plan.first, center) - span
  const max = Math.max(now, plan.last, center) + span
  const sheet = useCells(project, plan, list, fields, a, readOnly, busy, base, box, h, allowCopy)
  React.useEffect(() => sheet.clear(), [v.search, v.filter, v.fold])
  const total = taskMode ? left : left + (max - min + 1) * px
  const x = (d: number) => left + (d - min) * px
  const viewStart = min + Math.floor(vp.x / px)
  const offset = Math.max(2, Math.min(Math.round(((vp.w - left) * 0.41) / px), 10))
  const scroll = () => {
    const el = box.current!
    leave()
    viewport({ x: el.scrollLeft, y: el.scrollTop, w: el.clientWidth, h: el.clientHeight })
    if (taskMode) return
    const first = min + Math.floor(el.scrollLeft / px)
    range(dateRange(first, min + Math.floor((el.scrollLeft + el.clientWidth - left - 1) / px)))
    period(min + Math.round((el.scrollLeft + (el.clientWidth - left) * 0.43) / px))
  }
  useLayoutEffect(() => {
    const el = box.current!
    const observer = new ResizeObserver(scroll)
    observer.observe(el)
    scroll()
    return () => observer.disconnect()
  }, [min, px, left])
  const prev = useRef({ min, px, nav: -1, mode })
  useLayoutEffect(() => {
    const el = box.current!,
      p = prev.current
    if (taskMode) {
      el.scrollLeft = 0
    } else if (p.nav !== nav.key || p.mode !== mode) {
      if (nav.target !== undefined || p.mode !== mode) {
        const d = nav.target ?? now
        if (d < min || d > max) {
          setCenter(d)
          return
        }
        el.scrollLeft =
          (d -
            min -
            (nav.fit
              ? 1
              : Math.min(
                  offset,
                  Math.max(
                    1,
                    Math.floor(((el.clientWidth - Math.min(left, el.clientWidth * 0.5)) * 0.44) / px),
                  ),
                ))) *
          px
      } else
        el.scrollLeft += nav.step * Math.max(1, Math.round(((el.clientWidth - left) * 0.8) / px)) * px
    } else if (p.min !== min || p.px !== px) {
      const anchor = (el.clientWidth - left) * 0.43
      el.scrollLeft = (p.min + (vp.x + anchor) / p.px - min) * px - anchor
    }
    prev.current = { min, px, nav: nav.key, mode }
    scroll()
  }, [min, px, nav.key, mode])
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = 0
  }, [v.search, v.filter])
  const rows = draft?.plan?.rows || plan.rows
  const [first, end] = windowRange(vp.y, vp.h, h, list.length, 6)
  const visible = list.slice(first, end)
  const places = useMemo(
    () => (list === index.ordered ? index.tree.positions : new Map(list.map((t, i) => [t.id, i]))),
    [list, index],
  )
  const rendered = (t: Task) => draft?.edits?.get(t.id) ?? (draft?.task.id === t.id ? draft.task : t)
  function get(t: Task) {
    const r = rows.get(t.id) ?? plan.rows.get(t.id)!
    if (!draft?.plan && draft?.edits?.has(t.id))
      return {
        ...r,
        progress: t.progress,
        start: t.start,
        end: t.start === undefined ? undefined : cal.add(t.start, Math.max(0, t.duration - 1)),
      }
    return r
  }
  function pointer(
    ev: React.PointerEvent,
    move: (e: PointerEvent) => void,
    done: (e: PointerEvent) => void,
  ) {
    ev.preventDefault()
    ev.stopPropagation()
    let frame = 0
    const listen = (e: PointerEvent) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => move(e))
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', listen)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      paint(undefined)
      draw(undefined)
      stretch(0)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stop()
    }
    const up = (e: PointerEvent) => {
      stop()
      done(e)
    }
    window.addEventListener('pointermove', listen)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', escape)
  }
  function drag(ev: React.PointerEvent, t: Task, r: Row, kind: string) {
    if (readOnly || t.group || busy || ev.button !== 0) return
    const initial = ev.clientX,
      el = box.current!,
      bounds = el.getBoundingClientRect(),
      sx = el.scrollLeft
    const original = r.start ?? cal.snap(min + Math.floor((sx + initial - bounds.left - left) / px))
    function updated(e: PointerEvent): Task {
      const delta = e.clientX - initial + el.scrollLeft - sx,
        n = Math.round(delta / px)
      if (kind === 'progress')
        return {
          ...t,
          progress: clamp(
            Math.round(
              r.progress + (100 * delta) / Math.max(20, px * ((r.end ?? original) - original + 1)),
            ),
            0,
            100,
          ),
        }
      if (kind === 'end')
        return { ...t, start: original, duration: cal.length(original, Math.max(original, r.end! + n)) }
      if (kind === 'start') {
        const start = cal.snap(Math.min(r.end!, original + n))
        return { ...t, start, duration: cal.length(start, r.end!) }
      }
      if (kind === 'draw') {
        const start = cal.snap(original + Math.min(0, n))
        return { ...t, start, duration: cal.length(start, original + Math.max(0, n)) }
      }
      return { ...t, start: cal.snap(original + n, n < 0 ? -1 : 1) }
    }
    leave()
    const changes = (task: Task) =>
      kind === 'move' ? movedTasks(project, plan, index, selected, t, task) : new Map([[t.id, task]])
    let last = ''
    pointer(
      ev,
      (e) => {
        if (kind === 'link') {
          draw({
            x: e.clientX - bounds.left + el.scrollLeft,
            y: e.clientY - bounds.top + el.scrollTop - header,
            u: x(r.end! + 1),
            v: places.get(t.id)! * h + h / 2,
          })
          return
        }
        if (e.clientX > bounds.right - 22) el.scrollLeft += 12
        else if (e.clientX < bounds.left + left + 12) el.scrollLeft -= 12
        const task = updated(e)
        const stamp = [task.start, task.duration, task.progress].join('/')
        if (last === stamp) return
        last = stamp
        const edits = changes(task)
        try {
          paint({ task, edits, ...(kind === 'progress' ? {} : impact(project, plan, index, edits)) })
        } catch {
          paint({ task, edits, label: 'Check dates' })
        }
      },
      (e) => {
        if (kind === 'link') {
          const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-task]')
            ?.dataset.task
          const target = list.find((i) => i.id === id)
          if (target && !target.group && target.id !== t.id)
            a.link(target, { from: t.id, type: 'FS', lag: 0 })
          else a.warn('Drag the connector onto another task.')
        } else if (Math.abs(e.clientX - initial) > 3 || kind === 'draw') {
          const task = updated(e)
          const edits = changes(task)
          paint({ task, edits })
          void a.batch(edits).finally(() => paint(undefined))
        } else
          ev.target instanceof HTMLElement && ev.target.closest('button')?.focus({ preventScroll: true })
      },
    )
  }
  const stripes: React.ReactNode[] = [],
    ticks: React.ReactNode[] = [],
    heads: React.ReactNode[] = []
  const wide = px >= 23,
    months = px < 6
  const from = viewStart - 3,
    to = Math.min(max, viewStart + Math.ceil((vp.w - left) / px) + 4)
  for (
    let d = from;
    d <= to && !taskMode;
    d = months ? Date.UTC(new Date(d * DAY).getUTCFullYear(), month(d) + 1, 1) / DAY : d + 1
  ) {
    const date = new Date(d * DAY),
      dow = weekday(d),
      start = date.getUTCDate() === 1
    const tick =
      wide ||
      (!months && dow === 1) ||
      (months && start && (px >= 1.2 || (month(d) % 3 === 0 && px >= 0.4) || month(d) === 0))
    const division = wide ? dow === 1 : months ? start && date.getUTCMonth() % 3 === 0 : start
    if (tick || (wide && !cal.open(d)))
      stripes.push(
        <i
          key={d}
          className={
            wide && !cal.open(d) ? 'ag-closed' : wide && (dow === 0 || dow === 6) ? 'ag-weekend' : ''
          }
          style={{ left: x(d), width: px }}
        />,
      )
    if (d >= viewStart && (division || d === viewStart)) {
      const label = wide
        ? short(d) + ' – ' + short(d + ((7 - dow) % 7))
        : months
          ? 'Q' + (Math.floor(month(d) / 3) + 1) + ' ' + date.getUTCFullYear()
          : titleMonth(d)
      const next = wide
        ? d + 7 - ((dow + 6) % 7)
        : Date.UTC(date.getUTCFullYear(), months ? Math.floor(month(d) / 3) * 3 + 3 : month(d) + 1, 1) /
          DAY
      if ((next - d) * px > 80)
        heads.push(
          <span className="ag-period" key={d} style={{ left: x(d), width: (next - d) * px }}>
            {label}
          </span>,
        )
    }
    if (tick)
      ticks.push(
        <span
          className={'ag-tick ' + (d === now && wide ? 'ag-now' : '')}
          key={d}
          style={{ left: x(d), width: wide ? px : months ? 28 * px : 7 * px }}
        >
          {wide ? (
            <>
              {px > 54 ? full[dow] : week[dow]}
              <b>{date.getUTCDate()}</b>
            </>
          ) : months ? (
            monthLabel.format(d * DAY).slice(0, 3)
          ) : (
            short(d)
          )}
        </span>,
      )
  }
  function keyboard(e: React.KeyboardEvent, t: Task, i: number, bar = false) {
    if (e.target !== e.currentTarget) return
    const k = e.key,
      r = get(t),
      dir = k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1
    if (bar && k === 'Escape' && highlight === t.id) {
      e.stopPropagation()
      leave()
      return
    }
    if (k === 'Enter') {
      e.preventDefault()
      a.edit(t)
      return
    }
    if (k === ' ') {
      e.preventDefault()
      choose(t)
      return
    }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault()
      if (e.altKey && sectionMode) return
      if (e.altKey && !readOnly) {
        a.move(t, dir)
        return
      }
      if (bar && !readOnly) {
        a.change({ ...t, progress: clamp(t.progress - dir * 5, 0, 100) })
        return
      }
      const at = clamp(i + dir, 0, list.length - 1)
      box.current?.querySelector<HTMLElement>('[data-pos="' + at + '"]')?.focus()
      return
    }
    if (!readOnly && k === 'F2') {
      e.preventDefault()
      renameTo(t.id)
    }
    if (!sectionMode && !readOnly && k === 'Insert') {
      e.preventDefault()
      a.add(t.group ? t.id : t.parent)
    }
    if (!readOnly && !t.group && k.toLowerCase() === 'l') {
      e.preventDefault()
      a.link(t)
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault()
      if (e.altKey && sectionMode) return
      if (e.altKey && !readOnly) {
        a.indent(t, dir)
        return
      }
      if (!bar) {
        if (t.group) a.fold(t.id)
        else box.current?.querySelector<HTMLElement>('[data-posbar="' + i + '"]')?.focus()
        return
      }
      if (e.ctrlKey && !e.shiftKey) {
        box.current?.querySelector<HTMLElement>('[data-pos="' + i + '"]')?.focus()
        return
      }
      if (readOnly || r.start === undefined) return
      if (e.shiftKey && t.duration) {
        if (e.ctrlKey)
          a.change({
            ...t,
            start: cal.add(r.start, Math.min(dir, t.duration - 1)),
            duration: Math.max(1, t.duration - dir),
          })
        else a.change({ ...t, duration: Math.max(1, t.duration + dir) })
      } else a.change({ ...t, start: cal.add(r.start, dir) })
    }
  }
  function choose(t: Task) {
    const next = new Set(selected)
    if (next.has(t.id)) next.delete(t.id)
    else next.add(t.id)
    select(next)
  }
  const anchor = useRef('')
  const splitter = (e: React.PointerEvent) => {
    const size = (ev: PointerEvent) => clamp(left + ev.clientX - e.clientX, 160, vp.w * 0.68)
    pointer(
      e,
      (ev) => stretch(size(ev)),
      (ev) => set({ grid: size(ev) }),
    )
  }
  const colStyle = {
    gridTemplateColumns: [taskWidth, ...fields.map(width)].map((n) => n + 'px').join(' '),
    width: left,
  }
  const bodyHeight = Math.max(vp.h - header, list.length * h)
  return (
    <>
      {sheet.stats && (
        <div className="ag-stats">
          {sheet.stats}
          <button onClick={sheet.clear}>Clear range</button>
        </div>
      )}
      {pinned && (
        <div className="ag-tracebar">
          <strong>{index.byId.get(pinned)?.name}</strong> · {trace!.up.size - 1} predecessors ·{' '}
          {trace!.down.size - 1} successors <button onClick={() => pin('')}>Clear trace</button>
        </div>
      )}
      <div
        className="ag-scroll"
        ref={box}
        onScroll={scroll}
        style={{ '--ag-h': h + 'px', '--ag-left': left + 'px' } as React.CSSProperties}
        data-busy={busy}
      >
        <div style={{ width: total, height: bodyHeight + header, position: 'relative' }}>
          <div className="ag-head">
            <div
              className="ag-labels ag-grid"
              style={{ ...colStyle, display: focus ? 'none' : undefined }}
            >
              <strong>
                Task name <small>{list.length.toLocaleString()}</small>
              </strong>
              {fields.map((f) => (
                <span key={f}>{f}</span>
              ))}
              {!taskMode && (
                <span
                  tabIndex={0}
                  role="separator"
                  aria-label="Task list width"
                  className="ag-split"
                  onPointerDown={splitter}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault()
                      set({ grid: clamp(left + (e.key === 'ArrowRight' ? 20 : -20), 160, vp.w * 0.68) })
                    }
                  }}
                />
              )}
            </div>
            {heads}
            {ticks}
          </div>
          <div className="ag-body" style={{ height: bodyHeight }}>
            {!taskMode && (
              <>
                <div className="ag-lines">{stripes}</div>
                {v.showMarkers &&
                  project.markers.map((m, i) => (
                    <div
                      className="ag-marker"
                      key={i}
                      style={{
                        left: x(m.day),
                        width: m.end !== undefined ? (m.end - m.day + 1) * px : undefined,
                      }}
                      data-band={m.end !== undefined}
                    >
                      <span>{m.name}</span>
                    </div>
                  ))}
                <div className="ag-today" style={{ left: x(now) + px / 2 }} />
                <svg
                  className="ag-links"
                  width={Math.ceil(vp.w)}
                  height={Math.ceil(vp.h) + 300}
                  style={{ left: vp.x, top: vp.y - 150 }}
                  viewBox={[vp.x, vp.y - 150, Math.ceil(vp.w), Math.ceil(vp.h) + 300].join(' ')}
                >
                  {v.showLinks &&
                    visible.flatMap((t, i) =>
                      (t.links || []).map((l) => {
                        const j = places.get(l.from)
                        if (j === undefined) return null
                        const p = get(rendered(list[j])),
                          r = get(rendered(t))
                        if (p.start === undefined || r.start === undefined) return null
                        const start = l.type[0] === 'S',
                          finish = l.type[1] === 'F'
                        const u = x(start ? p.start : p.end! + 1),
                          w = x(finish ? r.end! + 1 : r.start),
                          y = j * h + h / 2,
                          b = (first + i) * h + h / 2
                        if (Math.max(u, w) < left + vp.x - 20 || Math.min(u, w) > vp.x + vp.w + 20)
                          return null
                        const dir = finish ? -1 : 1,
                          mid = u + (start ? -12 : 12),
                          tail = w - dir * 10,
                          gap = ((b > y ? 1 : -1) * h) / 2
                        const d = rounded(
                          !start && !finish && w - u >= 23
                            ? [
                                [u, y],
                                [mid, y],
                                [mid, b],
                                [w, b],
                              ]
                            : [
                                [u, y],
                                [mid, y],
                                [mid, y + gap],
                                [tail, y + gap],
                                [tail, b],
                                [w, b],
                              ],
                        )
                        return (
                          <g
                            key={t.id + ':' + l.from}
                            className={
                              r.conflict
                                ? 'ag-broken'
                                : trace?.all.has(t.id) && trace.all.has(l.from)
                                  ? 'ag-traced'
                                  : trace
                                    ? 'ag-fade'
                                    : ''
                            }
                            role="button"
                            aria-label={list[j].name + ' to ' + t.name + ' ' + l.type}
                            onClick={() => a.link(t, l)}
                          >
                            <path d={d} />
                            <path className="ag-hit" d={d} />
                            <path
                              d={
                                'M' +
                                (w - dir * 5) +
                                ' ' +
                                (b - 3) +
                                ' l' +
                                dir * 4 +
                                ' 3 l' +
                                -dir * 4 +
                                ' 3'
                              }
                            />
                          </g>
                        )
                      }),
                    )}
                  {line && (
                    <path
                      className="ag-wire"
                      d={'M' + line.u + ' ' + line.v + ' L' + line.x + ' ' + line.y}
                    />
                  )}
                </svg>
              </>
            )}
            {visible.map((item, n) => {
              const i = first + n,
                t = rendered(item),
                r = get(t),
                start = r.start,
                end = r.end
              const w = start === undefined ? 0 : Math.max(3, (end! - start + 1) * px)
              const off = start !== undefined && (x(start) + w < vp.x + left || x(start) > vp.x + vp.w)
              const color = colors[(t.color ?? 0) % colors.length]
              const hot = v.critical && r.slack !== undefined && r.slack <= 0
              const cardBelow = i * h - vp.y < 124
              const before = base?.[t.id]
              const label =
                t.name +
                ' · ' +
                (start === undefined ? 'Unscheduled' : iso(start) + ' → ' + iso(end!)) +
                ' · ' +
                r.progress +
                '%'
              return (
                <div
                  className={
                    'ag-row ' +
                    (t.group ? 'ag-group ' : '') +
                    (selected.has(t.id) ? 'ag-chosen ' : '') +
                    (drop === t.id ? 'ag-drop ' : '')
                  }
                  key={t.id}
                  data-task={t.id}
                  data-trace={trace?.all.has(t.id) ? 'yes' : trace ? 'no' : undefined}
                  onContextMenu={(e) => {
                    if ((e.target as Element).closest('input')) return
                    e.preventDefault()
                    a.context(t)
                  }}
                  data-color={hot ? 'rose' : color}
                  style={{ top: i * h }}
                  onDragOver={(e) => {
                    if (anchor.current) {
                      e.preventDefault()
                      over(t.id)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (anchor.current) a.reorder(anchor.current, t.id, !!t.group)
                    over('')
                    anchor.current = ''
                  }}
                >
                  <div
                    className="ag-labels ag-data"
                    style={{ ...colStyle, display: focus ? 'none' : undefined }}
                  >
                    <div className="ag-name" style={{ paddingLeft: Math.min(72, r.depth * 15) + 6 }}>
                      {!sectionMode && !readOnly && (
                        <button
                          className="ag-grip"
                          title="Drag to reorder"
                          aria-label={'Reorder ' + t.name}
                          draggable
                          onDragStart={(e) => {
                            anchor.current = t.id
                            e.dataTransfer.setData('text/plain', t.id)
                          }}
                          onDragEnd={() => {
                            anchor.current = ''
                            over('')
                          }}
                        >
                          <GripVertical />
                        </button>
                      )}
                      {t.group ? (
                        <button
                          aria-label={'Toggle ' + t.name}
                          aria-expanded={!v.fold.includes(t.id)}
                          onClick={() => a.fold(t.id)}
                        >
                          {v.fold.includes(t.id) ? <ChevronRight /> : <ChevronDown />}
                        </button>
                      ) : (
                        <>
                          <button
                            role="button"
                            className="ag-select"
                            aria-pressed={selected.has(t.id)}
                            aria-label={'Select ' + t.name}
                            onClick={() => choose(t)}
                          >
                            {selected.has(t.id) && <Check />}
                          </button>
                          <button
                            className="ag-check"
                            disabled={readOnly || busy}
                            title={r.progress === 100 ? 'Reopen task' : 'Mark complete'}
                            aria-label={(r.progress === 100 ? 'Reopen ' : 'Complete ') + t.name}
                            onClick={() =>
                              void a.change({ ...t, progress: r.progress === 100 ? 0 : 100 })
                            }
                          >
                            {!t.duration && r.progress !== 100 ? (
                              <Diamond />
                            ) : (
                              <span style={{ '--pc': r.progress + '%' } as React.CSSProperties}>
                                {r.progress === 100 && <Check />}
                              </span>
                            )}
                          </button>
                        </>
                      )}
                      {rename === t.id ? (
                        <input
                          autoFocus
                          aria-label="Task name"
                          defaultValue={t.name}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value.trim() !== t.name)
                              a.change({ ...t, name: e.target.value.trim() })
                            renameTo('')
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur()
                            else if (e.key === 'Escape') {
                              e.currentTarget.value = t.name
                              e.currentTarget.blur()
                            }
                          }}
                        />
                      ) : (
                        <button
                          title={t.name}
                          data-pos={i}
                          className="ag-title"
                          onKeyDown={(e) => keyboard(e, t, i)}
                          onClick={() => (t.group ? a.fold(t.id) : a.edit(t))}
                        >
                          {t.name}
                        </button>
                      )}
                      {t.group && (
                        <button className="ag-count" title="Edit group" onClick={() => a.edit(t)}>
                          {r.count}
                        </button>
                      )}
                      {t.group && !sectionMode && !readOnly && (
                        <button
                          className="ag-quick"
                          aria-label={'Quick add under ' + t.name}
                          title="Add subtask"
                          onClick={() => adding(t.id)}
                        >
                          <Plus />
                        </button>
                      )}
                      {(r.late || r.conflict || r.over) && (
                        <button
                          className="ag-alert"
                          title={[
                            r.over ? 'Overallocated' : '',
                            r.late ? 'Past due' : '',
                            r.conflict ? 'Schedule conflict' : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          onClick={() => a.edit(t)}
                        >
                          <TriangleAlert />
                        </button>
                      )}
                    </div>
                    {fields.map((k, j) =>
                      sheet.cell(
                        i,
                        k,
                        j,
                        k === 'Owner' && t.owner ? <Avatar name={t.owner} /> : value(t, r, k, before),
                        value(t, r, k, before),
                      ),
                    )}
                  </div>
                  {quick === t.id && (
                    <form
                      className="ag-inline-add"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const name = String(new FormData(e.currentTarget).get('name')).trim()
                        if (!name) return
                        const task = {
                          id: 't' + crypto.randomUUID(),
                          parent: t.id,
                          name,
                          progress: 0,
                          start: today(),
                          duration: 1,
                        }
                        void a.insert(task).then((ok) => {
                          if (ok) {
                            adding('')
                            set({ fold: v.fold.filter((k) => k !== t.id) })
                          }
                        })
                      }}
                    >
                      <input
                        name="name"
                        autoFocus
                        required
                        maxLength={180}
                        aria-label="New subtask name"
                        placeholder="Subtask name"
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            adding('')
                          }
                        }}
                      />
                      <button className="ag-primary" disabled={busy}>
                        Add
                      </button>
                      <button type="button" onClick={() => adding('')}>
                        Cancel
                      </button>
                    </form>
                  )}
                  {!taskMode && (
                    <>
                      {focus && (
                        <span
                          className="ag-barname"
                          style={{
                            left: Math.max(vp.x + 10, start === undefined ? 10 : x(start) + w + 16),
                          }}
                        >
                          {t.name}
                        </span>
                      )}
                      {before && (
                        <span
                          className="ag-base"
                          title={'Baseline ' + iso(before[0]) + ' – ' + iso(before[1])}
                          style={{ left: x(before[0]), width: px * (before[1] - before[0] + 1) }}
                        />
                      )}
                      {start === undefined ? (
                        !t.group && (
                          <div
                            className="ag-unscheduled"
                            style={{ left: vp.x + left, width: vp.w - left }}
                            onPointerDown={(e) => drag(e, t, r, 'draw')}
                          >
                            {readOnly ? 'Unscheduled' : 'Drag to schedule'}
                          </div>
                        )
                      ) : t.group ? (
                        <button
                          className="ag-summary"
                          style={{ left: x(start), width: w }}
                          title={label}
                          onClick={() => a.edit(t)}
                        >
                          <i style={{ width: r.progress + '%' }} />
                        </button>
                      ) : off ? (
                        <button
                          className="ag-find"
                          aria-label={'Find ' + t.name}
                          style={{ left: x(start) > vp.x + vp.w ? vp.x + vp.w - 34 : vp.x + left + 4 }}
                          onClick={() => {
                            box.current!.scrollLeft = (start - min - 2) * px
                          }}
                        >
                          {x(start) > vp.x + vp.w ? '→' : '←'}
                        </button>
                      ) : (
                        <button
                          data-posbar={i}
                          {...hoverEvents(t.id)}
                          onClick={(e) => {
                            if (e.shiftKey) pin(pinned === t.id ? '' : t.id)
                          }}
                          aria-label={t.name + ' schedule'}
                          data-summary={label}
                          className={
                            (t.duration ? 'ag-bar' : 'ag-diamond') +
                            (draft?.task.id === t.id ? ' ag-drag' : '') +
                            (hot ? ' ag-critical' : '')
                          }
                          style={{
                            left: x(start) + (t.duration ? 1 : px / 2 - 7),
                            width: t.duration ? Math.max(4, w - 2) : 14,
                          }}
                          onKeyDown={(e) => keyboard(e, t, i, true)}
                          onDoubleClick={() => a.edit(t)}
                          onPointerDown={(e) => drag(e, t, r, 'move')}
                        >
                          {!!t.duration && (
                            <>
                              <i style={{ width: r.progress + '%' }} />
                              {w > 64 && <span>{r.duration}d</span>}
                              {w > 40 && <b>{r.progress === 100 ? <Check /> : r.progress + '%'}</b>}
                              {!readOnly && w > 21 && (
                                <>
                                  <em
                                    className="ag-resize"
                                    title="Resize start"
                                    onPointerDown={(e) => drag(e, t, r, 'start')}
                                  />
                                  <em
                                    className="ag-resize end"
                                    title="Resize finish"
                                    onPointerDown={(e) => drag(e, t, r, 'end')}
                                  />
                                  <em
                                    className="ag-progress"
                                    title="Adjust progress"
                                    style={{ left: r.progress + '%' }}
                                    onPointerDown={(e) => drag(e, t, r, 'progress')}
                                  />
                                </>
                              )}
                            </>
                          )}
                          {!readOnly && (
                            <em
                              title="Drag to link tasks"
                              className="ag-port"
                              onPointerDown={(e) => drag(e, t, r, 'link')}
                            />
                          )}
                        </button>
                      )}
                      {highlight === t.id && !draft && !off && start !== undefined && (
                        <div
                          className="ag-hoverzone"
                          data-side={cardBelow ? 'below' : 'above'}
                          {...hoverEvents(t.id)}
                          onKeyDown={(e) => {
                            if (e.key !== 'Escape') return
                            e.stopPropagation()
                            e.currentTarget
                              .closest('.ag-row')
                              ?.querySelector<HTMLElement>('[data-posbar]')
                              ?.focus({ preventScroll: true })
                            leave()
                          }}
                          style={{
                            left: clamp(
                              x(start),
                              vp.x + Math.min(left, vp.w - 258) + 4,
                              vp.x + vp.w - 254,
                            ),
                            top: cardBelow ? h - 2 : -113,
                          }}
                        >
                          <div className="ag-hovercard" role="group" aria-label={t.name + ' actions'}>
                            <strong>{t.name}</strong>
                            <span>
                              {short(start)} – {short(end)} · {r.duration}d · {r.progress}%
                            </span>
                            <span>
                              {t.owner || 'Unassigned'} · {r.slack ?? 0}d float
                            </span>
                            <div>
                              <button
                                onClick={() => {
                                  pin(pinned === t.id ? '' : t.id)
                                  leave()
                                }}
                              >
                                {pinned === t.id ? 'Clear trace' : 'Trace dependencies'}
                              </button>
                              <button
                                onClick={() => {
                                  leave()
                                  a.edit(t)
                                }}
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                      {draft?.task.id === t.id && start !== undefined && (
                        <span
                          className="ag-tip"
                          style={{
                            left: clamp(x(start), vp.x + 8, vp.x + vp.w - 304),
                            top: i * h - vp.y < 32 ? h : -27,
                            pointerEvents: 'none',
                          }}
                        >
                          {short(start)} – {short(end)} · {r.progress}%{' '}
                          {draft.label && ' · ' + draft.label}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )
            })}
            {!list.length && (
              <div className="ag-none">
                {busy ? (
                  <>
                    <span className="ag-spinner" />
                    Calculating schedule…
                  </>
                ) : project.tasks.length ? (
                  <>
                    <strong>No matching tasks</strong>
                    <button onClick={() => set({ search: '', filter: 'All tasks' })}>
                      Clear filters
                    </button>
                  </>
                ) : (
                  <>
                    <strong>Start your schedule</strong>
                    <span>Add a group to organize tasks or plan your first activity.</span>
                    {!sectionMode && !readOnly && (
                      <button className="ag-primary" onClick={() => a.add()}>
                        <Plus />
                        Add first task
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
