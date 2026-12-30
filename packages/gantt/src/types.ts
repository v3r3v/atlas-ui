export type LinkType = 'FS' | 'SS' | 'FF' | 'SF'
export type Link = { from: string; type: LinkType; lag: number }
export type Calendar = { weekdays: number[]; holidays: number[] }
export type Marker = { name: string; day: number; end?: number }
export type Task = {
  id: string
  name: string
  parent?: string
  group?: boolean
  start?: number
  duration: number
  progress: number
  owner?: string
  allocation?: number
  due?: number
  links?: Link[]
  color?: number
  actualStart?: number
  actualEnd?: number
  earliest?: number
  latest?: number
  fields?: Record<string, string>
}
export type Baseline = { name: string; dates: Record<string, [number, number]> }
export type Project = {
  tasks: Task[]
  name: string
  calendar: Calendar
  baselines: Baseline[]
  markers: Marker[]
  auto: boolean
}
export type Row = {
  id: string
  start?: number
  end?: number
  progress: number
  depth: number
  slack?: number
  over?: boolean
  late?: boolean
  conflict?: boolean
  count: number
  duration: number
}
export type Plan = {
  rows: Map<string, Row>
  first: number
  last: number
  duration: number
  conflicts: number
  critical: number
  overloaded: number
  recomputed: number
}
export type Scale = 'Day' | 'Week' | 'Month' | 'Quarter' | 'Year'
export type Layout = {
  timelineOnly?: boolean
  scale: Scale
  compact: boolean
  critical: boolean
  baseline: string
  showLinks: boolean
  grid: number
  columns: string[]
  fold: string[]
  zoom: number
  showMarkers: boolean
  filter: string
  search: string
}
export type Saved = {
  id: number
  name: string
  owner: string
  shared: boolean
  mine: boolean
  layout: Layout
}
export type EventRecord = { actor: string; at: string; action: string; details: string }
export type Workspace = {
  list: () => Promise<Saved[]>
  save: (name: string, shared: boolean, layout: Layout) => Promise<Saved[]>
  remove: (id: number) => Promise<Saved[]>
  history?: () => Promise<EventRecord[]>
  share: boolean
}
export type GanttProps = {
  project: Project
  onChange?: (project: Project) => void | Promise<void>
  workspace?: Workspace
  toolbar?: import('react').ReactNode
  saving?: boolean
  sectionMode?: boolean
  allowExport?: boolean
  onExport?: (format: string) => Promise<void>
  onReload?: () => void
  loadChildren?: (id: string) => Promise<Task[]>
  lazyGroups?: string[]
  initialLayout?: Partial<Layout>
  height?: number | string
  onLayoutChange?: (layout: Layout) => void
}
