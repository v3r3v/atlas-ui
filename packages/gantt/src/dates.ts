import type { Calendar } from './types.js'
export const DAY = 86400000
export const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 10)
export function day(text: string) {
  const n = Date.parse(text + 'T00:00:00Z') / DAY
  if (!Number.isInteger(n) || iso(n) !== text) throw Error('Use a valid calendar date')
  return n
}
export function today() {
  const d = new Date()
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY
}
export const weekday = (date: number) => (((date + 4) % 7) + 7) % 7
export const allDays = () => ({ weekdays: [0, 1, 2, 3, 4, 5, 6], holidays: [] })
export const standard = () => ({ weekdays: [1, 2, 3, 4, 5], holidays: [] })
export function calendarTools(c: Calendar) {
  if (
    !c.weekdays?.length ||
    c.weekdays.some((n) => !Number.isInteger(n) || n < 0 || n > 6) ||
    !Array.isArray(c.holidays) ||
    c.holidays.length > 3660
  )
    throw Error('Choose working days and a valid holiday list')
  const mask = new Set(c.weekdays),
    holidays = new Set(c.holidays)
  const open = (d: number) => mask.has(weekday(d)) && !holidays.has(d)
  const snap = (d: number, step = 1) => {
    if (!Number.isInteger(d)) throw Error('Invalid day')
    while (!open(d)) d += step
    return d
  }
  const cache = new Map<number, number>(),
    reverse = new Map<number, number>()
  // Workday ordinals make long chains and non-contiguous calendars inexpensive.
  const excluded = [...holidays].filter((n) => mask.has(weekday(n))).sort((a, b) => a - b)
  function rank(d: number) {
    let lo = 0,
      hi = excluded.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (excluded[mid] < d) lo = mid + 1
      else hi = mid
    }
    const weeks = Math.floor(d / 7)
    let n = weeks * mask.size - lo
    for (let i = weeks * 7; i < d; i++) if (mask.has(weekday(i))) n++
    return n
  }
  function index(d: number) {
    if (cache.has(d)) return cache.get(d)!
    const n = rank(d)
    cache.set(d, n)
    if (open(d)) reverse.set(n, d)
    return n
  }
  function date(n: number) {
    if (reverse.has(n)) return reverse.get(n)!
    let lo = Math.floor(n / mask.size) * 7 - 7,
      hi = Math.floor((n + excluded.length) / mask.size) * 7 + 14
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (rank(mid) < n) lo = mid + 1
      else hi = mid
    }
    const d = snap(lo)
    reverse.set(n, d)
    return d
  }
  return {
    open,
    snap,
    index,
    date,
    add: (d: number, n: number) => date(index(d) + n),
    length: (a: number, b: number) => Math.max(1, index(b + 1) - index(a)),
  }
}
