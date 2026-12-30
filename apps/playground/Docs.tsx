import { useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Copy,
  Database,
  ChartGantt,
  CalendarDays,
  Layers,
  ListTree,
  Sheet,
} from 'lucide-react'

const local = `import { AdvancedTable, memorySource, type Field } from '@v3r3v/advanced-table'
import '@v3r3v/advanced-table/style.css'

type Item = { id: number; revision: number; item: string; units: number }

const fields: Field<Item>[] = [
  { key: 'item', label: 'Product', editable: true },
  { key: 'units', label: 'Units', type: 'number', editable: true,
    validate: n => Number.isInteger(n) && +n >= 0 ? undefined : 'Enter whole units' },
]

const inventory = memorySource<Item>([
  { id: 1, revision: 0, item: 'Task chair', units: 4 },
  { id: 2, revision: 0, item: 'Desk lamp', units: 7 },
], { sum: ['units'] })

export function Inventory() {
  return <AdvancedTable label="Stock" columns={fields} source={inventory}
    storageKey="stock-v1" />
}`
const snippets = {
  Gantt: `import { useState } from 'react'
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
}`,
  'Local rows': local,
  'HTTP API': `import { httpSource, type Source } from '@v3r3v/advanced-table'

// Replace inventory in the local example with this adapter.
const inventory = httpSource<Item>('/api', {
  splitReads: true, distinct: true, exportSelection: true,
})

// Expose just query for a read-only table.
const report: Source<Item> = { query: inventory.query }`,
  'Custom columns': `const fields: Field<Item>[] = [
  { key: 'item', label: 'Product', section: 'Catalog',
    width: 220, groupable: true, render: row => <strong>{row.item}</strong> },
  { key: 'units', label: 'Stock', section: 'Inventory',
    align: 'right', type: 'number', editable: true,
    format: value => Number(value).toLocaleString(),
    validate: value => +value < 0 ? 'Stock cannot be negative' : undefined },
]`,
  Theme: `/* Load after the package stylesheet. */
.atlas {
  --at-height: 620px;
  --at-accent: #3153b7;
  --at-highlight: #edf3ff;
  --at-line: #d5dce7;
  --at-radius: 6px;
}
[data-theme="dark"] .atlas {
  --at-bg: #111827;
  --at-fg: #f8fafc;
  --at-muted: #aab7ce;
  --at-line: #36415a;
  --at-soft: #233049;
  --at-accent: #9cbcff;
  --at-highlight: #263957;
}`,
}
const examples = [
  {
    id: 'gantt',
    icon: ChartGantt,
    name: 'Gantt timeline',
    text: 'Drag linked tasks and explore critical paths.',
  },
  {
    id: 'sql-gantt',
    icon: CalendarDays,
    name: 'Team schedule',
    text: 'Save a project and share views in SQL Server.',
  },
  {
    id: 'scroll',
    icon: Database,
    name: 'Virtual scroll',
    text: 'Browse a million orders in SQL Server.',
  },
  { id: 'sheet', icon: Sheet, name: 'Spreadsheet', text: 'Paste cells and undo edits in a local copy.' },
  { id: 'groups', icon: Layers, name: 'Grouped rows', text: 'Move orders between status groups.' },
  { id: 'tree', icon: ListTree, name: 'Tree rows', text: 'Expand an order to reveal its items.' },
]
export function Docs() {
  const [tab, set] = useState<keyof typeof snippets>('Gantt')
  const [message, report] = useState('Copy')
  const code = snippets[tab]
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      report('Copied')
    } catch {
      report('Select text to copy')
    }
  }
  return (
    <article className="docs">
      <h1>Atlas UI guides</h1>
      <p>Start with a working example, then connect your own data source.</p>
      <div className="doc-examples">
        {examples.map(({ icon: Icon, name, text, id }) => (
          <a href={'#' + id} key={id}>
            <Icon size={19} />
            <strong>{name}</strong>
            <ArrowUpRight size={15} />
            <span>{text}</span>
          </a>
        ))}
      </div>
      <section>
        <h2>Use Atlas in a React app</h2>
        <p>
          Build the workspace packages and install the local archives in your app. Import each
          component’s stylesheet once. Gantt uses Core and the shared editing module from Advanced Table. Install all three packages together.
        </p>
        <div className="doc-tabs">
          {(Object.keys(snippets) as (keyof typeof snippets)[]).map((key) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                set(key)
                report('Copy')
              }}
            >
              {key}
            </button>
          ))}
        </div>
        <div className="doc-code">
          <button onClick={copy}>
            {message === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
            {message}
          </button>
          <pre>
            <code>{code}</code>
          </pre>
        </div>
      </section>
      <section>
        <h2>Scheduling with Gantt</h2>
        <p>
          Drag a task to move it. Drag either end to resize it or pull the connector to a second task to
          add a dependency. Right-click a row for task actions. Under <b>Project tools</b>, set working
          days and holidays, then capture a baseline before changing the schedule.
        </p>
        <p>
          Use <code>day('2027-03-15')</code> to convert an ISO date and <code>iso(dayNumber)</code> to
          convert back. Durations and dependency lag use working days. Zero duration creates a milestone.
          Omit the start date for backlog items.
        </p>
        <p>
          Pass an immutable project. Omit <code>onChange</code> for read-only access. For SQL saves,
          await the update before setting the new project. Reject a failed save to restore the previous
          schedule. The SQL example checks revisions and lets you refresh after a conflict.
        </p>
      </section>
      <section>
        <h2>Advanced Table for large datasets</h2>
        <p>
          Choose <b>Display → Virtual scroll</b> to fetch 200 rows at a time. Use the footer to jump
          between 100,000-row sections. Pages and Spreadsheet let you group, expand and reorder rows.
        </p>
        <p>
          Rows load first while SQL Server calculates totals. Search by order ID, use a prefix such as{' '}
          <code>Pine*</code> or enter ordinary text for substring matches. Group counts cover all
          matches. Choose <b>View group</b> to page through a single group. Use{' '}
          <b>Export → All matching rows</b> to stream the visible columns for every match.
        </p>
      </section>
      <section>
        <h2>Advanced Table editing and analysis</h2>
        <p>
          Right-click a column header for <b>Filter by values</b>, auto-fit and pinning. Use{' '}
          <b>Table tools → Conditional formatting</b> to color matching cells. Save the rules with your
          view using the plus button above the search field.
        </p>
        <p>
          Extend a range with Shift and the arrow keys to see selection statistics. Drag its green corner
          to repeat values or press <kbd>Ctrl</kbd> + <kbd>D</kbd> to fill down from the first row.
        </p>
        <p>
          Double-click a cell or press <kbd>F2</kbd>. Press <kbd>Enter</kbd> to commit or <kbd>Esc</kbd>{' '}
          to cancel. Drag across cells to copy, or paste up to 500 tab-separated rows into editable
          columns on a loaded page. Undo and redo apply to cell edits. A row move clears this history.
        </p>
        <p>
          Shift-click headers for multi-column sorting. Clear the sort to restore manual ordering. Drag a
          row by its grip or click the grip to choose a destination. SQL changes persist. Local examples
          reset when you leave the dataset.
        </p>
      </section>
      <section>
        <h2>Advanced Table data source</h2>
        <p>
          Implement only the methods your app supports. The HTTP adapter uses the same origin for data,
          edits and optional workspace features.
        </p>
        <dl>
          {[
            [
              'POST /query',
              'Send offset, limit, search, filters, logic, sort and optional group or scope. Return rows, total, totals and any groups. Forward the abort signal to your fetch call.',
            ],
            [
              'POST /page and /summary',
              'Enable splitReads to render rows before totals. Return a cursor for sequential pages when available.',
            ],
            [
              'POST /values',
              'Enable distinct to search a column across filtered rows. Return values and a more flag.',
            ],
            [
              'POST /edit',
              'Send a changes array of ID, revision and patch objects. Validate and save the batch in one transaction. Return IDs and new revisions, or HTTP 409 for a stale row.',
            ],
            [
              'POST /move',
              'Send id, target, revision and an optional group. A null target changes group membership without changing the row position.',
            ],
            [
              'POST /export',
              'Submit a form with query as JSON, including the desired column keys. Return a CSV attachment for the full filtered set.',
            ],
          ].map(([name, text]) => (
            <div key={name}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <p>
          This playground uses synthetic data and Windows authentication to SQL Server. The self-hosted
          server adds sign-in, roles, regional access, team views and audit history. Follow the
          self-hosting guide in the repository before deployment.
        </p>
      </section>
    </article>
  )
}
