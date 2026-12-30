import { calendarTools } from './dates.js'
import { schedule } from './engine.js'
import type { Project, Plan, Task } from './types.js'

// Workday intervals, indexed per person. Find a gap without expanding a long project into daily cells.
export function availability(p: Project, plan: Plan) {
  const cal = calendarTools(p.calendar)
  type Booking = { id: string; start: number; end: number; load: number }
  const bookings = new Map<string, Booking[]>()
  for (const t of p.tasks) {
    if (t.group || !t.owner) continue
    if (!bookings.has(t.owner)) bookings.set(t.owner, [])
    const start = plan.rows.get(t.id)?.start
    if (!t.duration || start === undefined) continue
    const n = cal.index(start)
    bookings.get(t.owner)!.push({ id: t.id, start: n, end: n + t.duration, load: t.allocation ?? 100 })
  }
  function slot(t: Task, owner: string) {
    const r = plan.rows.get(t.id)
    if (r?.start === undefined || !t.duration || (t.allocation ?? 100) > 100) return
    const origin = cal.index(r.start)
    const events = new Map<number, number>()
    for (const b of bookings.get(owner) ?? []) {
      if (b.id === t.id || b.end <= origin) continue
      const a = Math.max(b.start, origin)
      events.set(a, (events.get(a) ?? 0) + b.load)
      events.set(b.end, (events.get(b.end) ?? 0) - b.load)
    }
    let best = origin,
      load = 0,
      last = origin
    for (const [when, delta] of [...events].sort(([a], [b]) => a - b)) {
      if (load + (t.allocation ?? 100) > 100 && when > last) best = when
      if (when >= best + t.duration) break
      load += delta
      last = when
    }
    const d = cal.date(best)
    if (t.latest !== undefined && cal.add(d, t.duration - 1) > t.latest) return
    return d
  }
  const suggested = (t: Task) =>
    [...bookings.keys()]
      .filter((owner) => owner !== t.owner && slot(t, owner) === plan.rows.get(t.id)?.start)
      .slice(0, 5)
  return { slot, suggested }
}
export function level(p: Project, plan: Plan, id: string, owner?: string) {
  const t = p.tasks.find((t) => t.id === id)!
  const start = owner ? plan.rows.get(id)?.start : availability(p, plan).slot(t, t.owner!)
  if (start === undefined)
    throw Error('No open slot within these constraints. Try splitting the allocation.')
  const proposal = {
    ...p,
    tasks: p.tasks.map((x) => (x.id === id ? { ...t, start, owner: owner ?? t.owner } : x)),
  }
  const after = schedule(proposal)
  const changes = proposal.tasks.filter(
    (x) => !x.group && plan.rows.get(x.id)?.start !== after.rows.get(x.id)?.start,
  )
  return { project: proposal, after, changes }
}
