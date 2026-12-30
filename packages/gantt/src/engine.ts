import { calendarTools, today } from './dates.js'
import type { Task, Project, Link, Row, Plan } from './types.js'

function requireValue(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg)
}
const validDay = (n: unknown) => Number.isInteger(n) && Math.abs(n as number) < 100000
const text = (v: unknown, max = 180) => typeof v === 'string' && v.length <= max
const key = (s: string) =>
  text(s, 90) &&
  /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(s) &&
  !['constructor', 'prototype', 'toString'].includes(s)
const offset = (p: Task, t: Task, l: Link) =>
  (l.type[0] === 'F' ? p.duration : 0) - (l.type[1] === 'F' ? t.duration : 0) + l.lag

function validateProject(p: Project, known?: Map<string, Task>) {
  requireValue(
    p &&
      text(p.name) &&
      p.name.trim() &&
      Array.isArray(p.tasks) &&
      p.tasks.length <= 100000 &&
      typeof p.auto === 'boolean',
    'Invalid project or more than 100,000 tasks',
  )
  requireValue(
    p.calendar &&
      Array.isArray(p.calendar.weekdays) &&
      p.calendar.weekdays.length <= 7 &&
      Array.isArray(p.calendar.holidays) &&
      p.calendar.holidays.every(validDay),
    'Invalid calendar',
  )
  requireValue(
    Array.isArray(p.markers) &&
      p.markers.length <= 500 &&
      p.markers.every(
        (m) =>
          m &&
          text(m.name) &&
          validDay(m.day) &&
          (m.end === undefined || (validDay(m.end) && m.end >= m.day)),
      ),
    'Invalid timeline marker',
  )
  requireValue(
    Array.isArray(p.baselines) &&
      p.baselines.length <= 10 &&
      p.baselines.every(
        (b) =>
          b &&
          text(b.name) &&
          b.dates &&
          Object.entries(b.dates).every(
            ([id, pair]) => key(id) && Array.isArray(pair) && pair.length === 2 && pair.every(validDay),
          ),
      ),
    'Invalid baseline',
  )
  const tasks = new Map<string, Task>()
  for (const t of p.tasks) {
    if (t && known?.get(t.id) === t && !tasks.has(t.id)) {
      tasks.set(t.id, t)
      continue
    }
    requireValue(
      t && key(t.id) && !tasks.has(t.id) && text(t.name) && t.name.trim(),
      'Use unique IDs and nonempty task names',
    )
    requireValue(
      [t.start, t.actualStart, t.actualEnd, t.due, t.earliest, t.latest].every(
        (x) => x === undefined || validDay(x),
      ),
      'Invalid date in ' + t.name,
    )
    requireValue(
      Number.isInteger(t.duration) &&
        t.duration >= 0 &&
        t.duration <= 36500 &&
        Number.isFinite(t.progress) &&
        t.progress >= 0 &&
        t.progress <= 100,
      'Check duration and progress for ' + t.name,
    )
    requireValue(
      (t.group === undefined || typeof t.group === 'boolean') &&
        (t.parent === undefined || key(t.parent)) &&
        (t.color === undefined || Number.isInteger(t.color)) &&
        (t.owner === undefined || text(t.owner, 80)) &&
        (t.allocation === undefined ||
          (Number.isFinite(t.allocation) && t.allocation >= 0 && t.allocation <= 1000)),
      'Invalid assignment or group',
    )
    requireValue(
      !t.fields ||
        (typeof t.fields === 'object' &&
          !Array.isArray(t.fields) &&
          Object.keys(t.fields).length <= 32 &&
          Object.entries(t.fields).every(([k, v]) => k.trim() && text(k, 50) && text(v, 500))),
      'Invalid custom fields',
    )
    requireValue(
      t.actualStart === undefined || t.actualEnd === undefined || t.actualEnd >= t.actualStart,
      'Actual finish precedes start',
    )
    requireValue(
      t.links === undefined ||
        (Array.isArray(t.links) &&
          t.links.length <= 100 &&
          (!t.group || !t.links.length) &&
          new Set(t.links.map((l) => l.from)).size === t.links.length),
      'Use each predecessor once and link individual tasks',
    )
    tasks.set(t.id, t)
  }
  return tasks
}
type Graph = {
  order: string[]
  groups: string[]
  children: Map<string, string[]>
  out: Map<string, string[]>
  depth: Map<string, number>
}
function graph(tasks: Map<string, Task>): Graph {
  const degree = new Map<string, number>(),
    out = new Map<string, string[]>(),
    children = new Map<string, string[]>(),
    depth = new Map<string, number>()
  const order: string[] = [],
    roots: string[] = [],
    groups: string[] = []
  function append(map: Map<string, string[]>, id: string, child: string) {
    const list = map.get(id) || []
    list.push(child)
    map.set(id, list)
  }
  for (const t of tasks.values()) {
    if (t.parent) {
      requireValue(tasks.get(t.parent)?.group, 'Choose an existing parent group')
      append(children, t.parent, t.id)
    } else roots.push(t.id)
    if (t.group) continue
    const links = t.links || []
    degree.set(t.id, links.length)
    if (!links.length) order.push(t.id)
    for (const l of links) {
      const from = tasks.get(l.from)
      requireValue(
        from &&
          !from.group &&
          ['FS', 'SS', 'FF', 'SF'].includes(l.type) &&
          Number.isInteger(l.lag) &&
          Math.abs(l.lag) <= 36500,
        'Invalid predecessor or lag in ' + t.name,
      )
      append(out, l.from, t.id)
    }
  }
  for (let i = 0; i < roots.length; i++) {
    const t = tasks.get(roots[i])!
    depth.set(t.id, t.parent ? depth.get(t.parent)! + 1 : 0)
    if (t.group) groups.push(t.id)
    for (const c of children.get(t.id) || []) roots.push(c)
  }
  requireValue(roots.length === tasks.size, 'A group cannot contain itself')
  for (let i = 0; i < order.length; i++)
    for (const dest of out.get(order[i]) || []) {
      const n = degree.get(dest)! - 1
      degree.set(dest, n)
      if (n === 0) order.push(dest)
    }
  requireValue(order.length === degree.size, 'Circular dependency. Remove a link before saving.')
  return { order, groups, children, out, depth }
}
type Slot = { start: number; end: number; conflict: boolean }
type LoadIndex = Map<string, Map<number, number>>
type Prior = {
  g: Graph
  slots: Map<string, Slot>
  tasks: Map<string, Task>
  calendar: string
  project: Project
  plan: Plan
  first: number
  last: number
  loads?: LoadIndex
}

// Index short assignments by workday. Large spans use the event sweep without a per-day allocation.
function buildLoads(slots: Prior['slots'], tasks: Prior['tasks']) {
  const index: LoadIndex = new Map()
  let budget = 1000000
  for (const [id, s] of slots) {
    const t = tasks.get(id)!
    if (!t.owner || !t.duration) continue
    if ((budget -= t.duration) < 0) return
    let days = index.get(t.owner)
    if (!days) index.set(t.owner, (days = new Map()))
    for (let i = s.start; i < s.end; i++) days.set(i, (days.get(i) ?? 0) + (t.allocation ?? 100))
  }
  return index
}
function incremental(prev: Prior, p: Project, mutable: boolean) {
  const old = prev.project
  if (
    old.tasks.length !== p.tasks.length ||
    old.calendar !== p.calendar ||
    old.markers !== p.markers ||
    old.baselines !== p.baselines ||
    old.auto !== p.auto ||
    old.name !== p.name
  )
    return
  const edits = new Map<string, Task>()
  let timing = false
  for (let i = 0; i < p.tasks.length; i++) {
    const t = p.tasks[i],
      a = old.tasks[i]
    if (a === t) continue
    if (
      !t ||
      t.id !== a.id ||
      t.parent !== a.parent ||
      t.group ||
      a.group ||
      edits.size >= 500 ||
      JSON.stringify(t.links) !== JSON.stringify(a.links)
    )
      return
    if (
      t.start !== a.start ||
      t.duration !== a.duration ||
      t.earliest !== a.earliest ||
      t.latest !== a.latest ||
      a.owner !== t.owner ||
      a.allocation !== t.allocation
    )
      timing = true
    edits.set(t.id, t)
  }
  validateProject({ ...p, tasks: [...edits.values()], markers: [], baselines: [] })
  const task = (id: string) => edits.get(id) ?? prev.tasks.get(id)!
  const affected = new Set(edits.keys()),
    groups = new Set<string>()
  const rows = new Map<string, Row>(),
    slots = new Map<string, Slot>()
  const next = { ...prev.plan, recomputed: 0 }
  const cal = calendarTools(p.calendar)
  const deltas: LoadIndex = new Map()
  if (timing) {
    if (!prev.loads) return
    // A connected component can be scheduled independently as long as the project boundaries hold.
    for (const id of affected) {
      for (const child of prev.g.out.get(id) ?? []) affected.add(child)
      for (const l of task(id).links ?? []) affected.add(l.from)
      if (affected.size > 2048) return
    }
    const slice = [...affected].map((id) => ({ ...task(id), parent: undefined, owner: undefined }))
    if (slice.some((t) => t.start === undefined || !prev.slots.has(t.id))) return
    const local = createScheduler(false, prev.last)({ ...p, tasks: slice, markers: [], baselines: [] })
    const load = (t: Task, s: Slot, dir: number) => {
      if (!t.owner || !t.duration) return
      let days = deltas.get(t.owner)
      if (!days) deltas.set(t.owner, (days = new Map()))
      for (let i = s.start; i < s.end; i++) days.set(i, (days.get(i) ?? 0) + dir * (t.allocation ?? 100))
    }
    let budget = 50000
    for (const id of affected) {
      const t = task(id),
        before = prev.slots.get(id)!,
        oldRow = prev.plan.rows.get(id)!,
        r = local.rows.get(id)!
      const start = cal.index(r.start!),
        s = { start, end: start + t.duration, conflict: !!r.conflict }
      if ((budget -= t.duration + prev.tasks.get(id)!.duration) < 0) return
      if (
        start < prev.first ||
        s.end > prev.last ||
        r.end! > prev.plan.last ||
        (before.start === prev.first && start !== prev.first) ||
        (before.end === prev.last && s.end !== prev.last) ||
        (oldRow.end === prev.plan.last && r.end !== prev.plan.last)
      )
        return
      slots.set(id, s)
      load(prev.tasks.get(id)!, before, -1)
      load(t, s, 1)
      rows.set(id, { ...r, depth: oldRow.depth })
    }
    // Crossing capacity can change flags on tasks outside this component. Use the full sweep then.
    for (const [owner, days] of deltas)
      for (const [d, delta] of days) {
        const before = prev.loads.get(owner)?.get(d) ?? 0
        if (before > 100 !== before + delta > 100) return
      }
    for (const [id, s] of slots) {
      const t = task(id)
      if (!t.owner || !(t.allocation ?? 100)) continue
      for (let d = s.start; d < s.end; d++)
        if ((prev.loads.get(t.owner)?.get(d) ?? 0) > 100) {
          rows.get(id)!.over = true
          break
        }
    }
    next.recomputed = affected.size
  }
  for (const id of affected) {
    const t = task(id),
      before = prev.plan.rows.get(id)!
    if (!timing) {
      const r = { ...before, progress: t.progress }
      if (r.end !== undefined) r.late = t.due !== undefined && (t.actualEnd ?? r.end) > t.due
      rows.set(id, r)
    }
    const r = rows.get(id)!
    next.overloaded += Number(!!r.over) - Number(!!before.over)
    next.critical += Number((r.slack ?? 1) <= 0) - Number((before.slack ?? 1) <= 0)
    next.conflicts += Number(!!(r.late || r.conflict)) - Number(!!(before.late || before.conflict))
    let parent = t.parent
    while (parent && !groups.has(parent)) {
      groups.add(parent)
      parent = task(parent).parent
    }
  }
  for (const id of [...groups].sort((a, b) => prev.g.depth.get(b)! - prev.g.depth.get(a)!)) {
    const row = { ...prev.plan.rows.get(id)! }
    let sum = 0,
      first = Infinity,
      last = -Infinity
    for (const child of prev.g.children.get(id) ?? []) {
      const r = rows.get(child) ?? prev.plan.rows.get(child)!
      sum += r.progress * r.count
      if (r.start !== undefined) {
        first = Math.min(first, r.start)
        last = Math.max(last, r.end!)
      }
    }
    row.progress = Math.round(sum / (row.count || 1))
    if (first !== Infinity) {
      row.start = first
      row.end = last
      row.duration = cal.length(first, last)
    }
    rows.set(id, row)
  }
  // Publish only after every check succeeds.
  next.rows = mutable ? prev.plan.rows : new Map(prev.plan.rows)
  for (const [id, r] of rows) next.rows.set(id, r)
  for (const [id, s] of slots) prev.slots.set(id, s)
  for (const [id, t] of edits) prev.tasks.set(id, t)
  for (const [owner, days] of deltas) {
    let dest = prev.loads!.get(owner)
    if (!dest) prev.loads!.set(owner, (dest = new Map()))
    for (const [d, delta] of days) dest.set(d, (dest.get(d) ?? 0) + delta)
  }
  prev.project = p
  prev.plan = next
  return { next, rows }
}
// The worker keeps private mutable rows. Public callers receive immutable snapshots.
export function createScheduler(privateCache = false, horizon?: number) {
  let prior: Prior | undefined
  return (project: Project, publish?: (delta: Map<string, Row>) => void): Plan => {
    if (prior && project.tasks.length >= 800) {
      const partial = incremental(prior, project, privateCache)
      if (partial) {
        publish?.(partial.rows)
        return partial.next
      }
    }
    const tasks = validateProject(project, prior?.tasks)
    const cal = calendarTools(project.calendar),
      calendar = JSON.stringify([project.calendar, project.auto])
    const stable =
      !!prior &&
      prior.calendar === calendar &&
      prior.tasks.size === tasks.size &&
      project.tasks.every((t) => {
        const a = prior!.tasks.get(t.id)
        return (
          a === t ||
          (a &&
            a.parent === t.parent &&
            a.group === t.group &&
            JSON.stringify(a.links) === JSON.stringify(t.links))
        )
      })
    const g = stable ? prior!.g : graph(tasks)
    const dirty = new Set<string>()
    const slots = new Map<string, Slot>(),
      rows = new Map<string, Row>()
    let first = Infinity,
      last = -Infinity,
      lastDisplayed = -Infinity,
      conflicts = 0,
      critical = 0,
      overloaded = 0,
      recomputed = 0
    const capacity = new Map<string, Map<number, { id: string; change: number }[]>>()
    for (const id of g.order) {
      const t = tasks.get(id)!,
        a = prior?.tasks.get(id)
      let slot = prior?.slots.get(id)
      if (
        !stable ||
        dirty.has(id) ||
        !a ||
        a.start !== t.start ||
        a.duration !== t.duration ||
        a.earliest !== t.earliest ||
        a.latest !== t.latest
      ) {
        recomputed++
        for (const child of g.out.get(id) || []) dirty.add(child)
        slot = undefined
        if (t.start !== undefined) {
          let start = cal.index(Math.max(t.start, t.earliest ?? -Infinity)),
            conflict = false
          for (const l of t.links || []) {
            const pred = slots.get(l.from)
            if (!pred) {
              conflict = true
              continue
            }
            const bound = pred.start + offset(tasks.get(l.from)!, t, l)
            if (project.auto) start = Math.max(start, bound)
            else if (bound > start) conflict = true
          }
          slot = { start, end: start + t.duration, conflict }
        }
      }
      const row: Row = {
        id,
        progress: t.progress,
        depth: g.depth.get(id)!,
        count: 1,
        duration: t.duration,
      }
      rows.set(id, row)
      if (!slot) continue
      slots.set(id, slot)
      first = Math.min(first, slot.start)
      last = Math.max(last, slot.end)
      row.start = cal.date(slot.start)
      row.end = cal.date(Math.max(slot.start, slot.end - 1))
      lastDisplayed = Math.max(lastDisplayed, row.end)
      requireValue(validDay(row.start) && validDay(row.end), 'Schedule outside supported date range')
      row.conflict = slot.conflict || (t.latest !== undefined && row.end > t.latest)
      row.late = t.due !== undefined && (t.actualEnd ?? row.end) > t.due
      if (row.conflict || row.late) conflicts++
      if (t.owner && t.duration && (t.allocation ?? 100) > 0) {
        const events = capacity.get(t.owner) || new Map<number, { id: string; change: number }[]>(),
          change = t.allocation ?? 100
        if (!events.has(slot.start)) events.set(slot.start, [])
        if (!events.has(slot.end)) events.set(slot.end, [])
        events.get(slot.start)!.push({ id, change })
        events.get(slot.end)!.push({ id, change: -change })
        capacity.set(t.owner, events)
      }
    }
    const latest = new Map<string, number>()
    for (let i = g.order.length - 1; i >= 0; i--) {
      const id = g.order[i],
        slot = slots.get(id)
      if (!slot) continue
      const task = tasks.get(id)!,
        row = rows.get(id)!
      let value = Math.min(latest.get(id) ?? Infinity, (horizon ?? last) - task.duration)
      if (task.latest !== undefined)
        value = Math.min(value, cal.index(task.latest + 1) - Math.max(1, task.duration))
      row.slack = value - slot.start
      if (row.slack <= 0) critical++
      for (const l of task.links || [])
        latest.set(
          l.from,
          Math.min(latest.get(l.from) ?? Infinity, value - offset(tasks.get(l.from)!, task, l)),
        )
    }
    for (const events of capacity.values()) {
      const active = new Set<string>()
      let total = 0
      const warn = (id: string) => {
        const r = rows.get(id)!
        if (!r.over) {
          r.over = true
          overloaded++
        }
      }
      for (const day of [...events.keys()].sort((a, b) => a - b))
        for (const { id, change } of events.get(day)!.sort((a, b) => a.change - b.change)) {
          if (change < 0) active.delete(id)
          else {
            if (total <= 100 && total + change > 100) active.forEach(warn)
            active.add(id)
            if (total + change > 100) warn(id)
          }
          total += change
        }
    }
    for (let i = g.groups.length - 1; i >= 0; i--) {
      const id = g.groups[i],
        r: Row = { id, depth: g.depth.get(id)!, count: 0, progress: 0, duration: 0 }
      let sum = 0
      for (const child of g.children.get(id) || []) {
        const c = rows.get(child)!
        r.count += c.count
        sum += c.progress * c.count
        if (c.start !== undefined) {
          r.start = Math.min(r.start ?? Infinity, c.start)
          r.end = Math.max(r.end ?? -Infinity, c.end!)
        }
      }
      r.progress = Math.round(sum / (r.count || 1))
      if (r.start !== undefined) r.duration = cal.length(r.start, r.end!)
      rows.set(id, r)
    }
    const result = {
      rows,
      first: slots.size ? cal.date(first) : today(),
      last: slots.size ? lastDisplayed : today(),
      duration: slots.size ? last - first : 0,
      conflicts,
      critical,
      overloaded,
      recomputed,
    }
    prior = {
      tasks,
      g,
      calendar,
      slots,
      project,
      plan: result,
      first,
      last,
      loads: project.tasks.length >= 800 ? buildLoads(slots, tasks) : undefined,
    }
    return result
  }
}
export function schedule(p: Project) {
  return createScheduler()(p)
}
export function capture(plan: Plan, name: string) {
  const dates: Record<string, [number, number]> = {}
  for (const r of plan.rows.values()) if (r.start !== undefined) dates[r.id] = [r.start, r.end!]
  return { name, dates }
}
export function hierarchy(tasks: Task[], closed: Set<string>, match?: (t: Task) => boolean) {
  const byParent = new Map<string, Task[]>(),
    include = new Set<string>()
  for (const t of tasks) {
    const k = t.parent || ''
    if (!byParent.has(k)) byParent.set(k, [])
    byParent.get(k)!.push(t)
  }
  if (match) {
    const map = new Map(tasks.map((t) => [t.id, t]))
    for (const t of tasks)
      if (match(t)) {
        let item: Task | undefined = t
        while (item && !include.has(item.id)) {
          include.add(item.id)
          item = item.parent ? map.get(item.parent) : undefined
        }
      }
  }
  const stack = (byParent.get('') || []).slice().reverse(),
    visible: Task[] = []
  while (stack.length) {
    const t = stack.pop()!
    if (match && !include.has(t.id)) continue
    visible.push(t)
    if (!match && closed.has(t.id)) continue
    const children = byParent.get(t.id) || []
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
  }
  return visible
}
