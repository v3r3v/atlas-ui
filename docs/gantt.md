# Atlas Gantt

[Playground](http://127.0.0.1:5177/#gantt) · [SQL schedule](http://127.0.0.1:5177/#sql-gantt) · [Types](../packages/gantt/src/types.ts) · [Installation](../README.md#reuse-in-another-app)

## React example

```tsx
import { useState } from 'react'
import { Gantt, standard, today, type Project } from '@v3r3v/gantt'
import '@v3r3v/gantt/style.css'

export function LaunchPlan() {
  const [project, setProject] = useState<Project>(() => ({
    name: 'Launch', auto: true, calendar: standard(), markers: [], baselines: [],
    tasks: [
      { id: 'a', name: 'Prepare', start: today(), duration: 3, progress: 40 },
      { id: 'b', name: 'Review', start: today(), duration: 1, progress: 0,
        links: [{ from: 'a', type: 'FS', lag: 0 }] },
    ],
  }))
  return <Gantt project={project} onChange={setProject} />
}
```

Keep project and task objects immutable. Reuse unchanged task objects to help the scheduler and SQL adapter identify edits. Omit `onChange` to render a read-only plan. To save remotely, return a promise from `onChange` and update your state after the save succeeds. Rejection restores the last plan. Pass `onReload` for conflict recovery.

Use `initialLayout` and `onLayoutChange` to integrate your preferences. An optional `workspace` adapter manages named layouts and history. Set `allowExport` and `onExport` to control the built-in file actions. Apply permissions at the API boundary on every request. Users who can read a task already have its data in their browser.

## Working on the timeline

- Drag a bar, resize its ends or adjust progress. Drag its connector to another task to create a link. Click a connector to edit or remove a dependency. Select multiple tasks to shift them together.
- Click a task name for full details or right-click a row for actions. Focus a title and press F2 to rename. Use Alt with up or down to reorder and Alt with left or right to change nesting. Use Ctrl+Z and Ctrl+Shift+Z to undo or redo.
- Drag the divider to resize the task list. Use Display for columns, compact rows and markers. Switch to Tasks for additional fields. Choose Workload to inspect daily assignments by person. Loads over 100% are highlighted.
- Project tools includes calendars, scheduling, baselines, timeline markers, templates and keyboard shortcuts. Save up to ten snapshots. Variance is the actual finish, or current forecast when unfinished, minus the baseline finish in calendar days. Without a baseline, an actual finish is compared with the current plan.
- Explore the launch, construction and training templates or create an empty plan. In-memory edits last while the schedule example is mounted. For durable edits, use the SQL schedule.

## Scheduling rules

Use `day('2027-02-08')` to convert an ISO date into an integer day, and `iso(n)` to convert back. `today()` uses your local calendar day. Working weekdays use Sunday as 0. Holidays are integer dates. Duration is expressed in working days with inclusive displayed finish dates. A duration of zero creates a milestone. Leave start undefined to keep a task in the backlog.

Each task has a stable unique ID. Parent IDs must refer to groups. Group dates roll up from children. Attach predecessor links to individual tasks. Finish-to-start, start-to-start, finish-to-finish and start-to-finish use FS, SS, FF and SF. Positive lag adds working days. Negative lag overlaps tasks. Cyclic links and parent loops are rejected.

Automatic mode respects requested starts, earliest starts and predecessor bounds. Manual mode flags dependency conflicts. A latest finish or due date can flag an exception. Float is measured in working days. Resource warnings flag overload for review and leave assignment decisions to the planner.

Use `schedule(project)` from `@v3r3v/gantt/engine` outside React. It returns a plan with a row map by ID. Use `createScheduler()` to reuse the graph across consecutive immutable edits. A changed duration invalidates the affected forward chain. Float, rollups and resource analysis still consider the wider project.

## SQL and scale

The [sample client](../apps/playground/remote.ts) and [server](../server/gantt.mjs) use same-origin JSON POSTs under `/api/gantt/`.

| Operation | Behavior |
| --- | --- |
| `open`, `page` | Open the team and region schedule and read batches of up to 1,000 tasks at the requested revision. |
| `save` | Send revision, project config, removed IDs and positioned task upserts. The server validates the resulting graph and writes the changes and audit event in one transaction. A stale revision returns HTTP 409. |
| `views`, `views/save`, `views/remove` | Read personal and team layouts, save personal or shared layouts and remove owned views. |
| `history`, `export` | Inspect recent audit records or record an authorized export request. Each schedule change records a count and a sample of up to 25 task changes. |

The SQL example uses one project per team and region. It loads the complete dependency graph for editing. Saves check the full project and reject competing edits. Refresh to retrieve the latest revision. The lazy hierarchy example uses `loadChildren` and `lazyGroups` in read-only mode. Its rollups reflect loaded tasks.

The scheduler accepts up to 100,000 rows. The timeline renders a window of rows, time labels and connectors. Starting at 1,500 rows, a module worker calculates the plan in supported browsers. Above 800 rows, full linked recalculation waits for drop while the dragged bar previews its position. Undo retains 50 changes, reduced to eight for projects above 10,000 rows.

### Sample benchmark

One local run of `npm run benchmark` with installed headless Chrome against the development server produced these results. All times are milliseconds. The benchmark switches in-memory examples, scrolls to the end and simulates a 12-step drag until Undo becomes available. The separate engine test edits one of many eight-task chains.

| Rows | Example load | Rendered rows | Scroll + two frames | Drag through update | Engine recalculation |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 118 | 21 | 123 | 188 | 2 |
| 10,000 | 167 | 21 | 21 | 213 | 11 |
| 100,000 | 917 | 21 | 30 | 685 | 222 |

These figures exclude SQL round trips and vary with hardware, browser load and graph shape. Test representative data and concurrency before setting performance targets.

## File interchange

Use an exported CSV or XLSX as a starter. The task importer expects a Name column. Use ISO date strings and values on the first sheet. The XLSX reader handles the standard sheet1 worksheet, rejects formulas and limits expanded content to 40 MB. Input files are capped at 32 MB. Import previews the replacement task list before you apply it. Test large files separately because file processing uses browser memory.

Use a JSON template for a reusable project structure. Applying it shifts dates and clears progress, actuals and baselines. The vector PDF provides a compact timeline. Use browser printing for non-Latin text.
