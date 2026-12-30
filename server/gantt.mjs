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
      (layout.timelineOnly === undefined || typeof layout.timelineOnly === 'boolean') &&
      layout.zoom >= 0.05 &&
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
    return schedule(p)
  } catch (e) {
    check(false, e.message || 'Invalid schedule', 400)
  }
}
// Connected components include complete groups and both ends of every dependency.
// A section is independently schedulable. The full server plan still validates shared resources.
function sections(tasks) {
  const roots = new Map(tasks.map((t) => [t.id, t.id]))
  function root(id) {
    let k = id
    while (roots.get(k) !== k) k = roots.get(k)
    while (id !== k) {
      const next = roots.get(id)
      roots.set(id, k)
      id = next
    }
    return k
  }
  for (const t of tasks) if (t.parent) roots.set(root(t.id), root(t.parent))
  for (const t of tasks) for (const l of t.links || []) roots.set(root(t.id), root(l.from))
  for (const id of roots.keys()) roots.set(id, root(id))
  return roots
}
function stats(tasks, plan) {
  const leaf = tasks.filter((t) => !t.group)
  return {
    count: leaf.length,
    progress: leaf.reduce((n, t) => n + t.progress, 0),
    first: plan.first,
    last: plan.last,
    overloaded: plan.overloaded,
    conflicts: plan.conflicts,
    critical: plan.critical,
  }
}
// Optional upgrade for previously saved schedules. Write only derived metadata and
// recheck the revision under lock so a concurrent edit always takes precedence.
export async function indexSchedules(db, team, region) {
  const old = (
    await request(db, [team, region]).query(
      'SELECT projectId,revision,config FROM dbo.AtlasGanttProjects WHERE stats IS NULL AND team=@atlas0 AND region=@atlas1',
    )
  ).recordset
  let indexed = 0
  for (const { projectId, revision, config } of old) {
    const tasks = (
      await request(db, [projectId]).query(
        'SELECT data FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 ORDER BY pos',
      )
    ).recordset.map((r) => JSON.parse(r.data))
    const plan = verify({ ...JSON.parse(config), tasks })
    const mapping = Array.from(sections(tasks), ([id, sectionKey]) => ({ id, sectionKey }))
    const tx = db.transaction()
    await tx.begin()
    try {
      const result = await request(tx, [
        projectId,
        revision,
        JSON.stringify(stats(tasks, plan)),
        JSON.stringify(mapping),
      ]).query(`
       UPDATE dbo.AtlasGanttProjects SET stats=@atlas2 WHERE projectId=@atlas0 AND revision=@atlas1 AND stats IS NULL;
       IF @@ROWCOUNT=1
         UPDATE r SET sectionKey=d.sectionKey FROM dbo.AtlasGanttTasks r
         JOIN OPENJSON(@atlas3) WITH (id nvarchar(90) '$.id',sectionKey nvarchar(90) '$.sectionKey') d
         ON r.taskId=d.id COLLATE Latin1_General_100_BIN2 WHERE r.projectId=@atlas0;`)
      await tx.commit()
      indexed += result.rowsAffected[0]
    } catch (e) {
      await tx.rollback().catch(() => {})
      throw e
    }
  }
  return indexed
}
const audit = async (tx, id, u, action, details) =>
  request(tx, [id, u.name, action, JSON.stringify(details)]).query(
    'INSERT dbo.AtlasGanttEvents(projectId,actor,action,details) VALUES(@atlas0,@atlas1,@atlas2,@atlas3)',
  )
const sqlRows = `DECLARE @delta TABLE(taskId nvarchar(90) COLLATE Latin1_General_100_BIN2 PRIMARY KEY,pos int,data nvarchar(max),sectionKey nvarchar(90));
 INSERT @delta SELECT taskId,pos,data,sectionKey FROM OPENJSON(@atlas1)
 WITH(taskId nvarchar(90) '$.task.id',pos int '$.position',data nvarchar(max) '$.task' AS JSON,sectionKey nvarchar(90) '$.sectionKey');
 DELETE r FROM dbo.AtlasGanttTasks r JOIN OPENJSON(@atlas2) WITH(id nvarchar(90) '$') d ON d.id COLLATE Latin1_General_100_BIN2=r.taskId WHERE r.projectId=@atlas0;
 UPDATE r SET pos=d.pos,data=d.data,sectionKey=d.sectionKey FROM dbo.AtlasGanttTasks r JOIN @delta d ON d.taskId=r.taskId WHERE r.projectId=@atlas0;
 INSERT dbo.AtlasGanttTasks(projectId,taskId,pos,data,sectionKey)
 SELECT @atlas0,d.taskId,d.pos,d.data,d.sectionKey FROM @delta d WHERE NOT EXISTS(SELECT 1 FROM dbo.AtlasGanttTasks r WHERE r.projectId=@atlas0 AND r.taskId=d.taskId);`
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
  // Pure metadata changes have no scheduling effects. Validate and write only touched rows.
  if (
    id &&
    upsert.length > 0 &&
    upsert.length <= 500 &&
    !removed.length &&
    record.stats &&
    JSON.stringify(config) === record.config
  ) {
    const old = (
      await request(tx, [id, JSON.stringify(upsert.map((u) => u.task.id))]).query(`
      SELECT pos,data,sectionKey FROM dbo.AtlasGanttTasks r JOIN OPENJSON(@atlas1) WITH (id nvarchar(90) '$') d
      ON r.taskId=d.id COLLATE Latin1_General_100_BIN2 WHERE r.projectId=@atlas0`)
    ).recordset
    const prev = new Map(old.map((r) => [JSON.parse(r.data).id, r]))
    const metadata = ['name', 'fields', 'color', 'progress', 'actualStart']
    if (
      prev.size === upsert.length &&
      upsert.every((u) => {
        const row = prev.get(u.task.id)
        if (!row || row.pos !== u.position || row.sectionKey == null) return false
        const before = JSON.parse(row.data)
        return [...new Set([...Object.keys(before), ...Object.keys(u.task)])].every(
          (k) => metadata.includes(k) || JSON.stringify(before[k]) === JSON.stringify(u.task[k]),
        )
      })
    ) {
      verify({
        ...config,
        baselines: [],
        markers: [],
        tasks: upsert.map(({ task }) => ({ ...task, parent: undefined, links: [] })),
      })
      const summary = JSON.parse(record.stats)
      const changes = upsert.map((u) => {
        const row = prev.get(u.task.id),
          before = JSON.parse(row.data)
        if (!before.group) summary.progress += u.task.progress - before.progress
        u.sectionKey = row.sectionKey
        return { before, after: u.task }
      })
      await request(tx, [id, JSON.stringify(upsert), '[]']).query(sqlRows)
      await request(tx, [id, JSON.stringify(summary)]).query(
        'UPDATE dbo.AtlasGanttProjects SET revision=revision+1,stats=@atlas1 WHERE projectId=@atlas0',
      )
      await audit(tx, id, user, 'Schedule updated', {
        revision: revision + 1,
        changedTasks: changes.length,
        changes: changes.slice(0, 25),
      })
      return { revision: revision + 1 }
    }
  }
  const previous = id
    ? (
        await request(tx, [id]).query(
          'SELECT pos,data,sectionKey FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 ORDER BY pos',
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
  const tasks = ordered.map((r) => r.task)
  const plan = verify({ ...config, tasks })
  const buckets = sections(tasks)
  const summary = JSON.stringify(stats(tasks, plan))
  for (const u of upsert) u.sectionKey = buckets.get(u.task.id)
  for (const r of previous) {
    const t = JSON.parse(r.data)
    if (!seen.has(t.id) && items.has(t.id) && buckets.get(t.id) !== r.sectionKey)
      upsert.push({ ...items.get(t.id), sectionKey: buckets.get(t.id) })
  }
  const text = JSON.stringify(config)
  let projectId = id
  if (!id) {
    const inserted = await request(tx, [
      user.team,
      user.region,
      text,
      body.projectKey ?? 'main',
      summary,
    ]).query(
      'INSERT dbo.AtlasGanttProjects(team,region,revision,config,projectKey,stats) OUTPUT inserted.projectId VALUES(@atlas0,@atlas1,1,@atlas2,@atlas3,@atlas4)',
    )
    projectId = inserted.recordset[0].projectId
  } else {
    const result = await request(tx, [id, revision, text, summary]).query(
      'UPDATE dbo.AtlasGanttProjects SET revision=revision+1, config=@atlas2,stats=@atlas3 WHERE projectId=@atlas0 AND revision=@atlas1',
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
  const projectKey = body.projectKey ?? 'main'
  check(
    typeof projectKey === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(projectKey),
    'Invalid project key',
  )
  if (path === '/gantt/portfolio') {
    const result = await request(db, [user.team, user.region]).query(
      "SELECT projectKey,revision,JSON_VALUE(config,'$.name') AS name,stats FROM dbo.AtlasGanttProjects WHERE team=@atlas0 AND region=@atlas1 ORDER BY projectId",
    )
    return result.recordset.map((r) => ({ ...r, stats: r.stats ? JSON.parse(r.stats) : null }))
  }
  const getProject = async (pool, lock = false) =>
    (
      await request(pool, [user.team, user.region, projectKey]).query(
        'SELECT projectId,revision,config,stats FROM dbo.AtlasGanttProjects ' +
          (lock ? 'WITH(UPDLOCK,HOLDLOCK) ' : '') +
          'WHERE team=@atlas0 AND region=@atlas1 AND projectKey=@atlas2',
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
  if (path === '/gantt/sections') {
    check(body.revision === rec.revision, 'Refresh before opening a section', 409)
    const result = await request(db, [id])
      .query(`SELECT r.sectionKey, JSON_VALUE(r.data,'$.name') AS name,s.total
      FROM (SELECT sectionKey,COUNT(*) AS total,MIN(pos) AS seq FROM dbo.AtlasGanttTasks
      WHERE projectId=@atlas0 AND sectionKey IS NOT NULL GROUP BY sectionKey) s
      JOIN dbo.AtlasGanttTasks r ON r.projectId=@atlas0 AND r.taskId=s.sectionKey ORDER BY s.seq`)
    return result.recordset
  }
  if (path === '/gantt/page') {
    check(Number.isInteger(body.offset) && body.offset >= 0 && body.offset <= 100000)
    const section = body.section
    check(section === undefined || (typeof section === 'string' && section.length <= 90))
    const rows = (
      await request(db, section ? [id, body.offset, section] : [id, body.offset]).query(
        section
          ? 'SELECT pos,data FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 AND sectionKey=@atlas2 ORDER BY pos OFFSET @atlas1 ROWS FETCH NEXT 1000 ROWS ONLY'
          : 'SELECT TOP(1000) pos,data FROM dbo.AtlasGanttTasks WHERE projectId=@atlas0 AND pos>=@atlas1 ORDER BY pos',
      )
    ).recordset
    check(
      body.revision === (await getProject(db)).revision,
      'Project changed during loading. Refresh.',
      409,
    )
    return { tasks: rows.map((x) => JSON.parse(x.data)), positions: rows.map((x) => x.pos) }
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
