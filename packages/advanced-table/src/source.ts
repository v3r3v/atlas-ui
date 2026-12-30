import type { HttpOptions, RecordBase, Source, Query, Filter, Change, Group, Value } from './types.js'
export const get = (row: object, key: string) => (row as Record<string, Value>)[key] ?? ''
export const flat = (s: unknown) => String(s ?? '').toLocaleLowerCase()
export function toCSV(rows: object[], fields: string[]) {
  const quote = (v: Value) =>
    '"' +
    (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '') +
    String(v).replaceAll('"', '""') +
    '"'
  return (
    '\ufeff' +
    [fields.map(quote), ...rows.map((r) => fields.map((k) => quote(get(r, k))))]
      .map((row) => row.join(','))
      .join('\r\n')
  )
}
export function downloadCSV(rows: object[], fields: string[]) {
  const url = URL.createObjectURL(new Blob([toCSV(rows, fields)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'table.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function httpSource<T extends RecordBase>(base: string, options: HttpOptions = {}): Source<T> {
  const endpoint = () => {
    const url = new URL(base, location.href)
    if (url.origin !== location.origin || url.search || url.hash || url.username || url.password)
      throw Error('Atlas requires a same-origin API path')
    return url.href.replace(/\/$/, '')
  }
  async function send(path: string, body: unknown, signal?: AbortSignal) {
    const r = await fetch(endpoint() + path, {
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    if (r.status === 401) options.onUnauthorized?.()
    const data = await r.json()
    if (!r.ok)
      throw Object.assign(Error(data.error || 'Request failed'), {
        status: r.status,
        conflict: data.conflict,
      })
    return data
  }
  const source: Source<T> = {
    query: (q, signal) => send('/query', q, signal),
    page: options.splitReads ? (q, s) => send('/page', q, s) : undefined,
    summary: options.splitReads ? (q, s) => send('/summary', q, s) : undefined,
    distinct: options.distinct
      ? (q, distinct, term, s) => send('/values', { ...q, distinct, term }, s)
      : undefined,
    allowExport: options.allowExport,
    workspace: options.workspace && {
      views: () => send('/views', {}),
      save: (view, shared) => send('/views/save', { view, shared }),
      remove: (id) => send('/views/remove', { id }),
      history: options.workspace.audit ? (id) => send('/history', { id }) : undefined,
      share: options.workspace.share,
    },
    update: (changes) => send('/edit', { changes }),
    async move(id, target, group, revision) {
      await send('/move', { id, target, group, revision })
    },
    exportAll(q, columns) {
      const form = document.createElement('form')
      form.method = 'POST'
      form.action = endpoint() + '/export'
      form.target = '_blank'
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = 'query'
      input.value = JSON.stringify({ ...q, columns })
      form.append(input)
      document.body.append(form)
      form.submit()
      form.remove()
    },
  }
  if (options.allowEdit === false) delete source.update
  if (options.allowMove === false) delete source.move
  if (options.allowExport === false) delete source.exportAll
  else if (options.exportSelection)
    source.exportRows = (ids, fields) => {
      const selection = {
        ids,
        offset: 0,
        limit: 100,
        sort: [],
        filters: [],
        logic: 'and' as const,
        search: '',
      }
      return source.exportAll!(selection, fields)
    }
  return source
}
export function match(row: object, { field, op, value }: Filter) {
  const val = get(row, field)
  const a = typeof val === 'number' ? val : flat(val),
    b = typeof val === 'number' ? Number(value) : flat(value)
  switch (op) {
    case 'eq':
      return a === b
    case 'ne':
      return a !== b
    case 'gt':
      return a > b
    case 'lt':
      return a < b
    case 'gte':
      return a >= b
    case 'lte':
      return a <= b
    case 'starts':
      return flat(a).startsWith(flat(b))
    default:
      return flat(a).includes(flat(b))
  }
}
// Intended for smaller client datasets. Callers supply an API adapter for large grids.
export function memorySource<T extends RecordBase>(
  data: T[],
  options: { sum?: string[]; recalculate?: (row: T) => T; onChange?: (rows: T[]) => void } = {},
): Source<T> {
  let rows = data.slice()
  const sum = (r: T[]) =>
    Object.fromEntries(
      (options.sum || []).map((k) => [k, r.reduce((total, row) => total + Number(get(row, k)), 0)]),
    )
  function filtered(q: Query) {
    const result = rows.filter(
      (r) =>
        (!q.search || Object.values(r).some((v) => flat(v).includes(flat(q.search)))) &&
        Object.entries(q.selections || {}).every(([key, values]) =>
          values.includes(String(get(r, key))),
        ) &&
        (!q.scope || String(get(r, q.scope.field)) === q.scope.value) &&
        (!q.filters.length || q.filters[q.logic === 'or' ? 'some' : 'every']((f) => match(r, f))),
    )
    if (q.sort.length)
      result.sort((a, b) => {
        for (const { id, desc } of q.sort) {
          const x = get(a, id),
            y = get(b, id)
          const d =
            typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
          if (d) return desc ? -d : d
        }
        return 0
      })
    return result
  }
  function save(next: T[]) {
    options.onChange?.(next)
    rows = next
  }
  return {
    recalculate: options.recalculate,
    async distinct(q, field, search) {
      const values = [
        ...new Set(
          filtered(q)
            .map((row) => String(get(row, field)))
            .filter((x) => flat(x).includes(flat(search))),
        ),
      ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      return { values: values.slice(0, 150), more: values.length > 150 }
    },
    async query(q) {
      const start = performance.now(),
        result = filtered(q)
      const map = new Map<string, T[]>()
      if (q.group)
        for (const r of result) {
          const k = String(get(r, q.group))
          if (!map.has(k)) map.set(k, [])
          map.get(k)!.push(r)
        }
      const groups: Group[] = [...map].map(([key, items]) => ({
        key,
        count: items.length,
        totals: sum(items),
      }))
      return {
        rows: result.slice(q.offset, q.offset + q.limit),
        total: result.length,
        totals: sum(result),
        groups,
        engine: 'In memory',
        ms: Math.round(performance.now() - start),
      }
    },
    async update(changes: Change[]) {
      const next = rows.slice()
      const out = changes.map(({ id, revision, patch }) => {
        const i = next.findIndex((r) => r.id === id)
        if (i < 0 || next[i].revision !== revision) throw Error('The data changed. Refresh and retry.')
        const row = { ...next[i], ...patch, id, revision: revision + 1 }
        return (next[i] = options.recalculate?.(row) ?? row)
      })
      save(next)
      return out
    },
    async move(id, target, group, revision) {
      if (id === target) return
      const original = rows.find((r) => r.id === id)
      if (!original) throw Error('Missing row')
      if (revision !== undefined && original.revision !== revision)
        throw Error('The data changed. Refresh and retry.')
      const updated = {
        ...original,
        ...(group ? { [group.field]: group.value } : {}),
        revision: original.revision + 1,
      }
      const moving = options.recalculate?.(updated) ?? updated
      if (target === null) {
        save(rows.map((r) => (r === original ? moving : r)))
        return
      }
      const next = rows.filter((r) => r.id !== id)
      let i = next.findIndex((r) => r.id === target)
      if (i < 0) throw Error('Missing target')
      else if (rows.indexOf(original) < rows.findIndex((r) => r.id === target)) i++
      next.splice(i, 0, moving)
      save(next)
    },
    exportAll(q, fields) {
      downloadCSV(filtered(q), fields)
    },
  }
}
