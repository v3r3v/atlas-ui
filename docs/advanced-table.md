# Atlas Advanced Table

A React and TypeScript data grid for teams moving large spreadsheets into database-backed apps. The component uses TanStack Table and Virtual. An editable order ledger demonstrates the same grid against a million synthetic rows in SQL Server, a small local array and a hierarchy.

![Order ledger showing pinned fields, views, SQL Server totals and pagination](ledger.png)

## Try it locally

Use Node 24 and npm. From a checkout of this repository, run

```sh
npm ci
npm run dev
```

Open the [playground](http://127.0.0.1:5177/#playground) or [interactive documentation](http://127.0.0.1:5177/#docs). The default example connects to the database below. Without SQL Server, open one of the in-memory examples directly.

| Playground | Try this |
| --- | --- |
| [Spreadsheet](http://127.0.0.1:5177/#sheet) | Double-click a value, paste a rectangle or select two rows and choose Edit. |
| [Grouped rows](http://127.0.0.1:5177/#groups) | Drag the last row of a group onto the next header. Choose View group to browse all matches in it. |
| [Tree rows](http://127.0.0.1:5177/#tree) | Expand orders to see their line items. This example is read-only. |
| [Virtual scroll](http://127.0.0.1:5177/#scroll) | Jump to the last 100,000-row section of the SQL dataset. Scroll to request individual blocks. |

Local examples keep edits in memory. SQL edits persist. The playground remembers column and display preferences in the browser. Named SQL views are saved on the server. Local array views last for the current session. The direct example links open fresh layouts.

### SQL Server demo

The demo uses a local SQL Server instance, Windows integrated authentication, Microsoft ODBC Driver 18, and the native `msnodesqlv8` driver. The Node process connects under its Windows identity. The default connection trusts the local server certificate.

On a **new** instance, create the dedicated sample database once from the repository root with a Windows login allowed to create databases. Skip this step if `AtlasTableDemo` is already installed.

```powershell
sqlcmd -S localhost -E -C -b -I -i server/setup.sql
```

Keep `-b` so sqlcmd stops if the database exists. The script creates `AtlasTableDemo.dbo.AtlasOrders`, one million fictional orders, a computed amount, indexes and sparse ranks for manual ordering. It includes the rank migration. Expect a persistent database and disk usage for data, indexes and the transaction log.

For an **existing** AtlasTableDemo with manual ordering, apply only the idempotent upgrade below. It adds the audit and saved-view tables and additional indexes.

```powershell
sqlcmd -S localhost -E -C -b -I -i server/enterprise.sql
sqlcmd -S localhost -E -C -b -I -i server/gantt.sql
```

The Vite preview accepts only the default synthetic database. For a private deployment, follow the [self-hosting guide](self-hosting.md). It covers Windows sign-in, local accounts, roles, TLS, SQL permissions and optional full-text indexing.

## Reuse the component

Build the packages with `npm run library`, then run `npm pack --workspace @v3r3v/advanced-table` from the repository root. Install the resulting archive in your React 18.2 or 19 project. The table can be used independently. The archive includes the ESM component, type declarations and stylesheet. Use `@v3r3v/advanced-table/source` for data adapters without loading the grid. Import `parseValue`, `fillRows` and `rangeStats` from `@v3r3v/advanced-table/editing` for the same validation, fill and range calculations used by Atlas Gantt.

```tsx
import { AdvancedTable, memorySource, type Field } from '@v3r3v/advanced-table'
import '@v3r3v/advanced-table/style.css'

type Item = { id: number; revision: number; item: string; units: number }

const fields: Field<Item>[] = [
  { key: 'item', label: 'Product', editable: true },
  {
    key: 'units', label: 'Units', type: 'number', editable: true,
    validate: n => Number.isInteger(n) && +n >= 0 ? undefined : 'Enter whole units',
  },
]

const source = memorySource<Item>([
  { id: 1, revision: 0, item: 'Task chair', units: 4 },
  { id: 2, revision: 0, item: 'Desk lamp', units: 7 },
], { sum: ['units'] })

export function Inventory() {
  return <AdvancedTable label="Stock" source={source} columns={fields} storageKey="stock-v1" />
}
```

Switch to a backend by defining `const source = httpSource<Item>('/api')` with the named import `httpSource`. For a different API shape, implement [Source<T>](../packages/advanced-table/src/types.ts). Only `query` is required. Keep the source and column array stable, give every row a unique string or numeric ID and increment its numeric revision after writes. A read-only source can expose just `query`.

### Customize your grid

| Prop or field | Use |
| --- | --- |
| `columns` | Declare typed keys, display labels, widths, sections, options, alignment, editability and grouping. |
| `render`, `format`, `validate` | Supply custom cells, human-readable values and field checks. The underlying data stays available for editing, copying and export. |
| `views`, `storageKey` | Provide default tabs and optionally remember preferences in localStorage. Scope keys by user, dataset and schema version. |
| `detail`, `childrenOf` | Render an expanded detail panel or a nested hierarchy. Tree paging and aggregates refer to parent records. |
| `selectionActions`, `summarizeSelection` | Add domain actions and summaries to the floating selection bar. |
| `onQuery` | Observe block requests for instrumentation. |

See [the order columns and views](../apps/playground/orders.tsx), [the host app](../apps/playground/App.tsx), and [the complete type definitions](../packages/advanced-table/src/types.ts). Override the `.atlas` CSS variables after importing the stylesheet. The playground includes light and dark themes.

```css
.inventory .atlas {
  --at-height: 640px;
  --at-accent: #3153b7;
  --at-highlight: #edf3ff;
  --at-radius: 6px;
}
```

### Work with the data

- **Analyze** — Combine up to 12 conditions with AND or OR. Shift-click headers for up to six sort fields. The SQL demo treats a numeric search as an exact order ID. Totals apply to the filtered result. Groups show loaded page rows and full group counts and totals.
- **Edit** — Double-click, press Enter or F2, or type in Spreadsheet mode. Enter saves, Tab advances and Escape cancels. Shift and arrows extend a selection. Copy or paste tab-separated cells within loaded rows. A paste or a multi-page bulk edit can update up to 500 rows at once.
- **Filter by values** — Open a column menu or right-click a header. The checklist searches matching rows across the dataset, excluding that column’s own checklist. Select up to 500 values per column. When there are more than 150 matches, narrow the search.
- **Inspect a range** — Drag over cells or extend a selection using Shift and the arrow keys. The footer shows count, sum, average, minimum and maximum. Drag the green corner up or down to repeat values. Ctrl+D or Command+D fills the selection from its first row. The first matching conditional formatting rule determines the cell highlight.
- **Share a view** — Use the plus button to save filters, search, sort, visible columns, layout and formatting rules. Sharing makes these settings, including filter text, visible to teammates. Admins can open Table tools → Audit history to inspect recent changes or look up a single order.
- **Undo** — Use Ctrl or Command with Z, and Shift+Z to redo. The last 50 edit batches are session-local. Undo writes a version-checked inverse patch. Refreshing or moving a row clears history.
- **Organize** — Drag a header to move the whole column. Neighboring columns slide into their new positions. Drag a divider to resize, or double-click it to fit the loaded values. The column menu also offers Reset width. Escape cancels either gesture. Width and order changes are saved on release. Columns also has keyboard controls for reordering, visibility and pinning. Clear sorting to drag rows, or click the row grip. Dropping on a group header changes membership while preserving manual rank.
- **Display** — Choose Pages, Virtual scroll or Spreadsheet, grouped headers and column totals. Styles include Default, Dense, Striped, Bordered, Borderless and Card. On narrow screens column pinning relaxes to preserve room for scrolling.
- **Export** — Download the current loaded rows, a selection, or all filtered rows in the order of the visible columns. CSV output quotes cells and prefixes formula-like text. This is a database workflow with CSV and clipboard interchange. Excel workbook import, formulas, macros and pivot tables are outside the component.

## Server contract

The HTTP adapter sends same-origin POST requests. Its basic contract uses query, edit, move and export. Enable the other endpoints independently as your backend implements them.

```ts
const source = httpSource<Order>('/api', {
  splitReads: true,
  distinct: true,
  exportSelection: true,
  allowMove: user.move,
  allowEdit: user.write.length > 0,
  allowExport: user.export,
  workspace: { share: user.share, audit: user.audit },
  onUnauthorized: showSignIn,
})
```

See [API handlers](../server/api.mjs), [query builder](../server/query.mjs) and [SQL operations](../server/db.mjs).

| Route | Input | Output |
| --- | --- | --- |
| `/query` | JSON with `offset`, `limit`, `search`, `filters`, `logic`, `sort`, optional `group` and `scope` | `{ rows, total, totals, groups, ms, engine }` |
| `/page` | Query, optional `after` cursor | Rows, next cursor when available and duration. Total is -1 while the summary is pending. |
| `/summary` | Same filters and grouping as page | Full count, totals and group breakdown |
| `/values` | Query plus `distinct` field and `term` | Up to 150 distinct values and a `more` flag |
| `/session`, `/login`, `/logout` | Empty object or local login credentials | Current user, permissions and playground flag |
| `/views`, `/views/save`, `/views/remove` | Empty object, `{ view, shared }` or `{ id }` | Personal and authorized team views |
| `/history` | Optional order `id` | Up to 100 recent audit entries for authorized admins |
| `/edit` | `{ changes: [{ id, revision, patch }] }` | Array of updated IDs and revisions. A stale revision rolls back the batch and returns HTTP 409. |
| `/move` | `{ id, revision, target, group? }` with an adjacent target ID or null and optional `{ field, value }` | Updated ID and revision |
| `/export` | URL-encoded form field `query` with JSON query, `columns` and optional selected `ids` | CSV attachment streamed with backpressure, ignoring page boundaries |

The grid prefetches one adjacent page, deduplicates in-flight reads and calculates aggregates independently. Default and single-column sorts support cursor paging. Random jumps and multi-column sorts use offsets. The SQL example parameterizes filter values and checks column names and editable fields. It pages narrow keys for deep offsets and uses a stable order. Aggregates are cached in-process for 15 seconds and invalidated on local writes. External writes can temporarily leave totals stale. Pages and aggregates are separate reads, so concurrent edits may change the result between requests.

Virtual mode uses 200-row blocks, a six-block cache, cancellation, overscan and 100,000-row sections to keep scroll heights practical. Paged views with more than 50 rows render a window of rows while keeping the entire page available to selection, paste and export. Wide grids window columns. Use paged mode for groups, expanded rows or manual moves. The demo caps groups at 500 and requires filtering larger sets. Repeated moves into a depleted rank interval require rebalancing. Real workloads need appropriate indexes and measurements for their own filters, text searches, exports and edits.

**Deployment boundary** — Keep the anonymous development preview confined to synthetic data. The authenticated host serves the production build, API and fonts on one origin. See [deployment instructions](self-hosting.md) before using the framework with company data.

## Checks

| Command | Coverage |
| --- | --- |
| `npm run build` | Type checking, library output under `packages/*/dist/` and static playground under `site/` |
| `npm test` | Unit tests for adapters, validation, CSV, SQL generation and seed consistency |
| `npm run test:sql` | Opt-in local synthetic database checks for deep paging, groups, rollback, editing and moves. Restores sample values and position, advancing revisions. |
| `npm run test:enterprise` | After a build, temporary accounts and a separate loopback server on port 5188 exercise access controls and production Chrome traffic. |
| `npm run check` | Headless installed Chrome and CSV integration checks. Start the seeded playground first on 127.0.0.1 port 5177. Expects the original synthetic example rows. |

To regenerate the setup file after changing the sample schema, run `node scripts/setup.mjs`. This regenerates the file only.
