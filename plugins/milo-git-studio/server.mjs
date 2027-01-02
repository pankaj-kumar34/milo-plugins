#!/usr/bin/env node
/**
 * Milo Git Studio MCP server (read-only, zero runtime dependencies).
 * Uses local `git` CLI and optional `gh` CLI and returns structured JSON
 * consumed by the React + @pierre/diffs studio panel (dist/index.html).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function runCmd(cmd, args, cwd) {
  const extraPaths = ['/usr/local/bin', '/opt/homebrew/bin'];
  const currentPath = process.env.PATH || '';
  const mergedPath = [...extraPaths, ...currentPath.split(':').filter(Boolean)]
    .filter((p, i, arr) => arr.indexOf(p) === i)
    .join(':');
  const opts = {
    cwd: cwd || process.cwd(),
    env: { ...process.env, PATH: mergedPath },
    maxBuffer: 8 * 1024 * 1024,
    timeout: 15_000,
  };
  const { stdout } = await execFileAsync(cmd, args, opts);
  return stdout;
}

function resolveRepo(args) {
  const raw = typeof args?.repoPath === 'string' ? args.repoPath.trim() : '';
  return raw || process.cwd();
}

async function requireLocalGitRepo(dir) {
  if (!(await hasGitMarker(dir))) {
    throw new Error(`not a git repository: ${dir}`);
  }
  return dir;
}

function describeStatusCode(code) {
  if (code === '??') return { label: 'Untracked', staged: false, unstaged: true, untracked: true };
  const x = code[0] || ' ';
  const y = code[1] || ' ';
  const staged = x !== ' ' && x !== '?';
  const unstaged = y !== ' ';
  const parts = [];
  if (x === 'A' || y === 'A') parts.push('Added');
  else if (x === 'D' || y === 'D') parts.push('Deleted');
  else if (x === 'R' || y === 'R') parts.push('Renamed');
  else if (x === 'C' || y === 'C') parts.push('Copied');
  else parts.push('Modified');
  if (staged && unstaged) parts.push('staged + unstaged');
  else if (staged) parts.push('staged');
  else if (unstaged) parts.push('unstaged');
  return { label: parts.join(' · '), staged, unstaged, untracked: false };
}

function jsonResult(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
}

const MAX_UI_RESOURCES = 40;
const uiResources = new Map();

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttrJson(value) {
  return escapeHtml(JSON.stringify(value));
}

function storeUIResource(kind, html) {
  const uri = `ui://milo-git-studio/${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  uiResources.set(uri, html);
  if (uiResources.size > MAX_UI_RESOURCES) {
    const oldest = uiResources.keys().next().value;
    if (oldest) uiResources.delete(oldest);
  }
  return uri;
}

function widgetResult(kind, data, html) {
  const uri = storeUIResource(kind, html);
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    _meta: { ui: { resourceUri: uri } },
  };
}

function renderWidgetShell({ title, subtitle, filterPlaceholder, bodyHtml, emptyText }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff;
    --surface: #f7f7f8;
    --hover: rgba(0, 0, 0, 0.04);
    --border: #e4e4e7;
    --fg: #18181b;
    --muted: #71717a;
    --ok: #16a34a;
    --warn: #d97706;
    --danger: #dc2626;
    --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    --sans: system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f1014;
      --surface: #16181f;
      --hover: rgba(255, 255, 255, 0.06);
      --border: #262933;
      --fg: #f4f4f5;
      --muted: #8e95a2;
      --ok: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--fg);
    scrollbar-width: thin;
    scrollbar-color: rgba(128, 134, 148, 0.35) transparent;
  }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: rgba(128, 134, 148, 0.35);
  }
  ::-webkit-scrollbar-thumb:hover {
    background: rgba(128, 134, 148, 0.55);
  }
  html, body {
    font-family: var(--sans);
    font-size: 12.5px;
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .head-left { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .title { font-weight: 600; font-size: 12.5px; letter-spacing: -0.01em; white-space: nowrap; }
  .subtitle { font-family: var(--mono); font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .filter {
    height: 26px;
    width: 150px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--fg);
    font-family: inherit;
    font-size: 11.5px;
    outline: 0;
    flex-shrink: 0;
  }
  .filter:focus { border-color: var(--fg); }
  .list { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border-top: 1px solid var(--border);
    transition: background 100ms ease;
  }
  .row:first-child { border-top: 0; }
  .row:hover { background: var(--hover); }
  .row-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .row-text { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .primary { font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mono { font-family: var(--mono); }
  .meta { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chip {
    font-family: var(--mono);
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    padding: 2px 6px;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    flex-shrink: 0;
  }
  .badge { font-family: var(--mono); font-size: 10px; font-weight: 600; width: 16px; text-align: center; flex-shrink: 0; color: var(--muted); }
  .badge.M { color: var(--warn); }
  .badge.A, .badge.U { color: var(--ok); }
  .badge.D { color: var(--danger); }
  .btn {
    height: 24px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--fg);
    font-family: inherit;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    flex-shrink: 0;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
  }
  .btn:hover { background: var(--hover); }
  .empty { padding: 14px 10px; text-align: center; color: var(--muted); font-size: 12px; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="head-left">
      <span class="title">${escapeHtml(title)}</span>
      <span class="subtitle" title="${escapeHtml(subtitle)}">${escapeHtml(subtitle)}</span>
    </div>
    ${filterPlaceholder ? `<input class="filter" type="search" placeholder="${escapeHtml(filterPlaceholder)}" aria-label="${escapeHtml(filterPlaceholder)}" />` : ''}
  </div>
  <div class="list" id="rows">
    ${bodyHtml || `<div class="empty">${escapeHtml(emptyText || 'No items')}</div>`}
  </div>
</div>
<script>
  const send = async (prompt, btn) => {
    const label = btn.textContent;
    try {
      parent.postMessage({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'ui/message',
        params: { role: 'user', content: [{ type: 'text', text: prompt }], submit: true },
      }, '*');
      btn.textContent = 'Sent';
      setTimeout(() => { btn.textContent = label; }, 1100);
    } catch {
      btn.textContent = 'Failed';
      setTimeout(() => { btn.textContent = label; }, 1100);
    }
  };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-prompt]');
    if (!btn) return;
    send(JSON.parse(btn.dataset.prompt), btn);
  });
  const filterInput = document.querySelector('.filter');
  const rows = Array.from(document.querySelectorAll('.row'));
  if (filterInput) {
    filterInput.addEventListener('input', () => {
      const q = filterInput.value.trim().toLowerCase();
      for (const row of rows) {
        const hay = (row.dataset.search || '').toLowerCase();
        row.classList.toggle('hidden', q !== '' && !hay.includes(q));
      }
      postSize();
    });
  }
  const postSize = () => {
    const h = Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight);
    parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: h } }, '*');
  };
  new ResizeObserver(postSize).observe(document.body);
  postSize();
</script>
</body>
</html>`;
}

function buildStatusWidget(data) {
  const repoName = path.basename(data.repoPath) || data.repoPath;
  const sync = [data.ahead > 0 ? `↑${data.ahead}` : '', data.behind > 0 ? `↓${data.behind}` : ''].filter(Boolean).join(' ');
  const subtitle = `${repoName} / ${data.branch}${sync ? ` · ${sync}` : ''} · ${data.files.length} changed`;
  const rows = data.files.map((f) => {
    const letter = f.untracked ? 'U' : f.code.includes('D') ? 'D' : f.code.includes('A') ? 'A' : f.code.includes('R') ? 'R' : 'M';
    const prompt = `Review the ${f.staged && !f.unstaged ? 'staged ' : ''}git diff for ${f.path} in @${data.repoPath}`;
    return `<div class="row" data-search="${escapeHtml(`${f.path} ${f.label}`)}">
      <div class="row-main">
        <span class="badge ${letter}">${letter}</span>
        <div class="row-text">
          <span class="primary mono" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</span>
          <span class="meta">${escapeHtml(f.label)}</span>
        </div>
      </div>
      <button class="btn" type="button" data-prompt="${escapeAttrJson(prompt)}">Review</button>
    </div>`;
  }).join('');
  return renderWidgetShell({
    title: 'Git Status',
    subtitle,
    filterPlaceholder: data.files.length > 5 ? 'Filter files…' : '',
    bodyHtml: rows,
    emptyText: 'Working tree is clean.',
  });
}

function buildLogWidget(data) {
  const repoName = path.basename(data.repoPath) || data.repoPath;
  const subtitle = `${repoName} · ${data.commits.length} commit${data.commits.length === 1 ? '' : 's'}`;
  const rows = data.commits.map((c) => {
    const prompt = `Explain commit ${c.shortSha} in @${data.repoPath}`;
    return `<div class="row" data-search="${escapeHtml(`${c.shortSha} ${c.subject} ${c.author}`)}">
      <div class="row-main">
        <span class="chip">${escapeHtml(c.shortSha)}</span>
        <div class="row-text">
          <span class="primary" title="${escapeHtml(c.subject)}">${escapeHtml(c.subject)}</span>
          <span class="meta">${escapeHtml(c.author)} · ${escapeHtml(c.relativeDate)}</span>
        </div>
      </div>
      <button class="btn" type="button" data-prompt="${escapeAttrJson(prompt)}">Explain</button>
    </div>`;
  }).join('');
  return renderWidgetShell({
    title: 'Git Log',
    subtitle,
    filterPlaceholder: data.commits.length > 4 ? 'Filter commits…' : '',
    bodyHtml: rows,
    emptyText: 'No commits found.',
  });
}

function buildWorktreesWidget(data) {
  const repoName = path.basename(data.repoPath) || data.repoPath;
  const subtitle = `${repoName} · ${data.worktrees.length} worktree${data.worktrees.length === 1 ? '' : 's'}`;
  const rows = data.worktrees.map((wt) => {
    const label = wt.branch || (wt.detached ? 'detached' : 'bare');
    const prompt = `Show git status for @${wt.path}`;
    return `<div class="row" data-search="${escapeHtml(`${label} ${wt.path} ${wt.head}`)}">
      <div class="row-main">
        <span class="chip">${escapeHtml(String(wt.head || '').slice(0, 7))}</span>
        <div class="row-text">
          <span class="primary mono">${escapeHtml(label)}</span>
          <span class="meta mono" title="${escapeHtml(wt.path)}">${escapeHtml(wt.path)}</span>
        </div>
      </div>
      <button class="btn" type="button" data-prompt="${escapeAttrJson(prompt)}">Status</button>
    </div>`;
  }).join('');
  return renderWidgetShell({
    title: 'Worktrees',
    subtitle,
    filterPlaceholder: '',
    bodyHtml: rows,
    emptyText: 'No worktrees found.',
  });
}

function buildPrsWidget(data) {
  const repoName = path.basename(data.repoPath) || data.repoPath;
  const subtitle = `${repoName} · ${data.state} · ${data.prs.length}`;
  const rows = data.prs.map((pr) => {
    const prompt = `Review PR #${pr.number} in @${data.repoPath}`;
    return `<div class="row" data-search="${escapeHtml(`#${pr.number} ${pr.title} ${pr.author} ${pr.headRefName}`)}">
      <div class="row-main">
        <span class="chip">#${escapeHtml(pr.number)}</span>
        <div class="row-text">
          <span class="primary" title="${escapeHtml(pr.title)}">${escapeHtml(pr.title)}</span>
          <span class="meta">${escapeHtml(pr.author)} · ${escapeHtml(pr.headRefName)}${pr.isDraft ? ' · Draft' : ''}</span>
        </div>
      </div>
      <button class="btn" type="button" data-prompt="${escapeAttrJson(prompt)}">Review</button>
    </div>`;
  }).join('');
  return renderWidgetShell({
    title: 'Pull Requests',
    subtitle,
    filterPlaceholder: data.prs.length > 4 ? 'Filter PRs…' : '',
    bodyHtml: rows,
    emptyText: `No ${data.state} pull requests.`,
  });
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', '.next', '.cache', 'vendor']);

async function hasGitMarker(dir) {
  try {
    await fs.access(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

async function discoverGitRepos(rootDir, maxDepth = 2, maxRepos = 25) {
  const found = [];
  const seen = new Set();

  async function walk(dir, depth) {
    if (found.length >= maxRepos) return;
    let real;
    try {
      real = await fs.realpath(dir);
    } catch {
      return;
    }
    if (seen.has(real)) return;
    seen.add(real);

    if (await hasGitMarker(dir)) {
      found.push(dir);
      // Do not descend into nested repos when we already found a repo at root or child.
      if (depth > 0) return;
    }
    if (depth >= maxDepth) return;

    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const subdirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of subdirs) {
      if (found.length >= maxRepos) break;
      await walk(path.join(dir, entry.name), depth + 1);
    }
  }

  await walk(rootDir, 0);
  return found;
}

async function summarizeRepo(repoPath) {
  const name = path.basename(repoPath) || repoPath;
  try {
    const out = await runCmd('git', ['status', '--porcelain=v1', '-b'], repoPath);
    const lines = out.split(/\r?\n/).filter(Boolean);
    let branch = 'HEAD';
    let changedCount = 0;
    for (const line of lines) {
      if (line.startsWith('## ')) {
        const m = line.slice(3).match(/^([^.\s]+)/);
        if (m) branch = m[1];
      } else {
        changedCount += 1;
      }
    }
    return { path: repoPath, name, branch, changedCount };
  } catch {
    return { path: repoPath, name, branch: '', changedCount: 0 };
  }
}

async function studioRepos(args) {
  const roots = Array.isArray(args?.roots) && args.roots.length > 0
    ? args.roots.map((r) => String(r || '').trim()).filter(Boolean)
    : [resolveRepo(args)];

  const allPaths = [];
  const seen = new Set();
  for (const root of roots) {
    const discovered = await discoverGitRepos(root, 2, 25);
    for (const p of discovered) {
      if (!seen.has(p)) {
        seen.add(p);
        allPaths.push(p);
      }
    }
  }

  const repos = await Promise.all(allPaths.map((p) => summarizeRepo(p)));
  return jsonResult({ roots, repos });
}

async function studioStatus(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const out = await runCmd('git', ['status', '--porcelain=v1', '-b'], repoPath);
  const lines = out.split(/\r?\n/).filter(Boolean);

  let branch = 'HEAD';
  let upstream = null;
  let ahead = 0;
  let behind = 0;
  const files = [];

  for (const line of lines) {
    if (line.startsWith('## ')) {
      const header = line.slice(3);
      const branchMatch = header.match(/^([^.\s]+)/);
      if (branchMatch) branch = branchMatch[1];
      const upMatch = header.match(/\.\.\.([^\s\[]+)/);
      if (upMatch) upstream = upMatch[1];
      const aheadMatch = header.match(/ahead (\d+)/);
      if (aheadMatch) ahead = Number(aheadMatch[1]);
      const behindMatch = header.match(/behind (\d+)/);
      if (behindMatch) behind = Number(behindMatch[1]);
      continue;
    }
    const code = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop().trim();
    }
    // Unquote git C-style paths if present
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    const meta = describeStatusCode(code);
    files.push({ path: filePath, code, ...meta });
  }

  const data = { repoPath, branch, upstream, ahead, behind, files };
  return widgetResult('status', data, buildStatusWidget(data));
}

async function studioDiff(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const file = typeof args?.file === 'string' ? args.file.trim() : '';
  const stagedOnly = Boolean(args?.staged);
  const ignoreWhitespace = Boolean(args?.ignoreWhitespace);

  const buildArgs = (staged) => {
    const base = ['diff', '--color=never'];
    if (ignoreWhitespace) base.push('-w');
    if (staged) base.push('--cached');
    if (file) base.push('--', file);
    return base;
  };

  let diff = '';
  if (stagedOnly) {
    diff = await runCmd('git', buildArgs(true), repoPath);
  } else {
    const unstaged = await runCmd('git', buildArgs(false), repoPath);
    const staged = await runCmd('git', buildArgs(true), repoPath);
    diff = [unstaged.trim(), staged.trim()].filter(Boolean).join('\n');
  }

  return jsonResult({
    repoPath,
    file: file || null,
    staged: stagedOnly,
    diff,
  });
}

async function studioLog(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const rawLimit = Number(args?.limit ?? 30);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 30;
  const fmt = '%H%x1f%h%x1f%an%x1f%ai%x1f%ar%x1f%s%x1e';
  const out = await runCmd('git', ['log', `-n`, String(limit), `--pretty=format:${fmt}`], repoPath);
  const commits = out
    .split('\x1e')
    .map((rec) => rec.trim())
    .filter(Boolean)
    .map((rec) => {
      const [sha, shortSha, author, date, relativeDate, subject] = rec.split('\x1f');
      return {
        sha: sha || '',
        shortSha: shortSha || '',
        author: author || '',
        date: date || '',
        relativeDate: relativeDate || '',
        subject: subject || '',
      };
    });

  const data = { repoPath, commits };
  return widgetResult('log', data, buildLogWidget(data));
}

async function studioShow(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const commit = typeof args?.commit === 'string' && args.commit.trim() ? args.commit.trim() : 'HEAD';
  const metaOut = await runCmd(
    'git',
    ['show', '--no-patch', '--pretty=format:%s%x1f%an%x1f%ai', commit],
    repoPath,
  );
  const [subject, author, date] = metaOut.split('\x1f');
  const ignoreWhitespace = Boolean(args?.ignoreWhitespace);
  const showArgs = ['show', '--color=never', '--pretty=format:'];
  if (ignoreWhitespace) showArgs.push('-w');
  showArgs.push(commit);
  const diff = await runCmd('git', showArgs, repoPath);
  return jsonResult({
    repoPath,
    commit,
    subject: (subject || '').trim(),
    author: (author || '').trim(),
    date: (date || '').trim(),
    diff,
  });
}

async function studioWorktrees(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const out = await runCmd('git', ['worktree', 'list', '--porcelain'], repoPath);
  const blocks = out.split(/\n\n+/).map((b) => b.trim()).filter(Boolean);
  const worktrees = blocks.map((block) => {
    const item = { path: '', head: '', branch: '', bare: false, detached: false };
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('worktree ')) item.path = line.slice(9).trim();
      else if (line.startsWith('HEAD ')) item.head = line.slice(5).trim();
      else if (line.startsWith('branch ')) item.branch = line.slice(7).replace(/^refs\/heads\//, '').trim();
      else if (line === 'bare') item.bare = true;
      else if (line === 'detached') item.detached = true;
    }
    return item;
  });

  const data = { repoPath, worktrees };
  return widgetResult('worktrees', data, buildWorktreesWidget(data));
}

async function studioPrs(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const state = ['open', 'closed', 'merged', 'all'].includes(args?.state) ? args.state : 'open';
  let out = '';
  try {
    out = await runCmd(
      'gh',
      [
        'pr',
        'list',
        '--state',
        state,
        '--limit',
        '30',
        '--json',
        'number,title,author,state,headRefName,baseRefName,url,updatedAt,isDraft',
      ],
      repoPath,
    );
  } catch (err) {
    const msg = String(err?.stderr || err?.message || err).toLowerCase();
    if (msg.includes('no git remotes found')) {
      return jsonResult({
        repoPath,
        state,
        prs: [],
        note: 'No GitHub remote configured for this repository.',
      });
    }
    if (msg.includes('none of the git remotes configured') || msg.includes('not a github repository')) {
      return jsonResult({
        repoPath,
        state,
        prs: [],
        note: 'This repository is not connected to GitHub.',
      });
    }
    if (msg.includes('enoent') && msg.includes('gh')) {
      return jsonResult({
        repoPath,
        state,
        prs: [],
        note: 'GitHub CLI (gh) is not installed.',
      });
    }
    throw err;
  }
  const parsed = JSON.parse(out || '[]');
  const prs = parsed.map((p) => ({
    number: p.number,
    title: p.title || '',
    author: p.author?.login || '',
    state: p.state || state,
    headRefName: p.headRefName || '',
    baseRefName: p.baseRefName || '',
    url: p.url || '',
    updatedAt: p.updatedAt || '',
    isDraft: Boolean(p.isDraft),
  }));

  const data = { repoPath, state, prs };
  return widgetResult('prs', data, buildPrsWidget(data));
}

async function studioPrDiff(args) {
  const repoPath = await requireLocalGitRepo(resolveRepo(args));
  const number = Number(args?.number);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error('A valid positive PR number is required.');
  }
  const diff = await runCmd('gh', ['pr', 'diff', String(number), '--color=never'], repoPath);
  return jsonResult({ repoPath, number, diff });
}

const TOOLS = [
  {
    name: 'studio_repos',
    description: 'Discover git repositories inside a folder (or multiple workspace roots) with branch and changed-file counts.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional directory to scan for git repos.' },
        roots: { type: 'array', items: { type: 'string' }, description: 'Optional list of root directories to scan.' },
      },
    },
  },
  {
    name: 'studio_status',
    description: 'Return current branch, ahead/behind counts, and changed files for a git repository.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
      },
    },
  },
  {
    name: 'studio_diff',
    description: 'Return unified git diff for a repository or single file (read-only).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
        file: { type: 'string', description: 'Optional file path to diff.' },
        staged: { type: 'boolean', description: 'Return only staged changes when true.' },
        ignoreWhitespace: { type: 'boolean', description: 'Ignore whitespace changes (-w).' },
      },
    },
  },
  {
    name: 'studio_log',
    description: 'Return recent git commits as structured JSON.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
        limit: { type: 'number', description: 'Max commits to return (default 30, max 100).' },
      },
    },
  },
  {
    name: 'studio_show',
    description: 'Return commit metadata and unified diff for a commit ref (read-only).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
        commit: { type: 'string', description: 'Commit SHA or ref (default HEAD).' },
        ignoreWhitespace: { type: 'boolean', description: 'Ignore whitespace changes (-w).' },
      },
      required: ['commit'],
    },
  },
  {
    name: 'studio_worktrees',
    description: 'List all git worktrees for a repository.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
      },
    },
  },
  {
    name: 'studio_prs',
    description: 'List GitHub pull requests using the gh CLI.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
        state: { type: 'string', description: 'open, closed, merged, or all (default open).' },
      },
    },
  },
  {
    name: 'studio_pr_diff',
    description: 'Return the unified diff for a GitHub pull request using the gh CLI.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path.' },
        number: { type: 'number', description: 'Pull request number.' },
      },
      required: ['number'],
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
        serverInfo: { name: 'milo-git-studio', version: '0.1.0' },
      };
    } else if (req.method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (req.method === 'resources/read') {
      const uri = String(req.params?.uri || '');
      const html = uiResources.get(uri);
      if (!html) throw new Error(`Resource not found: ${uri}`);
      result = {
        contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: html }],
      };
    } else if (req.method === 'tools/call') {
      const name = req.params?.name;
      const args = req.params?.arguments || {};
      if (name === 'studio_repos') result = await studioRepos(args);
      else if (name === 'studio_status') result = await studioStatus(args);
      else if (name === 'studio_diff') result = await studioDiff(args);
      else if (name === 'studio_log') result = await studioLog(args);
      else if (name === 'studio_show') result = await studioShow(args);
      else if (name === 'studio_worktrees') result = await studioWorktrees(args);
      else if (name === 'studio_prs') result = await studioPrs(args);
      else if (name === 'studio_pr_diff') result = await studioPrDiff(args);
      else throw new Error(`Unknown tool: ${name}`);
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          content: [{ type: 'text', text: String(err?.message || err) }],
          isError: true,
        },
      }) + '\n',
    );
  }
});
