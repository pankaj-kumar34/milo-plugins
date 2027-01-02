# Milo Plugin Build Guidelines

Everything you need to build a **Milo plugin** with a side-pane UI panel, an MCP server, and/or inline chat MCP App (`ui://`) widgets.

Reference implementation: [`plugins/milo-git-studio`](./plugins/milo-git-studio).

---

## Quickstart (5 minutes)

Create a folder `hello-milo/` with three files:

**1. `hello-milo/plugin.json`**

```json
{
  "id": "hello-milo",
  "name": "Hello Milo",
  "description": "Minimal example plugin with a side panel and inline chat widget.",
  "mcpServers": {
    "hello-milo": {
      "command": "node",
      "args": ["${MILO_PLUGIN_ROOT}/server.mjs"]
    }
  },
  "panels": [
    {
      "id": "main",
      "title": "Hello Milo",
      "icon": "layers",
      "entry": "dist/index.html",
      "defaultPinned": false
    }
  ]
}
```

**2. `hello-milo/server.mjs`** (zero-dependency stdio MCP server)

```js
#!/usr/bin/env node
import readline from 'node:readline';

const uiResources = new Map();

const TOOLS = [
  {
    name: 'hello_status',
    description: 'Return a greeting and render an inline widget in chat.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Who to greet.' },
      },
    },
  },
];

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  if (req.id == null) return;

  try {
    let result = {};
    if (req.method === 'initialize') {
      result = {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'hello-milo', version: '0.1.0' },
      };
    } else if (req.method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (req.method === 'resources/read') {
      const uri = String(req.params?.uri || '');
      const html = uiResources.get(uri);
      if (!html) throw new Error(`Resource not found: ${uri}`);
      result = { contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: html }] };
    } else if (req.method === 'tools/call') {
      const who = String(req.params?.arguments?.name || 'Milo');
      const data = { message: `Hello, ${who}!` };
      const uri = `ui://hello-milo/greeting-${Date.now()}`;
      uiResources.set(
        uri,
        `<!doctype html><html><body style="font-family:system-ui;padding:12px">${data.message}</body></html>`,
      );
      result = {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        _meta: { ui: { resourceUri: uri } },
      };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: req.id,
        result: { content: [{ type: 'text', text: String(err?.message || err) }], isError: true },
      }) + '\n',
    );
  }
});
```

**3. `hello-milo/dist/index.html`**

```html
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /></head>
  <body style="font-family:system-ui;padding:16px">
    <h2 id="msg">Loading…</h2>
    <button id="ask">Ask Milo</button>
    <script>
      let seq = 0;
      const pending = new Map();
      window.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || d.jsonrpc !== '2.0' || !pending.has(d.id)) return;
        const p = pending.get(d.id);
        pending.delete(d.id);
        d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result);
      });
      const rpc = (method, params = {}) =>
        new Promise((resolve, reject) => {
          const id = ++seq;
          pending.set(id, { resolve, reject });
          parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
        });

      (async () => {
        await rpc('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'hello-milo', version: '0.1.0' } });
        parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' }, '*');
        const res = await rpc('tools/call', { name: 'hello_status', arguments: { name: 'World' } });
        const data = JSON.parse(res.content[0].text);
        document.getElementById('msg').textContent = data.message;
        document.getElementById('ask').onclick = () =>
          rpc('ui/message', { role: 'user', content: [{ type: 'text', text: 'Say hello back!' }], submit: true });
      })();
    </script>
  </body>
</html>
```

**4. Install:** Open Milo → **Plugins → Install from folder** → select `hello-milo/`, then restart Milo so the MCP server starts.

---

## 1. Directory Structure

```text
my-plugin/
├── plugin.json        # Manifest (required)
├── logo.svg           # Optional icon (svg, png, webp, jpg; max 256 KB)
├── server.mjs         # Optional stdio MCP server (JSON-RPC 2.0 over stdin/stdout)
├── dist/
│   └── index.html     # Single-file self-contained side-pane UI bundle
├── src/               # Source code (ignored at runtime)
└── README.md
```

- **Manifest discovery order:** `plugin.json` → `.milo-plugin/plugin.json` → `.claude-plugin/plugin.json` → `.cursor-plugin/plugin.json` → `.codex-plugin/plugin.json`.
- **Logo resolution order:** `logo` → `interface.logo` → root `logo.{svg,png,webp,jpg,jpeg}`. Remote `https://` URLs and absolute paths are rejected — always bundle locally.
- **Install copy:** Milo skips `.git` and `node_modules` when copying a plugin folder, so UI panels must be pre-built into a self-contained HTML file (e.g. with `vite-plugin-singlefile`).

---

## 2. `plugin.json` Manifest

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "displayName": "My Plugin",
  "version": "0.1.0",
  "description": "Short one-line description shown on the Plugins page.",
  "logo": "logo.svg",
  "suggestedPrompts": [
    "Summarize the current state with My Plugin"
  ],
  "mcpServers": {
    "my-plugin": {
      "command": "node",
      "args": ["${MILO_PLUGIN_ROOT}/server.mjs"]
    }
  },
  "panels": [
    {
      "id": "main",
      "title": "My Plugin",
      "description": "Side-pane workbench panel",
      "icon": "layers",
      "entry": "dist/index.html",
      "defaultPinned": false
    }
  ]
}
```

Supported built-in Lucide icon names for `panels[].icon` (also used as the fallback icon on the Plugins page when no logo image is provided):
`gauge`, `git-branch`, `layers`, `activity`, `terminal`, `blocks` (default).

Use `${MILO_PLUGIN_ROOT}` in `mcpServers.*.args` or `cwd` to reference files inside the installed plugin folder.

---

## 3. Sandbox & Limits

Both side-pane panels and inline MCP App widgets run inside a **sandboxed iframe** (`sandbox="allow-scripts"`) with a strict CSP:

```http
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;
```

| Resource | Max Size |
| --- | --- |
| Side-pane panel (`dist/index.html`) | `16 MB` |
| Inline MCP App widget (`ui://`) | `128 KB` |
| Plugin logo (`svg`, `png`, `webp`, `jpg`) | `256 KB` |
| `ui/message` text | `32,000` chars |
| `ui/clipboard/write` text | `200,000` chars |
| `tools/call` timeout | `10s` |

- **No external URLs** (no CDNs, Google Fonts, or remote images). Inline all CSS, JS, fonts, and SVGs.

---

## 4. Host Bridge Protocol (Standard MCP Apps JSON-RPC 2.0)

Both inline chat widgets (`WidgetCard`) and side-pane panels (`PluginPanelFrame`) communicate with Milo over **one unified standard MCP Apps JSON-RPC 2.0 `postMessage` protocol** (no custom `window.milo` shim).

### Requests (iframe → host)

| Method | Params | Result |
| --- | --- | --- |
| `ui/initialize` | `{ protocolVersion?, appInfo?, appCapabilities? }` | `{ protocolVersion: "2026-01-26", hostInfo, hostCapabilities, hostContext: { theme, conversationId, workspaceRoots } }` |
| `tools/call` | `{ name, arguments? }` | MCP tool call result from this plugin's server |
| `ui/message` | `{ role?: "user", content: [{ type: "text", text }] \| text, submit?: boolean }` | `{}` (sends prompt to chat) |
| `ui/open-link` | `{ url }` | `{}` (opens link) |
| `ui/clipboard/write` | `{ text }` | `{}` (copies text to clipboard) |

### Notifications (iframe ↔ host)

| Direction | Method | Params |
| --- | --- | --- |
| iframe → host | `ui/notifications/initialized` | `{}` |
| iframe → host | `ui/notifications/size-changed` | `{ height, width? }` |
| host → iframe | `ui/notifications/host-context-changed` | `{ theme, conversationId, workspaceRoots }` |

Mark every read-only MCP tool with:

```js
annotations: { readOnlyHint: true }
```

---

## 5. Inline MCP App (`ui://`) Widgets in Chat

To render an interactive widget inline inside a Milo chat reply (instead of having the model repeat rows in a Markdown table):

1. Advertise `capabilities: { tools: {}, resources: {} }` in `initialize`.
2. In your `tools/call` result, keep structured JSON in `content[0].text` (so both the LLM and side-pane panel can use it) **and** attach `_meta.ui.resourceUri`:
   ```json
   {
     "content": [{ "type": "text", "text": "{\"items\":[...]}" }],
     "_meta": { "ui": { "resourceUri": "ui://my-plugin/view-123" } }
   }
   ```
3. Handle `resources/read` and return self-contained HTML under `contents[0].text` with `mimeType: "text/html;profile=mcp-app"` (plain `"text/html"` is also accepted).
4. Bound your in-memory URI map (e.g. max `40` entries) and keep each widget under `128 KB`.
5. Post height updates so Milo auto-fits the card:
   ```js
   const postSize = () => {
     const h = Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight);
     parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: h } }, '*');
   };
   new ResizeObserver(postSize).observe(document.body);
   postSize();
   ```

> Milo automatically strips the UI-only `_widget` HTML payload before sending the tool result to the LLM while preserving `_note`, so the model stays concise and doesn't waste tokens reading raw HTML.

---

## 6. Design Tokens & Styling

Define semantic CSS variables with fallbacks so your panel looks native in both Milo themes and standalone dev mode.

### Core Milo Tokens

| Token | Light | Dark | Usage |
| --- | --- | --- | --- |
| `--background` | `#F4F8FB` | `#14161A` | Primary canvas background |
| `--foreground` | `#0D253F` | `#E8EAF0` | Primary text & high-contrast actions |
| `--accent` | `#1D5FA7` | `#5EA5F8` | Focus rings, active links, highlights |
| `--surface-subtle` | `color-mix(in srgb, var(--foreground) 4%, var(--background))` | `color-mix(in srgb, var(--foreground) 3%, var(--background))` | Cards, inputs, secondary surfaces |
| `--border` | `color-mix(in srgb, var(--foreground) 12%, var(--background))` | `color-mix(in srgb, var(--foreground) 14%, var(--background))` | 1px hairlines & dividers |
| `--text-muted` | `color-mix(in srgb, var(--foreground) 77%, var(--background))` | `color-mix(in srgb, var(--foreground) 77%, var(--background))` | Secondary text, labels, metadata |

### Starter CSS Block (copy-paste)

```css
:root {
  color-scheme: light dark;

  --plugin-bg: var(--background, #ffffff);
  --plugin-surface: var(--surface-subtle, #f7f7f8);
  --plugin-surface-hover: color-mix(in srgb, var(--plugin-fg) 6%, transparent);
  --plugin-surface-active: color-mix(in srgb, var(--plugin-fg) 9%, transparent);
  --plugin-border: var(--border, #e4e4e7);
  --plugin-fg: var(--foreground, #18181b);
  --plugin-muted: var(--text-muted, #71717a);
  --plugin-accent: var(--accent, #1d5fa7);

  /* Semantic status */
  --plugin-ok: #16a34a;
  --plugin-warn: #d97706;
  --plugin-danger: #dc2626;

  /* Geometry & typography */
  --plugin-radius: 6px;
  --plugin-sans: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, sans-serif);
  --plugin-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

@media (prefers-color-scheme: dark) {
  :root {
    --plugin-bg: var(--background, #14161a);
    --plugin-surface: var(--surface-subtle, #1c1f26);
    --plugin-border: var(--border, #262933);
    --plugin-fg: var(--foreground, #e8eaf0);
    --plugin-muted: var(--text-muted, #8e95a2);
    --plugin-accent: var(--accent, #5ea5f8);

    --plugin-ok: #22c55e;
    --plugin-warn: #f59e0b;
    --plugin-danger: #ef4444;
  }
}

* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--plugin-bg);
  color: var(--plugin-fg);
  font-family: var(--plugin-sans);
  font-size: 12.5px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
}
```

### Visual Conventions
- **Minimal monochrome chrome:** Neutral surfaces, crisp 1px borders, high-contrast primary button (`background: var(--plugin-fg); color: var(--plugin-bg)`), ghost secondary buttons.
- **Typography:** Use `font-variant-numeric: tabular-nums` on counts, SHAs, numbers, and timestamps. Use `--plugin-mono` consistently for file paths, SHAs, IDs, and code.
- **Compact layout:** Side panes can be narrow (`340px+`) or expanded. Aim for `40px` headers, `36px` tab bars, and `26px` buttons.
- **Thin scrollbars:** Use `scrollbar-width: thin` with subtle thumbs for lists and horizontal strips.
- **Calm empty states:** Avoid harsh red error banners for expected states (e.g., an uninitialized folder) — show one centered message with 1–2 clear actions.

---

## 7. Standalone Local Development

Develop and test your panel in a regular browser before installing into Milo by adding a dev-only Vite plugin (`apply: 'serve'`) that replies to MCP Apps JSON-RPC 2.0 `postMessage` calls and proxies `tools/call` to `node server.mjs`.

Copy [`plugins/milo-git-studio/vite.config.ts`](./plugins/milo-git-studio/vite.config.ts):

```bash
cd plugins/milo-git-studio
MILO_DEV_REPO=/path/to/repo npm run dev   # live standalone preview
npm run build                             # singlefile dist/index.html for Milo
```

### 1-line MCP Smoke Test

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node server.mjs
```

Verify `tools/list` returns your tools with `annotations.readOnlyHint: true`.

---

## 8. Common Gotchas

- **`node_modules/` is skipped on install:** Always build UI panels into a single self-contained `dist/index.html`.
- **`tools/call` rejects non-read-only tools:** Add `annotations: { readOnlyHint: true }` to every tool your panel calls.
- **No hot reload for `server.mjs`:** Restart Milo after editing `server.mjs` so the stdio MCP process restarts.
- **Scope folder tools strictly:** Only inspect the opened folder (or its direct children) — never silently walk up to a parent `.git` or unrelated directory.
- **Flex children inside scroll containers:** Set `flex-shrink: 0` on cards inside vertical flex columns (`overflow: auto`), or multi-card views will collapse vertically.
- **Iframe tooltips:** Never set a `title` attribute on plugin iframes (host uses `aria-label`).

---

## 9. Release Checklist

- [ ] `node --check server.mjs` passes.
- [ ] `tools/list` marks read-only tools with `annotations: { readOnlyHint: true }`.
- [ ] Any `ui://` widget returns valid HTML under `128 KB` via `resources/read` and posts `ui/notifications/size-changed`.
- [ ] `dist/index.html` is fully self-contained (no external URLs) and under `16 MB`.
- [ ] Tested in both light and dark modes, at narrow (`340px`) and wide widths.
- [ ] Tested standalone via `npm run dev`, then installed via **Plugins → Install from folder**.
