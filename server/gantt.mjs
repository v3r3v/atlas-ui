import { connect, request } from './db.mjs'
import { check } from './query.mjs'
import { schedule } from '@v3r3v/gantt/engine'

function valid(layout) {
  const strings = (a, n) =>
    Array.isArray(a) && a.length <= n && a.every((s) => typeof s === 'string' && s.length <= 100)
  check(
    layout &&
      JSON.stringify(layout).length <= 250000 &&
      ['Day', 'Week', 'Month', 'Quarter', 'Year'].includes(layout.scale) &&
      strings(layout.columns, 48) &&
      strings(layout.fold, 5000) &&
      new Set(layout.columns).size === layout.columns.length &&
      ['critical', 'compact', 'showMarkers', 'showLinks'].every((k) => typeof layout[k] === 'boolean') &&
      Number.isFinite(layout.zoom) &&
      layout.zoom >= 0.5 &&
      layout.zoom <= 2.5 &&
      Number.isFinite(layout.grid) &&
      layout.grid >= 100 &&
      layout.grid < 10000 &&
      typeof layout.search === 'string' &&
      layout.search.length < 300 &&
      typeof layout.baseline === 'string' &&
      ['All tasks', 'Incomplete', 'Milestones', 'Critical', 'At risk', 'Backlog'].includes(
        layout.filter,
      ),
    'Invalid view',
  )
}
const edit = (u) => u.role === 'admin' || u.role === 'editor'
function verify(p) {
  try {
    schedule(p)
  } catch (e) {
    check(false, e.message || 'Invalid schedule', 400)
  }
}
const audit = async (tx, id, u, action, details) =>
  request(tx, [id, u.name, action, JSON.stringify(details)]).query(
    'INSERT dbo.AtlasGanttEvents(projectId,actor,action,details) VALUES(@atlas0,@atlas1,@atlas2,@atlas3)',
  )
const sqlRows = `DECLARE @delta TABLE(taskId nvarchar(90) COLLATE Latin1_General_100_BIN2 PRIMARY KEY,pos int,data nvarchar(max));
 INSERT @delta SELECT taskId,pos,data FROM OPENJSON(@atlas1)
 WITH(taskId nvarchar(90) '$.task.id',pos int '$.position',data nvarchar(max) '$.task' AS JSON);
 DELETE r FROM dbo.AtlasGanttTasks r JOIN OPENJSON(@atlas2) WITH(id nvarchar(90) '$') d ON d.id COLLATE Latin1_General_100_BIN2=r.taskId WHERE r.projectId=@atlas0;
 UPDATE r SET pos=d.pos,data=d.data FROM dbo.AtlasGanttTasks r JOIN @delta d ON d.taskId=r.taskId WHERE r.projectId=@atlas0;
 INSERT dbo.AtlasGanttTasks(projectId,taskId,pos,data)
 SELECT @atlas0,d.taskId,d.pos,d.data FROM @delta d WHERE NOT EXISTS(SELECT 1 FROM dbo.AtlasGanttTasks r WHERE r.projectId=@atlas0 AND r.taskId=d.taskId);`
async function persist(tx, user, record, body) {
  check(edit(user), 'Editing requires an editor account', 403)
  const { config, upsert, removed, revision } = body
  check(
    Number.isInteger(revision) && revision === (record?.revision ?? 0),
    'Someone changed this project. Refresh to load the latest schedule.',
    409,
  )
  check(
    config &&
      typeof config === 'object' &&
      !Array.isArray(config) &&
      Array.isArray(upsert) &&
      Array.isArray(removed) &&
      upsert.length <= 100000 &&
      removed.every((s) => typeof s === 'string') &&
      upsert.every((r) => r?.task && Number.isInteger(r.position)),
    'Invalid task batch',
  )
  const id = record?.projectId
  const previous = id
    ? (
        await request(tx, [id]).query(
          'SELECT pos,data FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 ORDER BY pos',
        )
      ).recordset
    : []
  const items = new Map(
    previous.map((r) => {
      const task = JSON.parse(r.data)
      return [task.id, { task, position: r.pos }]
    }),
  )
  const delta = []
  const seen = new Set()
  for (const key of removed) {
    check(items.has(key), 'Invalid removal')
    delta.push({ before: items.get(key).task })
    items.delete(key)
  }
  for (const r of upsert) {
    check(!seen.has(r.task.id), 'Duplicate ID')
    seen.add(r.task.id)
    const prev = items.get(r.task.id)
    if (!prev || JSON.stringify(prev.task) !== JSON.stringify(r.task))
      delta.push({ before: prev?.task, after: r.task })
    items.set(r.task.id, r)
  }
  const ordered = [...items.values()].sort((a, b) => a.position - b.position)
  check(
    ordered.every((r, i) => i === r.position),
    'Inconsistent task order',
  )
  verify({ ...config, tasks: ordered.map((r) => r.task) })
  const text = JSON.stringify(config)
  let projectId = id
  if (!id) {
    const inserted = await request(tx, [user.team, user.region, text]).query(
      'INSERT dbo.AtlasGanttProjects(team,region,revision,config) OUTPUT inserted.projectId VALUES(@atlas0,@atlas1,1,@atlas2)',
    )
    projectId = inserted.recordset[0].projectId
  } else {
    const result = await request(tx, [id, revision, text]).query(
      'UPDATE dbo.AtlasGanttProjects SET revision=revision+1, config=@atlas2 WHERE projectId=@atlas0 AND revision=@atlas1',
    )
    check(result.rowsAffected[0] === 1, 'Refresh to resolve a concurrent change', 409)
  }
  await request(tx, [projectId, JSON.stringify(upsert), JSON.stringify(removed)]).query(sqlRows)
  const changed = Object.keys(config).filter(
    (k) => !record || JSON.stringify(JSON.parse(record.config)[k]) !== JSON.stringify(config[k]),
  )
  await audit(tx, projectId, user, id ? 'Schedule updated' : 'Project created', {
    revision: revision + 1,
    changedSettings: changed,
    changedTasks: delta.length,
    orderUpdates: upsert.length,
    changes: delta.slice(0, 25),
  })
  return { revision: revision + 1 }
}
export async function gantt(user, path, body) {
  const db = await connect()
  const getProject = async (pool, lock = false) =>
    (
      await request(pool, [user.team, user.region]).query(
        'SELECT projectId,revision,config FROM dbo.AtlasGanttProjects ' +
          (lock ? 'WITH(UPDLOCK,HOLDLOCK) ' : '') +
          'WHERE team=@atlas0 AND region=@atlas1',
      )
    ).recordset[0]
  if (path === '/gantt/save') {
    const tx = db.transaction()
    await tx.begin()
    try {
      const result = await persist(tx, user, await getProject(tx, true), body)
      await tx.commit()
      return result
    } catch (e) {
      await tx.rollback().catch(() => {})
      throw e
    }
  }
  const rec = await getProject(db)
  if (path === '/gantt/open' && !rec) return { revision: 0 }
  check(rec, 'Create the team schedule first', 404)
  const id = rec.projectId
  if (path === '/gantt/open') return { revision: rec.revision, config: JSON.parse(rec.config) }
  if (path === '/gantt/page') {
    check(Number.isInteger(body.offset) && body.offset >= 0 && body.offset <= 100000)
    const rows = (
      await request(db, [id, body.offset]).query(
        'SELECT TOP(1000) data FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 AND pos>=@atlas1 ORDER BY pos',
      )
    ).recordset
    check(
      body.revision === (await getProject(db)).revision,
      'Project changed during loading. Refresh.',
      409,
    )
    return { tasks: rows.map((x) => JSON.parse(x.data)) }
  }
  if (path === '/gantt/history') {
    check(user.audit, 'Administrator access required', 403)
    const events = await request(db, [id]).query(
      'SELECT TOP 100 CONVERT(varchar(30),atUtc,126) AS [at],actor,action,details FROM dbo.AtlasGanttEvents WHERE projectId=@atlas0 ORDER BY eventId DESC',
    )
    return events.recordset.map((e) => ({ ...e, at: e.at + 'Z' }))
  }
  if (path === '/gantt/export') {
    check(user.export, 'Export denied', 403)
    check(['Excel', 'CSV', 'Print', 'PDF', 'template'].includes(body.format))
    await audit(db, id, user, 'Export requested', { format: body.format, revision: rec.revision })
    return { ok: true }
  }
  check(
    ['/gantt/views', '/gantt/views/save', '/gantt/views/remove'].includes(path),
    'Unknown Gantt action',
    404,
  )
  if (path !== '/gantt/views') {
    const tx = db.transaction()
    await tx.begin()
    try {
      if (path.endsWith('save')) {
        const { layout, name, shared } = body
        check(
          typeof shared === 'boolean' && (!shared || user.share),
          'Sharing requires an editor account',
          403,
        )
        check(typeof name === 'string' && name.trim() && name.length <= 60)
        valid(layout)
        await request(tx, [id, user.name, name, shared ? 1 : 0, JSON.stringify(layout)])
          .query(`UPDATE dbo.AtlasGanttViews WITH(UPDLOCK,HOLDLOCK) SET shared=@atlas3,layout=@atlas4 WHERE projectId=@atlas0 AND owner=@atlas1 AND name=@atlas2;
     IF @@ROWCOUNT=0 INSERT dbo.AtlasGanttViews(projectId,owner,name,shared,layout) VALUES(@atlas0,@atlas1,@atlas2,@atlas3,@atlas4)`)
        await audit(tx, id, user, 'View saved', { name, shared })
      } else {
        check(Number.isSafeInteger(body.id))
        const result = await request(tx, [id, user.name, body.id]).query(
          'DELETE dbo.AtlasGanttViews WHERE projectId=@atlas0 AND owner=@atlas1 AND viewId=@atlas2',
        )
        check(result.rowsAffected[0] === 1, 'Only the owner may remove a view', 403)
        await audit(tx, id, user, 'View removed', { id: body.id })
      }
      await tx.commit()
    } catch (e) {
      await tx.rollback().catch(() => {})
      throw e
    }
  }
  const list = await request(db, [id, user.name]).query(
    'SELECT viewId AS id,name,owner,shared,layout FROM dbo.AtlasGanttViews WHERE projectId=@atlas0 AND (owner=@atlas1 OR shared=1) ORDER BY viewId',
  )
  return list.recordset.map((r) => ({ ...r, mine: r.owner === user.name, layout: JSON.parse(r.layout) }))
}
