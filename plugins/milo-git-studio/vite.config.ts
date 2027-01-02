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
if (!window.milo) {
  window.milo = {
    getContext: async () => ({
      theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      workspaceRoots: [${JSON.stringify(defaultWorkspace)}],
    }),
    callTool: async (tool, args) => {
      const res = await fetch('/__milo_dev/call-tool', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args: args || {} }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Tool call failed');
      }
      return data.result;
    },
    copyText: async (text) => {
      await navigator.clipboard.writeText(text);
    },
    sendPrompt: async (text) => {
      console.info('[milo-dev] sendPrompt:', text);
      await navigator.clipboard?.writeText(text).catch(() => {});
    },
  };
}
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
