# DB Explorer (Milo MCP App Plugin)

Zero-dependency, read-only SQLite explorer that renders interactive **MCP App** (`ui://`) tables inline inside Milo chat using `WidgetCard` → `milo-sandbox://`.

## Requirements
- **Node.js 22.5+ / 24+** (uses built-in `node:sqlite`, zero `npm install` needed).

## Tools
- `list_tables(dbPath)` — lists all tables & views with row counts.
- `describe_table(dbPath, table)` — shows column types, nullability, defaults, and primary keys.
- `query_sql(dbPath, sql, limit?)` — runs read-only queries (`SELECT`, `WITH`, `PRAGMA`, `EXPLAIN`).

## Features
- Live row filtering & column sorting
- Click any row to inspect full JSON + **Ask AI about this row** (`milo:widget-prompt`)
- **Copy CSV** / **Copy JSON**
- Auto-resize (`milo:widget-resize`) + light/dark mode support

## Install in Milo
1. Open **Plugins → Install from folder**.
2. Select `/Users/pankajkumar/Milo/db-explorer`.
3. Ask Milo: `List tables in ~/.milo/database/agent.db`.
