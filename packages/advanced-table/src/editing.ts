import type { Field, Value, RecordBase } from './types.js'
export type { Field, Value, RecordBase } from './types.js'
const get = (row: object, key: string) => (row as Record<string, Value>)[key] ?? ''
export function parseValue<T>(field: Field<T>, input: string, row: T) {
  if (!field.editable) throw Error(field.label + ' is read-only')
  let v: Value = input
  if (field.type === 'number') {
    if (!input.trim() || !Number.isFinite(Number(input))) throw Error(field.label + ' requires a number')
    v = Number(input)
  }
  if (field.options && !field.options.includes(input))
    throw Error('Choose a listed ' + field.label.toLowerCase())
  const issue = field.validate?.(v, row)
  if (issue) throw Error(issue)
  return v
}
export type Bounds = { left: number; right: number; top: number; bottom: number }
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
export function rangeStats<T extends RecordBase>(
  bounds: Bounds,
  cols: Field<T>[],
  row: (i: number) => T | undefined,
) {
  let count = 0,
    sum = 0,
    min = Infinity,
    max = -Infinity,
    n = 0
  for (let i = bounds.top; i <= bounds.bottom; i++) {
    const r = row(i)
    if (!r) return 'Select a loaded range'
    for (let j = bounds.left; j <= bounds.right; j++) {
      if (!cols[j]) continue
      const v = get(r, cols[j].key)
      if (v !== '') count++
      if (typeof v === 'number' && cols[j].key !== 'id' && Number.isFinite(v)) {
        n++
        sum += v
        min = Math.min(v, min)
        max = Math.max(v, max)
      }
    }
  }
  return (
    'Count ' +
    number.format(count) +
    (n
      ? '    Sum ' +
        number.format(sum) +
        '    Avg ' +
        number.format(sum / n) +
        '    Min ' +
        number.format(min) +
        '    Max ' +
        number.format(max)
      : '')
  )
}
export function fillRows<T extends RecordBase>(
  bounds: Bounds,
  until: number,
  cols: Field<T>[],
  row: (i: number) => T | undefined,
) {
  const count = bounds.bottom - bounds.top + 1
  if (Math.abs(until - (until > bounds.bottom ? bounds.bottom : bounds.top)) > 500)
    throw Error('Fill up to 500 rows')
  const items = []
  for (let i = Math.min(bounds.top, until); i <= Math.max(bounds.bottom, until); i++) {
    if (i >= bounds.top && i <= bounds.bottom) continue
    const target = row(i),
      origin = row(bounds.top + ((((i - bounds.top) % count) + count) % count))
    if (!target || !origin) throw Error('Fill within the loaded rows')
    const patch: Record<string, Value> = {}
    for (const f of cols.slice(bounds.left, bounds.right + 1))
      patch[f.key] = parseValue(f, String(get(origin, f.key)), target)
    items.push({ row: target, patch })
  }
  return items
}
