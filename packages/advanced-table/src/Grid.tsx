import type { StoredView } from './types.js'
import { History } from './History.js'
import { History as HistoryIcon } from 'lucide-react'
import React, { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'react'
import { useReactTable, getCoreRowModel, type ColumnSizingState } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Maximize2,
  Minimize2,
  Ellipsis,
  PaintBucket,
  ListChecks,
  EyeOff,
  ArrowLeftRight,
  ChevronDown as MenuDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowDownToLine,
  Search,
  SlidersHorizontal,
  ListFilter,
  Columns3,
  Layers,
  Plus,
  Table2,
  RefreshCw,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  Keyboard,
  X,
  GripVertical,
  LoaderCircle,
  Check,
  Download,
  Bookmark,
  Pin,
  Rows3,
} from 'lucide-react'
import { useColumnGestures } from './columns.js'
import { rangeStats, fillRows, ValuesPanel, RulesPanel, toneFor } from './Sheet.js'
import { useWindow } from './window.js'
import { get, downloadCSV } from './source.js'
import { useEditor, parseValue } from './edit.js'
import {
  Dialog,
  BulkPanel,
  FilterPanel,
  SortPanel,
  ColumnsPanel,
  DisplayPanel,
  ViewPanel,
  type Panel,
} from './Panels.js'
import type { TableProps, Field, RecordBase, View, Query, Value, Group } from './types.js'
const fmt = (n: number) => n.toLocaleString('en-US')
const defaultView: View = { name: 'All rows' }
const noFilters: Query['filters'] = [],
  noSort: Query['sort'] = []
const empty: never[] = []
type Point = { i: number; j: number }
type Id = RecordBase['id']
function readPrefs(key?: string) {
  try {
    return key ? JSON.parse(localStorage.getItem(key) || 'null') : null
  } catch {
    return null
  }
}
const columnLetters = (n: number): string =>
  n >= 26
    ? columnLetters(Math.floor(n / 26) - 1) + String.fromCharCode((n % 26) + 65)
    : String.fromCharCode(65 + n)
const same = (a: Point, b?: Point) => a.i === b?.i && a.j === b.j
type Line<T> = { row?: T; i: number; level?: number; detail?: boolean; group?: Group }
const allViews = [defaultView]
export function AdvancedTable<T extends RecordBase>({
  columns: fields,
  source,
  storageKey,
  views = allViews,
  label,
  detail,
  childrenOf,
  summarizeSelection,
  selectionActions,
  onQuery,
}: TableProps<T>) {
  const schema = JSON.stringify(fields.map((c) => c.key))
  const prefs = useMemo(() => {
    const saved = readPrefs(storageKey)
    return saved?.schema === schema ? saved : null
  }, [storageKey, schema])
  const workspace = source.workspace
  const [library, receive] = useState<StoredView[]>([])
  const [local, save] = useState<View[]>([])
  const saved = workspace
    ? library.map((x) => (x.mine ? x.view : { ...x.view, name: x.view.name + ' · ' + x.owner }))
    : local
  const [v, setV] = useState<View>(() =>
    prefs?.v ? { ...views.find((x) => x.name === prefs.v.name), ...prefs.v } : views[0] || defaultView,
  )
  const [search, setSearch] = useState(v.search || '')
  const [page, setPage] = useState(0)
  const [jump, setJump] = useState('')
  const [scope, focus] = useState<string>()
  const [version, bump] = useState(0)
  const [column, setColumn] = useState(0)
  const [fullScreen, enlarge] = useState(false)
  const shell = useRef<HTMLElement>(null)
  const [fill, filling] = useState<number>()
  const [panel, open] = useState<Panel>()
  const [expanded, expand] = useState<Id[]>([])
  const [folded, fold] = useState<string[]>([])
  const [selected, select] = useState(new Map<Id, T>())
  const [msg, notify] = useState('')
  const [active, mark] = useState<Point>()
  const [anchor, extend] = useState<Point>()
  const [edit, editing] = useState<{ p: Point; draft: string; row: T; error?: string }>()
  const [moving, setMoving] = useState<T>()
  const [width, setWidth] = useState(0)
  const [left, scrollX] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const dragRow = useRef<T | undefined>(undefined)
  const [hover, setHover] = useState('')
  const [exporting, exportingNow] = useState(false)
  const dragging = useRef(false)
  const grid = useRef<HTMLDivElement>(null)
  const [sizes, resize] = useState<ColumnSizingState>(v.sizes || {})
  const close = () => open(undefined)
  const refresh = () => {
    bump((s) => s + 1)
    select(new Map())
    editing(undefined)
  }
  const editor = useEditor(source, refresh, notify)
  useEffect(() => {
    if (!workspace) return
    let live = true
    workspace
      .views()
      .then((list) => {
        if (!live) return
        receive(list)
        const active = list.find(
          (x) => (x.mine ? x.view.name : x.view.name + ' · ' + x.owner) === prefs?.v?.name,
        )
        if (active) view({ ...active.view, ...prefs.v })
      })
      .catch((err) => {
        if (live) notify(err.message)
      })
    return () => {
      live = false
    }
  }, [workspace])
  const virtual = v.mode === 'Virtual scroll' && !v.group && !childrenOf
  const sheet = v.mode === 'Spreadsheet'
  const group = v.group
  const limit = virtual ? 200 : v.limit || 100
  const segment = virtual ? 100000 : limit
  const height = v.style === 'Dense' || sheet ? 35 : v.style === 'Card' ? 54 : 41
  const offset = page * segment
  const [count, countRows] = useState(0)
  const pages = Math.max(1, Math.ceil(count / segment))
  const totalInWindow = Math.max(0, Math.min(count - offset, segment))
  const base: Query = useMemo(
    () => ({
      offset,
      limit,
      search: v.search || '',
      selections: v.selections,
      sort: v.sort || noSort,
      filters: v.filters || noFilters,
      logic: v.logic || 'and',
      group: scope === undefined ? group : undefined,
      scope: scope !== undefined && group ? { field: group, value: scope } : undefined,
    }),
    [offset, limit, v.search, v.filters, v.logic, v.sort, v.selections, group, scope],
  )
  const virtualizer = useVirtualizer({
    count: virtual ? totalInWindow : 0,
    getScrollElement: () => frame.current,
    estimateSize: () => height,
    overscan: 8,
    enabled: virtual,
  })
  const slots = virtualizer.getVirtualItems()
  const first = slots[0]?.index || 0
  const last = slots.at(-1)?.index || 0
  const {
    info,
    row: original,
    error,
    loading,
    calculating,
  } = useWindow(source, base, version, first, last, onQuery)
  const row = (i: number) => editor.overlay(original(i))
  useEffect(() => {
    if (info) {
      if (info.total < 0) {
        countRows(offset + Math.floor(first / limit) * limit + info.rows.length)
        return
      }
      countRows(info.total)
      if (info.total <= offset && page > 0) setPage(Math.max(0, Math.ceil(info.total / segment) - 1))
    }
  }, [info])
  useEffect(() => {
    if (!msg) return
    const timer = setTimeout(() => notify(''), 4700)
    return () => clearTimeout(timer)
  }, [msg])
  useEffect(() => {
    if (storageKey)
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            v: {
              name: v.name,
              mode: v.mode,
              style: v.style,
              hidden: v.hidden,
              pinned: v.pinned,
              order: v.order,
              limit: v.limit,
              sort: v.sort,
              group: v.group,
              bands: v.bands,
              totals: v.totals,
              sizes,
            },
            schema,
          }),
        )
      } catch {
        notify('Browser storage is unavailable')
      }
  }, [v, sizes, storageKey, schema])
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== (v.search || '')) apply({ search: search.trim() })
    }, 260)
    return () => clearTimeout(t)
  }, [search, v.search])
  useLayoutEffect(() => {
    const el = frame.current!
    const obs = new ResizeObserver(() => setWidth(el.clientWidth))
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    const end = () => (dragging.current = false)
    window.addEventListener('pointerup', end)
    return () => window.removeEventListener('pointerup', end)
  }, [])
  function resetPosition() {
    setPage(0)
    setJump('')
    focus(undefined)
    expand([])
    fold([])
    mark(undefined)
    extend(undefined)
    editing(undefined)
    select(new Map())
    if (frame.current) {
      frame.current.scrollTop = 0
      frame.current.scrollLeft = 0
    }
  }
  function view(next: View) {
    resetPosition()
    setV(next)
    setSearch(next.search || '')
    resize(next.sizes || {})
  }
  function apply(patch: Partial<View>) {
    const next = { ...v, ...patch }
    if (patch.mode === 'Virtual scroll' && v.mode !== 'Virtual scroll') {
      next.group = undefined
    }
    if (next.group && next.mode === 'Virtual scroll') next.mode = 'Pages'
    if (patch.sizes) resize(patch.sizes)
    setV(next)
    resetPosition()
    if (group && next.group === group) focus(scope)
  }
  function go(n: number) {
    if (!Number.isFinite(n)) return
    setPage(Math.max(0, Math.min(Math.floor(n), pages - 1)))
    setJump('')
    expand([])
    mark(undefined)
    extend(undefined)
    editing(undefined)
    if (frame.current) frame.current.scrollTop = 0
  }
  const narrow = width < 780
  const pins = narrow
    ? { left: [], right: [] }
    : { left: v.pinned?.left || [], right: v.pinned?.right || [] }
  const defs = useMemo(
    () =>
      fields.map((f) => ({
        id: f.key,
        header: f.label,
        accessorFn: (r: T) => get(r, f.key),
        size: f.width || 155,
        minSize: 86,
        maxSize: 4096,
      })),
    [fields],
  )
  const order = v.order || fields.map((f) => f.key)
  const table = useReactTable<T>({
    data: info?.rows || empty,
    columns: defs,
    getRowId: (r) => String(r.id),
    getCoreRowModel: getCoreRowModel(),
    enableMultiSort: true,
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    state: {
      columnOrder: order,
      columnVisibility: Object.fromEntries((v.hidden || []).map((k) => [k, false])),
      columnSizing: sizes,
      columnPinning: pins,
      sorting: v.sort || noSort,
    },
    onColumnSizingChange: resize,
  })
  const leaves = [
    ...table.getLeftVisibleLeafColumns(),
    ...table.getCenterVisibleLeafColumns(),
    ...table.getRightVisibleLeafColumns(),
  ]
  const cols = leaves.map((c) => fields.find((f) => f.key === c.id)!)
  const canMove =
    !!source.move &&
    (!group || !!fields.find((f) => f.key === group)?.editable) &&
    !v.sort?.length &&
    !virtual &&
    !childrenOf
  const tools =
    44 + (!virtual && (detail || childrenOf) ? 29 : 0) + (canMove ? 26 : 0) + (sheet ? 54 : 0)
  const natural = leaves.map((c) => c.getSize())
  const factor = (width - tools) / natural.reduce((a, b) => a + b, 0)
  const sizesNow = natural.map((n) =>
    !Object.keys(sizes).length && factor < 1 && factor > 0.915 ? Math.floor(n * factor) : n,
  )
  const scrollWidth = tools + sizesNow.reduce((a, b) => a + b, 0)
  const stretch = Math.max(0, width - scrollWidth)
  const extra = stretch / leaves.length
  const sizesOut = sizesNow.map((x) => x + extra)
  const starts: number[] = [tools]
  sizesOut.forEach((s) => starts.push(starts[starts.length - 1] + s))
  const full = starts[leaves.length]
  const pinTotal = leaves.reduce((s, c, i) => s + (c.getIsPinned() ? sizesOut[i] : 0), tools)
  const pin = (j: number) => (pinTotal > width - 180 ? false : leaves[j].getIsPinned())
  function cellStyle(j: number): React.CSSProperties {
    const side = pin(j)
    return {
      gridColumn: j + 2,
      gridRow: 1,
      left: side === 'left' ? starts[j] : undefined,
      right: side === 'right' ? full - starts[j + 1] : undefined,
      position: side ? 'sticky' : undefined,
    }
  }
  const track: React.CSSProperties = {
    width: full,
    gridTemplateColumns: [tools, ...sizesOut].map((x) => x + 'px').join(' '),
  }
  function sort(j: number, multi: boolean) {
    const id = cols[j].key
    const list = v.sort || [],
      exists = list.find((s) => s.id === id)
    const next = multi ? list.filter((s) => s.id !== id) : []
    if (!exists?.desc && next.length < 6) next.push({ id, desc: !!exists })
    apply({ sort: next })
  }
  function reorder(from: string, to: string) {
    if (!from || from === to || !order.includes(from)) return
    const painted = cols.map((c) => c.key as string)
    const idx = painted.indexOf(to)
    if (idx < 0 || !painted.includes(from)) return
    painted.splice(painted.indexOf(from), 1)
    painted.splice(idx, 0, from)
    let i = 0
    const next = order.map((k) => (v.hidden?.includes(k) ? k : painted[i++]))
    const side = pins.left.includes(to) ? 'left' : pins.right.includes(to) ? 'right' : ''
    const pinned = {
      left: next.filter((k) => (k === from ? side === 'left' : pins.left.includes(k))),
      right: next.filter((k) => (k === from ? side === 'right' : pins.right.includes(k))),
    }
    setV({ ...v, order: next, pinned: narrow ? v.pinned : pinned })
    editing(undefined)
    mark(undefined)
    extend(undefined)
  }
  const gestures = useColumnGestures({
    grid,
    keys: cols.map((f) => f.key),
    widths: sizesOut,
    starts,
    pins: cols.map((_, j) => pin(j)),
    width,
    onSize: (next) => resize({ ...sizes, ...Object.fromEntries(cols.map((f, j) => [f.key, next[j]])) }),
    onMove: reorder,
  })
  const visible = cols
    .map((_, j) => j)
    .filter(
      (j) =>
        leaves.length < 22 ||
        gestures.activeIndex.current === j ||
        pin(j) ||
        (starts[j + 1] > left - 240 && starts[j] < left + width + 240),
    )
  const pageRows = virtual
    ? []
    : Array.from({ length: limit }, (_, i) => row(i)).filter((r): r is T => !!r)
  const lines: Line<T>[] = []
  const displayed: T[] = []
  function add(r: T, level = 0) {
    const i = displayed.push(r) - 1
    lines.push({ row: r, i, level })
    if (expanded.includes(r.id)) {
      if (childrenOf) childrenOf(r)?.forEach((child) => add(child, level + 1))
      else if (detail) lines.push({ row: r, i, detail: true })
    }
  }
  if (!virtual) {
    if (group && scope === undefined && info?.groups) {
      for (const g of info.groups) {
        lines.push({ group: g, i: -1 })
        if (!folded.includes(g.key))
          pageRows.filter((r) => String(get(r, group)) === g.key).forEach((r) => add(r))
      }
    } else pageRows.forEach((r) => add(r))
  }
  // Paging still selects and exports the entire page. Limit the rendered rows
  // on large pages independently from the remote block cache.
  const windowPage = !virtual && (totalInWindow > 50 || lines.length > 50)
  const pager = useVirtualizer({
    count: windowPage ? lines.length : 0,
    getScrollElement: () => frame.current,
    enabled: windowPage,
    getItemKey: (i) => {
      const item = lines[i]
      if (item.group) return 'group-' + item.group.key
      return (item.detail ? 'detail-' : 'row-') + item.row!.id
    },
    estimateSize: (i) => (lines[i]?.detail ? 120 : lines[i]?.group ? 48 : height),
    indexAttribute: 'data-line',
    overscan: 8,
    scrollPaddingStart: v.bands ? 78 : 44,
    scrollPaddingEnd: 44,
  })
  const pageItems = pager.getVirtualItems()
  const getRow = (i: number) => (virtual ? row(i) : displayed[i])
  const length = virtual ? totalInWindow : displayed.length
  const loaded = virtual ? slots.map((x) => row(x.index)).filter((r): r is T => !!r) : displayed
  const all = loaded.length > 0 && loaded.every((r) => selected.has(r.id))
  function toggleRows(items: T[], checked: boolean) {
    const n = new Map(selected)
    items.forEach((r) => (checked ? n.set(r.id, r) : n.delete(r.id)))
    select(n)
  }
  const editable = cols.filter((f) => f.editable)
  const selectedRows = Array.from(selected.values())
  const exportRows = async (items: T[]) => {
    if (source.allowExport === false) return
    const keys = cols.map((f) => f.key)
    try {
      if (source.exportRows)
        await source.exportRows(
          items.map((r) => r.id),
          keys,
        )
      else downloadCSV(items, keys)
      close()
    } catch (err) {
      close()
      notify((err as Error).message)
    }
  }
  async function exportAll() {
    try {
      exportingNow(true)
      await source.exportAll?.(
        base,
        cols.map((f) => f.key),
      )
      close()
    } catch (e) {
      notify((e as Error).message)
    } finally {
      exportingNow(false)
    }
  }
  async function move(r: T, target: T | null, key?: string) {
    if (!canMove || !source.move || r.id === target?.id) return
    try {
      await source.move(
        r.id,
        target?.id ?? null,
        group && key !== undefined ? { field: group, value: key } : undefined,
        r.revision,
      )
      editor.reset()
      refresh()
      notify('Row moved')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  function pick(p: Point, range = false, scroll = false) {
    if (p.i < 0 || p.j < 0 || p.i >= length || p.j >= cols.length) return
    mark(p)
    if (!range) extend(p)
    grid.current?.focus({ preventScroll: true })
    if (scroll) {
      if (virtual) virtualizer.scrollToIndex(p.i, { align: 'auto' })
      if (windowPage) {
        const idx = lines.findIndex((l) => l.i === p.i && !l.detail)
        if (idx >= 0) pager.scrollToIndex(idx, { align: 'auto' })
      }
      const el = frame.current
      if (el) {
        const x = starts[p.j],
          right = x + sizesOut[p.j]
        const frozenLeft = tools + sizesOut.reduce((s, n, i) => s + (pin(i) === 'left' ? n : 0), 0)
        const frozenRight = sizesOut.reduce((s, n, i) => s + (pin(i) === 'right' ? n : 0), 0)
        if (!pin(p.j)) {
          if (right > el.scrollLeft + width - frozenRight) el.scrollLeft = right - width + frozenRight
          else if (x < el.scrollLeft + frozenLeft) el.scrollLeft = x - frozenLeft
        }
        const cell = el.querySelector('[data-index="' + p.i + '"]')
        if (cell && !virtual) {
          const rect = cell.getBoundingClientRect(),
            port = el.getBoundingClientRect()
          if (rect.bottom > port.bottom - 42) el.scrollTop += rect.bottom - port.bottom + 42
          else if (rect.top < port.top + 72) el.scrollTop += rect.top - port.top - 72
        }
      }
    }
  }
  function begin(p: Point, text?: string) {
    const f = cols[p.j],
      r = getRow(p.i)
    if (!r || editor.saving || !source.update || !f.editable) {
      notify('This cell is read-only')
      return
    }
    mark(p)
    extend(p)
    editing({ p, draft: text ?? String(get(r, f.key)), row: r })
  }
  async function commit(tab = false) {
    if (!edit || editor.saving) return
    const { p, draft } = edit
    const f = cols[p.j],
      r = edit.row
    if (getRow(p.i)?.id !== r.id) {
      editing(undefined)
      notify('Rows changed. Select the cell again.')
      return
    }
    try {
      const value = parseValue(f, draft, r)
      editing(undefined)
      if (await editor.apply([{ row: r, patch: { [f.key]: value } }])) {
        pick(tab ? { i: p.i, j: Math.min(cols.length - 1, p.j + 1) } : p, false, true)
      }
    } catch (e) {
      editing({ ...edit, error: (e as Error).message })
    }
  }
  function keydown(e: React.KeyboardEvent) {
    if (e.target !== grid.current || edit) return
    const command = e.ctrlKey || e.metaKey
    if (
      command &&
      e.key.toLowerCase() === 'd' &&
      bounds &&
      bounds.bottom > bounds.top &&
      source.update
    ) {
      e.preventDefault()
      try {
        void editor.apply(fillRows({ ...bounds, bottom: bounds.top }, bounds.bottom, cols, getRow))
      } catch (ex) {
        notify((ex as Error).message)
      }
      return
    }
    if (command && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault()
      if (e.key.toLowerCase() === 'y' || e.shiftKey) editor.redo?.()
      else editor.undo?.()
      return
    }
    const p = active || { i: 0, j: 0 }
    const delta: Record<string, Point> = {
      ArrowLeft: { ...p, j: p.j - 1 },
      ArrowRight: { ...p, j: p.j + 1 },
      ArrowDown: { ...p, i: p.i + 1 },
      ArrowUp: { ...p, i: p.i - 1 },
      Home: { i: command ? 0 : p.i, j: 0 },
      End: { i: command ? length - 1 : p.i, j: cols.length - 1 },
    }
    if (Object.hasOwn(delta, e.key)) {
      e.preventDefault()
      pick(delta[e.key], e.shiftKey, true)
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      begin(p)
    } else if (e.key === 'Escape') {
      mark(undefined)
      extend(undefined)
    } else if (e.key.length === 1 && !command && !e.altKey && sheet) {
      e.preventDefault()
      begin(p, e.key)
    }
  }
  const a = anchor || active
  const bounds =
    active && a
      ? {
          top: Math.min(a.i, active.i),
          bottom: Math.max(a.i, active.i),
          left: Math.min(a.j, active.j),
          right: Math.max(a.j, active.j),
        }
      : undefined
  function copy(e: React.ClipboardEvent) {
    if (source.allowExport === false) {
      e.preventDefault()
      notify('Copying is disabled')
      return
    }
    if (!bounds || edit) return
    e.preventDefault()
    const out: string[] = []
    for (let i = bounds.top; i <= bounds.bottom; i++) {
      const r = getRow(i)
      if (!r) {
        notify('This range includes unloaded rows. Export the filtered data instead.')
        return
      }
      out.push(
        cols
          .slice(bounds.left, bounds.right + 1)
          .map((c) => String(get(r, c.key)).replace(/[\t\r\n]+/g, ' '))
          .join('\t'),
      )
    }
    e.clipboardData.setData('text/plain', out.join('\n'))
    notify('Copied ' + out.length + ' row' + (out.length === 1 ? '' : 's'))
  }
  function paste(e: React.ClipboardEvent) {
    if (!bounds || edit || !source.update) return
    e.preventDefault()
    try {
      const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '')
      if (text.length > 500000 || text.split('\n').length > 500)
        throw Error('Paste up to 500 rows at once')
      const list = text.split('\n').map((line, i) => {
        const row = getRow(bounds.top + i)
        if (!row) throw Error('Paste within the loaded page or choose a larger page size')
        const patch: Record<string, Value> = {}
        line.split('\t').forEach((input, j) => {
          const field = cols[bounds.left + j]
          if (!field) throw Error('Paste exceeds the visible columns')
          patch[field.key] = parseValue(field, input, row)
        })
        return { row, patch }
      })
      void editor.apply(list)
    } catch (err) {
      notify((err as Error).message)
    }
  }
  const chosen = cols[column] || cols[0]
  const selections = Object.entries(v.selections || {})
  const selectedStats =
    bounds && (bounds.top !== bounds.bottom || bounds.left !== bounds.right)
      ? rangeStats(bounds, cols, getRow)
      : ''
  function fillTo(to: number) {
    if (!bounds) return
    try {
      const changes = fillRows(bounds, to, cols, getRow)
      if (changes.length) void editor.apply(changes)
    } catch (err) {
      notify((err as Error).message)
    }
  }
  useEffect(() => {
    if (fill === undefined) return
    const finish = () => {
      filling(undefined)
      fillTo(fill)
    }
    const cancel = () => filling(undefined)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape)
    }
  })
  useEffect(() => {
    const change = () => enlarge(document.fullscreenElement === shell.current)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement && !panel) enlarge(false)
    }
    document.addEventListener('fullscreenchange', change)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', change)
      window.removeEventListener('keydown', escape)
    }
  }, [panel])
  function fullscreen() {
    if (document.fullscreenElement === shell.current) void document.exitFullscreen()
    else if (fullScreen) enlarge(false)
    else if (document.fullscreenEnabled && shell.current)
      void shell.current.requestFullscreen().catch(() => enlarge(true))
    else enlarge(true)
  }
  function openColumn(j: number, el: HTMLElement) {
    el.focus({ preventScroll: true })
    setColumn(j)
    open('Column')
  }
  function fit(field: Field<T>) {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = '13px ' + getComputedStyle(grid.current!).fontFamily
    const values = loaded.map((r) => {
      const x = get(r, field.key)
      return ctx.measureText(sheet ? String(x) : (field.format?.(x) ?? String(x))).width
    })
    const content = Math.max(0, ...values) + (field.render && !sheet ? 67 : 34)
    return Math.max(
      86,
      Math.min(600, Math.ceil(Math.max(ctx.measureText(field.label).width + 64, content))),
    )
  }
  function changePin(side: string) {
    const key = chosen.key
    apply({
      pinned: {
        left: order.filter((k) => (k === key ? side === 'left' : pins.left.includes(k))),
        right: order.filter((k) => (k === key ? side === 'right' : pins.right.includes(k))),
      },
    })
    close()
  }
  function saveValues(values?: string[]) {
    const next = { ...v.selections }
    if (values) next[chosen.key] = values
    else delete next[chosen.key]
    apply({ selections: next })
    close()
  }
  const queryPanels = { fields, v, apply, close }
  function cell(r: T, i: number, j: number) {
    const f = cols[j],
      p = { i, j },
      isEdit = edit && edit.row.id === r.id && same(p, edit.p),
      isActive = same(p, active)
    const range =
      bounds && i >= bounds.top && i <= bounds.bottom && j >= bounds.left && j <= bounds.right
    const value = get(r, f.key)
    const control = {
      autoFocus: true,
      'aria-label': 'Edit ' + f.label,
      value: edit?.draft ?? '',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        editing({ p, draft: e.target.value, row: edit!.row }),
      onKeyDown: (e: React.KeyboardEvent) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          editing(undefined)
          grid.current?.focus({ preventScroll: true })
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          void commit(e.key === 'Tab')
        }
      },
    }
    return (
      <div
        key={f.key}
        id={gridId + '-' + i + '-' + j}
        style={cellStyle(j)}
        role="gridcell"
        aria-colindex={j + 2}
        data-tone={toneFor(r, f.key, v.rules)}
        data-fill={
          (fill !== undefined &&
            bounds &&
            j >= bounds.left &&
            j <= bounds.right &&
            i >= Math.min(fill, bounds.top) &&
            i <= Math.max(fill, bounds.bottom)) ||
          undefined
        }
        aria-readonly={!source.update || !f.editable}
        aria-selected={!!range}
        className={
          cellClass(j) +
          (range ? ' at-range' : '') +
          (isActive ? ' at-current' : '') +
          (isEdit ? ' at-editing' : '')
        }
        onPointerDown={(e) => {
          if (isEdit || (e.target as Element).closest('button,a,input,select')) return
          if (edit) {
            editing(undefined)
          }
          dragging.current = e.pointerType === 'mouse'
          pick(p, e.shiftKey)
        }}
        onPointerEnter={() => {
          if (fill !== undefined) filling(i)
          else if (dragging.current) pick(p, true)
        }}
        onDoubleClick={() => {
          if (!isEdit) begin(p)
        }}
      >
        {!edit && source.update && f.editable && bounds && i === bounds.bottom && j === bounds.right && (
          <span
            className="at-fill"
            aria-label="Fill handle"
            title="Drag up or down to repeat the selected values"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              dragging.current = false
              filling(i)
            }}
          />
        )}
        {isEdit ? (
          <div className="at-editor" onPointerDown={(e) => e.stopPropagation()}>
            {f.options ? (
              <select {...control}>
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                {...control}
                onFocus={(e) => e.target.select()}
                type={f.type === 'date' ? 'date' : 'text'}
                inputMode={f.type === 'number' ? 'decimal' : undefined}
              />
            )}
            <button aria-label="Save cell" onClick={() => commit()}>
              <Check />
            </button>
            <button aria-label="Cancel edit" onClick={() => editing(undefined)}>
              <X />
            </button>
            {edit.error && <span role="alert">{edit.error}</span>}
          </div>
        ) : (
          <span className="at-value" title={String(value)}>
            {sheet ? String(value) : (f.render?.(r) ?? f.format?.(value) ?? String(value))}
          </span>
        )}
      </div>
    )
  }
  function cellClass(j: number) {
    const f = cols[j]
    return (
      'at-cell' +
      (pin(j) ? ' at-pin-' + pin(j) : '') +
      ((f.align ?? (f.type === 'number' ? 'right' : 'left')) === 'right' ? ' at-number' : '')
    )
  }
  const gridId = React.useId()
  const tabs = useRef<HTMLDivElement>(null)
  // Reuse counts from visits to the same criteria without firing one request per tab.
  const counts = useMemo(() => new Map<string, number>(), [source, version])
  const criteria = (x: View) =>
    JSON.stringify([x.search || '', x.filters || [], x.logic || 'and', x.selections || {}])
  useEffect(() => {
    if (info && info.total >= 0 && scope === undefined) {
      if (counts.size >= 40) counts.delete(counts.keys().next().value!)
      counts.set(criteria(v), info.total)
    }
  }, [counts, info, scope])

  useLayoutEffect(() => {
    const strip = tabs.current,
      tab = strip?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (tab && strip) {
      const diff = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left
      if (diff < 0 || diff + tab.clientWidth > strip.clientWidth) strip.scrollLeft += diff
    }
  }, [v.name, library])
  function drop(e: React.DragEvent, r: T | null, key?: string) {
    e.preventDefault()
    setHover('')
    if (dragRow.current) void move(dragRow.current, r, key)
    dragRow.current = undefined
  }
  function enter(e: React.DragEvent, value: string) {
    if (dragRow.current) {
      e.preventDefault()
      setHover(value)
    }
  }
  function line({ row: r, i, level, detail: details, group: g }: Line<T>, lineIndex?: number) {
    const measured = windowPage ? { 'data-line': lineIndex, ref: pager.measureElement } : {}
    if (g)
      return (
        <div
          role="row"
          {...measured}
          key={'g-' + g.key}
          className={'at-group' + (hover === 'g' + g.key ? ' at-target' : '')}
          style={{ width: full }}
          onDragOver={(e) => enter(e, 'g' + g.key)}
          onDrop={(e) => drop(e, null, g.key)}
        >
          <div role="gridcell" style={{ width: width }}>
            <button
              className="at-plain"
              aria-expanded={!folded.includes(g.key)}
              onClick={() =>
                fold(folded.includes(g.key) ? folded.filter((x) => x !== g.key) : [...folded, g.key])
              }
            >
              {folded.includes(g.key) ? <ChevronRight /> : <ChevronDown />}
              {g.key || 'Empty'} <small>{fmt(g.count)}</small>
            </button>
            <button
              className="at-plain"
              onClick={() => {
                resetPosition()
                focus(g.key)
              }}
            >
              View group <ChevronRight />
            </button>
            {fields
              .filter((f) => g.totals?.[f.key] !== undefined)
              .map((f) => (
                <span key={f.key}>
                  {f.label} <b>{f.format?.(g.totals[f.key]) ?? fmt(+g.totals[f.key])}</b>
                </span>
              ))}
          </div>
        </div>
      )
    if (!r) return <div key={'load' + i} className="at-skeleton" style={{ height, width: full }} />
    if (details)
      return (
        <div role="row" {...measured} key={'d' + r.id} className="at-detail" style={{ width: full }}>
          <div role="gridcell" style={{ width }}>
            {detail?.(r)}
          </div>
        </div>
      )
    const checked = selected.has(r.id)
    const tree = !!childrenOf?.(r)?.length
    return (
      <div
        role="row"
        aria-rowindex={offset + i + 2}
        aria-selected={checked}
        key={r.id}
        data-index={i}
        data-odd={i % 2 === 1 || undefined}
        className={
          'at-line-row' + (hover === 'r' + r.id ? ' at-target' : '') + (checked ? ' at-selected' : '')
        }
        style={{ ...track, height }}
        onDragOver={(e) => enter(e, 'r' + r.id)}
        onDrop={(e) => drop(e, r, group ? String(get(r, group)) : undefined)}
      >
        <div role="gridcell" className="at-tools">
          {canMove && (
            <button
              className="at-grip"
              draggable
              aria-label={'Move row ' + r.id}
              onDragStart={(e) => {
                dragRow.current = r
                e.dataTransfer.setData('text/plain', String(r.id))
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                dragRow.current = undefined
                setHover('')
              }}
              onClick={() => {
                setMoving(r)
                open('Move row')
              }}
            >
              <GripVertical />
            </button>
          )}
          <input
            type="checkbox"
            checked={checked}
            aria-label={'Select row ' + r.id}
            onChange={(e) => toggleRows([r], e.target.checked)}
          />
          {sheet && <small>{offset + i + 1}</small>}
          {!virtual &&
            (detail || childrenOf) &&
            ((tree || detail) && !virtual ? (
              <button
                className="at-grip"
                aria-expanded={expanded.includes(r.id)}
                aria-label={'Toggle details ' + r.id}
                style={{ marginLeft: Math.min(level || 0, 3) * 8 }}
                onClick={() =>
                  expand(
                    expanded.includes(r.id) ? expanded.filter((id) => id !== r.id) : [...expanded, r.id],
                  )
                }
              >
                {expanded.includes(r.id) ? <ChevronDown /> : <ChevronRight />}
              </button>
            ) : (
              <span className="at-branch">{level ? '↳' : ''}</span>
            ))}
        </div>
        {visible.map((j) => cell(r, i, j))}
      </div>
    )
  }

  const activeFilters = v.filters || []
  const btn = (name: Panel, icon: React.ReactNode, n = 0) => (
    <button
      title={name}
      aria-label={name}
      className={n ? 'at-action at-applied' : 'at-action'}
      onClick={() => open(name)}
    >
      {icon}
      <span>{name}</span>
      {n > 0 && <small>{n}</small>}
    </button>
  )
  const bands: { label: string; start: number; span: number }[] = []
  for (let i = 0; i < cols.length; i++) {
    const name = cols[i].section || 'Other'
    const b = bands.at(-1)
    if (b?.label === name) b.span++
    else bands.push({ label: name, start: i + 2, span: 1 })
  }
  return (
    <section
      ref={shell}
      className={fullScreen ? 'atlas at-focus' : 'atlas'}
      aria-label={label}
      data-style={v.style || 'Default'}
    >
      <div className="at-top">
        <div className="at-tabs" ref={tabs}>
          {[...views, ...saved].map((x, i) => (
            <button key={x.name} aria-pressed={v.name === x.name} onClick={() => view(x)}>
              {i >= views.length ? <Bookmark /> : x.group ? <Layers /> : i === 0 ? <Table2 /> : null}
              {x.name}
              {v.name === x.name ? (
                <small>{calculating ? '…' : fmt(count)}</small>
              ) : (
                counts.has(criteria(x)) && (
                  <small title="Last loaded count">{fmt(counts.get(criteria(x))!)}</small>
                )
              )}
            </button>
          ))}
          <button
            className="at-add"
            title="Save view"
            aria-label="Save view"
            onClick={() => open('Save view')}
          >
            <Plus />
          </button>
        </div>
        <div className="at-top-actions">
          <button
            className="at-icon"
            title={fullScreen ? 'Exit fullscreen' : 'Fullscreen'}
            aria-label={fullScreen ? 'Exit fullscreen' : 'Fullscreen'}
            onClick={fullscreen}
          >
            {fullScreen ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button
            className="at-icon"
            title="Keyboard shortcuts"
            aria-label="Keyboard shortcuts"
            onClick={() => open('Shortcuts')}
          >
            <Keyboard />
          </button>
          <button
            className="at-icon"
            title="Refresh data"
            aria-label="Refresh data"
            onClick={() => {
              editor.reset()
              refresh()
            }}
          >
            <RefreshCw />
          </button>
          {source.allowExport !== false && source.exportAll && (
            <button className="at-primary" onClick={() => open('Export')}>
              <ArrowDownToLine />
              Export
            </button>
          )}
        </div>
      </div>
      <div className="at-toolbar">
        <label className="at-search">
          <Search />
          <input
            aria-label={'Search ' + label}
            placeholder={'Search ' + label.toLowerCase() + '…'}
            value={search}
            maxLength={150}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="at-icon" aria-label="Clear search" onClick={() => setSearch('')}>
              <X />
            </button>
          )}
        </label>
        {source.update && (
          <div className="at-history">
            <button
              className="at-icon"
              disabled={!editor.undo || editor.saving}
              aria-label="Undo"
              title="Undo edit"
              onClick={editor.undo}
            >
              <Undo2 />
            </button>
            <button
              className="at-icon"
              disabled={!editor.redo || editor.saving}
              aria-label="Redo"
              title="Redo edit"
              onClick={editor.redo}
            >
              <Redo2 />
            </button>
          </div>
        )}
        <div className="at-actions">
          {btn('Filter', <ListFilter />, activeFilters.length + selections.length)}
          {btn('Sort', <ArrowUpDown />, v.sort?.length)}
          {fields.some((c) => c.groupable) && !childrenOf && btn('Group', <Layers />, group ? 1 : 0)}
          {btn('Columns', <Columns3 />)}
          {btn('Display', <SlidersHorizontal />)}
          <button
            className="at-action"
            title="Table tools"
            aria-label="Table tools"
            onClick={() => open('Tools')}
          >
            <Ellipsis />
          </button>
        </div>
      </div>
      {(group ||
        activeFilters.length > 0 ||
        selections.length > 0 ||
        !!v.rules?.length ||
        sheet ||
        virtual) && (
        <div className="at-chips">
          {selections.map(([k, values]) => (
            <button
              key={k}
              onClick={() => {
                const next = { ...v.selections }
                delete next[k]
                apply({ selections: next })
              }}
            >
              {fields.find((f) => f.key === k)?.label} ·{' '}
              {values.length === 1 ? values[0] || 'Blank' : values.length + ' values'} <X />
            </button>
          ))}
          {!!v.rules?.length && (
            <button onClick={() => open('Format')}>
              <PaintBucket /> {v.rules.length} rules
            </button>
          )}
          {activeFilters.map((f, i) => (
            <button key={i} onClick={() => apply({ filters: activeFilters.filter((_, j) => i !== j) })}>
              {i > 0 ? (v.logic === 'or' ? 'or ' : 'and ') : ''}
              {fields.find((c) => c.key === f.field)?.label}{' '}
              {
                {
                  eq: '=',
                  ne: '≠',
                  gt: '>',
                  gte: '≥',
                  lt: '<',
                  lte: '≤',
                  starts: 'starts with',
                  contains: 'contains',
                }[f.op]
              }{' '}
              {f.value}
              <X />
            </button>
          ))}
          {scope !== undefined ? (
            <button onClick={resetPosition}>
              {scope}
              <X />
            </button>
          ) : (
            group && (
              <button onClick={() => apply({ group: undefined })}>
                Grouped by {fields.find((c) => c.key === group)?.label}
                <X />
              </button>
            )
          )}
          {group && scope === undefined && (
            <span>Rows on this page · Group totals across all matches</span>
          )}
          {(sheet || virtual) && (
            <button onClick={() => apply({ mode: 'Pages' })}>
              {v.mode}
              <X />
            </button>
          )}
        </div>
      )}
      <div className="at-stage">
        <div
          className="at-scroll"
          ref={frame}
          onScroll={(e) => {
            if (leaves.length >= 22) scrollX(e.currentTarget.scrollLeft)
          }}
        >
          <div
            ref={grid}
            role="grid"
            tabIndex={0}
            aria-label={label}
            aria-rowcount={count + 1}
            aria-colcount={cols.length + 1}
            aria-activedescendant={
              active && getRow(active.i) ? gridId + '-' + active.i + '-' + active.j : undefined
            }
            aria-busy={loading}
            onKeyDown={keydown}
            onCopy={copy}
            onPaste={paste}
            style={{ width: full, minHeight: '100%' }}
          >
            <div className="at-head">
              {v.bands && (
                <div className="at-bands" style={track} role="row">
                  {bands.map((b) => (
                    <div
                      role="columnheader"
                      key={b.start}
                      style={{ gridColumn: b.start + ' / span ' + b.span }}
                    >
                      {b.label}
                    </div>
                  ))}
                </div>
              )}
              <div className="at-cols" style={track} role="row">
                <div role="columnheader" className="at-tools">
                  {canMove && <span style={{ width: 22 }} />}
                  <input
                    type="checkbox"
                    checked={all}
                    aria-label={virtual ? 'Select visible rows' : 'Select page'}
                    ref={(n) => {
                      if (n) n.indeterminate = !all && loaded.some((r) => selected.has(r.id))
                    }}
                    onChange={(e) => toggleRows(loaded, e.target.checked)}
                  />
                  {sheet && <small>#</small>}
                  {!virtual && (detail || childrenOf) && <span style={{ width: 22 }} />}
                </div>
                {visible.map((j) => {
                  const f = cols[j],
                    index = v.sort?.findIndex((s) => s.id === f.key) ?? -1,
                    sorted = v.sort?.[index]

                  return (
                    <div
                      role="columnheader"
                      onContextMenu={(e) => {
                        e.preventDefault()
                        openColumn(j, e.currentTarget.querySelector('button')!)
                      }}
                      aria-sort={sorted ? (sorted.desc ? 'descending' : 'ascending') : 'none'}
                      key={f.key}
                      className={cellClass(j)}
                      style={cellStyle(j)}
                    >
                      <button
                        onPointerDown={(e) => gestures.begin(e, j, 'move')}
                        onClick={(e) => {
                          if (gestures.sortClick(e.detail)) sort(j, e.shiftKey)
                        }}
                        title={'Sort by ' + f.label + '. Shift-click to add a sort. Drag to reorder.'}
                      >
                        {sheet && <small>{columnLetters(j)}</small>}
                        {f.label}
                        {sorted ? sorted.desc ? <ArrowDown /> : <ArrowUp /> : pin(j) ? <Pin /> : null}
                        {sorted && (v.sort?.length || 0) > 1 && <small>{index + 1}</small>}
                      </button>
                      <span
                        className="at-header-menu"
                        role="button"
                        tabIndex={0}
                        aria-label={f.label + ' options'}
                        title={f.label + ' options'}
                        data-filter={!!v.selections?.[f.key] || undefined}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openColumn(j, e.currentTarget)
                          }
                        }}
                        onClick={(e) => openColumn(j, e.currentTarget)}
                      >
                        {v.selections?.[f.key] ? <ListFilter /> : <MenuDown />}
                      </span>
                      <span
                        className="at-resize"
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={'Resize ' + f.label}
                        tabIndex={0}
                        aria-valuemin={86}
                        aria-valuemax={Math.max(600, Math.round(sizesOut[j]))}
                        aria-valuenow={Math.round(sizesOut[j])}
                        onDoubleClick={() => resize({ ...sizes, [f.key]: fit(f) })}
                        onKeyDown={(e) => {
                          if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                            e.preventDefault()
                            gestures.nudge(j, e.key === 'ArrowLeft' ? -14 : 14)
                          }
                        }}
                        onPointerDown={(e) => gestures.begin(e, j, 'size')}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
            {virtual ? (
              <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                <div style={{ position: 'absolute', top: slots[0]?.start || 0, left: 0, width: '100%' }}>
                  {slots.map((s) => line({ i: s.index, row: row(s.index) }))}
                </div>
              </div>
            ) : windowPage ? (
              <div style={{ height: pager.getTotalSize(), position: 'relative' }}>
                <div
                  style={{ position: 'absolute', top: pageItems[0]?.start || 0, left: 0, width: '100%' }}
                >
                  {pageItems.map((item) => line(lines[item.index], item.index))}
                </div>
              </div>
            ) : (
              lines.map(line)
            )}
            {v.totals !== false &&
              info?.totals &&
              cols.some((f) => info.totals?.[f.key] !== undefined) &&
              !!count && (
                <div role="row" className="at-totals" style={track}>
                  <div className="at-tools" role="gridcell">
                    Σ
                  </div>
                  {visible.map((j) => {
                    const f = cols[j],
                      n = info.totals![f.key]
                    return (
                      <div role="gridcell" className={cellClass(j)} key={f.key} style={cellStyle(j)}>
                        {n !== undefined ? (f.format?.(n) ?? fmt(+n)) : j === 0 ? 'Totals' : ''}
                      </div>
                    )
                  })}
                </div>
              )}
          </div>
        </div>
        {loading && <div className="at-progress" role="status" aria-label="Loading rows" />}
        {(error || (!count && !loading)) && (
          <div className="at-empty" role="status">
            <Rows3 size={28} />
            <strong>{error || 'No matching rows'}</strong>
            <button onClick={() => (error ? refresh() : view(views[0] || defaultView))}>
              {error ? 'Retry' : 'Clear filters'}
            </button>
          </div>
        )}
        {!!selected.size && (
          <div className="at-bulk">
            <b>{fmt(selected.size)} selected</b>
            {summarizeSelection?.(selectedRows)}
            {selectionActions?.(selectedRows, () => select(new Map()))}
            {source.update && !!editable.length && (
              <button
                disabled={editor.saving}
                onClick={() => {
                  if (selected.size > 500) {
                    notify('Edit up to 500 rows at a time')
                    return
                  }
                  editing(undefined)
                  open('Bulk edit')
                }}
              >
                Edit
              </button>
            )}
            {source.allowExport !== false && (
              <button onClick={() => exportRows(selectedRows)}>
                <Download />
                CSV
              </button>
            )}
            <button aria-label="Clear selection" onClick={() => select(new Map())}>
              <X />
            </button>
          </div>
        )}
        {msg && (
          <button role="status" className="at-notice" onClick={() => notify('')}>
            {msg}
            <X />
          </button>
        )}
      </div>
      <div className="at-bottom">
        <span>
          {count
            ? fmt(offset + (virtual ? first : 0) + 1) +
              '–' +
              fmt(offset + (virtual ? Math.min(totalInWindow, last + 1) : totalInWindow))
            : '0'}{' '}
          {calculating ? (
            ' · Calculating totals…'
          ) : (
            <>
              of <b>{fmt(count)}</b> rows
            </>
          )}
        </span>
        <span className="at-state">
          {loading || editor.saving ? <LoaderCircle /> : <Check />}
          {editor.saving ? 'Saving' : loading ? 'Loading' : error ? 'Offline' : (info?.ms ?? 0) + ' ms'}
        </span>
        {selectedStats && (
          <output className="at-stats" aria-live="polite">
            {selectedStats}
          </output>
        )}
        <div className="at-pages">
          {!virtual ? (
            <label>
              <span>Rows per page</span>
              <select
                aria-label="Rows per page"
                value={limit}
                onChange={(e) => apply({ limit: +e.target.value })}
              >
                {[25, 50, 100, 200, 500].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          ) : (
            <span>100k blocks</span>
          )}
          <button title="First page" aria-label="First page" disabled={!page} onClick={() => go(0)}>
            <ChevronsLeft />
          </button>
          <button
            title="Previous page"
            aria-label="Previous page"
            disabled={!page}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          {!selectedStats && pages > 1 && (
            <div className="at-numbers">
              {Array.from(
                { length: Math.min(3, pages) },
                (_, i) => Math.max(0, Math.min(pages - 3, page - 1)) + i,
              ).map((n) => (
                <button key={n} aria-current={page === n ? 'page' : undefined} onClick={() => go(n)}>
                  {n + 1}
                </button>
              ))}
            </div>
          )}
          <label>
            <input
              aria-label="Go to page"
              inputMode="numeric"
              value={jump || String(page + 1)}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setJump(e.target.value.replace(/\D/g, '').slice(0, 9))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && jump) go(+jump - 1)
                if (e.key === 'Escape') setJump('')
              }}
              onBlur={() => {
                if (jump) go(+jump - 1)
              }}
            />{' '}
            / {fmt(pages)}
          </label>
          <button
            title="Next page"
            aria-label="Next page"
            disabled={page + 1 >= pages}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
          <button
            title="Last page"
            aria-label="Last page"
            disabled={page + 1 >= pages}
            onClick={() => go(pages - 1)}
          >
            <ChevronsRight />
          </button>
        </div>
      </div>
      {panel === 'Column' && chosen && (
        <Dialog title={chosen.label} close={close}>
          <div className="at-form at-quick">
            {source.distinct && (
              <button onClick={() => open('Values')}>
                <ListChecks />
                Filter by values
              </button>
            )}
            <button
              onClick={() => {
                sort(column, false)
                close()
              }}
            >
              <ArrowUpDown />
              Cycle sort
            </button>
            <button
              onClick={() => {
                resize({ ...sizes, [chosen.key]: fit(chosen) })
                close()
              }}
            >
              <ArrowLeftRight />
              Fit to content
            </button>
            <button
              onClick={() => {
                leaves[column].resetSize()
                close()
              }}
            >
              <RefreshCw />
              Reset width
            </button>
            {pin(column) ? (
              <button onClick={() => changePin('')}>
                <Pin />
                Unpin
              </button>
            ) : (
              <>
                <button onClick={() => changePin('left')}>
                  <Pin />
                  Pin left
                </button>
                <button onClick={() => changePin('right')}>
                  <Pin />
                  Pin right
                </button>
              </>
            )}
            <button
              disabled={cols.length < 2}
              onClick={() => {
                apply({ hidden: [...(v.hidden || []), chosen.key] })
                close()
              }}
            >
              <EyeOff />
              Hide column
            </button>
            <button onClick={() => open('Format')}>
              <PaintBucket />
              Conditional formatting
            </button>
          </div>
        </Dialog>
      )}
      {panel === 'History' && workspace?.history && <History close={close} load={workspace.history} />}
      {panel === 'Tools' && (
        <Dialog title="Table tools" close={close}>
          <div className="at-form at-quick">
            <button
              onClick={() => {
                setColumn(
                  Math.max(
                    0,
                    cols.findIndex((f) => f.type === 'number' && f.key !== 'id'),
                  ),
                )
                open('Format')
              }}
            >
              <PaintBucket />
              Conditional formatting
            </button>
            <button
              onClick={() => {
                resize({ ...sizes, ...Object.fromEntries(cols.map((f) => [f.key, fit(f)])) })
                close()
              }}
            >
              <ArrowLeftRight />
              Fit all columns
            </button>
            <button
              className="at-mobile"
              onClick={() => {
                close()
                fullscreen()
              }}
            >
              <Maximize2 />
              {fullScreen ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
            {workspace?.history && (
              <button onClick={() => open('History')}>
                <HistoryIcon />
                Audit history
              </button>
            )}
            <button className="at-mobile" onClick={() => open('Shortcuts')}>
              <Keyboard />
              Keyboard shortcuts
            </button>
            <button
              className="at-mobile"
              onClick={() => {
                editor.reset()
                refresh()
                close()
              }}
            >
              <RefreshCw />
              Refresh data
            </button>
            <button
              onClick={() => {
                view(views[0] || defaultView)
                close()
              }}
            >
              <RefreshCw />
              Reset table
            </button>
          </div>
        </Dialog>
      )}
      {panel === 'Values' && (
        <ValuesPanel source={source} field={chosen} base={base} save={saveValues} close={close} />
      )}
      {panel === 'Format' && (
        <RulesPanel
          fields={fields}
          rules={v.rules || []}
          initial={chosen?.key}
          apply={(rules) => {
            setV({ ...v, rules })
            close()
          }}
          close={close}
        />
      )}
      {panel === 'Bulk edit' && (
        <BulkPanel
          rows={selectedRows}
          fields={editable}
          apply={(items) => {
            void editor.apply(items)
          }}
          close={close}
        />
      )}
      {panel === 'Filter' && <FilterPanel {...queryPanels} />}
      {panel === 'Sort' && <SortPanel {...queryPanels} />}
      {panel === 'Columns' && <ColumnsPanel {...queryPanels} />}
      {panel === 'Group' && (
        <Dialog title="Group rows" close={close}>
          <div className="at-form">
            {[undefined, ...fields.filter((f) => f.groupable).map((f) => f.key)].map((k) => (
              <button
                className="at-option"
                key={k || '-'}
                onClick={() => {
                  apply({ group: k })
                  close()
                }}
              >
                {k ? fields.find((f) => f.key === k)?.label : 'No grouping'}
                {k === group && <Check />}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {panel === 'Display' && (
        <DisplayPanel
          tree={!!childrenOf}
          {...queryPanels}
          reset={() =>
            view([...views, ...saved].find((x) => x.name === v.name) || views[0] || defaultView)
          }
        />
      )}
      {panel === 'Save view' && (
        <ViewPanel
          team={workspace?.share}
          sharedNames={library.filter((x) => x.mine && x.shared).map((x) => x.view.name)}
          names={
            workspace ? library.filter((x) => x.mine).map((x) => x.view.name) : saved.map((x) => x.name)
          }
          save={async (name, shared) => {
            if (views.some((x) => x.name === name)) {
              close()
              notify('Choose a different name for this view')
              return
            }
            const next = { ...v, name, sizes }
            if (workspace) {
              try {
                receive(await workspace.save(next, shared))
              } catch (err) {
                close()
                notify((err as Error).message)
                return
              }
            } else save([...saved.filter((x) => x.name !== name), next])
            setV(next)
            close()
          }}
          remove={async (name) => {
            if (workspace) {
              try {
                receive(await workspace.remove(library.find((x) => x.mine && x.view.name === name)!.id))
              } catch (err) {
                close()
                notify((err as Error).message)
                return
              }
            } else save(saved.filter((x) => x.name !== name))
            if (name === v.name) view(views[0] || defaultView)
          }}
          close={close}
        />
      )}
      {panel === 'Export' && (
        <Dialog title="Export CSV" close={close}>
          <div className="at-form">
            <p>Export visible columns in the current order.</p>
            <button disabled={!count || exporting} className="at-option" onClick={exportAll}>
              All matching rows ({fmt(count)})<Download />
            </button>
            <button disabled={!loaded.length} className="at-option" onClick={() => exportRows(loaded)}>
              {virtual ? 'Visible rows' : 'Current page'} ({fmt(loaded.length)})<Download />
            </button>
            {!!selected.size && (
              <button className="at-option" onClick={() => exportRows(selectedRows)}>
                Selected rows ({fmt(selected.size)})<Download />
              </button>
            )}
          </div>
        </Dialog>
      )}
      {panel === 'Move row' && moving && (
        <Dialog title="Move row" close={close}>
          <div className="at-form">
            {[-1, 1].map((n) => {
              const target = displayed[displayed.indexOf(moving) + n]
              return (
                <button
                  className="at-option"
                  key={n}
                  disabled={!target}
                  onClick={() => {
                    move(moving, target, group ? String(get(target, group)) : undefined)
                    close()
                  }}
                >
                  {n === 1 ? 'Move down' : 'Move up'}
                </button>
              )
            })}
            {group &&
              info?.groups
                ?.filter((g) => g.key !== String(get(moving, group)))
                .map((g) => (
                  <button
                    key={g.key}
                    className="at-option"
                    onClick={() => {
                      move(moving, null, g.key)
                      close()
                    }}
                  >
                    Move to {g.key}
                  </button>
                ))}
          </div>
        </Dialog>
      )}
      {panel === 'Shortcuts' && (
        <Dialog title="Keyboard shortcuts" close={close}>
          <div className="at-form">
            {[
              ['Navigate cells', 'Arrow keys'],
              ['Extend selection', 'Shift + arrows'],
              ['Edit a cell', 'Enter or F2'],
              ['Save and advance', 'Tab'],
              ['Cancel', 'Esc'],
              ['Fill down from top cell', 'Ctrl / ⌘ + D'],
              ['Copy or paste', 'Ctrl / ⌘ + C or V'],
              ['Undo / redo', 'Ctrl / ⌘ + Z / Shift Z'],
              ['Sort by several columns', 'Shift + click'],
              ['Resize a divider', 'Left / right arrows'],
            ].map(([task, key]) => (
              <div className="at-line" key={task}>
                {task}
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </section>
  )
}
