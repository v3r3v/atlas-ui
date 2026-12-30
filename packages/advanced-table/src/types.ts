import type { ReactNode } from 'react'
export type Value = string | number
export interface RecordBase {
  id: string | number
  revision: number
}
export type Filter = {
  field: string
  op: 'contains' | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'starts'
  value: string
}
export interface Query {
  offset: number
  limit: number
  search: string
  filters: Filter[]
  logic: 'and' | 'or'
  sort: { id: string; desc: boolean }[]
  group?: string
  selections?: Record<string, string[]>
  after?: { key: string | number; id: number }
  scope?: { field: string; value: string }
}
export type Totals = Record<string, number | string>
export type Group = { key: string; count: number; totals: Totals }
export interface Result<T> {
  rows: T[]
  total: number
  groups?: Group[]
  totals?: Totals
  ms?: number
  engine?: string
  cursor?: Query['after']
}
export interface Change {
  id: RecordBase['id']
  revision: number
  patch: Record<string, Value>
}
export interface HttpOptions {
  splitReads?: boolean
  distinct?: boolean
  exportSelection?: boolean
  allowExport?: boolean
  allowEdit?: boolean
  allowMove?: boolean
  workspace?: { share: boolean; audit: boolean }
  onUnauthorized?: () => void
}
export interface Source<T extends RecordBase> {
  query: (request: Query, signal: AbortSignal) => Promise<Result<T>>
  distinct?: (
    q: Query,
    field: string,
    search: string,
    signal: AbortSignal,
  ) => Promise<{ values: string[]; more: boolean }>
  summary?: (q: Query, signal: AbortSignal) => Promise<Pick<Result<T>, 'total' | 'totals' | 'groups'>>
  page?: (q: Query, signal: AbortSignal) => Promise<Result<T>>
  allowExport?: boolean
  recalculate?: (row: T) => T
  workspace?: Workspace
  update?: (changes: Change[]) => Promise<RecordBase[]>
  exportRows?: (ids: T['id'][], fields: string[]) => void | Promise<void>
  exportAll?: (query: Query, fields: string[]) => void | Promise<void>
  move?: (
    id: T['id'],
    target: T['id'] | null,
    group?: { field: string; value: string },
    revision?: number,
  ) => Promise<void>
}
export interface Field<T> {
  key: Extract<keyof T, string>
  label: string
  type?: 'text' | 'number' | 'date' | 'select'
  options?: readonly string[]
  width?: number
  editable?: boolean
  groupable?: boolean
  section?: string
  align?: 'left' | 'right'
  render?: (row: T) => ReactNode
  format?: (value: Value) => string
  validate?: (value: Value, row: T) => string | undefined
}
export type Style = 'Default' | 'Dense' | 'Striped' | 'Bordered' | 'Borderless' | 'Card'
export type Mode = 'Pages' | 'Virtual scroll' | 'Spreadsheet'
export type Rule = {
  field: string
  op: Filter['op']
  value: string
  tone: 'mint' | 'amber' | 'rose' | 'blue'
}
export type StoredView = { id: number; view: View; owner: string; shared: boolean; mine: boolean }
export type Audit = {
  id: number
  at: string
  actor: string
  action: string
  orderId: number | null
  detail: Record<string, unknown>
}
export interface Workspace {
  views: () => Promise<StoredView[]>
  save: (view: View, shared: boolean) => Promise<StoredView[]>
  remove: (id: number) => Promise<StoredView[]>
  history?: (orderId?: number) => Promise<Audit[]>
  share: boolean
}
export type View = {
  selections?: Query['selections']
  rules?: Rule[]
  name: string
  filters?: Filter[]
  sort?: Query['sort']
  group?: string
  mode?: Mode
  style?: Style
  hidden?: string[]
  pinned?: { left: string[]; right: string[] }
  limit?: number
  search?: string
  logic?: Query['logic']
  order?: string[]
  sizes?: Record<string, number>
  bands?: boolean
  totals?: boolean
}
export interface TableProps<T extends RecordBase> {
  label: string
  source: Source<T>
  columns: Field<T>[]
  storageKey?: string
  views?: View[]
  childrenOf?: (row: T) => T[] | undefined
  detail?: (row: T) => ReactNode
  summarizeSelection?: (rows: T[]) => ReactNode
  selectionActions?: (rows: T[], clear: () => void) => ReactNode
  onQuery?: (q: Query) => void
}
