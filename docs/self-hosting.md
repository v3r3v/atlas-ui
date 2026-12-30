# Run Atlas on your own network

The React components work with your own data sources. The reference implementation stores orders and team schedules in one SQL Server database. Adapt its schema, policy and validation to your data before granting access.

## Choose a host

| Command | Address | Access |
| --- | --- | --- |
| `npm run dev` | [127.0.0.1 on port 5177](http://127.0.0.1:5177/) | Anonymous local administrator for synthetic AtlasTableDemo data only |
| `npm start` after `npm run build` | [127.0.0.1 on port 5178](http://127.0.0.1:5178/) | Authentication required. Users must be provisioned first. |

Both processes bind to loopback. Use a separate SQL database and service identity for company data. The demo database is shared by the two commands when no custom connection is supplied. Never use it for confidential records. Stop the development server before hosting a shared service.

### Local sign-in

Install dependencies at build time with Node 24 and npm. Build on the target operating system and architecture. The server needs the installed SQL driver dependencies including `msnodesqlv8`, which are development dependencies of this library project. A static copy of `site/` alone cannot serve the API.

```powershell
npm ci
npm run build
npm run user -- alice editor Operations Canada
npm run user -- sam admin Operations
npm start
```

Each provisioning command generates a new random password, displays it once and stores a salted scrypt hash. Run it interactively as the service account or set the same absolute `ATLAS_USERS_FILE` path for provisioning and serving. Keep that file outside the application and static directories. The default is `.atlas-table/users.json` under the process user's home directory. On Windows, restrict access with NTFS permissions. Keep the file and credentials out of source control, logs and sync folders.

Re-provisioning the same login rotates the password and invalidates existing local sessions on their next request. To revoke access, remove the corresponding entry from the server-side user file. Local sessions expire after 30 minutes of inactivity or eight hours total and clear on process restart. Cookies use HttpOnly, SameSite Strict and Secure for the HTTPS origin. Rate limits and sessions live in one Node process. Plan separate session storage and throttling before scaling to multiple instances.

### Company sign-in through a Windows proxy

1. Put a trusted HTTPS reverse proxy on the host. Preserve the public Host header and original Origin. Set `ATLAS_ORIGIN` to the exact HTTPS origin without a trailing slash. Forward the UI and API to the loopback listener. Leave the Node port inaccessible from the network.
2. For integrated Windows sign-in, enable Windows authentication at the proxy and disable anonymous access. Configure a random secret of at least 32 characters as `ATLAS_WINDOWS_KEY` in the service and the proxy's protected configuration. With that setting, password authentication is disabled.
3. Strip any incoming `X-Atlas-User` and `X-Atlas-Key` headers. The proxy must replace them on API requests with the authenticated Windows login and the shared secret. Never expose the secret to clients. Require TLS and restrict access to trusted infrastructure.
4. Run `npm run user -- "DOMAIN\alice" editor Operations Canada` with the same environment. The account name must match the proxy identity. Windows mode provisions an allowlisted identity without a password. Test authenticated and denied users in your own domain before rollout.

Windows authentication to SQL Server uses the server process account independently of the browser login. Keep user authentication and database credentials separate.

## Permissions

| Role | Visible data | Actions |
| --- | --- | --- |
| viewer | Order, customer, product, status, dates, destination, quantity | Filter, analyze and save personal views |
| analyst | Viewer fields plus unit price and total | Viewer actions plus CSV export |
| editor | Analyst fields | Edit business fields, share views, export and reorder |
| admin | All fields including owner and notes | Edit, share, export, reorder and review audit history |

All accounts can read team views that match their permissions. The team controls view sharing. A region optionally limits the order rows an account can access. A regional login cannot edit destinations, reorder rows or read global history. Only owners may update or remove a saved view. Shared views contain filter text and formatting rules, so share only criteria the team can see. The service checks fields and region when querying, listing distinct values, computing totals, editing and exporting. Hidden columns are a display preference. Displayed data can always be manually transcribed.

## SQL Server

For the local sample, follow the [database setup](../README.md#sql-server-demo). For a private deployment configure `ATLAS_SQL_CONNECTION` in the service environment, using an internal SQL Server with a trusted certificate. An example for Windows integrated authentication follows.

```text
Driver={ODBC Driver 18 for SQL Server};Server=sql.internal;Database=Orders;Trusted_Connection=Yes;Encrypt=Yes;TrustServerCertificate=No;
```

Provide the expected objects or adapt the server modules. The demo SQL scripts explicitly target AtlasTableDemo. Use reviewed migrations for your own database. Use SQL Server compatibility level 130 or later for OPENJSON. Give the service identity only the required permissions on the relevant tables.

| Object | Access |
| --- | --- |
| dbo.AtlasOrders | SELECT and UPDATE on the fields required by the service |
| dbo.AtlasViews | SELECT, INSERT, UPDATE, DELETE |
| dbo.AtlasAudit | INSERT and SELECT |

The service records edits, moves, view changes and CSV requests. Edits and their before and after values are recorded in the write transaction. Audit history can contain sensitive data. Establish retention, backup and restricted administrator access. Export records capture requests, not confirmation of completed downloads.

Numeric searches match exact order IDs. Text searches use substring matching. Append an asterisk to a word or phrase for prefix matching. If SQL Server Full-Text Search is available, the optional [full-text script](../server/fulltext.sql) creates the demo index. Wait for population to finish before setting `ATLAS_FULLTEXT=1` and restarting the server. The option uses word prefixes on authorized fields. Leave it unset for column-prefix matching without the extension.

### Team schedules

The [Gantt schema](../server/gantt.sql) targets the synthetic database by name. For a private deployment, review the schema and adapt the database name before provisioning. Grant the app account SELECT, INSERT and UPDATE on AtlasGanttProjects, SELECT, INSERT, UPDATE and DELETE on AtlasGanttTasks and AtlasGanttViews, and SELECT and INSERT on AtlasGanttEvents. Use a separate principal for schema changes.

Each team and region has a portfolio of projects. Editors and admins can create projects. A project key identifies one schedule within that scope. Section loading is a performance option. Everyone in scope can still open the full project. Whole-project revisions protect concurrent saves, including simultaneous edits to different sections. On conflict, recover a draft or save a copy before refreshing and reapplying the change. Gantt exports run in the browser after an API authorization and logging step. Users can copy data they are authorized to read. See the [Gantt guide](gantt.md) for capacity and file limits.

## Network and verification

The production server delivers scripts, icons, styles, Inter fonts and API routes from one origin. The production Content Security Policy limits fetch connections and form submissions to that origin. Development adds a local Vite WebSocket. The SQL connection and optional Windows proxy stay on your infrastructure. Package installation is a build-time operation. Use an internal package mirror or approved cache for disconnected builds.

Run `npm test` and `npm run build`. On a test machine with the synthetic database, run `npm run test:enterprise` to start a temporary authenticated service on port 5188, exercise permissions and check Chrome traffic with off-origin requests blocked. The test removes its temporary account file. The SQL tests use synthetic records and leave revision increments and audit entries. The proxy test simulates trusted identity headers. Validate your actual Windows domain, service account, TLS, SQL permissions, backup and network egress rules before deployment.
