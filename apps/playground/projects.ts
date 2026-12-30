import { today, allDays, standard, type Task, type Project } from '@v3r3v/gantt'
export const people = [
  'Ari Chen',
  'Eva Brown',
  'Sam Kim',
  'Mia Chen',
  'Jon Reed',
  'Leo Park',
  'Nia Davis',
]
export const examplesG = [
  'Meridian launch',
  'Site construction',
  'Training rollout',
  'Blank project',
  '1,000 tasks',
  '10,000 tasks',
  '100,000 tasks',
  'Lazy hierarchy',
  'SQL Server',
]
export function initial(name: string): Project {
  return { name, tasks: [], auto: true, calendar: allDays(), markers: [], baselines: [] }
}
export function childTasks(parent: string, start: number, size = 100): Task[] {
  return Array.from({ length: size }, (_, i) => ({
    id: parent + '-' + i,
    parent,
    name: 'Activity ' + (i + 1),
    start: start + (i % 20),
    duration: 1 + (i % 6),
    color: i % 5,
    progress: (i * 17) % 101,
    owner: people[i % 7],
    allocation: 10,
    links: i % 8 ? [{ from: parent + '-' + (i - 1), type: 'FS', lag: 0 }] : [],
  }))
}
export function exampleG(n: number): Project {
  const t = today(),
    p = initial(examplesG[n])
  if (n === 3) return p
  if (n >= 4 && n <= 7) {
    const size = n === 7 ? 1000 : 10 ** (n - 3)
    for (let i = 0; i < size; i++) {
      const id = 'block' + i
      p.tasks.push({
        id,
        name: 'Workstream ' + String(i + 1).padStart(4, '0'),
        group: true,
        progress: 0,
        duration: 0,
      })
      if (n !== 7) p.tasks.push(...childTasks(id, t - 12 + (i % 10), 99))
    }
    return p
  }
  const names =
    n === 1
      ? [
          [
            'Site preparation',
            'Survey the site',
            'Confirm site access',
            'Permits & approvals',
            'Excavation',
            'Inspection',
          ],
          [
            'Structure',
            'Foundations',
            'Frame assembly',
            'Install utilities',
            'Fit out interiors',
            'Handover',
          ],
          [
            'Closeout',
            'Final checks',
            'Punch list',
            'Maintenance plan',
            'Client walkthrough',
            'Sign off',
          ],
        ]
      : n === 2
        ? [
            [
              'General onboarding',
              'Welcome session',
              'Workplace safety',
              'Company policies',
              'Security training',
              'Orientation complete',
            ],
            [
              'Department training',
              'Process overview',
              'Role essentials',
              'Equipment safety',
              'Job shadowing',
              'Skills review',
            ],
            [
              'Area qualification',
              'Practice tasks',
              'Mentor review',
              'Final assessment',
              'Manager sign-off',
              'Certification',
            ],
          ]
        : [
            [
              'Research & strategy',
              'Discovery workshops',
              'Audience research',
              'Product positioning',
              'Creative brief',
              'Strategy sign-off',
            ],
            [
              'Brand & design',
              'Visual direction',
              'Design system',
              'Website prototypes',
              'Usability testing',
              'Design handoff',
            ],
            [
              'Development',
              'Landing page',
              'Product integration',
              'Analytics setup',
              'Quality assurance',
              'Release candidate',
            ],
            [
              'Launch campaign',
              'Content production',
              'Launch copy',
              'Press outreach',
              'Final review',
              'Public launch',
            ],
          ]
  const starts = [
    [-9, -6, -3, 0, 4],
    [-5, -1, 3, 7, 11],
    [5, 7, 10, 15, 19],
    [6, 10, 15, 19, 22],
  ]
  const progress = [
    [100, 100, 75, 25, 0],
    [100, 55, 20, 0, 0],
    [10, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ]
  if (n === 1) p.calendar = standard()
  const baseline: Record<string, [number, number]> = {}
  names.forEach(([name, ...items], j) => {
    const parent = 'phase' + j
    p.tasks.push({ id: parent, name, group: true, progress: 0, duration: 0, color: j })
    items.forEach((name, i) => {
      const id = parent + '-' + i,
        start = t + starts[j][i],
        duration = [3, 4, 5, 4, 0][i],
        done = progress[j][i]
      p.tasks.push({
        id,
        parent,
        name,
        owner: people[(i + 3 * j) % 7],
        progress: done,
        start,
        duration,
        color: j,
        allocation: 75,
        due: i === 4 ? start + 1 : undefined,
        actualStart: done ? start : undefined,
        actualEnd: done === 100 ? start + duration - 1 : undefined,
        fields: { Priority: i === 2 ? 'High' : 'Normal' },
        links: i ? [{ from: parent + '-' + (i - 1), lag: [0, 0, -1, -2, 0][i], type: 'FS' }] : [],
      })
      baseline[id] = [start - (i % 2), start + Math.max(0, duration - 1) - (i % 2)]
    })
  })
  p.tasks.push(
    { id: 'backlog', name: 'Backlog', group: true, duration: 0, progress: 0 },
    {
      id: 'retro',
      parent: 'backlog',
      name: 'Project retrospective',
      progress: 0,
      duration: 3,
      color: 4,
    },
  )
  p.baselines = [{ name: 'Original plan', dates: baseline }]
  p.markers = [
    { name: 'Review', day: t + 8 },
    { name: 'Release', day: t + 22 },
  ]
  return p
}
