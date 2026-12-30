import { demo, scopeKey } from './policy.mjs'
import sql from 'mssql/msnodesqlv8.js'
import { plan, validateChanges, check } from './query.mjs'
let pending
export async function connect() {
  if (!pending) {
    const pool = new sql.ConnectionPool({
      connectionString:
        process.env.ATLAS_SQL_CONNECTION ||
        'Driver={ODBC Driver 18 for SQL Server};Server=localhost;Database=AtlasTableDemo;Trusted_Connection=Yes;Encrypt=Yes;TrustServerCertificate=Yes;',
      pool: { max: 8, min: 0, idleTimeoutMillis: 30000 },
      requestTimeout: 90000,
    })
    pool.on('error', (e) => console.error('SQL Server pool', e.message))
    pending = pool.connect().catch((e) => {
      pending = null
      throw e
    })
  }
  return pending
}
export async function close() {
  const p = await pending
  pending = null
  await p?.close()
}
export function request(pool, args) {
  const r = pool.request()
  args.forEach((value, index) =>
    r.input(
      'atlas' + index,
      typeof value === 'string'
        ? sql.NVarChar(value.length > 500 ? sql.MAX : 500)
        : Number.isInteger(value) && Math.abs(value) < 2147483647
          ? sql.Int
          : sql.Decimal(24, 4),
      value,
    ),
  )
  return r
}
const cache = new Map()
const underway = new Map()
let epoch = 0
export async function read(q, signal, user = demo, mode = 'query') {
  const start = performance.now()
  const { page, totals, groupSQL, args, distinct, cursorKey } = plan(q, user)
  const pool = await connect()
  const fetch = async (text, cancellable = true) => {
    const r = request(pool, args)
    const abort = () => r.cancel()
    signal?.throwIfAborted()
    if (cancellable) signal?.addEventListener('abort', abort, { once: true })
    try {
      return (await r.query(text)).recordset
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  }
  if (mode === 'values') {
    check(distinct)
    const values = (await fetch(distinct)).map((row) => String(row.item))
    return { values: values.slice(0, 150), more: values.length > 150 }
  }
  async function aggregate() {
    const key = JSON.stringify([epoch, scopeKey(user), totals, groupSQL, args])
    const cached = cache.get(key)
    if (cached?.expires > Date.now()) return cached.value
    if (underway.has(key)) return underway.get(key)
    const version = epoch
    const promise = Promise.all([fetch(totals, false), groupSQL ? fetch(groupSQL, false) : undefined])
      .then(([[summary], groups]) => {
        check(
          !groups || groups.length <= 500,
          'More than 500 groups. Add a filter or group by another column.',
        )
        const value = {
          total: Number(summary.count),
          totals: summary,
          groups: groups?.map((g) => ({ key: String(g.key), count: Number(g.count), totals: g })),
        }
        if (cache.size >= 80) cache.delete(cache.keys().next().value)
        if (epoch === version) cache.set(key, { value, expires: Date.now() + 15000 })
        return value
      })
      .finally(() => underway.delete(key))
    underway.set(key, promise)
    return promise
  }
  if (mode === 'summary') return aggregate()
  const [rows, summary] = await Promise.all([fetch(page), mode === 'page' ? { total: -1 } : aggregate()])
  const last = rows.at(-1)
  const cursor =
    cursorKey && last
      ? { id: last.id, key: cursorKey === 'sortKey' ? last._rank : last[cursorKey] }
      : undefined
  for (const row of rows) delete row._rank
  return { rows, ...summary, cursor, ms: Math.round(performance.now() - start), engine: 'SQL Server' }
}

export async function audit(db, user, action, entries) {
  const r = request(db, [user.name, action, JSON.stringify(entries)])
  await r.query(`INSERT INTO dbo.AtlasAudit(actor,action,orderId,detail)
 SELECT @atlas0,@atlas1,orderId,detail FROM OPENJSON(@atlas2)
 WITH (orderId int '$.id', detail nvarchar(max) '$.detail' AS JSON)`)
}

const patchTypes = {
  customer: 'nvarchar(90)',
  product: 'nvarchar(90)',
  quantity: 'int',
  price: 'decimal(12,2)',
  status: 'nvarchar(20)',
  region: 'nvarchar(50)',
  owner: 'nvarchar(60)',
  notes: 'nvarchar(400)',
}
// Stage a bound JSON array as one SQL rowset. Both the write and its audit trail
// roll back on any permission, validation, concurrency or logging failure.
export async function write(changes, user = demo) {
  validateChanges(changes)
  const keys = [...new Set(changes.flatMap((c) => Object.keys(c.patch)))]
  check(
    keys.every((k) => user.write.includes(k)),
    'This field is read-only',
    403,
  )
  const pool = await connect()
  const tx = new sql.Transaction(pool)
  await tx.begin()
  try {
    const types = keys.map((k) => '[' + k + '] ' + patchTypes[k] + " '$.patch." + k + "'").join(',')
    const sets = keys.map((k) => '[' + k + ']=COALESCE(c.[' + k + '],o.[' + k + '])').join(',')
    const before = keys.map((k) => 'deleted.[' + k + '] AS [' + k + ']').join(',')
    const r = request(tx, [JSON.stringify(changes), user.region])
    const { recordset } = await r.query(`UPDATE o SET ${sets},revision=o.revision+1
 OUTPUT inserted.id,inserted.revision,${before}
 FROM dbo.AtlasOrders o JOIN OPENJSON(@atlas0) WITH(id int,revision int,${types}) c
 ON o.id=c.id AND o.revision=c.revision
 WHERE @atlas1=N'' OR o.region=@atlas1`)
    check(
      recordset.length === changes.length,
      'Data changed or is unavailable. Refresh before retrying.',
      409,
    )
    const byId = new Map(changes.map((c) => [c.id, c]))
    await audit(
      tx,
      user,
      'edit',
      recordset.map(({ id, revision, ...old }) => {
        const patch = byId.get(id).patch
        return {
          id,
          detail: {
            revision,
            before: Object.fromEntries(Object.keys(patch).map((k) => [k, old[k]])),
            after: patch,
          },
        }
      }),
    )
    await tx.commit()
    epoch++
    cache.clear()
    return recordset.map(({ id, revision }) => ({ id, revision }))
  } catch (e) {
    await tx.rollback().catch(() => {})
    throw e
  }
}
export async function move({ id, target, group, revision }, user = demo) {
  check(user.move && (!group || user.write.includes(group.field)), 'Move not permitted', 403)
  check(Number.isInteger(id) && Number.isInteger(revision) && id !== target)
  check((Number.isInteger(target) && target > 0) || (target === null && group))
  const patch = {}
  if (group) {
    check(
      ['customer', 'status', 'region', 'owner', 'product'].includes(group.field),
      'This grouping cannot be edited',
    )
    patch[group.field] = group.value
    validateChanges([{ id, revision, patch }])
  }
  const pool = await connect()
  const tx = new sql.Transaction(pool)
  await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  try {
    const args = [id, revision]
    let update = ''
    if (target !== null) {
      args.push(target)
      update = 'manualOrder=@rank,'
    }
    const set = group ? '[' + group.field + ']=@atlas' + args.length + ',' : ''
    if (group) args.push(group.value)
    const rank =
      target === null
        ? ''
        : `
 DECLARE @src bigint=(SELECT sortKey FROM dbo.AtlasOrders WHERE id=@atlas0);
 DECLARE @dst bigint=(SELECT sortKey FROM dbo.AtlasOrders WHERE id=@atlas2);
 IF @src IS NULL OR @dst IS NULL THROW 51000,'Row not found',1;
 DECLARE @edge bigint;
 IF @src < @dst SELECT TOP 1 @edge=sortKey FROM dbo.AtlasOrders WHERE sortKey>@dst ORDER BY sortKey;
 ELSE SELECT TOP 1 @edge=sortKey FROM dbo.AtlasOrders WHERE sortKey<@dst ORDER BY sortKey DESC;
 SET @edge=ISNULL(@edge,@dst+CASE WHEN @src<@dst THEN 2000000000 ELSE -2000000000 END);
 IF ABS(@edge-@dst)<2 THROW 51001,'Rebalance required',1;
 DECLARE @rank bigint=@dst+(@edge-@dst)/2;
 `
    const out = await request(tx, args).query(
      rank +
        'UPDATE dbo.AtlasOrders SET ' +
        update +
        set +
        ' revision=revision+1 OUTPUT inserted.id,inserted.revision' +
        (group ? ',deleted.[' + group.field + '] AS prior' : '') +
        ' WHERE id=@atlas0 AND revision=@atlas1',
    )
    check(out.recordset.length === 1, 'This row has changed. Refresh and try again.', 409)
    await audit(tx, user, 'move', [
      { id, detail: { target, group, revision: revision + 1, prior: out.recordset[0].prior } },
    ])
    await tx.commit()
    epoch++
    cache.clear()
    return { id, revision: out.recordset[0].revision }
  } catch (e) {
    await tx.rollback().catch(() => {})
    if (e.number === 51001)
      check(false, 'No free position here. Choose another row or rebalance ranks.', 409)
    throw e
  }
}
