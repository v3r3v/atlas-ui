import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  day,
  iso,
  calendarTools,
  standard,
  allDays,
  schedule,
  capture,
  hierarchy,
  createScheduler,
} from '../packages/gantt/dist/index.js'
import { csv, parseCSV, pdf, workbook } from '../packages/gantt/dist/files.js'
const monday = day('2026-12-14')
const a = { id: 'a', name: 'First', start: monday, duration: 4, progress: 100 }
const b = { id: 'b', name: 'Second', start: monday - 8, duration: 2, progress: 50 }
const links = (type = 'FS', lag = 0) => [{ from: 'a', type, lag }]
const project = (tasks) => ({
  name: 'Plan',
  auto: true,
  calendar: allDays(),
  tasks,
  baselines: [],
  markers: [],
})
test('all four dependency types and positive and negative lag', () => {
  for (const [type, days] of [
    ['FS', 4],
    ['SS', 0],
    ['FF', 2],
    ['SF', -2],
  ]) {
    for (const lag of [-2, 0, 3]) {
      const plan = schedule(project([a, { ...b, links: links(type, lag) }]))
      assert.equal(plan.rows.get('b').start, monday + days + lag)
      assert.equal(plan.rows.get('a').slack, 0)
    }
  }
})
test('workday index skips weekends and holidays in both directions', () => {
  const c = calendarTools({ ...standard(), holidays: [monday + 7] })
  assert.equal(c.add(monday + 4, 1), monday + 8)
  assert.equal(c.add(monday + 8, -1), monday + 4)
  assert.equal(c.length(monday, monday + 8), 6)
  for (const n of [-4567, 0, 2333, monday, 25000]) assert.equal(c.date(c.index(n)), c.snap(n))
  assert.equal(iso(day('2028-02-29')), '2028-02-29')
  assert.throws(() => day('2027-02-29'))
})
test('working days, lag, auto and manual schedules, deadlines and float', () => {
  const p = project([
    a,
    { ...b, links: links('FS', 1), due: monday + 7, latest: monday + 7 },
    { ...b, id: 'c', start: monday },
  ])
  p.calendar = standard()
  const plan = schedule(p),
    r = plan.rows.get('b')
  assert.equal(r.start, monday + 7)
  assert.equal(r.end, monday + 8)
  assert.equal(r.slack, -1)
  assert.equal(r.late, true)
  assert.equal(r.conflict, true)
  assert.ok(plan.rows.get('c').slack > 0)
  assert.equal(
    schedule({ ...p, auto: false }).rows.get('b').start,
    calendarTools(p.calendar).snap(b.start),
  )
  assert.equal(schedule({ ...p, auto: false }).rows.get('b').conflict, true)
})
test('direct and indirect cycles, missing tasks, invalid calendar and nested groups', () => {
  assert.throws(
    () =>
      schedule(
        project([
          { ...a, links: [{ from: 'b', lag: 0, type: 'FS' }] },
          { ...b, links: links() },
        ]),
      ),
    /Circular/,
  )
  assert.throws(() => schedule(project([{ ...a, group: true, parent: 'a' }])), /itself/)
  assert.throws(() => schedule(project([{ ...b, links: links() }])), /predecessor/)
  assert.throws(() => schedule({ ...project([a]), calendar: { weekdays: [], holidays: [] } }))
  const p = project([
    { ...a, id: 'parent', group: true },
    { ...b, id: 'g', parent: 'parent', group: true },
    { ...a, parent: 'g' },
    { ...b, parent: 'g', links: links() },
  ])
  const plan = schedule(p)
  assert.equal(plan.rows.get('parent').progress, 75)
  assert.equal(plan.rows.get('parent').duration, 6)
  assert.equal(plan.rows.get('a').depth, 2)
  assert.equal(hierarchy(p.tasks, new Set(['parent'])).length, 1)
  assert.deepEqual(capture(plan, 'B').dates.a, [monday, monday + 3])
})
test('incremental forward pass only re-evaluates changed tasks and descendants', () => {
  const calc = createScheduler(),
    p = project([a, { ...b, links: links() }, { ...b, id: 'isolated' }])
  assert.equal(calc(p).recomputed, 3)
  const plan = calc({ ...p, tasks: [{ ...a, start: monday + 3 }, ...p.tasks.slice(1)] })
  assert.equal(plan.recomputed, 2)
  assert.equal(plan.rows.get('b').start, monday + 7)
})
test('allocation sweep respects partial assignments and adjacent dates', () => {
  const plan = schedule(
    project([
      { ...a, owner: 'Sam', allocation: 60 },
      { ...b, owner: 'Sam', start: monday + 2, allocation: 50 },
      { ...b, id: 'c', start: monday + 4, owner: 'Sam' },
    ]),
  )
  assert.equal(plan.overloaded, 2)
  assert.ok(!plan.rows.get('c').over)
})
test('zero duration milestones, unscheduled backlog and task constraints', () => {
  const p = project([
    a,
    { ...b, duration: 0, links: links() },
    { ...a, id: 'z', start: undefined },
    { ...a, id: 'm', earliest: monday + 8 },
  ])
  const plan = schedule(p)
  assert.equal(plan.rows.get('b').end, monday + 4)
  assert.equal(plan.rows.get('z').start, undefined)
  assert.equal(plan.rows.get('m').start, monday + 8)
})
test('a finish milestone is included in the visible date range without adding work', () => {
  const plan = schedule(project([a, { ...b, duration: 0, links: links() }]))
  assert.equal(plan.last, monday + 4)
  assert.equal(plan.duration, 4)
  assert.equal(plan.rows.get('b').slack, 0)
})
test('CSV multiline values and formula protection, workbook ZIP and PDF signatures', () => {
  const input = [['Name'], ['A,"B"\nC'], ['=cmd()']]
  assert.deepEqual(parseCSV(csv(input)), [input[0], input[1], ["'=cmd()"]])
  assert.deepEqual([...workbook(input).slice(0, 2)], [80, 75])
  const p = project([a, b])
  assert.match(pdf(p, schedule(p)), /^%PDF-1.4/)
})
