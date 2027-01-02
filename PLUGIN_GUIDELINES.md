# Milo Plugin Build Guidelines

Everything you need to build a **Milo plugin** with a side-pane UI panel, an MCP server, and/or inline chat MCP App (`ui://`) widgets.

Reference implementation: [`plugins/milo-git-studio`](./plugins/milo-git-studio).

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

> **Manifest discovery:** Milo checks `plugin.json`, `.milo-plugin/plugin.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json`, and `.codex-plugin/plugin.json` in that order.
>
> **Logos:** Resolved from `logo` → `interface.logo` → root `logo.{svg,png,webp,jpg,jpeg}`. Remote `https://` URLs and absolute paths are rejected — always bundle the logo locally.
>
> **Install copy:** Milo skips `.git` and `node_modules` when installing a plugin from a folder, so any UI panel must be pre-built into a self-contained HTML file (e.g. via `vite-plugin-singlefile`).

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

Supported built-in Lucide icon names for `panels[].icon` (and fallback plugin icon when no logo file is present):
`gauge`, `git-branch`, `layers`, `activity`, `terminal`, `blocks` (default).

Use `${MILO_PLUGIN_ROOT}` in `mcpServers.*.args` or `cwd` to reference files inside the installed plugin folder.

---

## 3. Sandbox & Limits

Both side-pane panels and inline MCP App widgets run inside a **sandboxed iframe** (`sandbox="allow-scripts"`) with a strict CSP:

```http
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;
```

- **No external URLs** (no CDN scripts, Google Fonts, or remote images). Inline all CSS, JS, fonts, and SVGs.
- **Side-pane panel HTML limit:** `16 MB` (`maxPanelHTMLBytes` / `SANDBOX_SCHEME`).
- **Inline MCP App (`ui://`) widget HTML limit:** `128 KB` (`maxMCPAppHTMLBytes`).
- **Plugin logo limit:** `256 KB`.
- **Do not put a `title` attribute on iframes** (host uses `aria-label` to avoid redundant hover tooltips).

---

## 4. `window.milo` Bridge API (v1)

Milo automatically injects `window.milo` into every sandboxed side-pane panel and MCP App widget:

| Method | Signature | Description |
| --- | --- | --- |
| `getContext()` | `() => Promise<{ theme: 'light' \| 'dark', conversationId: string \| null, workspaceRoots: string[] }>` | Returns current Milo theme, conversation ID, and attached workspace folders. |
| `callTool(tool, args?)` | `(tool: string, args?: Record<string, unknown>) => Promise<unknown>` | Calls a **read-only** tool on this plugin's MCP server. |
| `sendPrompt(text, opts?)` | `(text: string, opts?: { submit?: boolean }) => Promise<void>` | Sends a prompt to Milo chat (`submit: true` sends immediately). Max `32,000` chars. |
| `copyText(text)` | `(text: string) => Promise<void>` | Copies text to the system clipboard. Max `200,000` chars. |

Always mark read-only MCP tools with:

```js
annotations: { readOnlyHint: true }
```

`window.milo.callTool` only allows read-only tools and surfaces a timeout error after `10s`.

---

## 5. Inline MCP App (`ui://`) Widgets in Chat

To render an interactive widget inline inside a Milo chat reply (instead of having the model repeat rows in a Markdown table):

1. Advertise `capabilities: { tools: {}, resources: {} }` in `initialize`.
2. In your `tools/call` result, keep the structured JSON in `content[0].text` (so both the LLM and side-pane panel can use it) **and** attach `_meta.ui.resourceUri`:
   ```json
   {
     "content": [{ "type": "text", "text": "{\"items\":[...]}" }],
     "_meta": { "ui": { "resourceUri": "ui://my-plugin/view-123" } }
   }
   ```
3. Handle `resources/read` and return the self-contained HTML under `contents[0].text` with `mimeType: "text/html"`.
4. Keep HTML under **128 KB** and bound your in-memory URI map (e.g. max 40 entries).
5. Post height updates so Milo auto-fits the card cleanly:
   ```js
   const postSize = () => {
     const h = Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight);
     parent.postMessage({ type: 'milo:widget-resize', height: h }, '*');
   };
   new ResizeObserver(postSize).observe(document.body);
   postSize();
   ```

> **Note:** Milo strips the UI-only `_widget` HTML payload before sending the tool result to the LLM and preserves the `_note` telling the model not to duplicate the widget contents.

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
- **Compact layout:** Side panes can be narrow (`340px+`) or expanded. Keep headers around `40px`, tab bars `36px`, and buttons `26px`.
- **Thin scrollbars:** Use `scrollbar-width: thin` with subtle thumbs for lists and horizontal strips.
- **Keyboard & polish:** Auto-scroll active rows on `j`/`k`, support `/` to focus filters, refresh on `focus` / `visibilitychange` (debounced), and prefer subtle shimmer skeletons over blank loading text.
- **Calm empty states:** Avoid harsh red error banners for expected states (e.g., an uninitialized folder) — show one centered message with 1–2 clear actions.

---

## 7. Standalone Local Development

To develop and preview a plugin panel in a regular browser before installing into Milo, add a dev-only Vite plugin (`apply: 'serve'`) that injects a `window.milo` shim and proxies `/__milo_dev/call-tool` to `node server.mjs`.

See [`plugins/milo-git-studio/vite.config.ts`](./plugins/milo-git-studio/vite.config.ts) for a ready-to-copy implementation:

```bash
cd plugins/milo-git-studio
MILO_DEV_REPO=/path/to/repo npm run dev   # live standalone preview
npm run build                             # singlefile dist/index.html for Milo
```

---

## 8. Smoke-Testing Checklist

- [ ] `node --check server.mjs` passes with zero syntax errors.
- [ ] `tools/list` marks read-only tools with `annotations: { readOnlyHint: true }`.
- [ ] Any `ui://` widget returns valid HTML under `128 KB` via `resources/read`.
- [ ] `dist/index.html` is fully self-contained (no external URLs) and under `16 MB`.
- [ ] Looks clean in both light and dark modes, at both narrow (`340px`) and wide widths.
- [ ] Tested standalone via `npm run dev`, then installed via **Plugins → Install from folder**.
