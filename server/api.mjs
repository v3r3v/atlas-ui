import { authenticate } from './auth.mjs'
import { views, history } from './workspace.mjs'
import { demo } from './policy.mjs'
import { read, write, move, request, connect, audit } from './db.mjs'
import { plan, check } from './query.mjs'
const quote = (value) => {
  let v = String(value ?? '')
  if (typeof value === 'string' && /^\s*[=+@-]/.test(v)) v = "'" + v
  return '"' + v.replaceAll('"', '""') + '"'
}
async function download(q, res, user) {
  check(user.export, 'Export denied', 403)
  const columns = user.read
  const { base, args } = plan(q, user, { exportIds: q.ids })
  const selected = q.columns || columns
  check(
    Array.isArray(selected) &&
      selected.length > 0 &&
      selected.length <= columns.length &&
      selected.every((k) => columns.includes(k)),
  )
  const db = await connect()
  await audit(db, user, 'request export', [
    { detail: { columns: selected, scope: q.ids ? 'selection' : 'matches', count: q.ids?.length } },
  ])
  const r = request(db, args)
  r.stream = true
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="orders.csv"',
    'Cache-Control': 'no-store',
  })
  res.write('\ufeff' + selected.map(quote).join(',') + '\r\n')
  res.on('close', () => {
    if (!res.writableEnded) r.cancel()
  })
  res.on('drain', () => r.resume())
  r.on('row', (row) => {
    if (!res.write(selected.map((k) => quote(row[k])).join(',') + '\r\n')) r.pause()
  })
  r.on('error', (err) => {
    console.error(err.message)
    res.destroy()
  })
  r.on('done', () => res.end())
  await r.query(base)
}
export async function handle(req, res, { origin, playground = false } = {}) {
  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) controller.abort()
  })
  const reply = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  try {
    const path = req.url.split('?')[0]
    check(req.method === 'POST', 'Use POST', 405)
    const trusted = playground ? 'http://' + req.headers.host : origin
    check(
      trusted &&
        (!playground || /^127\.0\.0\.1:\d+$/.test(req.headers.host)) &&
        (req.headers.origin === trusted || (playground && !req.headers.origin)),
      'Invalid origin',
      403,
    )
    const form = path === '/export'
    check(
      req.headers['content-type']?.startsWith(
        form ? 'application/x-www-form-urlencoded' : 'application/json',
      ),
      'Unsupported request type',
      415,
    )
    if (form) check(req.headers.origin === trusted, 'Local export only', 403)
    let text = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      text += chunk
      check(text.length <= (path === '/gantt/save' ? 48000000 : 2000000), 'Request too large', 413)
    }
    let body
    try {
      body = JSON.parse(form ? new URLSearchParams(text).get('query') : text)
    } catch {
      check(false, 'Invalid JSON')
    }
    check(body && typeof body === 'object')
    const user = playground ? demo : await authenticate(req, res, path, body, trusted)
    if (path === '/session' || path === '/login' || path === '/logout')
      return reply({ user, playground })
    if (path.startsWith('/gantt/')) {
      const { gantt } = await import('./gantt.mjs')
      return reply(await gantt(user, path, body))
    }
    if (['/query', '/page', '/summary', '/values'].includes(path))
      reply(await read(body, controller.signal, user, path.slice(1)))
    else if (['/views', '/views/save', '/views/remove'].includes(path))
      reply(await views(user, path, body))
    else if (path === '/history') reply(await history(user, body.id))
    else if (path === '/edit') reply(await write(body.changes, user))
    else if (path === '/move') reply(await move(body, user))
    else if (form) await download(body, res, user)
    else reply({ error: 'Unknown route' }, 404)
  } catch (e) {
    if (res.destroyed) return
    if (res.headersSent) {
      res.destroy()
      return
    }
    if (!e.status) console.error(e.message)
    reply(
      {
        error: e.status
          ? e.message
          : 'Could not reach AtlasTableDemo. Check SQL Server or open the local example.',
      },
      e.status || 500,
    )
  }
}
