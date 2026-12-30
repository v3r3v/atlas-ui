# Atlas Gantt

[Playground](http://127.0.0.1:5177/#gantt) · [Portfolio](http://127.0.0.1:5177/#portfolio) · [SQL schedule](http://127.0.0.1:5177/#sql-gantt) · [Types](../packages/gantt/src/types.ts) · [Installation](../README.md#reuse-in-another-app)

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

- Drag a bar, resize its ends or adjust progress. Drag its connector to another task to create a link. Click a connector to edit or remove a dependency. Use the row checkboxes to select multiple tasks and drag any selected bar to move the set. The progress ring marks completion independently. Hover for details, trace a dependency chain and check affected tasks and milestones before dropping.
- Click a task name for full details or right-click a row for actions. Focus a title and press F2 to rename. Use Alt with up or down to reorder and Alt with left or right to change nesting. Use Ctrl+Z and Ctrl+Shift+Z to undo or redo.
- Drag the divider to resize the task list. The pane hides columns that no longer fit. Hide the task list for a wider timeline. Fit the project or a selection and use the date range to jump to a day. Use Display for columns, compact rows and markers. Switch to Tasks for additional fields. Choose Workload to inspect daily assignments by person. Loads over 100% are highlighted.
- Project tools includes calendars, scheduling, baselines, timeline markers, templates and keyboard shortcuts. Save up to ten snapshots. Variance is the actual finish, or current forecast when unfinished, minus the baseline finish in calendar days. Without a baseline, an actual finish is compared with the current plan.
- Explore the launch, construction and training templates or create an empty plan. In-memory edits last while the schedule example is mounted. For durable edits, use the SQL schedule.

## Grid editing

Choose **Tasks** for the widest grid. Visible data columns in Timeline use the same editors. Add columns through Display. Select a cell and press F2, type or double-click. Enter commits and moves vertically, Tab moves horizontally and Escape cancels. Shift reverses movement. Dates use ISO format. Changing Finish recalculates duration on the working calendar.

Drag across cells or extend a selection with Shift and the arrow keys. The selection reports count and numeric statistics. Copy and paste tab-separated rectangles with Ctrl+C and Ctrl+V. Drag the fill handle to repeat a pattern or use Ctrl+D to fill from the first selected row. Paste and fill accept up to 500 target rows per change. Choose existing individual tasks. Group values, float and variance are calculated. A validation error rejects the entire batch. Undo and redo operate on batches. Use row selection and **Bulk edit** for nonadjacent tasks, custom fields and predecessor changes.

## Planning across projects

- **Workload** shows daily capacity. Open a load to inspect its assignments. Level an overload by moving a task to a free working slot or assigning another available person. Review the resulting schedule before applying. Suggestions use the loaded tasks, a 100% working-day limit and the task’s latest finish. Check downstream changes before accepting a proposal.
- **What-if scenario** starts an isolated copy of the current full project. Make normal edits, compare dates and resource counts, then discard or confirm replacement. Drafts live in memory. Leaving the workspace clears them.
- **Portfolio** compares two schedules. The local examples and projects you create there are in memory. The [SQL portfolio](http://127.0.0.1:5177/#portfolio) reads summaries before loading any tasks. Open an entire project or use its layers button to search connected sections. Each section contains complete groups and both ends of every dependency. One highly connected project can form a single section. Critical path and capacity in section mode reflect only the loaded section. Open the full project for structural changes, scenarios or changes to project settings.

## Scheduling rules

Use `day('2027-02-08')` to convert an ISO date into an integer day, and `iso(n)` to convert back. `today()` uses your local calendar day. Working weekdays use Sunday as 0. Holidays are integer dates. Duration is expressed in working days with inclusive displayed finish dates. A duration of zero creates a milestone. Leave start undefined to keep a task in the backlog.

Each task has a stable unique ID. Parent IDs must refer to groups. Group dates roll up from children. Attach predecessor links to individual tasks. Finish-to-start, start-to-start, finish-to-finish and start-to-finish use FS, SS, FF and SF. Positive lag adds working days. Negative lag overlaps tasks. Cyclic links and parent loops are rejected.

Automatic mode respects requested starts, earliest starts and predecessor bounds. Manual mode flags dependency conflicts. A latest finish or due date can flag an exception. Float is measured in working days. Resource warnings flag overload for review and leave assignment decisions to the planner.

Use `schedule(project)` from `@v3r3v/gantt/engine` outside React. It returns a plan with a row map by ID. Use `createScheduler()` to reuse the graph across consecutive immutable edits. Small edits to a large plan reuse its graph and update affected rows and ancestor groups. Date edits may recalculate a connected component. Changes to project boundaries, capacity thresholds or graph structure can require a full pass.

## SQL and scale

The [sample client](../apps/playground/remote.ts) and [server](../server/gantt.mjs) use same-origin JSON POSTs under `/api/gantt/`.

| Operation | Behavior |
| --- | --- |
| `portfolio`, `sections` | List projects for the current team and region or read the section names, IDs and sizes at a project revision. |
| `open`, `page` | Pass a project key and an optional section key to the page request and read batches of up to 1,000 tasks at the requested revision. |
| `save` | Send revision, project config, removed IDs and positioned task upserts. The server validates the resulting graph and writes the changes and audit event in one transaction. A stale revision returns HTTP 409. |
| `views`, `views/save`, `views/remove` | Read personal and team layouts, save personal or shared layouts and remove owned views. |
| `history`, `export` | Inspect recent audit records or record an authorized export request. Each schedule change records a count and a sample of up to 25 task changes. |

SQL projects use the same API with a project key (default `main`). The playground queues saves in the background, combines pending changes and shows the last acknowledged revision on error. A retry preserves pending edits. For a conflict, save the full project as a copy or recover a temporary scenario before discarding changes. Concurrent writes use one revision per project. Small metadata edits write changed rows and update summary counts. Schedule, resource and structure changes validate the full graph on the server. The lazy hierarchy example uses `loadChildren` and `lazyGroups` in read-only mode. Its rollups reflect loaded tasks.

The scheduler accepts up to 100,000 rows. The timeline renders a window of rows, time labels and connectors. Starting at 1,500 rows, a module worker calculates the plan in supported browsers. For large plans, dragging previews up to 3,000 connected tasks. Larger dependency chains recalculate on drop. The worker sends changed rows for incremental operations. Undo retains 50 changes, reduced to eight for projects above 10,000 rows.

### Sample benchmark

Three local runs of `npm run benchmark` in installed headless Chrome against the development server produced these medians. Times are milliseconds. The benchmark switches in-memory examples, scrolls to the end and simulates a 12-step drag. The drag column includes automated pointer movement and waiting for Undo. Drop measures pointer release to Undo being enabled, using a DOM observer in the browser. The separate engine test edits one of many eight-task chains.

| Rows | Example load | Rendered rows | Scroll + two frames | Drag through update | Drop | Engine recalculation |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 114 | 21 | 25 | 268 | 62 | 1 |
| 10,000 | 133 | 21 | 18 | 118 | 18 | 2 |
| 100,000 | 913 | 21 | 29 | 270 | 87 | 21 |

These figures exclude SQL round trips and vary with hardware, browser load and graph shape. Test representative data and concurrency before setting performance targets.

## File interchange

Use an exported CSV or XLSX as a starter. The task importer expects a Name column. Use ISO date strings and values on the first sheet. The XLSX reader handles the standard sheet1 worksheet, rejects formulas and limits expanded content to 40 MB. Input files are capped at 32 MB. Import previews the replacement task list before you apply it. Test large files separately because file processing uses browser memory.

Use a JSON template for a reusable project structure. Applying it shifts dates and clears progress, actuals and baselines. The vector PDF provides a compact timeline. Use browser printing for non-Latin text.
