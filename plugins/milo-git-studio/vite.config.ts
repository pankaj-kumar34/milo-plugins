import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Dev-only bridge so Milo Git Studio can run standalone via `npm run dev`
 * against the local `server.mjs` MCP backend. Never included in `vite build`.
 */
function miloDevBridge(): Plugin {
  const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url));
  const defaultWorkspace = process.env.MILO_DEV_REPO || process.cwd();

  return {
    name: 'milo-dev-bridge',
    apply: 'serve',
    transformIndexHtml(html) {
      const shim = `<script>
window.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg || msg.jsonrpc !== '2.0' || !msg.id) return;
  const reply = (payload) => window.postMessage({ jsonrpc: '2.0', id: msg.id, ...payload }, '*');
  if (msg.method === 'ui/initialize') {
    reply({
      result: {
        protocolVersion: '2026-01-26',
        hostInfo: { name: 'Milo Dev', version: '0.1.0' },
        hostCapabilities: { message: {}, serverTools: {}, openLinks: {} },
        hostContext: {
          theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
          conversationId: null,
          workspaceRoots: [${JSON.stringify(defaultWorkspace)}],
        },
      },
    });
  } else if (msg.method === 'tools/call') {
    try {
      const res = await fetch('/__milo_dev/call-tool', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tool: msg.params?.name, args: msg.params?.arguments || {} }),
      });
      const data = await res.json();
      if (!res.ok || data.error) reply({ error: { code: -32000, message: data.error || 'Tool call failed' } });
      else reply({ result: data.result });
    } catch (err) {
      reply({ error: { code: -32000, message: String(err?.message || err) } });
    }
  } else if (msg.method === 'ui/message') {
    const text = msg.params?.content?.[0]?.text || msg.params?.text || '';
    console.info('[milo-dev] ui/message:', text);
    navigator.clipboard?.writeText(text).catch(() => {});
    reply({ result: {} });
  } else if (msg.method === 'ui/clipboard/write') {
    await navigator.clipboard?.writeText(msg.params?.text || '').catch(() => {});
    reply({ result: {} });
  }
});
</script>`;
      return html.replace('</head>', `${shim}\n  </head>`);
    },
    configureServer(server) {
      const child = spawn(process.execPath, [serverPath], {
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      let nextId = 1;
      const pending = new Map<
        number,
        { resolve: (v: unknown) => void; reject: (e: Error) => void }
      >();

      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        if (!line.trim()) return;
        try {
          const msg = JSON.parse(line) as {
            id?: number;
            result?: unknown;
            error?: { message?: string };
          };
          if (msg.id === undefined) return;
          const entry = pending.get(msg.id);
          if (!entry) return;
          pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || 'MCP error'));
          } else {
            entry.resolve(msg.result);
          }
        } catch {
          // ignore malformed lines
        }
      });

      const callMcp = (tool: string, args: Record<string, unknown>) =>
        new Promise<unknown>((resolve, reject) => {
          const id = nextId++;
          pending.set(id, { resolve, reject });
          child.stdin.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              method: 'tools/call',
              params: { name: tool, arguments: args },
            }) + '\n',
          );
        });

      server.httpServer?.once('close', () => {
        rl.close();
        child.kill();
      });

      server.middlewares.use('/__milo_dev/call-tool', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
        });
        req.on('end', () => {
          res.setHeader('content-type', 'application/json');
          try {
            const parsed = JSON.parse(body || '{}') as {
              tool?: string;
              args?: Record<string, unknown>;
            };
            if (!parsed.tool) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'tool is required' }));
              return;
            }
            callMcp(parsed.tool, parsed.args || {})
              .then((result) => {
                res.end(JSON.stringify({ result }));
              })
              .catch((err: unknown) => {
                res.statusCode = 500;
                res.end(
                  JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
                );
              });
          } catch (err) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [miloDevBridge(), react(), viteSingleFile()],
  resolve: {
    alias: {
      'shiki/langs': fileURLToPath(new URL('./src/shikiLangs.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
