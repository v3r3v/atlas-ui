import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memorySource, toCSV } from '../packages/advanced-table/dist/source.js'
import { parseValue } from '../packages/advanced-table/dist/edit.js'
import { plan, validateChanges } from '../server/query.mjs'
import { setupSQL } from '../server/seed.mjs'
import { readFileSync } from 'node:fs'

const rows = ['North', 'South', 'North'].map((region, i) => ({
  id: i + 1,
  revision: 1,
  region,
  units: i + 1,
}))
const query = { offset: 0, limit: 1, search: '', filters: [], logic: 'and', sort: [] }
const source = () => memorySource(rows, { sum: ['units'] })
test('group aggregates include rows beyond the page', async () => {
  const result = await source().query({ ...query, group: 'region', sort: [{ id: 'units', desc: true }] })
  assert.equal(result.total, 3)
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].id, 3)
  assert.deepEqual(result.totals, { units: 6 })
  assert.deepEqual(result.groups[0], { key: 'North', count: 2, totals: { units: 4 } })
})
test('OR filters are scoped to the requested group', async () => {
  const filters = [
    { field: 'units', op: 'lt', value: '2' },
    { field: 'units', op: 'gt', value: '2' },
  ]
  const s = source()
  assert.equal((await s.query({ ...query, filters })).total, 0)
  assert.equal((await s.query({ ...query, filters, logic: 'or' })).total, 2)
  assert.equal(
    (await s.query({ ...query, filters, logic: 'or', scope: { field: 'region', value: 'South' } }))
      .total,
    0,
  )
})
test('a stale row cancels the entire local batch', async () => {
  const s = source()
  const edit = { id: 1, revision: 1, patch: { units: 5 } }
  await assert.rejects(s.update([edit, { ...edit, id: 2, revision: 0 }]))
  assert.deepEqual((await s.query(query)).rows[0], rows[0])
  assert.equal((await s.update([edit]))[0].revision, 2)
  await assert.rejects(s.update([edit]))
})
test('group moves preserve position and manual moves advance revisions', async () => {
  const s = source()
  await s.move(1, null, { field: 'region', value: 'East' }, 1)
  assert.equal((await s.query(query)).rows[0].region, 'East')
  await assert.rejects(s.move(1, 3, undefined, 1))
  await s.move(1, 3, undefined, 2)
  assert.deepEqual(
    (await s.query({ ...query, limit: 3 })).rows.map((r) => r.id),
    [2, 3, 1],
  )
})
test('CSV quotes line breaks and neutralizes formula-like text', () => {
  assert.equal(
    toCSV([{ name: ' =1+1', notes: 'a"b\nc', units: -2 }], ['name', 'notes', 'units']),
    '\ufeff"name","notes","units"\r\n"\' =1+1","a""b\nc","-2"',
  )
})
test('editing enforces field types, custom rules and options', () => {
  const f = {
    type: 'number',
    editable: true,
    label: 'Units',
    validate: (v) => (v < 0 ? 'Negative' : undefined),
  }
  assert.equal(parseValue(f, '1.5', {}), 1.5)
  for (const v of ['', '  ', '-1', 'Infinity', 'abc']) assert.throws(() => parseValue(f, v, {}))
  assert.throws(() => parseValue({ ...f, editable: false }, '2', {}))
  assert.throws(() => parseValue({ editable: true, options: ['East'], label: 'Region' }, 'West', {}))
})
test('the query builder binds search text, escapes LIKE and includes a stable tie-breaker', () => {
  const q = plan({ search: "O'Brien_100%", sort: [{ id: 'price', desc: true }], offset: 20000 })
  assert.deepEqual(q.args, ["%O'Brien~_100~%%"])
  assert.ok(!q.page.includes("O'Brien"))
  assert.match(q.page, /ORDER BY \[price\] DESC, id ASC/)
  assert.match(q.page, /OFFSET 20000 ROWS/)
  assert.ok(!q.base.includes('OFFSET'))
})
test('the API rejects unknown keys, bad limits and invalid writes', () => {
  for (const input of [
    { offset: -1 },
    { limit: 501 },
    { group: 'notes' },
    { sort: [{ id: 'hidden' }] },
    { filters: [{ field: 'quantity', op: 'contains', value: '1' }] },
  ])
    assert.throws(() => plan(input))
  const edit = { id: 1, revision: 0, patch: { quantity: 1, price: 1.95 } }
  assert.deepEqual(validateChanges([edit]), [edit])
  for (const patch of [
    { price: 1.005 },
    { revision: 2 },
    { quantity: 0 },
    { status: 'Unknown' },
    { amount: 50 },
    { customer: ' ' },
  ])
    assert.throws(() => validateChanges([{ ...edit, patch }]))
  assert.throws(() => validateChanges([edit, edit]))
})
test('checked-in database setup matches the generator', () => {
  const read = (p) => readFileSync(p, 'utf8').replaceAll('\r\n', '\n').trimEnd()
  assert.equal(
    read('server/setup.sql'),
    setupSQL() +
      '\n' +
      read('server/order.sql') +
      '\n' +
      read('server/enterprise.sql') +
      '\n' +
      read('server/gantt.sql'),
  )
})
test('value filtering and distinct search cover the whole dataset', async () => {
  const s = source()
  const selected = { ...query, selections: { region: ['North'] } }
  assert.equal((await s.query(selected)).total, 2)
  assert.deepEqual(await s.distinct(selected, 'units', '', new AbortController().signal), {
    values: ['1', '3'],
    more: false,
  })
})
test('numeric fill repeats patterns and rejects edits outside the loaded range', async () => {
  const { fillRows, rangeStats, toneFor } = await import('../packages/advanced-table/dist/Sheet.js')
  const fields = [{ key: 'units', label: 'Units', editable: true, type: 'number' }]
  const bounds = { top: 0, bottom: 1, left: 0, right: 0 }
  assert.equal(fillRows(bounds, 2, fields, (i) => rows[i])[0].patch.units, 1)
  assert.throws(() => fillRows(bounds, 3, fields, (i) => rows[i]), /loaded/)
  assert.match(
    rangeStats(bounds, fields, (i) => rows[i]),
    /Sum 3.*Avg 1.5/,
  )
  assert.equal(
    toneFor(rows[0], 'units', [{ field: 'units', op: 'gte', value: '1', tone: 'mint' }]),
    'mint',
  )
})
test('only permitted columns participate in prefix and full text search', async () => {
  const { identity } = await import('../server/policy.mjs')
  const viewer = identity('a', 'viewer', 'Sales', 'Japan')
  const text = plan({ search: 'Blue*' }, viewer, { fullText: true })
  assert.match(text.page, /CONTAINS/)
  assert.deepEqual(text.args, ['Japan', '"Blue*"'])
  assert.doesNotMatch(text.page, /owner|notes|price|amount/)
  const fallback = plan({ search: 'Blue*' }, viewer, { fullText: false })
  assert.match(fallback.page, /LIKE/)
  assert.deepEqual(fallback.args, ['Japan', 'Blue%'])
  assert.throws(() => plan({ selections: { owner: ['name'] } }, viewer))
  assert.throws(() => plan({}, viewer, { exportIds: [0] }))
  assert.match(plan({}, viewer, { exportIds: [1, 2] }).base, /OPENJSON/)
})
test('unsupported criteria and malformed batch items fail validation', () => {
  assert.throws(
    () => validateChanges([null]),
    (e) => e.status === 400,
  )
  assert.throws(
    () => plan({ filters: [null] }),
    (e) => e.status === 400,
  )
  assert.throws(
    () => plan({ sort: [null] }),
    (e) => e.status === 400,
  )
  assert.throws(
    () => plan({ selections: { customer: Array(501).fill('a') } }),
    (e) => e.status === 400,
  )
})
