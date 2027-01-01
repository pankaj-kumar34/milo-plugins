#!/usr/bin/env node
/**
 * Zero-dependency SQLite Explorer MCP App server for Milo.
 * Uses Node.js built-in `node:sqlite` (Node 22.5+ / 24+) and returns
 * interactive `ui://` MCP App widgets rendered inline via Milo's WidgetCard.
 *
 * Strictly read-only: opens SQLite databases in readOnly mode and allows
 * only SELECT / WITH / PRAGMA / EXPLAIN statements.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_MAX_ROWS = 100;
const HARD_MAX_ROWS = 500;
const READ_ONLY_RE = /^\s*(?:SELECT|WITH|PRAGMA|EXPLAIN)\b/i;
const FORBIDDEN_SQL_RE = /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX)\b/i;

const resources = new Map();

function expandPath(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('dbPath is required');
  const expanded = trimmed.startsWith('~/')
    ? path.join(os.homedir(), trimmed.slice(2))
    : trimmed;
  const resolved = path.resolve(expanded);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Database file not found: ${resolved}`);
  }
  return resolved;
}

function openReadOnly(dbPath) {
  return new DatabaseSync(expandPath(dbPath), { readOnly: true });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function safeJsonForScript(data) {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
}

function buildTableWidgetHtml({ title, subtitle, columns, rows, query }) {
  const payload = safeJsonForScript({ title, subtitle, columns, rows, query: query || '' });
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
  button.btn {
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
  }
  button.btn:hover { border-color: var(--accent); color: var(--accent); }
  button.btn-accent {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  .table-wrap {
    overflow: auto;
    max-height: 300px;
    border: 1px solid var(--border);
    border-radius: 8px;
    scrollbar-width: thin;
    scrollbar-color: var(--border) transparent;
  }
  .table-wrap::-webkit-scrollbar { width: 6px; height: 6px; }
  .table-wrap::-webkit-scrollbar-track { background: transparent; }
  .table-wrap::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  thead th {
    position: sticky;
    top: 0;
    background: var(--surface);
    text-align: left;
    padding: 6px 8px;
    font-weight: 600;
    font-size: 11px;
    color: var(--muted);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
  }
  thead th:hover { color: var(--text); }
  tbody td {
    padding: 5px 8px;
    border-bottom: 1px solid var(--border);
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
  }
  tbody tr { cursor: pointer; }
  tbody tr:hover { background: var(--surface); }
  tbody tr.selected { background: var(--accent-soft); }
  tbody tr:last-child td { border-bottom: 0; }
  .detail[hidden] { display: none; }
  .detail {
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .detail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; color: var(--muted); }
  pre {
    margin: 0;
    max-height: 140px;
    overflow: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .empty { padding: 18px; text-align: center; color: var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <span class="meta" id="meta"></span>
    <input type="search" id="filter" placeholder="Filter rows..." />
    <button class="btn" id="copyCsv">Copy CSV</button>
    <button class="btn" id="copyJson">Copy JSON</button>
  </div>
  <div class="table-wrap" id="tableWrap"></div>
  <div class="detail" id="detail" hidden>
    <div class="detail-head">
      <span>Selected row</span>
      <div style="display:flex;gap:6px">
        <button class="btn btn-accent" id="askAi">Ask AI about this row</button>
        <button class="btn" id="closeDetail">Close</button>
      </div>
    </div>
    <pre id="detailPre"></pre>
  </div>
</div>
<script>
  const DATA = ${payload};
  let sortCol = null;
  let sortDir = 1;
  let selectedIdx = null;
  let filterText = '';

  const metaEl = document.getElementById('meta');
  const wrapEl = document.getElementById('tableWrap');
  const detailEl = document.getElementById('detail');
  const detailPre = document.getElementById('detailPre');

  function notifyResize() {
    parent.postMessage({ type: 'milo:widget-resize', height: document.body.scrollHeight }, '*');
  }

  function cellText(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  function filteredRows() {
    let rows = DATA.rows.map((r, i) => ({ r, i }));
    const q = filterText.trim().toLowerCase();
    if (q) {
      rows = rows.filter(({ r }) => DATA.columns.some((c) => cellText(r[c]).toLowerCase().includes(q)));
    }
    if (sortCol) {
      rows.sort((a, b) => {
        const av = a.r[sortCol];
        const bv = b.r[sortCol];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * sortDir;
        return String(av).localeCompare(String(bv)) * sortDir;
      });
    }
    return rows;
  }

  function render() {
    const visible = filteredRows();
    metaEl.textContent = (DATA.subtitle ? DATA.subtitle + ' · ' : '') + visible.length + ' of ' + DATA.rows.length + ' rows';
    if (visible.length === 0) {
      wrapEl.innerHTML = '<div class="empty">No matching rows</div>';
      notifyResize();
      return;
    }
    const thead = '<thead><tr>' + DATA.columns.map((c) => {
      const arrow = sortCol === c ? (sortDir === 1 ? ' ▲' : ' ▼') : '';
      return '<th data-col="' + c.replace(/"/g, '&quot;') + '">' + c.replace(/</g, '&lt;') + arrow + '</th>';
    }).join('') + '</tr></thead>';
    const tbody = '<tbody>' + visible.map(({ r, i }) => {
      const cls = selectedIdx === i ? ' class="selected"' : '';
      return '<tr data-idx="' + i + '"' + cls + '>' + DATA.columns.map((c) => {
        const t = cellText(r[c]);
        return '<td title="' + t.replace(/"/g, '&quot;').replace(/</g, '&lt;') + '">' + t.replace(/</g, '&lt;') + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody>';
    wrapEl.innerHTML = '<table>' + thead + tbody + '</table>';

    wrapEl.querySelectorAll('th[data-col]').forEach((th) => {
      th.onclick = () => {
        const col = th.getAttribute('data-col');
        if (sortCol === col) sortDir *= -1;
        else { sortCol = col; sortDir = 1; }
        render();
      };
    });
    wrapEl.querySelectorAll('tr[data-idx]').forEach((tr) => {
      tr.onclick = () => {
        const idx = Number(tr.getAttribute('data-idx'));
        selectedIdx = idx;
        detailPre.textContent = JSON.stringify(DATA.rows[idx], null, 2);
        detailEl.hidden = false;
        render();
      };
    });
    notifyResize();
  }

  document.getElementById('filter').addEventListener('input', (e) => {
    filterText = e.target.value;
    render();
  });

  document.getElementById('closeDetail').onclick = () => {
    selectedIdx = null;
    detailEl.hidden = true;
    render();
  };

  document.getElementById('askAi').onclick = () => {
    if (selectedIdx === null) return;
    const rowJson = JSON.stringify(DATA.rows[selectedIdx], null, 2);
    parent.postMessage({
      type: 'milo:widget-prompt',
      prompt: 'Explain this row from ' + (DATA.title || 'the database') + ':\\n\`\`\`json\\n' + rowJson + '\\n\`\`\`',
    }, '*');
  };

  function copyWithFlash(btn, text) {
    const label = btn.textContent;
    navigator.clipboard?.writeText(text).catch(() => {});
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = label; }, 1200);
  }

  document.getElementById('copyJson').onclick = (e) => {
    const rows = filteredRows().map(({ r }) => r);
    copyWithFlash(e.target, JSON.stringify(rows, null, 2));
  };

  document.getElementById('copyCsv').onclick = (e) => {
    const rows = filteredRows().map(({ r }) => r);
    const esc = (v) => '"' + cellText(v).replaceAll('"', '""') + '"';
    const csv = [DATA.columns.map(esc).join(',')].concat(rows.map((r) => DATA.columns.map((c) => esc(r[c])).join(','))).join('\\n');
    copyWithFlash(e.target, csv);
  };

  new ResizeObserver(notifyResize).observe(document.body);
  render();
</script>
</body>
</html>`;
}

function registerWidget(key, html) {
  const uri = `ui://db-explorer/${key}-${Date.now()}`;
  resources.set(uri, html);
  if (resources.size > 32) {
    const oldest = resources.keys().next().value;
    if (oldest) resources.delete(oldest);
  }
  return uri;
}

function listTables(args) {
  const db = openReadOnly(args.dbPath);
  try {
    const objs = db
      .prepare(
        `SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      )
      .all();
    const rows = objs.map((o) => {
      let rowCount = null;
      try {
        const quoted = `"${String(o.name).replaceAll('"', '""')}"`;
        const c = db.prepare(`SELECT COUNT(*) AS n FROM ${quoted}`).get();
        rowCount = Number(c?.n ?? 0);
      } catch {
        rowCount = null;
      }
      return { name: o.name, type: o.type, rows: rowCount };
    });
    const html = buildTableWidgetHtml({
      title: path.basename(expandPath(args.dbPath)),
      subtitle: 'Tables & views',
      columns: ['name', 'type', 'rows'],
      rows,
    });
    const uri = registerWidget('tables', html);
    return {
      content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }],
      _meta: { ui: { resourceUri: uri } },
    };
  } finally {
    db.close();
  }
}

function describeTable(args) {
  const table = String(args.table || '').trim();
  if (!table) throw new Error('table is required');
  const db = openReadOnly(args.dbPath);
  try {
    const quoted = `"${table.replaceAll('"', '""')}"`;
    const cols = db.prepare(`PRAGMA table_info(${quoted})`).all();
    if (!cols.length) throw new Error(`Table not found: ${table}`);
    const rows = cols.map((c) => ({
      column: c.name,
      type: c.type || 'ANY',
      notNull: Boolean(c.notnull),
      primaryKey: Boolean(c.pk),
      defaultValue: c.dflt_value ?? null,
    }));
    const html = buildTableWidgetHtml({
      title: table,
      subtitle: 'Schema',
      columns: ['column', 'type', 'notNull', 'primaryKey', 'defaultValue'],
      rows,
    });
    const uri = registerWidget('schema', html);
    return {
      content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }],
      _meta: { ui: { resourceUri: uri } },
    };
  } finally {
    db.close();
  }
}

function querySql(args) {
  const sql = String(args.sql || '').trim().replace(/;+\s*$/, '');
  if (!sql) throw new Error('sql is required');
  if (!READ_ONLY_RE.test(sql) || FORBIDDEN_SQL_RE.test(sql)) {
    throw new Error('Only read-only queries (SELECT, WITH, PRAGMA, EXPLAIN) are allowed.');
  }
  const rawLimit = Number(args.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(HARD_MAX_ROWS, Math.round(rawLimit))
    : DEFAULT_MAX_ROWS;
  const db = openReadOnly(args.dbPath);
  try {
    const allRows = db.prepare(sql).all();
    const rows = allRows.slice(0, limit);
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    const subtitle = allRows.length > limit ? `Showing first ${limit} of ${allRows.length}` : 'Query result';
    const html = buildTableWidgetHtml({
      title: path.basename(expandPath(args.dbPath)),
      subtitle,
      columns: columns.length ? columns : ['result'],
      rows,
      query: sql,
    });
    const uri = registerWidget('query', html);
    return {
      content: [{ type: 'text', text: JSON.stringify({ rowCount: rows.length, truncated: allRows.length > limit, rows }, null, 2) }],
      _meta: { ui: { resourceUri: uri } },
    };
  } finally {
    db.close();
  }
}

const TOOLS = [
  {
    name: 'list_tables',
    description: 'List all tables and views in a SQLite database with row counts (renders an interactive inline table).',
    inputSchema: {
      type: 'object',
      properties: {
        dbPath: { type: 'string', description: 'Path to the SQLite file (supports ~/...).' },
      },
      required: ['dbPath'],
    },
  },
  {
    name: 'describe_table',
    description: 'Inspect columns, types, nullability, defaults, and primary keys for a SQLite table.',
    inputSchema: {
      type: 'object',
      properties: {
        dbPath: { type: 'string', description: 'Path to the SQLite file (supports ~/...).' },
        table: { type: 'string', description: 'Table name to describe.' },
      },
      required: ['dbPath', 'table'],
    },
  },
  {
    name: 'query_sql',
    description: 'Run a read-only SQL query (SELECT, WITH, PRAGMA, EXPLAIN) on a SQLite database and display an interactive sortable/filterable table.',
    inputSchema: {
      type: 'object',
      properties: {
        dbPath: { type: 'string', description: 'Path to the SQLite file (supports ~/...).' },
        sql: { type: 'string', description: 'Read-only SQL query to execute.' },
        limit: { type: 'number', description: 'Max rows to return (default 100, max 500).' },
      },
      required: ['dbPath', 'sql'],
    },
  },
];

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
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
        serverInfo: { name: 'db-explorer', version: '1.0.0' },
      };
    } else if (req.method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (req.method === 'tools/call') {
      const name = req.params?.name;
      const args = req.params?.arguments || {};
      if (name === 'list_tables') result = listTables(args);
      else if (name === 'describe_table') result = describeTable(args);
      else if (name === 'query_sql') result = querySql(args);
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
