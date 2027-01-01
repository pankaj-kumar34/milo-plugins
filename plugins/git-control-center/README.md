# Git & PR Control Center (Milo MCP App Plugin)

Zero-dependency, read-only Git & PR Control Center that renders interactive **MCP App** (`ui://`) widgets inline inside Milo chat via `WidgetCard` → `milo-sandbox://`.

## Tools
- `git_status(repoPath?)` — current branch & changed files with **Review diff** actions.
- `git_log(repoPath?, limit?)` — recent commits with **Explain** actions.
- `git_worktrees(repoPath?)` — active git worktrees with **Check status** actions.
- `list_prs(repoPath?, state?)` — GitHub pull requests (via `gh` CLI) with **Review PR** actions.

## Install in Milo
1. Open **Plugins → Install from folder**.
2. Select `/Users/pankajkumar/Milo/git-control-center`.
3. Ask Milo: `Show recent commits in this repo` or `List open PRs for this repo`.
