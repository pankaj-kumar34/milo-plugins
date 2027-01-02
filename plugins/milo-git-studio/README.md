# Milo Git Studio

A rich, responsive Git & PR studio panel for Milo built with **Vite + React + `@pierre/diffs`** and bundled to a single self-contained HTML file (`dist/index.html`) for `milo-sandbox://`.

## Features
- **Changes:** Live branch, ahead/behind counts, staged/unstaged file list, filter box, unified/split `@pierre/diffs` viewer, and one-click **Review diff** action.
- **Commits:** Searchable commit history with inline `@pierre/diffs` patch inspection and **Explain commit** action.
- **Worktrees:** Card grid of all git worktrees with **Open in Studio** and **Check status** actions.
- **Pull Requests:** GitHub PR explorer (via optional `gh` CLI) with open/merged/closed filters, inline PR diffs, and **Review PR** action.
- **Host-aware:** Automatically reads the active workspace root and light/dark theme via standard MCP Apps `ui/initialize`.

## Development
```bash
cd plugins/milo-git-studio
npm install
npm run build
```

Commit the updated `dist/index.html` so users can install directly from GitHub with zero build steps.

## Install in Milo
Open **Plugins → Install from folder** and select `milo-plugins/plugins/milo-git-studio`.
