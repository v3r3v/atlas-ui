// Opt-in integration checks against the private synthetic database only.
import assert from 'node:assert/strict'
import { read, write, close, move, connect } from '../server/db.mjs'
if (process.env.ATLAS_SQL_CONNECTION)
  throw Error('Integration tests only run against the default synthetic database.')
try {
  const pool = await connect()
  assert.equal((await pool.request().query('select DB_NAME() AS db')).recordset[0].db, 'AtlasTableDemo')
  const start = await read({ limit: 100 })
  assert.equal(start.total, 1000000)
  const last = await read({ offset: 999900, limit: 100 })
  assert.equal(last.rows.length, 100)
  console.log('First/last 100 of 1M, ms', start.ms, last.ms)
  const picked = await read({ distinct: 'status', term: 'Pend' }, undefined, undefined, 'values')
  assert.deepEqual(picked.values, ['Pending'])
  const q = {
    sort: [{ id: 'quantity', desc: true }],
    selections: { status: ['Pending', 'Delivered'] },
    limit: 100,
  }
  const block = await read(q, undefined, undefined, 'page')
  const next = await read({ ...q, after: block.cursor, offset: 100 }, undefined, undefined, 'page')
  assert.deepEqual(next.rows, (await read({ ...q, offset: 100 }, undefined, undefined, 'page')).rows)
  assert.ok(next.rows.every((row) => q.selections.status.includes(row.status)))
  assert.equal(new Set([...block.rows, ...next.rows].map((r) => r.id)).size, 200)
  console.log('Distinct values, multi-select and cursor pagination OK')
  const filter = await read({
    search: 'Pine & Field',
    filters: [{ field: 'quantity', op: 'gte', value: '10' }],
    sort: [{ id: 'amount', desc: true }],
    group: 'region',
  })
  assert.ok(filter.rows.every((r) => r.customer === 'Pine & Field' && r.quantity >= 10))
  assert.equal(
    filter.groups.reduce((n, g) => n + g.count, 0),
    filter.total,
  )
  assert.ok(filter.rows[0].amount >= filter.rows.at(-1).amount)
  console.log('Filter, sorting and group totals across', filter.total, 'matches, ms', filter.ms)
  const one = async (id) => (await read({ search: String(id), limit: 1 })).rows[0]
  const a = await one(847114),
    b = await one(847115)
  const change = (row, value) => ({ id: row.id, revision: row.revision, patch: { notes: value } })
  await assert.rejects(
    write([change(a, 'should roll back'), { ...change(b, 'stale'), revision: b.revision + 100 }]),
    (err) => err.status === 409,
  )
  assert.equal((await one(a.id)).notes, a.notes)
  const [out] = await write([change(a, 'Transaction test')])
  assert.equal((await one(a.id)).notes, 'Transaction test')
  await write([change(out, a.notes)])
  console.log('Optimistic concurrency, atomic rollback, write and restoration OK')
  const originals = (await read({ offset: 910000, limit: 500 }, undefined, undefined, 'page')).rows
  const batch = await write(originals.map((row) => change(row, 'Batch verification ' + row.id)))
  try {
    assert.equal(batch.length, 500)
    assert.equal((await one(originals.at(-1).id)).notes, 'Batch verification ' + originals.at(-1).id)
  } finally {
    const previous = new Map(originals.map((row) => [row.id, row.notes]))
    await write(batch.map((row) => change(row, previous.get(row.id))))
  }
  assert.equal((await one(originals.at(-1).id)).notes, originals.at(-1).notes)
  console.log('500 edits in one batch and restoration OK')
  const test = await one(957113)
  const target = await one(957114)
  const seq = async () =>
    (await read({ filters: [{ field: 'id', op: 'gte', value: '957113' }], limit: 2 })).rows.map(
      (r) => r.id,
    )
  if ((await seq()).join() === test.id + ',' + target.id) {
    const moved = await move({
      id: test.id,
      revision: test.revision,
      target: target.id,
      group: { field: 'status', value: 'Processing' },
    })
    try {
      assert.deepEqual(await seq(), [target.id, test.id])
      assert.equal((await one(test.id)).status, 'Processing')
    } finally {
      await move({ ...moved, target: target.id, group: { field: 'status', value: test.status } })
    }
    assert.deepEqual(await seq(), [test.id, target.id])
    console.log('Persistent SQL order and cross-group move OK')
  }
} finally {
  await close()
}
