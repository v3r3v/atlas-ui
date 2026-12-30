import { useState, useRef } from 'react'
import type { Field, Source, Change, RecordBase, Value } from './types.js'
import { get } from './source.js'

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
interface Entry {
  forward: Change[]
  inverse: Change[]
}
export function useEditor<T extends RecordBase>(
  source: Source<T>,
  refresh: () => void,
  notify: (s: string) => void,
) {
  const [saving, setSaving] = useState(false)
  const [optimistic, preview] = useState(new Map<RecordBase['id'], Change['patch']>())
  const locked = useRef(false)
  const undo = useRef<Entry[]>([]),
    redo = useRef<Entry[]>([])
  const versions = useRef(new Map<RecordBase['id'], number>())
  function reset() {
    undo.current = []
    redo.current = []
    versions.current.clear()
  }
  async function run(entry: Entry, type: 'edit' | 'undo' | 'redo') {
    if (!source.update || locked.current) return false
    const changes = type === 'undo' ? entry.inverse : entry.forward
    try {
      locked.current = true
      setSaving(true)
      preview(new Map(changes.map((c) => [c.id, c.patch])))
      const results = await source.update(
        changes.map((c) => ({
          ...c,
          revision: type === 'edit' ? c.revision : (versions.current.get(c.id) ?? c.revision),
        })),
      )
      for (const item of results) versions.current.set(item.id, item.revision)
      if (type === 'edit') {
        redo.current = []
        undo.current.push(entry)
        if (undo.current.length > 50) undo.current.shift()
      }
      if (type === 'undo') {
        undo.current.pop()
        redo.current.push(entry)
      }
      if (type === 'redo') {
        redo.current.pop()
        undo.current.push(entry)
      }
      refresh()
      notify(
        type === 'undo'
          ? 'Edit undone'
          : type === 'redo'
            ? 'Edit restored'
            : changes.length === 1
              ? 'Edit saved'
              : changes.length + ' rows saved',
      )
      return true
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        reset()
        refresh()
      }
      notify((e as Error).message)
      return false
    } finally {
      locked.current = false
      preview(new Map())
      setSaving(false)
    }
  }
  async function apply(items: { row: T; patch: Change['patch'] }[]) {
    const forward: Change[] = [],
      inverse: Change[] = []
    for (const { row, patch } of items) {
      const { id, revision } = row
      const values = Object.entries(patch).filter(([k, v]) => get(row, k) !== v)
      if (!values.length) continue
      forward.push({ id, revision, patch: Object.fromEntries(values) })
      inverse.push({
        id,
        revision,
        patch: Object.fromEntries(values.map(([key]) => [key, get(row, key)])),
      })
    }
    if (!forward.length) return true
    return run({ forward, inverse }, 'edit')
  }
  return {
    overlay(row: T | undefined) {
      const patch = row && optimistic.get(row.id)
      if (!patch || !row) return row
      const next = { ...row, ...patch }
      return source.recalculate?.(next) ?? next
    },
    apply,
    reset,
    saving,
    undo: undo.current.length ? () => run(undo.current.at(-1)!, 'undo') : undefined,
    redo: redo.current.length ? () => run(redo.current.at(-1)!, 'redo') : undefined,
  }
}
