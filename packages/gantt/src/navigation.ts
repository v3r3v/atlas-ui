import { hierarchy, schedule } from './engine.js'
import type { Project, Task, Plan, Layout } from './types.js'
import { calendarTools } from './dates.js'

type Tree = {
  tasks: Task[]
  ordered: Task[]
  positions: Map<string, number>
  out: Map<string, string[]>
  lookup: { names?: string[]; wordCache: Map<string, Set<string>> }
}
function buildTree(tasks: Task[], prior?: Tree): Tree {
  if (prior && tasks.length === prior.tasks.length) {
    const changed: Task[] = []
    let resetSearch = false,
      stable = true
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i],
        prev = prior.tasks[i]
      if (t === prev) continue
      if (
        t.id !== prev.id ||
        t.parent !== prev.parent ||
        t.group !== prev.group ||
        t.links !== prev.links
      ) {
        stable = false
        break
      }
      if (t.name !== prev.name || t.owner !== prev.owner) resetSearch = true
      changed.push(t)
    }
    if (stable) {
      const ordered = prior.ordered.slice()
      for (const t of changed) ordered[prior.positions.get(t.id)!] = t
      return { ...prior, tasks, ordered, lookup: resetSearch ? { wordCache: new Map() } : prior.lookup }
    }
  }
  const positions = new Map<string, number>(),
    out = new Map<string, string[]>()
  const ordered = hierarchy(tasks, new Set())
  for (let i = 0; i < ordered.length; i++) {
    const t = ordered[i]
    positions.set(t.id, i)
    for (const l of t.links ?? []) {
      if (!out.has(l.from)) out.set(l.from, [])
      out.get(l.from)!.push(t.id)
    }
  }
  return { tasks, positions, out, ordered, lookup: { wordCache: new Map() } }
}

// Keep the tree, successor graph and search cache across ordinary date and progress edits.
export function taskIndex(tasks: Task[], prior?: Tree) {
  const tree = buildTree(tasks, prior)
  const { ordered, positions, out, lookup } = tree
  const byId = { get: (id: string) => ordered[positions.get(id) ?? -1] as Task | undefined }
  const { wordCache } = lookup
  function matches(q: string) {
    const names = (lookup.names ??= ordered.map((t) => [t.id, t.name, t.owner].join(' ').toLowerCase()))
    if (!wordCache.has(q)) {
      const found = new Set<string>()
      names.forEach((name, i) => {
        if (name.includes(q)) found.add(ordered[i].id)
      })
      if (wordCache.size >= 6) wordCache.delete(wordCache.keys().next().value!)
      wordCache.set(q, found)
    }
    return wordCache.get(q)!
  }
  function view(plan: Plan, fold: string[], filter: Layout['filter'], search: string) {
    const q = search.toLowerCase().trim(),
      closed = new Set(fold)
    if (!q && !closed.size && filter === 'All tasks') return ordered
    const found = q ? matches(q) : undefined,
      groups = new Set<string>(),
      keep = new Set<string>()
    const filtered = !!q || filter !== 'All tasks'
    if (filtered)
      for (const t of ordered) {
        const match = !found || found.has(t.id) || !!(t.parent && groups.has(t.parent))
        if (!match) continue
        if (t.group && q) groups.add(t.id)
        const r = plan.rows.get(t.id)
        if (!r) continue
        const accept =
          filter === 'All tasks' ||
          (!t.group &&
            ((filter === 'Critical' && (r.slack ?? 1) <= 0) ||
              (filter === 'At risk' && (r.over || r.late || r.conflict)) ||
              (filter === 'Milestones' && !t.duration) ||
              (filter === 'Backlog' && t.start === undefined) ||
              (filter === 'Incomplete' && r.progress < 100)))
        if (accept) {
          let current: Task | undefined = t
          while (current && !keep.has(current.id)) {
            keep.add(current.id)
            current = current.parent ? byId.get(current.parent) : undefined
          }
        }
      }
    const hidden = new Set<string>()
    return ordered.filter((t) => {
      if (t.parent && (hidden.has(t.parent) || closed.has(t.parent))) {
        if (t.group) hidden.add(t.id)
        return false
      }
      return !filtered || keep.has(t.id)
    })
  }
  function trace(id: string) {
    const up = new Set([id]),
      down = new Set([id])
    for (const key of up) for (const l of byId.get(key)?.links ?? []) up.add(l.from)
    for (const key of down) for (const dest of out.get(key) ?? []) down.add(dest)
    return { up, down, all: new Set([...up, ...down]) }
  }
  function connected(ids: Iterable<string>, limit = 3000) {
    const all = new Set(ids)
    for (const id of all) {
      if (all.size > limit) return
      for (const l of byId.get(id)?.links ?? []) all.add(l.from)
      for (const c of out.get(id) ?? []) all.add(c)
    }
    return all
  }
  return { tree, byId, out, ordered, trace, view, connected }
}
export type TaskIndex = ReturnType<typeof taskIndex>
export function movedTasks(
  p: Project,
  plan: Plan,
  index: TaskIndex,
  selected: Set<string>,
  original: Task,
  task: Task,
) {
  const changes = new Map([[task.id, task]])
  if (!selected.has(original.id) || original.start === undefined || task.start === undefined)
    return changes
  const cal = calendarTools(p.calendar),
    delta = cal.index(task.start) - cal.index(plan.rows.get(task.id)!.start!)
  for (const id of selected) {
    const item = index.byId.get(id),
      start = plan.rows.get(id)?.start
    if (id !== task.id && item && !item.group && start !== undefined)
      changes.set(id, { ...item, start: cal.add(start, delta) })
  }
  return changes
}

export function impact(p: Project, plan: Plan, index: TaskIndex, edits: Map<string, Task>) {
  const subset = p.tasks.length <= 800 ? null : index.connected(edits.keys())
  if (!subset && p.tasks.length > 800) return { label: 'Large dependency chain · recalculate on drop' }
  const tasks = subset
    ? [...subset].map((id) => ({ ...(edits.get(id) ?? index.byId.get(id)!), parent: undefined }))
    : p.tasks.map((x) => edits.get(x.id) ?? x)
  const next = schedule({ ...p, tasks, baselines: [], markers: [] })
  let count = 0,
    milestones = 0,
    late = 0
  for (const t of tasks) {
    if (t.group) continue
    const r = next.rows.get(t.id)!,
      before = plan.rows.get(t.id)!
    if (r.start !== before.start || r.end !== before.end) {
      if (!t.duration) milestones++
      else count++
    }
    if ((r.late || r.conflict) && !before.late && !before.conflict) late++
  }
  return {
    plan: next,
    label:
      count +
      ' task' +
      (count === 1 ? '' : 's') +
      ' · ' +
      milestones +
      ' milestone' +
      (milestones === 1 ? '' : 's') +
      (late ? ' · ' + late + ' at risk' : ''),
  }
}
