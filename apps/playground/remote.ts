import type { Workspace, Project, Task, Saved } from '@v3r3v/gantt'
import { post, type Session } from './service'
export const sqlViews = ({ user }: Session): Workspace => ({
  share: user.share,
  list: () => post('gantt/views'),
  save: (name, shared, layout) => post('gantt/views/save', { name, shared, layout }),
  remove: (id) => post('gantt/views/remove', { id }),
  history: user.audit ? () => post('gantt/history') : undefined,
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
export async function load(signal: AbortSignal) {
  const { revision, config } = await post<{ revision: number; config: Omit<Project, 'tasks'> }>(
    'gantt/open',
    {},
    signal,
  )
  if (!revision) return
  const tasks: Task[] = []
  for (;;) {
    const page = await post<{ tasks: Task[] }>('gantt/page', { offset: tasks.length, revision }, signal)
    tasks.push(...page.tasks)
    if (page.tasks.length < 1000) break
  }
  return { project: { ...config, tasks }, revision }
}
export type Remote = { revision: number; project: Project }
export async function store(next: Project, previous?: Remote): Promise<Remote> {
  const { tasks, ...config } = next
  const old = new Map((previous?.project.tasks || []).map((t, i) => [t.id, { i, t }]))
  const upsert = tasks.flatMap((task, position) => {
    const prev = old.get(task.id)
    old.delete(task.id)
    return prev && prev.i === position && prev.t === task ? [] : [{ task, position }]
  })
  const { revision } = await post<{ revision: number }>('gantt/save', {
    config,
    revision: previous?.revision || 0,
    removed: [...old.keys()],
    upsert,
  })
  return { revision, project: next }
}
