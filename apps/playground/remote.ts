import type { Workspace, Project, Task, Saved } from '@v3r3v/gantt'
import { post, type Session } from './service'
export const sqlViews = ({ user }: Session, projectKey = 'main'): Workspace => ({
  share: user.share,
  list: () => post('gantt/views', { projectKey }),
  save: (name, shared, layout) => post('gantt/views/save', { name, shared, layout, projectKey }),
  remove: (id) => post('gantt/views/remove', { id, projectKey }),
  history: user.audit ? () => post('gantt/history', { projectKey }) : undefined,
})
export function localViews(): Workspace {
  let views: Saved[] = [],
    i = 0
  return {
    share: false,
    list: async () => views,
    save: async (name, _shared, layout) => {
      views = [
        ...views.filter((v) => v.name !== name),
        { name, layout, owner: 'Local', shared: false, id: ++i, mine: true },
      ]
      return views
    },
    remove: async (id) => {
      views = views.filter((v) => v.id !== id)
      return views
    },
  }
}
import type { PortfolioItem, Section } from '@v3r3v/gantt'
export const portfolio = () => post<PortfolioItem[]>('gantt/portfolio')
export const sections = (projectKey: string, revision: number) =>
  post<Section[]>('gantt/sections', { projectKey, revision })
export async function load(
  signal: AbortSignal,
  projectKey = 'main',
  section?: string,
): Promise<Remote | undefined> {
  const { revision, config } = await post<{ revision: number; config: Omit<Project, 'tasks'> }>(
    'gantt/open',
    { projectKey },
    signal,
  )
  if (!revision) return
  const tasks: Task[] = [],
    positions: number[] = []
  for (;;) {
    const page = await post<{ tasks: Task[]; positions: number[] }>(
      'gantt/page',
      { offset: tasks.length, revision, projectKey, section },
      signal,
    )
    tasks.push(...page.tasks)
    positions.push(...page.positions)
    if (page.tasks.length < 1000) break
  }
  if (section && !tasks.length) throw Error('Section changed. Choose a new section from the portfolio.')
  return { project: { ...config, tasks }, revision, projectKey, section, positions }
}
export type Remote = {
  revision: number
  project: Project
  projectKey: string
  section?: string
  positions?: number[]
}
export async function store(
  next: Project,
  previous?: Remote,
  projectKey = previous?.projectKey ?? 'main',
): Promise<Remote> {
  const { tasks, ...config } = next
  if (previous?.section) {
    const { tasks: original, ...settings } = previous.project
    if (
      JSON.stringify(settings) !== JSON.stringify(config) ||
      tasks.length !== original.length ||
      tasks.some(
        (t, i) =>
          t.id !== original[i].id || t.parent !== original[i].parent || t.group !== original[i].group,
      )
    )
      throw Error('Open the full project to change its structure or settings.')
  }
  const old = new Map((previous?.project.tasks || []).map((t, i) => [t.id, { i, t }]))
  const upsert = tasks.flatMap((task, position) => {
    const prev = old.get(task.id)
    old.delete(task.id)
    return prev && prev.i === position && prev.t === task
      ? []
      : [{ task, position: previous?.section ? previous.positions![position] : position }]
  })
  const { revision } = await post<{ revision: number }>('gantt/save', {
    projectKey,
    config,
    revision: previous?.revision || 0,
    removed: [...old.keys()],
    upsert,
  })
  return { ...previous, projectKey, revision, project: next }
}
