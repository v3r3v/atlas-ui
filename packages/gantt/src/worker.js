import { createScheduler } from './engine.js'
const calculate = createScheduler(true)
let current
self.onmessage = ({ data: { id, project, changes } }) => {
  try {
    const next = project || { ...current, tasks: current.tasks.slice() }
    if (!project) for (const [position, task] of changes) next.tasks[position] = task
    let delta
    const plan = calculate(next, (rows) => {
      if (!project) delta = rows
    })
    current = next
    self.postMessage({ id, plan: delta ? { ...plan, rows: delta } : plan, partial: !!delta })
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
