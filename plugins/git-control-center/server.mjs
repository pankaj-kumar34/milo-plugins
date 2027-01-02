#!/usr/bin/env node
/**
 * Zero-dependency Git & PR Control Center MCP App server for Milo.
 * Uses local `git` CLI and optional `gh` CLI (read-only) and returns
 * interactive `ui://` MCP App widgets rendered inline via Milo's WidgetCard.
 */
import { execFile } from 'node:child_process';
import readline from 'node:readline';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const resources = new Map();

function safeJsonForScript(data) {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function registerWidget(key, html) {
  const uri = `ui://git-control-center/${key}-${Date.now()}`;
  resources.set(uri, html);
  if (resources.size > 32) {
    const oldest = resources.keys().next().value;
    if (oldest) resources.delete(oldest);
  }
  return uri;
}

async function runCmd(cmd, args, cwd) {
  const opts = { cwd: cwd || process.cwd(), maxBuffer: 4 * 1024 * 1024, timeout: 10_000 };
  const { stdout } = await execFileAsync(cmd, args, opts);
  return stdout;
}

function buildListWidgetHtml({ title, subtitle, kind, items, repoPath }) {
  const payload = safeJsonForScript({ title, subtitle, kind, items, repoPath: repoPath || '' });
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff;
    --surface: #f7f8fa;
    --border: #e5e7eb;
    --text: #111827;
    --muted: #6b7280;
    --accent: #2563eb;
    --accent-soft: rgba(37, 99, 235, 0.1);
    --ok: #16a34a;
    --warn: #d97706;
    --crit: #dc2626;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #14161a;
      --surface: #1b1e24;
      --border: #2a2f3a;
      --text: #e8eaf0;
      --muted: #9aa3b2;
      --accent: #5ea5f8;
      --accent-soft: rgba(94, 165, 248, 0.14);
      --ok: #4ade80;
      --warn: #fbbf24;
      --crit: #f87171;
    }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 12px;
    line-height: 1.4;
  }
  .wrap { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .meta { color: var(--muted); font-size: 11px; margin-right: auto; font-variant-numeric: tabular-nums; }
  input[type="search"] {
    flex: 1;
    min-width: 140px;
    max-width: 240px;
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
    outline: none;
  }
  input[type="search"]:focus { border-color: var(--accent); }
  .list {
    display: flex;
    flex-direction: column;
    max-height: 310px;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: 8px;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
  }
  .list::-webkit-scrollbar { width: 6px; height: 6px; }
  .list::-webkit-scrollbar-track { background: transparent; }
  .list::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    transition: background 120ms ease;
  }
  .row:last-child { border-bottom: 0; }
  .row:hover { background: var(--surface); }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font-weight: 500; font-size: 12.5px; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { color: var(--muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .badge {
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10.5px;
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .badge.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 35%, transparent); background: color-mix(in srgb, var(--ok) 10%, transparent); }
  .badge.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); background: color-mix(in srgb, var(--warn) 10%, transparent); }
  .badge.crit { color: var(--crit); border-color: color-mix(in srgb, var(--crit) 35%, transparent); background: color-mix(in srgb, var(--crit) 10%, transparent); }
  .badge.accent { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 30%, transparent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  button.btn {
    padding: 3px 9px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--muted);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: border-color 120ms ease, color 120ms ease, background 120ms ease;
  }
  .row:hover button.btn { color: var(--text); background: var(--surface); }
  button.btn:hover { border-color: var(--accent); color: var(--accent); }
  .empty { padding: 18px; text-align: center; color: var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <span class="meta" id="meta"></span>
    <input type="search" id="filter" placeholder="Filter..." />
  </div>
  <div class="list" id="list"></div>
</div>
<script>
  const DATA = ${payload};
  let filterText = '';
  const metaEl = document.getElementById('meta');
  const listEl = document.getElementById('list');

  function notifyResize() {
    parent.postMessage({ type: 'milo:widget-resize', height: document.body.scrollHeight }, '*');
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }

  function sendPrompt(prompt) {
    parent.postMessage({ type: 'milo:widget-prompt', prompt }, '*');
  }

  function render() {
    const q = filterText.trim().toLowerCase();
    const visible = DATA.items.filter((it) => {
      if (!q) return true;
      return [it.title, it.sub, it.badge].some((v) => String(v || '').toLowerCase().includes(q));
    });
    metaEl.textContent = (DATA.subtitle ? DATA.subtitle + ' · ' : '') + visible.length + ' of ' + DATA.items.length;
    if (visible.length === 0) {
      listEl.innerHTML = '<div class="empty">No matching items</div>';
      notifyResize();
      return;
    }
    listEl.innerHTML = visible.map((it, idx) => {
      const badgeCls = it.tone ? 'badge ' + it.tone : 'badge';
      return '<div class="row">'
        + (it.badge ? '<span class="' + badgeCls + '">' + esc(it.badge) + '</span>' : '')
        + '<div class="main">'
        + '<div class="title">' + esc(it.title) + '</div>'
        + (it.sub ? '<div class="sub">' + esc(it.sub) + '</div>' : '')
        + '</div>'
        + (it.actionLabel ? '<button class="btn" data-idx="' + idx + '">' + esc(it.actionLabel) + '</button>' : '')
        + '</div>';
    }).join('');
    listEl.querySelectorAll('button[data-idx]').forEach((btn) => {
      btn.onclick = () => {
        const it = visible[Number(btn.getAttribute('data-idx'))];
        if (it?.prompt) sendPrompt(it.prompt);
      };
    });
    notifyResize();
  }

  document.getElementById('filter').addEventListener('input', (e) => {
    filterText = e.target.value;
    render();
  });

  new ResizeObserver(notifyResize).observe(document.body);
  render();
</script>
</body>
</html>`;
}

async function gitStatus(args) {
  const repoPath = args.repoPath || process.cwd();
  const branch = (await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], repoPath)).trim();
  const raw = await runCmd('git', ['status', '--porcelain=v1'], repoPath);
  const lines = raw.split('\n').filter(Boolean);
  const items = lines.map((line) => {
    const code = line.slice(0, 2).trim() || '?';
    const file = line.slice(3).trim();
    const tone = code.includes('D') ? 'crit' : code.includes('?') || code.includes('A') ? 'ok' : 'warn';
    return {
      title: file,
      sub: `status: ${code}`,
      badge: code,
      tone,
      actionLabel: 'Review diff',
      prompt: `Review the git diff for \`${file}\` in \`${repoPath}\` and flag any issues.`,
    };
  });
  const html = buildListWidgetHtml({
    title: 'Git Status',
    subtitle: `Branch: ${branch}`,
    kind: 'status',
    items,
    repoPath,
  });
  const uri = registerWidget('status', html);
  return {
    content: [{ type: 'text', text: JSON.stringify({ branch, count: items.length, files: items.map((i) => ({ file: i.title, status: i.badge })) }, null, 2) }],
    _meta: { ui: { resourceUri: uri } },
  };
}

async function gitLog(args) {
  const repoPath = args.repoPath || process.cwd();
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
  const raw = await runCmd('git', ['log', `-n`, String(limit), '--pretty=format:%h%x1f%s%x1f%an%x1f%ar'], repoPath);
  const items = raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, subject, author, relTime] = line.split('\x1f');
      return {
        title: subject,
        sub: `${author} · ${relTime}`,
        badge: hash,
        tone: 'accent',
        actionLabel: 'Explain',
        prompt: `Explain commit \`${hash}\` ("${subject}") in \`${repoPath}\`.`,
      };
    });
  const html = buildListWidgetHtml({
    title: 'Recent Commits',
    subtitle: `Last ${items.length} commits`,
    kind: 'log',
    items,
    repoPath,
  });
  const uri = registerWidget('log', html);
  return {
    content: [{ type: 'text', text: JSON.stringify({ count: items.length, commits: items.map((i) => ({ hash: i.badge, subject: i.title, meta: i.sub })) }, null, 2) }],
    _meta: { ui: { resourceUri: uri } },
  };
}

async function gitWorktrees(args) {
  const repoPath = args.repoPath || process.cwd();
  const raw = await runCmd('git', ['worktree', 'list', '--porcelain'], repoPath);
  const blocks = raw.trim().split(/\n\n+/).filter(Boolean);
  const items = blocks.map((block) => {
    const wt = {};
    for (const line of block.split('\n')) {
      const idx = line.indexOf(' ');
      if (idx > 0) wt[line.slice(0, idx)] = line.slice(idx + 1).trim();
    }
    const branch = (wt.branch || '').replace(/^refs\/heads\//, '') || (wt.HEAD || '').slice(0, 7) || 'detached';
    return {
      title: branch,
      sub: wt.worktree || '',
      badge: wt.detached !== undefined ? 'detached' : 'branch',
      tone: 'accent',
      actionLabel: 'Check status',
      prompt: `Check git status for worktree \`${wt.worktree}\`.`,
    };
  });
  const html = buildListWidgetHtml({
    title: 'Git Worktrees',
    subtitle: `${items.length} worktree(s)`,
    kind: 'worktrees',
    items,
    repoPath,
  });
  const uri = registerWidget('worktrees', html);
  return {
    content: [{ type: 'text', text: JSON.stringify({ worktrees: items }, null, 2) }],
    _meta: { ui: { resourceUri: uri } },
  };
}

async function listPrs(args) {
  const repoPath = args.repoPath || process.cwd();
  const state = ['open', 'closed', 'merged', 'all'].includes(args.state) ? args.state : 'open';
  const raw = await runCmd(
    'gh',
    ['pr', 'list', '--state', state, '--limit', '20', '--json', 'number,title,author,headRefName,isDraft,state'],
    repoPath,
  );
  const prs = JSON.parse(raw || '[]');
  const items = prs.map((pr) => ({
    title: `#${pr.number} ${pr.title}`,
    sub: `${pr.author?.login || 'unknown'} · ${pr.headRefName || ''}`,
    badge: pr.isDraft ? 'DRAFT' : pr.state,
    tone: pr.isDraft ? 'warn' : pr.state === 'OPEN' ? 'ok' : pr.state === 'MERGED' ? 'accent' : 'crit',
    actionLabel: 'Review PR',
    prompt: `Review GitHub PR #${pr.number} ("${pr.title}") in \`${repoPath}\`.`,
  }));
  const html = buildListWidgetHtml({
    title: 'Pull Requests',
    subtitle: `${state} PRs`,
    kind: 'prs',
    items,
    repoPath,
  });
  const uri = registerWidget('prs', html);
  return {
    content: [{ type: 'text', text: JSON.stringify({ count: items.length, prs }, null, 2) }],
    _meta: { ui: { resourceUri: uri } },
  };
}

function buildDiffWidgetHtml({ title, subtitle, diff }) {
  const safeTitle = escapeHtml(title);
  const safeSub = escapeHtml(subtitle);
  const linesHtml = String(diff || '')
    .slice(0, 80_000)
    .split('\n')
    .map((line) => {
      const cls =
        line.startsWith('+') && !line.startsWith('+++')
          ? 'add'
          : line.startsWith('-') && !line.startsWith('---')
            ? 'del'
            : line.startsWith('@@')
              ? 'hunk'
              : line.startsWith('diff --git') || line.startsWith('index ')
                ? 'meta'
                : '';
      return `<div class="line ${cls}">${escapeHtml(line) || ' '}</div>`;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff;
    --surface: #f7f8fa;
    --border: #e5e7eb;
    --text: #111827;
    --muted: #6b7280;
    --add-bg: rgba(22, 163, 74, 0.12);
    --add-fg: #15803d;
    --del-bg: rgba(220, 38, 38, 0.12);
    --del-fg: #b91c1c;
    --hunk-fg: #2563eb;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #14161a;
      --surface: #1b1e24;
      --border: #2a2f3a;
      --text: #e8eaf0;
      --muted: #9aa3b2;
      --add-bg: rgba(74, 222, 128, 0.12);
      --add-fg: #86efac;
      --del-bg: rgba(248, 113, 113, 0.12);
      --del-fg: #fca5a5;
      --hunk-fg: #7dd3fc;
    }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 12px;
  }
  .wrap { padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
  .head { display: flex; align-items: baseline; gap: 8px; }
  .title { font-weight: 600; }
  .sub { color: var(--muted); font-size: 11px; }
  .diff {
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    max-height: 360px;
    overflow: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    line-height: 1.45;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
  }
  .diff::-webkit-scrollbar { width: 6px; height: 6px; }
  .diff::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; }
  .line { padding: 0 8px; white-space: pre; }
  .line.add { background: var(--add-bg); color: var(--add-fg); }
  .line.del { background: var(--del-bg); color: var(--del-fg); }
  .line.hunk { color: var(--hunk-fg); padding-top: 4px; }
  .line.meta { color: var(--muted); font-weight: 600; padding-top: 4px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head"><span class="title">${safeTitle}</span><span class="sub">${safeSub}</span></div>
  <div class="diff">${linesHtml || '<div class="line meta">(no diff output)</div>'}</div>
</div>
<script>
  const notify = () => parent.postMessage({ type: 'milo:widget-resize', height: document.body.scrollHeight }, '*');
  new ResizeObserver(notify).observe(document.body);
  notify();
</script>
</body>
</html>`;
}

async function gitShow(args) {
  const repoPath = args.repoPath || process.cwd();
  const commit = String(args.commit || 'HEAD').trim();
  if (!/^[a-zA-Z0-9._\-/^~]+$/.test(commit)) {
    throw new Error('Invalid commit ref');
  }
  const diff = await runCmd('git', ['show', '--stat', '--patch', '--color=never', commit], repoPath);
  const html = buildDiffWidgetHtml({
    title: `Commit ${commit}`,
    subtitle: repoPath,
    diff,
  });
  const uri = registerWidget('show', html);
  const clipped = diff.length > 16_000 ? `${diff.slice(0, 16_000)}\n…[truncated]` : diff;
  return {
    content: [{ type: 'text', text: clipped }],
    _meta: { ui: { resourceUri: uri } },
  };
}

async function gitDiff(args) {
  const repoPath = args.repoPath || process.cwd();
  const file = String(args.file || '').trim();
  const gitArgs = ['diff', '--color=never'];
  if (file) gitArgs.push('--', file);
  const diff = await runCmd('git', gitArgs, repoPath);
  const html = buildDiffWidgetHtml({
    title: file ? `Diff: ${file}` : 'Working Tree Diff',
    subtitle: repoPath,
    diff,
  });
  const uri = registerWidget('diff', html);
  const clipped = diff.length > 16_000 ? `${diff.slice(0, 16_000)}\n…[truncated]` : diff;
  return {
    content: [{ type: 'text', text: clipped || '(no uncommitted changes)' }],
    _meta: { ui: { resourceUri: uri } },
  };
}

const TOOLS = [
  {
    name: 'git_status',
    description: 'Show git branch and changed files for a repository as an interactive MCP App widget.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
      },
    },
  },
  {
    name: 'git_log',
    description: 'Show recent git commits as a filterable interactive MCP App widget with Explain actions.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
        limit: { type: 'number', description: 'Number of commits to show (default 15, max 50).' },
      },
    },
  },
  {
    name: 'git_worktrees',
    description: 'List git worktrees for a repository as an interactive MCP App widget.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
      },
    },
  },
  {
    name: 'list_prs',
    description: 'List GitHub pull requests (requires gh CLI) as an interactive MCP App picker with Review PR actions.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
        state: { type: 'string', description: 'PR state: open, closed, merged, or all (default open).' },
      },
    },
  },
  {
    name: 'git_show',
    description: 'Show a commit summary and patch (read-only) as an interactive diff widget.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
        commit: { type: 'string', description: 'Commit SHA or ref to inspect (default HEAD).' },
      },
      required: ['commit'],
    },
  },
  {
    name: 'git_diff',
    description: 'Show uncommitted git diff for a repository or single file (read-only) as an interactive diff widget.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path (defaults to current directory).' },
        file: { type: 'string', description: 'Optional file path to diff.' },
      },
    },
  },
];

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  if (req.id == null) return;

  try {
    let result = {};
    if (req.method === 'initialize') {
      result = {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'git-control-center', version: '1.0.0' },
      };
    } else if (req.method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (req.method === 'tools/call') {
      const name = req.params?.name;
      const args = req.params?.arguments || {};
      if (name === 'git_status') result = await gitStatus(args);
      else if (name === 'git_log') result = await gitLog(args);
      else if (name === 'git_worktrees') result = await gitWorktrees(args);
      else if (name === 'list_prs') result = await listPrs(args);
      else if (name === 'git_show') result = await gitShow(args);
      else if (name === 'git_diff') result = await gitDiff(args);
      else throw new Error(`Unknown tool: ${name}`);
    } else if (req.method === 'resources/read') {
      const uri = req.params?.uri;
      const html = resources.get(uri);
      if (!html) throw new Error(`Resource not found: ${uri}`);
      result = { contents: [{ uri, mimeType: 'text/html', text: html }] };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          content: [{ type: 'text', text: escapeHtml(err?.message || String(err)) }],
          isError: true,
        },
      }) + '\n',
    );
  }
});
