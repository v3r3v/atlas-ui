import { audit, connect, request } from './db.mjs'
import { check, plan } from './query.mjs'

function validateView(v, u) {
  check(
    v &&
      typeof v.name === 'string' &&
      v.name.trim() &&
      v.name.length <= 40 &&
      JSON.stringify(v).length < 50000,
  )
  check(!v.pinned || (Array.isArray(v.pinned.left) && Array.isArray(v.pinned.right)))
  check(!v.sizes || (typeof v.sizes === 'object' && !Array.isArray(v.sizes)))
  check(!v.group || typeof v.group === 'string')
  check(['bands', 'totals'].every((k) => v[k] === undefined || typeof v[k] === 'boolean'))
  check(v.limit === undefined || [25, 50, 100, 200, 500].includes(v.limit))
  const field = (k) => u.read.includes(k)
  for (const list of [v.order, v.hidden, v.pinned?.left, v.pinned?.right]) {
    if (list !== undefined)
      check(Array.isArray(list) && list.every(field) && new Set(list).size === list.length)
  }
  check(!v.order || v.order.length === u.read.length)
  check(!v.hidden || v.hidden.length < u.read.length)
  check(!v.pinned?.left?.some((k) => v.pinned?.right?.includes(k)))
  if (v.sizes)
    for (const [key, n] of Object.entries(v.sizes))
      check(field(key) && typeof n === 'number' && n > 0 && n <= 4096)
  check(!v.mode || ['Pages', 'Virtual scroll', 'Spreadsheet'].includes(v.mode))
  check(!v.style || ['Default', 'Dense', 'Bordered', 'Borderless', 'Card', 'Striped'].includes(v.style))
  check(
    !v.rules ||
      (Array.isArray(v.rules) &&
        v.rules.length <= 12 &&
        v.rules.every(
          (r) =>
            r &&
            field(r.field) &&
            typeof r.value === 'string' &&
            ['mint', 'amber', 'rose', 'blue'].includes(r.tone),
        )),
  )
  if (v.rules?.length) plan({ filters: v.rules }, u)
  check(
    v.filters === undefined ||
      (Array.isArray(v.filters) && v.filters.every((f) => f && typeof f === 'object')),
  )
  plan(v, u)
  const allowed = [
    'name',
    'limit',
    'order',
    'hidden',
    'pinned',
    'sizes',
    'mode',
    'style',
    'rules',
    'search',
    'sort',
    'group',
    'selections',
    'filters',
    'logic',
    'bands',
    'totals',
  ]
  check(Object.keys(v).every((k) => allowed.includes(k)))
}
export async function views(user, path, body) {
  const db = await connect()
  if (path !== '/views') {
    const tx = db.transaction()
    await tx.begin()
    try {
      if (path === '/views/save') {
        const { view, shared } = body
        check(typeof shared === 'boolean' && (!shared || user.share), 'Cannot share views', 403)
        validateView(view, user)
        const args = [user.name, user.team, view.name, shared ? 1 : 0, JSON.stringify(view)]
        await request(tx, args)
          .query(`UPDATE dbo.AtlasViews WITH(UPDLOCK,SERIALIZABLE) SET shared=@atlas3,config=@atlas4 WHERE owner=@atlas0 AND team=@atlas1 AND name=@atlas2;
       IF @@ROWCOUNT=0 INSERT dbo.AtlasViews(owner,team,name,shared,config) VALUES(@atlas0,@atlas1,@atlas2,@atlas3,@atlas4)`)
        await audit(tx, user, 'save view', [{ detail: { name: view.name, shared } }])
      } else {
        check(Number.isSafeInteger(body.id))
        const result = await request(tx, [user.name, user.team, body.id]).query(
          'DELETE dbo.AtlasViews OUTPUT deleted.viewId WHERE owner=@atlas0 AND team=@atlas1 AND viewId=@atlas2',
        )
        check(result.recordset.length === 1, 'Only the owner may remove a view', 403)
        await audit(tx, user, 'remove view', [{ detail: { id: body.id } }])
      }
      await tx.commit()
    } catch (e) {
      await tx.rollback().catch(() => {})
      throw e
    }
  }
  const rows = (
    await request(db, [user.name, user.team]).query(
      'SELECT viewId AS id,owner,shared,config FROM dbo.AtlasViews WHERE team=@atlas1 AND (owner=@atlas0 OR shared=1) ORDER BY viewId',
    )
  ).recordset
  return rows.flatMap(({ config, ...row }) => {
    const view = JSON.parse(config)
    try {
      // A layout may be shared with a colleague who sees fewer fields.
      if (view.order) {
        view.order = view.order.filter((k) => user.read.includes(k))
        const extra = user.read.filter((k) => !view.order.includes(k))
        view.order.push(...extra)
        view.hidden = [...new Set([...(view.hidden || []), ...extra])]
      }
      if (view.hidden) view.hidden = view.hidden.filter((k) => user.read.includes(k))
      if (view.sizes)
        view.sizes = Object.fromEntries(
          Object.entries(view.sizes).filter(([k]) => user.read.includes(k)),
        )
      if (view.pinned)
        for (const side of ['left', 'right'])
          view.pinned[side] = view.pinned[side].filter((k) => user.read.includes(k))
      validateView(view, user)
    } catch {
      return []
    }
    return [{ ...row, view, mine: row.owner === user.name }]
  })
}
export async function history(user, id) {
  check(user.audit, 'Audit access required', 403)
  check(id === undefined || Number.isInteger(id))
  const rows = (
    await request(await connect(), id ? [id] : []).query(
      'SELECT TOP (100) eventId AS id,CONVERT(varchar(30),atUtc,126) AS [at],actor,action,orderId,detail FROM dbo.AtlasAudit ' +
        (id ? 'WHERE orderId=@atlas0 ' : '') +
        'ORDER BY eventId DESC',
    )
  ).recordset
  return rows.map((r) => ({ ...r, at: r.at + 'Z', detail: JSON.parse(r.detail) }))
}
