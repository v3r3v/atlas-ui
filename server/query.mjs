import { demo, dataset } from './policy.mjs'
import { statuses, regions } from './seed.mjs'
export const columns = dataset
const numeric = new Set(['id', 'quantity', 'price', 'amount'])
const operators = {
  eq: '=',
  ne: '<>',
  gt: '>',
  lt: '<',
  gte: '>=',
  lte: '<=',
  contains: 'LIKE',
  starts: 'LIKE',
}
export function check(test, message = 'Invalid query', code = 400) {
  if (!test) throw Object.assign(new Error(message), { status: code })
}
const escape = (s) => s.replace(/[~_%\[]/g, (c) => '~' + c)
export function plan(q, user = demo, { exportIds, fullText = process.env.ATLAS_FULLTEXT === '1' } = {}) {
  const columns = user.read
  const col = (k) => {
    check(columns.includes(k), 'Unknown or restricted field')
    return '[' + k + ']'
  }
  const {
    offset = 0,
    limit = 100,
    search = '',
    filters = [],
    logic = 'and',
    sort = [],
    scope,
    group,
  } = q
  check(
    Number.isInteger(offset) &&
      offset >= 0 &&
      offset <= 1000000000 &&
      Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 500,
  )
  check(
    typeof search === 'string' &&
      search.length <= 150 &&
      Array.isArray(filters) &&
      filters.length <= 12 &&
      Array.isArray(sort) &&
      sort.length <= 6 &&
      ['and', 'or'].includes(logic),
  )
  const args = []
  const bind = (v) => {
    args.push(v)
    return '@atlas' + (args.length - 1)
  }
  const parts = []
  if (user.region) parts.push('[region]=' + bind(user.region))
  const { selections = {} } = q
  check(selections && typeof selections === 'object' && !Array.isArray(selections))
  for (const [field, values] of Object.entries(selections)) {
    check(
      Array.isArray(values) &&
        values.length > 0 &&
        values.length <= 500 &&
        values.every(
          (x) =>
            typeof x === 'string' &&
            x.length <= 400 &&
            (!numeric.has(field) || Number.isFinite(Number(x))),
        ),
      'Choose up to 500 values',
    )
    const kind = numeric.has(field) ? 'decimal(24,4)' : 'nvarchar(400)'
    parts.push(
      col(field) +
        ' IN (SELECT [value] FROM OPENJSON(' +
        bind(JSON.stringify(values)) +
        ') WITH ([value] ' +
        kind +
        " '$'))",
    )
  }
  if (search.trim()) {
    const term = search.trim().replace(/^#?(ORD-)?(?=\d+$)/i, '')
    if (/^\d{1,9}$/.test(term)) parts.push('[id]=' + bind(Number(term)))
    else {
      const fields = ['customer', 'owner', 'region', 'product', 'status', 'notes']
        .filter((f) => columns.includes(f))
        .map(col)
      const prefix = /^[\p{L}\p{N} ]+\*$/u.test(term)
      if (prefix && fullText) {
        parts.push('CONTAINS((' + fields.join(',') + '),' + bind('"' + term + '"') + ')')
      } else {
        const b = bind((prefix ? '' : '%') + escape(prefix ? term.slice(0, -1) : term) + '%')
        parts.push('(' + fields.map((f) => f + ' LIKE ' + b + " ESCAPE '~'").join(' OR ') + ')')
      }
    }
  }
  function condition(filter) {
    check(filter && typeof filter === 'object')
    const { field, op, value } = filter
    const name = col(field)
    check(
      typeof op === 'string' &&
        Object.hasOwn(operators, op) &&
        typeof value === 'string' &&
        value.length <= 400,
      'Invalid condition',
    )
    if (['contains', 'starts'].includes(op)) {
      check(!numeric.has(field), 'Choose a numeric operator')
      return name + ' LIKE ' + bind((op === 'contains' ? '%' : '') + escape(value) + '%') + " ESCAPE '~'"
    }
    const val = numeric.has(field) ? Number(value) : value
    if (numeric.has(field))
      check(value.trim() && Number.isFinite(val) && Math.abs(val) < 1e15, 'Invalid number')
    return name + ' ' + operators[op] + ' ' + bind(val)
  }
  if (filters.length)
    parts.push('(' + filters.map(condition).join(logic === 'and' ? ' AND ' : ' OR ') + ')')
  if (scope) parts.push(condition({ ...scope, op: 'eq' }))
  const where = parts.length ? ' WHERE ' + parts.join(' AND ') : ''
  const from = ' FROM dbo.AtlasOrders' + where
  const aggregate =
    'COUNT_BIG(*) AS [count],COALESCE(SUM(CONVERT(bigint,quantity)),0) AS quantity' +
    (columns.includes('amount') ? ',COALESCE(SUM(amount),0) AS amount' : '')
  const totals = 'SELECT ' + aggregate + from
  check(
    !group || ['customer', 'region', 'status', 'product', 'owner'].includes(group),
    'Unsupported grouping',
  )
  const groupSQL = group
    ? 'SELECT TOP (501) ' +
      col(group) +
      ' AS [key],' +
      aggregate +
      from +
      ' GROUP BY ' +
      col(group) +
      ' ORDER BY ' +
      col(group)
    : null
  check(sort.every((s) => s && typeof s.desc === 'boolean' && typeof s.id === 'string'))
  const order = sort.map((s) => col(s.id) + (s.desc ? ' DESC' : ' ASC'))
  check(new Set(sort.map((s) => s.id)).size === sort.length)
  if (!order.length) order.push('[sortKey] ASC')
  else if (!sort.some((s) => s.id === 'id')) order.push('id ASC')
  const projection = columns.map(col).join(',') + ',revision'
  let base = 'SELECT ' + projection + from + ' ORDER BY ' + order.join(', ')
  if (exportIds !== undefined) {
    check(
      Array.isArray(exportIds) &&
        exportIds.length &&
        exportIds.every((x) => Number.isSafeInteger(x) && x > 0 && x <= 2147483647) &&
        new Set(exportIds).size === exportIds.length,
      'Invalid export selection',
    )
    const ids = bind(JSON.stringify(exportIds))
    base =
      'SELECT ' +
      projection +
      ' FROM dbo.AtlasOrders JOIN OPENJSON(' +
      ids +
      ') AS picked ON id=CONVERT(int,picked.[value])' +
      where +
      ' ORDER BY CONVERT(int,picked.[key])'
  }
  const cursorKey = sort[0]?.id || 'sortKey'
  const cursorCol = cursorKey === 'sortKey' ? '[sortKey]' : col(cursorKey)
  const project = projection + (cursorKey === 'sortKey' ? ',CONVERT(varchar(25),sortKey) AS _rank' : '')
  const after = q.after
  let seek = ''
  if (after && sort.length <= 1) {
    check(
      Number.isInteger(after.id) &&
        ['string', 'number'].includes(typeof after.key) &&
        String(after.key).length <= 400,
      'Invalid cursor',
    )
    if (cursorKey === 'sortKey') check(/^-?\d{1,19}$/.test(String(after.key)))
    const param = bind(after.key)
    const key = cursorKey === 'sortKey' ? 'CONVERT(bigint,' + param + ')' : param
    seek =
      (where ? ' AND ' : ' WHERE ') +
      '(' +
      cursorCol +
      (sort[0]?.desc ? ' < ' : ' > ') +
      key +
      ' OR (' +
      cursorCol +
      '=' +
      key +
      ' AND id>' +
      bind(after.id) +
      '))'
  }
  let distinct
  if (q.distinct) {
    const key = col(q.distinct)
    const text = q.term || ''
    check(typeof text === 'string' && text.length <= 120)
    const filter = text
      ? (where ? ' AND ' : ' WHERE ') +
        'CONVERT(nvarchar(400),' +
        key +
        ') LIKE ' +
        bind('%' + escape(text) + '%') +
        " ESCAPE '~'"
      : ''
    distinct = 'SELECT DISTINCT TOP (151) ' + key + ' AS item' + from + filter + ' ORDER BY ' + key
  }
  // Page a narrow set of keys first. Only hydrate the matching rows.
  const window =
    ' ORDER BY ' + order.join(', ') + ' OFFSET ' + offset + ' ROWS FETCH NEXT ' + limit + ' ROWS ONLY'
  const page = seek
    ? 'SELECT TOP (' + limit + ') ' + project + from + seek + ' ORDER BY ' + order.join(', ')
    : offset < 10000
      ? 'SELECT ' + project + from + window
      : 'SELECT ' +
        project +
        ' FROM dbo.AtlasOrders WHERE id IN (SELECT id' +
        from +
        window +
        ') ORDER BY ' +
        order.join(', ')
  return {
    page,
    base,
    args,
    totals,
    groupSQL,
    distinct,
    cursorKey: sort.length <= 1 ? cursorKey : undefined,
  }
}
export function validateChanges(changes) {
  check(
    Array.isArray(changes) && changes.length > 0 && changes.length <= 500,
    'Edit between 1 and 500 rows at once',
  )
  const ids = new Set()
  for (const change of changes) {
    check(change && typeof change === 'object')
    const { id, revision, patch } = change
    check(
      Number.isSafeInteger(id) && Number.isSafeInteger(revision) && !ids.has(id),
      'Invalid row or version',
    )
    ids.add(id)
    check(patch && typeof patch === 'object' && Object.keys(patch).length)
    for (const [key, v] of Object.entries(patch)) {
      if (key === 'quantity')
        check(Number.isInteger(v) && v >= 1 && v <= 999999, 'Quantity must be between 1 and 999,999')
      else if (key === 'price')
        check(
          typeof v === 'number' &&
            v >= 0 &&
            v < 1e8 &&
            Math.abs(v * 100 - Math.round(v * 100)) < 0.00001,
          'Invalid unit price',
        )
      else if (key === 'status') check(statuses.includes(v), 'Invalid status')
      else if (key === 'region') check(regions.includes(v), 'Invalid region')
      else {
        const max = { customer: 90, product: 90, owner: 60, notes: 400 }
        check(
          Object.hasOwn(max, key) &&
            typeof v === 'string' &&
            v.length <= max[key] &&
            (key === 'notes' || v.trim()),
          'Invalid or read-only column',
        )
      }
    }
  }
  return changes
}
