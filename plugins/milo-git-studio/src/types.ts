export type ThemeMode = 'dark' | 'light';
export type DiffStyle = 'unified' | 'split';
export type StudioTab = 'changes' | 'commits' | 'worktrees' | 'prs';

export interface RepoSummary {
  path: string;
  name: string;
  branch: string;
  changedCount: number;
}

export interface StudioRepos {
  roots: string[];
  repos: RepoSummary[];
}

export interface StatusFile {
  path: string;
  code: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  label: string;
}

export interface StudioStatus {
  repoPath: string;
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: StatusFile[];
}

export interface StudioDiff {
  repoPath: string;
  file: string | null;
  staged: boolean;
  diff: string;
}

export interface CommitItem {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  relativeDate: string;
  subject: string;
}

export interface StudioLog {
  repoPath: string;
  commits: CommitItem[];
}

export interface StudioShow {
  repoPath: string;
  commit: string;
  subject: string;
  author: string;
  date: string;
  diff: string;
}

export interface WorktreeItem {
  path: string;
  head: string;
  branch: string;
  bare: boolean;
  detached: boolean;
}

export interface StudioWorktrees {
  repoPath: string;
  worktrees: WorktreeItem[];
}

export interface PrItem {
  number: number;
  title: string;
  author: string;
  state: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  updatedAt: string;
  isDraft: boolean;
}

export interface StudioPrs {
  repoPath: string;
  state: string;
  prs: PrItem[];
  note?: string;
}

export interface StudioPrDiff {
  repoPath: string;
  number: number;
  diff: string;
}

// ---------------------------------------------------------------------------
// Standard MCP Apps JSON-RPC 2.0 client (over window.parent.postMessage)
// ---------------------------------------------------------------------------

let rpcSeq = 0;
const pendingRpc = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (err: Error) => void }
>();
let listenerAttached = false;

function ensureRpcListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('message', (event) => {
    const data = event.data as
      | { jsonrpc?: string; id?: number; result?: unknown; error?: { message?: string } }
      | undefined;
    if (!data || data.jsonrpc !== '2.0' || typeof data.id !== 'number') return;
    const entry = pendingRpc.get(data.id);
    if (!entry) return;
    pendingRpc.delete(data.id);
    if (data.error) {
      entry.reject(new Error(data.error.message || 'MCP App host error'));
    } else {
      entry.resolve(data.result);
    }
  });
}

function mcpAppRequest<T = unknown>(
  method: string,
  params?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<T> {
  ensureRpcListener();
  return new Promise<T>((resolve, reject) => {
    const id = ++rpcSeq;
    const timer = window.setTimeout(() => {
      if (pendingRpc.has(id)) {
        pendingRpc.delete(id);
        reject(new Error(`MCP App request timed out: ${method}`));
      }
    }, timeoutMs);
    pendingRpc.set(id, {
      resolve: (v) => {
        window.clearTimeout(timer);
        resolve(v as T);
      },
      reject: (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    });
    window.parent.postMessage({ jsonrpc: '2.0', id, method, params: params ?? {} }, '*');
  });
}

function mcpAppNotify(method: string, params?: Record<string, unknown>) {
  window.parent.postMessage({ jsonrpc: '2.0', method, params: params ?? {} }, '*');
}

let initPromise: Promise<{ theme: ThemeMode; workspaceRoot: string; workspaceRoots: string[] }> | null =
  null;

export async function getMiloContext(): Promise<{
  theme: ThemeMode;
  workspaceRoot: string;
  workspaceRoots: string[];
}> {
  if (initPromise) return initPromise;

  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const fallbackTheme: ThemeMode = prefersDark ? 'dark' : 'light';

  initPromise = mcpAppRequest<{
    hostContext?: { theme?: string; workspaceRoots?: string[] };
  }>('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'milo-git-studio', version: '0.1.0' },
    appCapabilities: {},
  })
    .then((res) => {
      mcpAppNotify('ui/notifications/initialized');
      const ctx = res?.hostContext;
      const theme: ThemeMode =
        ctx?.theme === 'light' ? 'light' : ctx?.theme === 'dark' ? 'dark' : fallbackTheme;
      const workspaceRoots = Array.isArray(ctx?.workspaceRoots)
        ? ctx.workspaceRoots.filter(Boolean)
        : [];
      return { theme, workspaceRoot: workspaceRoots[0] || '', workspaceRoots };
    })
    .catch(() => ({ theme: fallbackTheme, workspaceRoot: '', workspaceRoots: [] }));

  return initPromise;
}

function unwrapMcpPayload<T>(raw: unknown): T {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Empty response from MCP server');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.isError) {
    const errSource = obj.output !== undefined ? obj.output : obj;
    if (typeof errSource === 'string' && errSource.trim()) {
      throw new Error(errSource);
    }
    if (errSource && typeof errSource === 'object') {
      const eObj = errSource as Record<string, unknown>;
      if (Array.isArray(eObj.content)) {
        const first = eObj.content[0] as { text?: string } | undefined;
        if (first?.text) throw new Error(first.text);
      }
      if (typeof eObj.error === 'string' && eObj.error.trim()) {
        throw new Error(eObj.error);
      }
      if (typeof eObj.message === 'string' && eObj.message.trim()) {
        throw new Error(eObj.message);
      }
    }
    throw new Error('Tool call failed');
  }
  let candidate: unknown = obj.output !== undefined ? obj.output : obj;
  // Unwrap MCP App widget wrapper ({ result: ..., _widget: ..., _note: ... })
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const wrapped = candidate as Record<string, unknown>;
    if ('_widget' in wrapped && wrapped.result !== undefined) {
      candidate = wrapped.result;
    }
  }
  if (typeof candidate === 'string') {
    return JSON.parse(candidate) as T;
  }
  if (candidate && typeof candidate === 'object') {
    const cObj = candidate as Record<string, unknown>;
    if (Array.isArray(cObj.content)) {
      const textItem = cObj.content.find(
        (item) =>
          item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string',
      ) as { text: string } | undefined;
      if (textItem) {
        return JSON.parse(textItem.text) as T;
      }
    }
    return cObj as T;
  }
  throw new Error('Unexpected tool response format');
}

export async function callStudioTool<T>(
  tool: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const raw = await mcpAppRequest('tools/call', { name: tool, arguments: args });
  return unwrapMcpPayload<T>(raw);
}

export async function sendToChat(text: string): Promise<boolean> {
  try {
    await mcpAppRequest('ui/message', {
      role: 'user',
      content: [{ type: 'text', text }],
      submit: true,
    });
    return true;
  } catch {
    try {
      await mcpAppRequest('ui/clipboard/write', { text });
      return true;
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    }
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await mcpAppRequest('ui/clipboard/write', { text });
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
}
