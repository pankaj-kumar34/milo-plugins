# Git & PR Control Center (Milo MCP App Plugin)

Zero-dependency, read-only Git & PR Control Center that renders interactive **MCP App** (`ui://`) widgets inline inside Milo chat via `WidgetCard` → `milo-sandbox://`.

## Tools
- `git_status(repoPath?)` — current branch & changed files with **Review diff** actions.
- `git_log(repoPath?, limit?)` — recent commits with **Explain** actions.
- `git_show(repoPath?, commit)` — read-only commit details and diff rendered in an inline diff viewer.
- `git_diff(repoPath?, file?)` — read-only working tree diff (optionally scoped to a single file) rendered in an inline diff viewer.
- `git_worktrees(repoPath?)` — active git worktrees with **Check status** actions.
- `list_prs(repoPath?, state?)` — GitHub pull requests (via `gh` CLI) with **Review PR** actions.

## Install in Milo
1. Open **Plugins → Install from folder** (or install directly from `https://github.com/pankaj-kumar34/milo-plugins/tree/main/plugins/git-control-center`).
2. Select `milo-plugins/plugins/git-control-center`.
3. Ask Milo: `Show recent commits in this repo`, `Explain commit HEAD`, `Show the current git diff`, or `List open PRs for this repo`.
