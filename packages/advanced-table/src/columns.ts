import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

type Pin = 'left' | 'right' | false
type Layout = {
  grid: RefObject<HTMLDivElement | null>
  keys: string[]
  widths: number[]
  starts: number[]
  pins: Pin[]
  width: number
  onSize: (widths: number[]) => void
  onMove: (from: string, to: string) => void
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

// Start from painted widths, including any extra space distributed by the grid.
// When shrinking a fitted table, give spare space to a column beyond the handle.
function resizedWidths({ widths, starts, pins, width }: Layout, index: number, delta: number) {
  const next = widths.slice()
  const reverse = pins[index] === 'right'
  const size = clamp(widths[index] + (reverse ? -delta : delta), 86, Math.max(600, widths[index]))
  next[index] = size
  const spare = width - starts[starts.length - 1] + widths[index] - size
  if (spare > 0) {
    const neighbor = reverse ? index - 1 : index + 1
    if (next[neighbor] !== undefined) next[neighbor] += spare
  }
  return next
}

function tracks(root: HTMLElement) {
  const bounds = root.parentElement!.getBoundingClientRect()
  return Array.from(
    root.querySelectorAll<HTMLElement>('.at-cols,.at-bands,.at-line-row,.at-totals'),
  ).filter((row) => {
    if (row.closest('[role="grid"]') !== root) return false
    const rect = row.getBoundingClientRect()
    return rect.top <= bounds.bottom + 64 && rect.bottom >= bounds.top - 64
  })
}

function cells(rows: HTMLElement[]) {
  const byColumn = new Map<number, HTMLElement[]>()
  for (const row of rows) {
    for (const cell of row.querySelectorAll<HTMLElement>(':scope > .at-cell')) {
      const index = Number(cell.style.gridColumnStart) - 2
      if (!byColumn.has(index)) byColumn.set(index, [])
      byColumn.get(index)!.push(cell)
    }
  }
  return byColumn
}

function resizePreview(layout: Layout, index: number, handle: HTMLElement) {
  const root = layout.grid.current!
  const rows = tracks(root)
  const pins = [...cells(rows)].filter(([j]) => layout.pins[j])
  const saved = rows.map((row) => [row, row.style.gridTemplateColumns, row.style.width] as const)
  const width = root.style.width
  const offsets = pins.flatMap(([, group]) =>
    group.map((cell) => [cell, cell.style.left, cell.style.right] as const),
  )
  const initial = handle.getAttribute('aria-valuenow')!
  const label = document.createElement('span')
  label.className = 'at-size-label'
  label.ariaHidden = 'true'
  handle.style.setProperty(
    '--at-guide-height',
    root.parentElement!.getBoundingClientRect().bottom - handle.getBoundingClientRect().bottom + 'px',
  )
  handle.append(label)
  root.classList.add('at-sizing')
  handle.classList.add('at-sizing-active')
  const paint = (delta: number) => {
    const next = resizedWidths(layout, index, delta)
    const positions = [layout.starts[0]]
    for (const size of next) positions.push(positions[positions.length - 1] + size)
    const total = positions[next.length]
    const template = [layout.starts[0], ...next].map((n) => n + 'px').join(' ')
    root.style.width = total + 'px'
    for (const row of rows) {
      row.style.gridTemplateColumns = template
      row.style.width = total + 'px'
    }
    for (const [j, group] of pins)
      for (const cell of group) {
        if (layout.pins[j] === 'left') cell.style.left = positions[j] + 'px'
        else cell.style.right = total - positions[j + 1] + 'px'
      }
    const value = String(Math.round(next[index]))
    handle.setAttribute('aria-valuenow', value)
    label.textContent = value + ' px'
  }
  return {
    paint,
    close() {
      root.style.width = width
      for (const [row, template, width] of saved) {
        row.style.gridTemplateColumns = template
        row.style.width = width
      }
      for (const [cell, left, right] of offsets) {
        cell.style.left = left
        cell.style.right = right
      }
      handle.setAttribute('aria-valuenow', initial)
      handle.classList.remove('at-sizing-active')
      root.classList.remove('at-sizing')
      handle.style.removeProperty('--at-guide-height')
      label.remove()
    },
  }
}

function movePreview(layout: Layout, index: number, button: HTMLElement, startX: number) {
  const { grid, widths, starts, pins, keys, onMove } = layout
  const root = grid.current!
  const frame = root.parentElement!
  const box = frame.getBoundingClientRect()
  const origin = button.parentElement!.getBoundingClientRect().left
  const startScroll = frame.scrollLeft
  const frameWidth = frame.clientWidth
  const size = widths[index]
  const full = starts[keys.length]
  const maxScroll = Math.max(0, full - frameWidth)
  let groups = cells(tracks(root))
  let destination = index
  let lastShift = -1
  const changed = new Set<HTMLElement>()
  root.classList.add('at-reordering')
  function paint(x: number) {
    const relative = x - box.left
    const edge = 34
    const speed =
      relative < edge
        ? -Math.ceil((edge - relative) / 3)
        : relative > frameWidth - edge
          ? Math.ceil((relative - frameWidth + edge) / 3)
          : 0
    const before = frame.scrollLeft
    if (speed) frame.scrollLeft = clamp(before + clamp(speed, -18, 18), 0, maxScroll)
    const scroll = frame.scrollLeft
    const left = clamp(origin + x - startX, box.left, Math.max(box.left, box.left + frameWidth - size))
    const dx = left - origin + (pins[index] ? 0 : scroll - startScroll)
    const leading = left - box.left
    // Test against the original slots. Transformed neighbors must never become moving hit targets.
    let target = index
    for (let j = 0; j < keys.length; j++) {
      const normal = starts[j] + widths[j] / 2
      const mid =
        pins[j] === 'left' ? normal : pins[j] === 'right' ? normal - full + frameWidth : normal - scroll
      if (dx < 0 && j < index && leading < mid) {
        target = j
        break
      }
      if (dx > 0 && j > index && leading + size > mid) target = j
    }
    destination = target
    if (target !== lastShift) {
      for (const [j, group] of groups) {
        if (j === index) continue
        const shift = j > index && j <= target ? -size : j < index && j >= target ? size : 0
        for (const cell of group) {
          if (!shift && !changed.has(cell)) continue
          cell.classList.add('at-shift')
          cell.style.transform = 'translate3d(' + shift + 'px,0,0)'
          changed.add(cell)
        }
      }
      lastShift = target
    }
    for (const cell of groups.get(index) ?? []) {
      cell.classList.add('at-lift')
      cell.style.transform = 'translate3d(' + dx + 'px,0,0)'
      changed.add(cell)
    }
    return before !== scroll
  }
  return {
    paint,
    changed: () => destination !== index,
    refresh() {
      groups = cells(tracks(root))
      lastShift = -1
    },
    close(commit: boolean) {
      for (const cell of changed) {
        cell.classList.remove('at-lift', 'at-shift')
        cell.style.removeProperty('transform')
      }
      root.classList.remove('at-reordering')
      if (commit && destination !== index) onMove(keys[index], keys[destination])
    },
  }
}

// Capture one pointer. Layout previews never update React or storage on pointermove.
// Restore transient styles before handing ownership back to the committed render.
export function useColumnGestures(layout: Layout) {
  const activeIndex = useRef<number | null>(null)
  const drop = useRef<{ key: string; left: number } | null>(null)
  const cancel = useRef<(() => void) | null>(null)
  const suppress = useRef(false)
  const order = JSON.stringify(layout.keys)
  useLayoutEffect(() => () => cancel.current?.(), [layout.grid, layout.width, order])
  useLayoutEffect(() => {
    const root = layout.grid.current,
      landing = drop.current
    if (!root || !landing) return
    drop.current = null
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const index = layout.keys.indexOf(landing.key)
    const column = cells(tracks(root)).get(index)
    const header = column?.find((c) => c.getAttribute('role') === 'columnheader')
    if (!header || !column) return
    const delta = landing.left - header.getBoundingClientRect().left
    if (Math.abs(delta) < 1) return
    for (const cell of column) {
      cell.animate([{ transform: 'translateX(' + delta + 'px)' }, { transform: 'translateX(0)' }], {
        duration: 150,
        easing: 'cubic-bezier(.18,.76,.25,1)',
      })
    }
  }, [order])
  function begin(e: ReactPointerEvent<HTMLElement>, index: number, kind: 'size' | 'move') {
    if (e.button !== 0 || !e.isPrimary || cancel.current) return
    const handle: HTMLElement = e.currentTarget
    const start = e.clientX
    const pointer = e.pointerId
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let x = start,
      raf = 0
    let moving: ReturnType<typeof movePreview> | undefined
    let sizing: ReturnType<typeof resizePreview> | undefined
    suppress.current = false
    handle.setPointerCapture(pointer)
    const draw = () => {
      raf = 0
      if (moving?.paint(x)) schedule()
      sizing?.paint(x - start)
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw)
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== pointer) return
      x = event.clientX
      if (!moving && !sizing) {
        if (Math.abs(x - start) < (kind === 'move' ? 4 : 1)) return
        if (kind === 'move') {
          activeIndex.current = index
          moving = movePreview(layout, index, handle, start)
          suppress.current = true
        } else sizing = resizePreview(layout, index, handle)
      }
      schedule()
    }
    function finish(commit: boolean) {
      if (controller.signal.aborted) return
      controller.abort()
      cancel.current = null
      cancelAnimationFrame(raf)
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer)
      activeIndex.current = null
      if (commit && moving) {
        moving.paint(x)
        if (moving.changed())
          drop.current = { key: layout.keys[index], left: handle.getBoundingClientRect().left }
      }
      moving?.close(commit)
      sizing?.close()
      if (commit && sizing && x !== start) layout.onSize(resizedWidths(layout, index, x - start))
    }
    const abort = () => finish(false)
    cancel.current = abort
    handle.addEventListener('pointermove', move, options)
    handle.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== pointer) return
        x = event.clientX
        finish(true)
      },
      options,
    )
    handle.addEventListener('lostpointercapture', abort, options)
    handle.addEventListener('pointercancel', abort, options)
    window.addEventListener('blur', abort, options)
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          abort()
        }
      },
      options,
    )
    layout.grid.current!.parentElement!.addEventListener(
      'scroll',
      () => {
        if (moving) {
          moving.refresh()
          schedule()
        }
      },
      options,
    )
  }
  return {
    begin,
    activeIndex,
    sortClick(detail: number) {
      const allow = !suppress.current || detail === 0
      suppress.current = false
      return allow
    },
    nudge(index: number, delta: number) {
      layout.onSize(resizedWidths(layout, index, delta))
    },
  }
}
