import { createScheduler } from './engine.js'
const calculate = createScheduler()
let current, previous
const same = (a, b) =>
  a &&
  a.start === b.start &&
  a.end === b.end &&
  a.late === b.late &&
  a.over === b.over &&
  a.slack === b.slack &&
  a.count === b.count &&
  a.conflict === b.conflict &&
  a.depth === b.depth &&
  a.duration === b.duration &&
  a.progress === b.progress
self.onmessage = ({ data: { id, project, changes } }) => {
  try {
    const next = project || { ...current, tasks: current.tasks.map((t) => changes.get(t.id) || t) }
    const plan = calculate(next)
    let delta
    if (!project && previous) {
      delta = new Map()
      for (const [key, r] of plan.rows) if (!same(previous.get(key), r)) delta.set(key, r)
    }
    current = next
    previous = plan.rows
    self.postMessage({ id, plan: delta ? { ...plan, rows: delta } : plan, partial: !!delta })
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
