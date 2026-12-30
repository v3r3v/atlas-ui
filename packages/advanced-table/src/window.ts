import { useEffect, useMemo, useRef, useState } from 'react'
import type { RecordBase, Source, Result, Query } from './types.js'

// Absolute offsets let page navigation and virtual scrolling reuse the same bounded window.
// Changing an adapter, filter or edit version creates an isolated generation.
export function useWindow<T extends RecordBase>(
  source: Source<T>,
  base: Query,
  version: number,
  start: number,
  end: number,
  onQuery?: (q: Query) => void,
) {
  const callback = useRef(onQuery)
  callback.current = onQuery
  const split = !!(source.page && source.summary)
  const signature = JSON.stringify({ ...base, offset: undefined })
  type Summary = Pick<Result<T>, 'total' | 'groups' | 'totals'>
  const cache = useMemo(
    () => ({
      rows: new Map<number, Result<T>>(),
      pending: new Map<number, AbortController>(),
      errors: new Map<number, string>(),
      summary: undefined as Summary | undefined,
      summaryError: '',
    }),
    [source, version, signature],
  )
  const [tick, render] = useState(0)
  const limit = base.limit
  const first = base.offset + Math.floor(start / limit) * limit
  const last = base.offset + Math.floor(end / limit) * limit
  const update = () => render((x) => x + 1)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    if (split)
      Promise.resolve()
        .then(() => source.summary!({ ...base, offset: 0 }, signal))
        .then((result) => {
          if (!signal.aborted) {
            cache.summary = result
            update()
          }
        })
        .catch((err) => {
          if (!signal.aborted) {
            cache.summaryError = err.message || 'Could not load totals'
            update()
          }
        })
    return () => {
      controller.abort()
      for (const c of cache.pending.values()) c.abort()
      cache.pending.clear()
    }
  }, [cache])
  const visible = useRef({ first, last })
  visible.current = { first, last }
  useEffect(() => {
    const { rows, pending, errors } = cache
    for (const [i, c] of pending)
      if (i < first - limit || i > last + limit) {
        c.abort()
        pending.delete(i)
      }
    function read(offset: number) {
      if (rows.has(offset) || pending.has(offset)) return
      const controller = new AbortController()
      const { signal } = controller
      const prev = rows.get(offset - limit)
      const q: Query = { ...base, offset }
      if (split && prev?.cursor && prev.rows.length === limit) q.after = prev.cursor
      pending.set(offset, controller)
      errors.delete(offset)
      callback.current?.(q)
      Promise.resolve()
        .then(() => (split ? source.page!(q, signal) : source.query(q, signal)))
        .then((result) => {
          if (signal.aborted) return
          rows.set(offset, result)
          const current = visible.current
          while (rows.size > 6) {
            const old = [...rows.keys()].find((i) => i < current.first || i > current.last + limit)
            if (old === undefined) break
            rows.delete(old)
          }
        })
        .catch((err) => {
          if (!signal.aborted) errors.set(offset, err.message || 'Could not load rows')
        })
        .finally(() => {
          if (!signal.aborted) {
            pending.delete(offset)
            update()
          }
        })
    }
    for (let i = first; i <= last; i += limit) if (!errors.has(i)) read(i)
    // Only one adjacent block, and only for adapters that opt into fast page requests.
    if (
      split &&
      rows.get(last)?.rows.length === limit &&
      last + limit < (cache.summary?.total ?? Infinity) &&
      !errors.has(last + limit)
    )
      read(last + limit)
  }, [cache, first, last, tick])
  const response = cache.rows.get(first)
  const info = useMemo(
    () => (response && cache.summary ? { ...response, ...cache.summary } : response),
    [response, cache.summary],
  )
  let error = cache.summaryError
  const calculating = split && !cache.summary && !error
  let loading = calculating
  for (let i = first; i <= last; i += limit) {
    error = error || cache.errors.get(i) || ''
    if (!cache.rows.has(i)) loading = true
  }
  const row = (i: number) => cache.rows.get(base.offset + Math.floor(i / limit) * limit)?.rows[i % limit]
  return { info, row, error, calculating, loading: loading && !error }
}
