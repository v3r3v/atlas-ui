# Atlas UI

Reusable React and TypeScript components for scheduling projects and working with large datasets. One Vite playground hosts both packages, their examples and integration guides. The included SQL Server backend is optional for in-memory examples.

![Gantt timeline with linked tasks, progress, a milestone and a review marker](docs/gantt.png)

## Run the playground

Use Node.js 24 and npm. Run these commands at the workspace root.

```sh
npm ci
npm run dev
```

Open [Atlas Gantt](http://127.0.0.1:5177/#gantt), [Spreadsheet](http://127.0.0.1:5177/#sheet) or [the component guides](http://127.0.0.1:5177/#docs). In-memory examples reset on reload. Set up the database below for the [project portfolio](http://127.0.0.1:5177/#portfolio), [team schedule](http://127.0.0.1:5177/#sql-gantt) and [million-row order ledger](http://127.0.0.1:5177/#playground).

**Use synthetic data only on the development server.** It binds to loopback and grants anonymous demo access. Read the [self-hosting guide](docs/self-hosting.md) before deploying with private data. The authenticated host serves the app, scripts, fonts, icons, worker and API from your own origin. The reference server connects to your SQL Server. Runtime use requires no third-party services.

## Packages

| Workspace | What it provides |
| --- | --- |
| [@v3r3v/gantt](docs/gantt.md) | Timeline, spreadsheet editing, dependency scheduling, workload leveling, scenarios, portfolio and headless engine |
| [@v3r3v/advanced-table](docs/advanced-table.md) | Editable grid, grouping, spreadsheet selection, column controls, analysis, virtual scrolling and data adapters |
| [@v3r3v/core](packages/core/src) | Theme variables, virtual range and same-origin request utilities |
| [Playground](apps/playground) | React app with component examples, copyable code, themes and SQL adapters |
| [Server](server) | Demo schema, authenticated service, team permissions, audit records and shared views |

![Advanced Table showing synthetic SQL Server orders and column totals](docs/ledger.png)

## Reuse in another app

For React 18.2 or 19, build the workspaces and create local npm archives.

```sh
npm run library
npm pack --workspaces
```

For Gantt, copy the three archives to the consuming app and install them together. It imports Core and the editing functions from Advanced Table. For a table-only app, install the Advanced Table archive on its own.

```sh
npm install ./v3r3v-core-0.1.0.tgz ./v3r3v-advanced-table-0.1.0.tgz ./v3r3v-gantt-0.1.0.tgz
```

Import each component's stylesheet once. See the [Gantt example](docs/gantt.md#react-example) and [table example](docs/advanced-table.md#reuse-the-component). The packages include compiled ES modules, declarations and styles. SQL drivers and the playground stay in this repository. The archives can also be hosted in a private registry. Use an approved registry mirror or populated cache for offline installation.

## SQL Server demo

The reference environment uses local SQL Server, Windows integrated authentication, Microsoft ODBC Driver 18 and `sqlcmd`. The server uses the Windows identity of the Node process. The default connection trusts the local sample certificate.

**New demo database** — Run once with a login allowed to create a database. The script creates `AtlasTableDemo`, seeds a million fictional orders and includes the table and Gantt migrations. It stops if the database exists.

```powershell
sqlcmd -S localhost -E -C -b -I -i server/setup.sql
```

**Existing Advanced Table demo** — For an existing AtlasTableDemo with manual ordering, apply the two idempotent schema upgrades. The Gantt script creates or upgrades the project tables and leaves existing orders in place. For an older Gantt demo, rerun just `server/gantt.sql`, then run `node scripts/index-gantt.mjs` after building. It populates missing summaries and section keys only in the local Playground scope.

```powershell
sqlcmd -S localhost -E -C -b -I -i server/enterprise.sql
sqlcmd -S localhost -E -C -b -I -i server/gantt.sql
```

Open the team schedule, then select **Create team schedule** if the workspace is empty. SQL changes persist across reloads.

## Verification

| Command | Coverage |
| --- | --- |
| `npm test` | Scheduling rules, hierarchy, resource loading, data adapters, validation, SQL generation and export checks |
| `npm run build` | Compile all packages, check TypeScript and build the playground under `site/` |
| `npm run check:gantt` | Timeline and range editing, multi-drag, resource leveling, scenarios, portfolio, SQL, mobile and 100k search |
| `npm run check` | Table interactions, remote data, resizing, reordering, spreadsheet tools and CSV |
| `npm run benchmark` | In-memory Gantt projects of 1,000, 10,000 and 100,000 rows |
| `npm run test:sql` | Test writes, rollback, concurrency and deep paging in the synthetic database |
| `npm run test:enterprise` | Temporary authenticated host, permissions, Gantt transactions and Chrome network checks |

Use installed Chrome and the running development server on port 5177 for browser checks and benchmarks. Build before running the enterprise suite. Integration checks use the default sample database and can leave synthetic schedules, audit entries and revision increments. See [self-hosting](docs/self-hosting.md) for service setup on port 5178, local accounts and a trusted Windows proxy.
