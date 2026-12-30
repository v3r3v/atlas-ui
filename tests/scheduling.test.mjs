import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  schedule,
  createScheduler,
  standard,
  day,
  availability,
  level,
} from '../packages/gantt/dist/index.js'
import { patchTask } from '../packages/gantt/dist/cells.js'
import { taskIndex, impact, movedTasks } from '../packages/gantt/dist/navigation.js'
import { exampleG } from '../apps/playground/projects.ts'

test('incremental and full scheduling agree through edits, errors, calendar and graph changes', () => {
  let project = exampleG(4)
  const recalc = createScheduler()
  const first = recalc(project)
  const frozen = structuredClone(first)
  const check = () => {
    const plan = recalc(project),
      expected = schedule(project)
    assert.deepEqual({ ...plan, recomputed: 0 }, { ...expected, recomputed: 0 })
    assert.deepEqual(first, frozen)
    return plan
  }
  const edit = (i, patch) => {
    const tasks = project.tasks.slice()
    tasks[i] = { ...tasks[i], ...patch }
    project = { ...project, tasks }
    return check()
  }
  assert.equal(edit(2, { progress: 75 }).recomputed, 0)
  edit(2, { due: project.tasks[2].start - 1, actualEnd: project.tasks[2].start + 3 })
  edit(2, { start: project.tasks[2].start + 2 })
  edit(3, { duration: 4 })
  edit(3, { owner: 'Pat', allocation: 60 })
  edit(3, { allocation: 0 })
  edit(3, { latest: project.tasks[3].start })
  edit(5, { fields: { label: 'Private' }, name: 'Review' })
  const valid = project
  assert.throws(() => edit(6, { progress: 101 }), /progress/)
  project = valid
  check()
  edit(6, { links: [] })
  project = { ...project, calendar: standard() }
  check()
  edit(7, { owner: undefined, allocation: 100 })
  edit(9, { start: undefined })
  edit(9, { progress: 15 })
  edit(1, { duration: 140 })
})

test('indexed search preserves ancestor paths, group folding and trace directions', () => {
  const p = exampleG(0),
    index = taskIndex(p.tasks),
    plan = schedule(p)
  assert.equal(index.view(plan, [], 'All tasks', 'Research & strategy').length, 6)
  assert.equal(index.view(plan, ['phase0'], 'All tasks', 'positioning').length, 1)
  assert.deepEqual(
    index.view(plan, [], 'All tasks', 'positioning').map((t) => t.id),
    ['phase0', 'phase0-2'],
  )
  const updated = p.tasks.slice()
  updated[1] = { ...updated[1], progress: 35 }
  const refreshed = taskIndex(updated, index.tree)
  assert.equal(refreshed.tree.positions, index.tree.positions)
  assert.equal(refreshed.byId.get('phase0-0').progress, 35)
  assert.equal(index.byId.get('phase0-0').progress, 100)
  assert.equal(refreshed.view(plan, [], 'All tasks', 'positioning').length, 2)
  const renamed = updated.slice()
  renamed[3] = { ...renamed[3], name: 'Define goals' }
  assert.equal(taskIndex(renamed, refreshed.tree).view(plan, [], 'All tasks', 'positioning').length, 0)
  const trace = index.trace('phase0-2')
  assert.equal(trace.up.size, 3)
  assert.equal(trace.down.size, 3)
  const t = p.tasks[1]
  const next = movedTasks(p, plan, index, new Set([t.id, 'phase1-0']), t, { ...t, start: t.start + 2 })
  assert.equal(next.size, 2)
  const preview = impact(p, plan, index, next)
  assert.match(preview.label, /task/)
  assert.equal(preview.plan.rows.get(t.id).start, t.start + 2)
})

test('range editing handles percentages, custom fields, workdays and validation', () => {
  const p = exampleG(3)
  p.calendar = standard()
  const t = { id: 'r', name: 'Review', start: day('2027-02-05'), duration: 1, progress: 0 }
  p.tasks.push(t)
  const r = schedule(p).rows.get(t.id)
  const changed = patchTask(p, t, r, {
    Owner: 'Lee',
    Load: '50%',
    Progress: '60%',
    Finish: '2027-02-08',
    Priority: 'Low',
  })
  assert.equal(changed.duration, 2)
  assert.equal(changed.progress, 60)
  assert.equal(changed.allocation, 50)
  assert.equal(changed.fields.Priority, 'Low')
  assert.equal(t.progress, 0)
  assert.throws(() => patchTask(p, t, r, { Progress: '101' }), /between/)
  assert.throws(() => patchTask(p, t, r, { Finish: '2027-02-07' }), /working day/)
  assert.throws(() => patchTask(p, { ...t, group: true }, r, { Owner: 'Chris' }), /Group/)
})

test('guided leveling respects working days, allocation limits and latest finish', () => {
  const p = exampleG(3)
  p.calendar = standard()
  const fri = day('2027-02-05'),
    mon = day('2027-02-08')
  const t = {
    id: 'a',
    name: 'Review',
    start: fri,
    duration: 1,
    progress: 0,
    owner: 'Lee',
    allocation: 70,
  }
  p.tasks = [t, { ...t, id: 'b', allocation: 35 }, { ...t, id: 'c', owner: 'Dana', start: mon }]
  const plan = schedule(p)
  assert.equal(plan.overloaded, 2)
  const free = availability(p, plan)
  assert.equal(free.slot(t, 'Lee'), mon)
  assert.equal(free.slot({ ...t, latest: fri }, 'Lee'), undefined)
  assert.deepEqual(free.suggested(t), ['Dana'])
  assert.equal(level(p, plan, t.id, 'Dana').after.overloaded, 0)
  const proposal = level(p, plan, t.id)
  assert.equal(proposal.after.overloaded, 0)
  assert.equal(proposal.project.tasks[0].start, mon)
  assert.equal(p.tasks[0].start, fri)
})
