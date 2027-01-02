# Milo Plugins

Official collection of zero-dependency **MCP App** plugins for [Milo](https://github.com/pankaj-kumar34/milo).

Each plugin renders interactive inline `ui://` widgets inside Milo chat via `WidgetCard` → `milo-sandbox://` and includes a side-pane quick reference panel.

## Included Plugins

| Plugin | Description | Requirements |
| --- | --- | --- |
| [`plugins/db-explorer`](./plugins/db-explorer) | Read-only SQLite explorer with sortable/filterable inline tables, row JSON inspector, CSV/JSON copy, and **Ask AI about this row**. | Node.js 22.5+ / 24+ (built-in `node:sqlite`) |
| [`plugins/milo-git-studio`](./plugins/milo-git-studio) | Minimal React + `@pierre/diffs` Git & PR studio panel (`Changes`, `Commits`, `Worktrees`, `PRs`) with unified/split diffs, diff stats, multi-repo switcher, and one-click **Review** / **Explain** actions. | `git` CLI (optional `gh` CLI for PRs) |

## Install a Plugin in Milo

1. Clone this repository:
   ```bash
   git clone https://github.com/pankaj-kumar34/milo-plugins.git
   ```
2. In Milo, open **Plugins → Install from folder**.
3. Select the plugin folder you want (e.g. `milo-plugins/plugins/db-explorer` or `milo-plugins/plugins/milo-git-studio`).
4. Restart Milo so the MCP server loads.
