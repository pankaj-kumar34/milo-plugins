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

interface MiloBridge {
  sendPrompt?: (text: string, opts?: { submit?: boolean }) => Promise<void>;
  copyText?: (text: string) => Promise<void>;
  getContext?: () => Promise<{ theme?: string; workspaceRoots?: string[] }>;
  callTool?: (tool: string, args?: Record<string, unknown>) => Promise<unknown>;
}

declare global {
  interface Window {
    milo?: MiloBridge;
  }
}

export async function getMiloContext(): Promise<{ theme: ThemeMode; workspaceRoot: string; workspaceRoots: string[] }> {
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const fallbackTheme: ThemeMode = prefersDark ? 'dark' : 'light';

  try {
    const ctx = await window.milo?.getContext?.();
    const theme: ThemeMode = ctx?.theme === 'light' ? 'light' : ctx?.theme === 'dark' ? 'dark' : fallbackTheme;
    const workspaceRoots = Array.isArray(ctx?.workspaceRoots) ? ctx.workspaceRoots.filter(Boolean) : [];
    return { theme, workspaceRoot: workspaceRoots[0] || '', workspaceRoots };
  } catch {
    return { theme: fallbackTheme, workspaceRoot: '', workspaceRoots: [] };
  }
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
  const candidate = obj.output !== undefined ? obj.output : obj;
  if (typeof candidate === 'string') {
    return JSON.parse(candidate) as T;
  }
  if (candidate && typeof candidate === 'object') {
    const cObj = candidate as Record<string, unknown>;
    if (Array.isArray(cObj.content)) {
      const textItem = cObj.content.find(
        (item) => item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string',
      ) as { text: string } | undefined;
      if (textItem) {
        return JSON.parse(textItem.text) as T;
      }
    }
    return cObj as T;
  }
  throw new Error('Unexpected tool response format');
}

export async function callStudioTool<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!window.milo || typeof window.milo.callTool !== 'function') {
    throw new Error('Milo bridge is unavailable. Open this panel inside Milo.');
  }
  const raw = await window.milo.callTool(tool, args);
  return unwrapMcpPayload<T>(raw);
}

export async function sendToChat(text: string): Promise<boolean> {
  if (window.milo?.sendPrompt) {
    try {
      await window.milo.sendPrompt(text, { submit: true });
      return true;
    } catch {
      // fall through to copy
    }
  }
  if (window.milo?.copyText) {
    try {
      await window.milo.copyText(text);
      return true;
    } catch {
      // fall through
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
