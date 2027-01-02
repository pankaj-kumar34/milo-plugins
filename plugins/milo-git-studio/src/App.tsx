import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DiffViewer } from './components/DiffViewer';
import {
  callStudioTool,
  getMiloContext,
  sendToChat,
  type CommitItem,
  type DiffStyle,
  type PrItem,
  type RepoSummary,
  type StatusFile,
  type StudioDiff,
  type StudioLog,
  type StudioPrDiff,
  type StudioPrs,
  type StudioRepos,
  type StudioShow,
  type StudioStatus,
  type StudioTab,
  type StudioWorktrees,
  type ThemeMode,
  type WorktreeItem,
} from './types';

const REPO_KEY = 'milo-git-studio.repoOverride';
const DIFF_STYLE_KEY = 'milo-git-studio.diffStyle';
const WRAP_LINES_KEY = 'milo-git-studio.wrapLines';
const IGNORE_WS_KEY = 'milo-git-studio.ignoreWhitespace';
const SIDEBAR_WIDTH_KEY = 'milo-git-studio.sidebarWidth';
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 460;
const DEFAULT_SIDEBAR_WIDTH = 250;

interface SelectedFileRef {
  path: string;
  staged: boolean;
}

interface CachedDiff {
  diff: string;
  title: string;
  subtitle: string;
  url?: string;
}

function badgeClass(file: StatusFile): string {
  if (file.untracked) return 'status-badge U';
  if (file.code.includes('D')) return 'status-badge D';
  if (file.code.includes('A')) return 'status-badge A';
  if (file.code.includes('R')) return 'status-badge R';
  return 'status-badge M';
}

function badgeLetter(file: StatusFile): string {
  if (file.untracked) return 'U';
  if (file.code.includes('D')) return 'D';
  if (file.code.includes('A')) return 'A';
  if (file.code.includes('R')) return 'R';
  return 'M';
}

function splitFilePath(fullPath: string): { name: string; dir: string } {
  const idx = fullPath.lastIndexOf('/');
  if (idx === -1) return { name: fullPath, dir: '' };
  return { name: fullPath.slice(idx + 1), dir: fullPath.slice(0, idx) };
}

function repoBasename(p: string): string {
  const clean = p.replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

async function copyText(text: string): Promise<boolean> {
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

export function App() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [workspaceRoots, setWorkspaceRoots] = useState<string[]>([]);
  const [hasRepoOverride, setHasRepoOverride] = useState(false);
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [repoInput, setRepoInput] = useState('');
  const [repoPath, setRepoPath] = useState('');
  const [showPathInput, setShowPathInput] = useState(false);
  const [tab, setTab] = useState<StudioTab>('changes');
  const [diffStyle, setDiffStyle] = useState<DiffStyle>(() => {
    try {
      return localStorage.getItem(DIFF_STYLE_KEY) === 'split' ? 'split' : 'unified';
    } catch {
      return 'unified';
    }
  });
  const [wrapLines, setWrapLines] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WRAP_LINES_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [ignoreWhitespace, setIgnoreWhitespace] = useState<boolean>(() => {
    try {
      return localStorage.getItem(IGNORE_WS_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [worktrees, setWorktrees] = useState<WorktreeItem[]>([]);
  const [prs, setPrs] = useState<PrItem[]>([]);
  const [prState, setPrState] = useState<'open' | 'merged' | 'closed' | 'all'>('open');

  const [filter, setFilter] = useState('');
  const [selectedFile, setSelectedFile] = useState<SelectedFileRef | null>(null);
  const [selectedCommit, setSelectedCommit] = useState<string | null>(null);
  const [selectedPr, setSelectedPr] = useState<number | null>(null);

  const [activeDiff, setActiveDiff] = useState('');
  const [diffTitle, setDiffTitle] = useState('');
  const [diffSubtitle, setDiffSubtitle] = useState('');
  const [activeExternalUrl, setActiveExternalUrl] = useState<string | undefined>(undefined);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH) {
        return saved;
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });
  const [resizing, setResizing] = useState(false);

  const handleResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = sidebarWidth;
      setResizing(true);
      const onMove = (ev: PointerEvent) => {
        const next = Math.min(
          MAX_SIDEBAR_WIDTH,
          Math.max(MIN_SIDEBAR_WIDTH, startWidth + (ev.clientX - startX)),
        );
        setSidebarWidth(next);
      };
      const onUp = (ev: PointerEvent) => {
        const finalWidth = Math.min(
          MAX_SIDEBAR_WIDTH,
          Math.max(MIN_SIDEBAR_WIDTH, startWidth + (ev.clientX - startX)),
        );
        setResizing(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(finalWidth));
        } catch {
          // ignore
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sidebarWidth],
  );

  const diffCacheRef = useRef<Map<string, CachedDiff>>(new Map());
  const filterInputRef = useRef<HTMLInputElement>(null);
  const repoInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 1600);
  }, []);

  const handleDiffStyle = useCallback((next: DiffStyle) => {
    setDiffStyle(next);
    try {
      localStorage.setItem(DIFF_STYLE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const handleWrapLines = useCallback((next: boolean) => {
    setWrapLines(next);
    try {
      localStorage.setItem(WRAP_LINES_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

  const handleIgnoreWhitespace = useCallback((next: boolean) => {
    setIgnoreWhitespace(next);
    try {
      localStorage.setItem(IGNORE_WS_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

  const applyCachedDiff = useCallback((entry: CachedDiff) => {
    setActiveDiff(entry.diff);
    setDiffTitle(entry.title);
    setDiffSubtitle(entry.subtitle);
    setActiveExternalUrl(entry.url);
  }, []);

  const discoverRepos = useCallback(async (roots: string[], preferred?: string) => {
    try {
      const args = roots.length > 0 ? { roots } : {};
      const res = await callStudioTool<StudioRepos>('studio_repos', args);
      const list = Array.isArray(res.repos) ? res.repos : [];
      setRepos(list);
      if (list.length > 0) {
        const match = preferred ? list.find((r) => r.path === preferred) : undefined;
        const chosen = match ? match.path : list[0].path;
        setRepoPath(chosen);
        setRepoInput(chosen);
        setShowPathInput(false);
        return chosen;
      }
      if (preferred) {
        setRepoPath(preferred);
        setRepoInput(preferred);
      }
      return preferred || '';
    } catch {
      if (preferred) {
        setRepoPath(preferred);
        setRepoInput(preferred);
      }
      return preferred || '';
    }
  }, []);

  // Init context from Milo host — prefer active workspace root unless user pinned an override.
  useEffect(() => {
    let active = true;
    (async () => {
      const ctx = await getMiloContext();
      if (!active) return;
      setTheme(ctx.theme);
      const roots =
        ctx.workspaceRoots.length > 0
          ? ctx.workspaceRoots
          : ctx.workspaceRoot
            ? [ctx.workspaceRoot]
            : [];
      setWorkspaceRoots(roots);

      let override = '';
      try {
        override = localStorage.getItem(REPO_KEY) || '';
      } catch {
        // ignore
      }

      if (override && roots.length === 0) {
        setHasRepoOverride(true);
        await discoverRepos([override], override);
      } else if (roots.length > 0) {
        setHasRepoOverride(false);
        await discoverRepos(roots, ctx.workspaceRoot || roots[0]);
      } else {
        setHasRepoOverride(false);
        await discoverRepos([], '');
      }
    })();
    return () => {
      active = false;
    };
  }, [discoverRepos]);

  useEffect(() => {
    if (showPathInput) {
      repoInputRef.current?.focus();
      repoInputRef.current?.select();
    }
  }, [showPathInput]);

  // Keep active row scrolled into view on keyboard navigation.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('.list-item.active')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedFile, selectedCommit, selectedPr, tab]);

  const loadDiffForFile = useCallback(
    async (targetRepo: string, fileRef: SelectedFileRef | null, bypassCache = false) => {
      const wsFlag = ignoreWhitespace ? 'w1' : 'w0';
      const cacheKey = `file:${targetRepo}:${wsFlag}:${fileRef ? `${fileRef.path}:${fileRef.staged ? 's' : 'u'}` : 'all'}`;
      if (!bypassCache) {
        const cached = diffCacheRef.current.get(cacheKey);
        if (cached) {
          applyCachedDiff(cached);
          return;
        }
      }
      const args: Record<string, unknown> = {};
      if (targetRepo) args.repoPath = targetRepo;
      if (ignoreWhitespace) args.ignoreWhitespace = true;
      if (fileRef) {
        args.file = fileRef.path;
        args.staged = fileRef.staged;
      }
      const res = await callStudioTool<StudioDiff>('studio_diff', args);
      const entry: CachedDiff = {
        diff: res.diff || '',
        title: fileRef ? splitFilePath(fileRef.path).name : 'All changes',
        subtitle: fileRef
          ? `${fileRef.staged ? 'Staged · ' : ''}${splitFilePath(fileRef.path).dir || res.repoPath || targetRepo}`
          : res.repoPath || targetRepo,
      };
      diffCacheRef.current.set(cacheKey, entry);
      applyCachedDiff(entry);
    },
    [applyCachedDiff, ignoreWhitespace],
  );

  const loadStatusAndDiff = useCallback(
    async (targetRepo: string, bypassCache = false) => {
      setLoading(true);
      setError(null);
      try {
        const args = targetRepo ? { repoPath: targetRepo } : {};
        const st = await callStudioTool<StudioStatus>('studio_status', args);
        setStatus(st);
        const stillExists =
          selectedFile &&
          st.files.some(
            (f) =>
              f.path === selectedFile.path &&
              (selectedFile.staged ? f.staged : f.unstaged || f.untracked || !f.staged),
          );
        const first = st.files[0];
        const nextFile: SelectedFileRef | null = stillExists
          ? selectedFile
          : first
            ? { path: first.path, staged: first.staged && !first.unstaged }
            : null;
        setSelectedFile(nextFile);
        await loadDiffForFile(st.repoPath || targetRepo, nextFile, bypassCache);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [loadDiffForFile, selectedFile],
  );

  const loadCommitDiff = useCallback(
    async (targetRepo: string, commit: CommitItem, bypassCache = false) => {
      const wsFlag = ignoreWhitespace ? 'w1' : 'w0';
      const cacheKey = `commit:${targetRepo}:${wsFlag}:${commit.sha}`;
      if (!bypassCache) {
        const cached = diffCacheRef.current.get(cacheKey);
        if (cached) {
          applyCachedDiff(cached);
          return;
        }
      }
      const args: Record<string, unknown> = { commit: commit.sha };
      if (targetRepo) args.repoPath = targetRepo;
      if (ignoreWhitespace) args.ignoreWhitespace = true;
      const show = await callStudioTool<StudioShow>('studio_show', args);
      const entry: CachedDiff = {
        diff: show.diff || '',
        title: show.subject,
        subtitle: `${commit.shortSha} · ${show.author} · ${show.date}`,
      };
      diffCacheRef.current.set(cacheKey, entry);
      applyCachedDiff(entry);
    },
    [applyCachedDiff, ignoreWhitespace],
  );

  const loadCommits = useCallback(
    async (targetRepo: string, bypassCache = false) => {
      setLoading(true);
      setError(null);
      try {
        const args = targetRepo ? { repoPath: targetRepo, limit: 40 } : { limit: 40 };
        const res = await callStudioTool<StudioLog>('studio_log', args);
        setCommits(res.commits);
        const first = res.commits[0];
        if (first) {
          setSelectedCommit(first.sha);
          await loadCommitDiff(targetRepo, first, bypassCache);
        } else {
          setActiveDiff('');
          setDiffTitle('No commits');
          setDiffSubtitle('');
          setActiveExternalUrl(undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [loadCommitDiff],
  );

  const loadWorktrees = useCallback(async (targetRepo: string) => {
    setLoading(true);
    setError(null);
    try {
      const args = targetRepo ? { repoPath: targetRepo } : {};
      const res = await callStudioTool<StudioWorktrees>('studio_worktrees', args);
      setWorktrees(res.worktrees);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPrDiff = useCallback(
    async (targetRepo: string, pr: PrItem, bypassCache = false) => {
      const cacheKey = `pr:${targetRepo}:${pr.number}`;
      if (!bypassCache) {
        const cached = diffCacheRef.current.get(cacheKey);
        if (cached) {
          applyCachedDiff(cached);
          return;
        }
      }
      const diffArgs = targetRepo
        ? { repoPath: targetRepo, number: pr.number }
        : { number: pr.number };
      const prDiff = await callStudioTool<StudioPrDiff>('studio_pr_diff', diffArgs);
      const entry: CachedDiff = {
        diff: prDiff.diff || '',
        title: `#${pr.number} ${pr.title}`,
        subtitle: `${pr.author} · ${pr.headRefName} → ${pr.baseRefName}`,
        url: pr.url || undefined,
      };
      diffCacheRef.current.set(cacheKey, entry);
      applyCachedDiff(entry);
    },
    [applyCachedDiff],
  );

  const loadPrs = useCallback(
    async (
      targetRepo: string,
      state: 'open' | 'merged' | 'closed' | 'all',
      bypassCache = false,
    ) => {
      setLoading(true);
      setError(null);
      try {
        const args = targetRepo ? { repoPath: targetRepo, state } : { state };
        const res = await callStudioTool<StudioPrs>('studio_prs', args);
        setPrs(res.prs);
        const first = res.prs[0];
        if (first) {
          setSelectedPr(first.number);
          await loadPrDiff(targetRepo, first, bypassCache);
        } else {
          setActiveDiff('');
          setDiffTitle(`No ${state} pull requests`);
          setDiffSubtitle('');
          setActiveExternalUrl(undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPrs([]);
        setActiveDiff('');
        setActiveExternalUrl(undefined);
      } finally {
        setLoading(false);
      }
    },
    [loadPrDiff],
  );

  const refreshActiveTab = useCallback(
    (bypassCache = true) => {
      if (bypassCache) diffCacheRef.current.clear();
      if (tab === 'changes') void loadStatusAndDiff(repoPath, bypassCache);
      else if (tab === 'commits') void loadCommits(repoPath, bypassCache);
      else if (tab === 'worktrees') void loadWorktrees(repoPath);
      else if (tab === 'prs') void loadPrs(repoPath, prState, bypassCache);
    },
    [tab, repoPath, prState, loadStatusAndDiff, loadCommits, loadWorktrees, loadPrs],
  );

  useEffect(() => {
    refreshActiveTab(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, repoPath, prState, ignoreWhitespace]);

  // Auto-refresh on panel focus / tab visibility change (debounced).
  useEffect(() => {
    let lastRefresh = 0;
    const triggerRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastRefresh < 800) return;
      lastRefresh = now;
      refreshActiveTab(true);
    };
    window.addEventListener('focus', triggerRefresh);
    document.addEventListener('visibilitychange', triggerRefresh);
    return () => {
      window.removeEventListener('focus', triggerRefresh);
      document.removeEventListener('visibilitychange', triggerRefresh);
    };
  }, [refreshActiveTab]);

  const selectRepo = (next: string) => {
    const clean = next.trim();
    diffCacheRef.current.clear();
    setRepoInput(clean);
    setRepoPath(clean);
    setShowPathInput(false);
    setHasRepoOverride(false);
  };

  const applyRepoPath = async (next: string) => {
    const clean = next.trim();
    diffCacheRef.current.clear();
    setRepoInput(clean);
    if (!clean) {
      try {
        localStorage.removeItem(REPO_KEY);
      } catch {
        // ignore
      }
      setHasRepoOverride(false);
      await discoverRepos(workspaceRoots, workspaceRoots[0] || '');
      return;
    }
    try {
      localStorage.setItem(REPO_KEY, clean);
    } catch {
      // ignore
    }
    setHasRepoOverride(true);
    await discoverRepos([clean], clean);
  };

  const resetToWorkspace = async () => {
    diffCacheRef.current.clear();
    try {
      localStorage.removeItem(REPO_KEY);
    } catch {
      // ignore
    }
    setHasRepoOverride(false);
    setShowPathInput(false);
    await discoverRepos(workspaceRoots, workspaceRoots[0] || '');
  };

  const handleSelectFile = useCallback(
    async (fileRef: SelectedFileRef | null) => {
      setSelectedFile(fileRef);
      const cacheKey = `file:${repoPath}:${fileRef ? `${fileRef.path}:${fileRef.staged ? 's' : 'u'}` : 'all'}`;
      const isCached = diffCacheRef.current.has(cacheKey);
      if (!isCached) setLoading(true);
      setError(null);
      try {
        await loadDiffForFile(repoPath, fileRef);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!isCached) setLoading(false);
      }
    },
    [loadDiffForFile, repoPath],
  );

  const handleSelectCommit = useCallback(
    async (commit: CommitItem) => {
      setSelectedCommit(commit.sha);
      const cacheKey = `commit:${repoPath}:${commit.sha}`;
      const isCached = diffCacheRef.current.has(cacheKey);
      if (!isCached) setLoading(true);
      setError(null);
      try {
        await loadCommitDiff(repoPath, commit);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!isCached) setLoading(false);
      }
    },
    [loadCommitDiff, repoPath],
  );

  const handleSelectPr = useCallback(
    async (pr: PrItem) => {
      setSelectedPr(pr.number);
      const cacheKey = `pr:${repoPath}:${pr.number}`;
      const isCached = diffCacheRef.current.has(cacheKey);
      if (!isCached) setLoading(true);
      setError(null);
      try {
        await loadPrDiff(repoPath, pr);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!isCached) setLoading(false);
      }
    },
    [loadPrDiff, repoPath],
  );

  const filteredFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = status?.files ?? [];
    if (!q) return list;
    return list.filter((f) => f.path.toLowerCase().includes(q) || f.label.toLowerCase().includes(q));
  }, [status, filter]);

  const { stagedFiles, unstagedFiles, flatChangeRefs } = useMemo(() => {
    const staged: StatusFile[] = [];
    const unstaged: StatusFile[] = [];
    for (const f of filteredFiles) {
      if (f.staged) staged.push(f);
      if (f.unstaged || f.untracked || !f.staged) unstaged.push(f);
    }
    const flat: SelectedFileRef[] = [
      ...staged.map((f) => ({ path: f.path, staged: true })),
      ...unstaged.map((f) => ({ path: f.path, staged: false })),
    ];
    return { stagedFiles: staged, unstagedFiles: unstaged, flatChangeRefs: flat };
  }, [filteredFiles]);

  const filteredCommits = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return commits;
    return commits.filter(
      (c) =>
        c.subject.toLowerCase().includes(q) ||
        c.author.toLowerCase().includes(q) ||
        c.shortSha.toLowerCase().includes(q),
    );
  }, [commits, filter]);

  const filteredPrs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return prs;
    return prs.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.author.toLowerCase().includes(q) ||
        String(p.number).includes(q),
    );
  }, [prs, filter]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape') {
        if (showPathInput) {
          setShowPathInput(false);
          setRepoInput(repoPath);
          return;
        }
        if (filter) {
          setFilter('');
          filterInputRef.current?.blur();
          return;
        }
      }

      if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        filterInputRef.current?.focus();
      } else if (e.key === 'r') {
        e.preventDefault();
        refreshActiveTab(true);
      } else if (e.key === 'u' && tab !== 'worktrees') {
        handleDiffStyle('unified');
      } else if (e.key === 's' && tab !== 'worktrees') {
        handleDiffStyle('split');
      } else if (e.key === 'w' && tab !== 'worktrees') {
        handleWrapLines(!wrapLines);
      } else if (e.key === 'j' || e.key === 'ArrowDown' || e.key === 'k' || e.key === 'ArrowUp') {
        const dir = e.key === 'j' || e.key === 'ArrowDown' ? 1 : -1;
        if (tab === 'changes' && flatChangeRefs.length > 0) {
          e.preventDefault();
          const curIdx = selectedFile
            ? flatChangeRefs.findIndex(
                (r) => r.path === selectedFile.path && r.staged === selectedFile.staged,
              )
            : -1;
          const nextIdx =
            curIdx === -1
              ? dir > 0
                ? 0
                : flatChangeRefs.length - 1
              : (curIdx + dir + flatChangeRefs.length) % flatChangeRefs.length;
          void handleSelectFile(flatChangeRefs[nextIdx]);
        } else if (tab === 'commits' && filteredCommits.length > 0) {
          e.preventDefault();
          const curIdx = filteredCommits.findIndex((c) => c.sha === selectedCommit);
          const nextIdx =
            curIdx === -1 ? 0 : (curIdx + dir + filteredCommits.length) % filteredCommits.length;
          void handleSelectCommit(filteredCommits[nextIdx]);
        } else if (tab === 'prs' && filteredPrs.length > 0) {
          e.preventDefault();
          const curIdx = filteredPrs.findIndex((p) => p.number === selectedPr);
          const nextIdx =
            curIdx === -1 ? 0 : (curIdx + dir + filteredPrs.length) % filteredPrs.length;
          void handleSelectPr(filteredPrs[nextIdx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showPathInput,
    repoPath,
    filter,
    tab,
    refreshActiveTab,
    handleDiffStyle,
    handleWrapLines,
    wrapLines,
    flatChangeRefs,
    selectedFile,
    handleSelectFile,
    filteredCommits,
    selectedCommit,
    handleSelectCommit,
    filteredPrs,
    selectedPr,
    handleSelectPr,
  ]);

  const repoMention = repoPath
    ? repoPath.startsWith('@')
      ? repoPath
      : `@${repoPath}`
    : 'this repo';

  const handleDiffAction = async () => {
    let prompt = '';
    if (tab === 'changes') {
      if (selectedFile) {
        prompt = `Review the ${selectedFile.staged ? 'staged ' : ''}git diff for ${selectedFile.path} in ${repoMention}`;
      } else {
        prompt = `Review the current uncommitted diff in ${repoMention}`;
      }
    } else if (tab === 'commits' && selectedCommit) {
      prompt = `Explain commit ${selectedCommit.slice(0, 7)} in ${repoMention}`;
    } else if (tab === 'prs' && selectedPr !== null) {
      prompt = `Review PR #${selectedPr} in ${repoMention}`;
    }
    if (!prompt) return;
    const ok = await sendToChat(prompt);
    showToast(ok ? 'Sent to chat' : 'Could not send prompt');
  };

  const actionLabel =
    tab === 'changes'
      ? 'Review'
      : tab === 'commits'
        ? 'Explain'
        : tab === 'prs'
          ? 'Review PR'
          : undefined;

  const displayRepoName = status?.repoPath
    ? repoBasename(status.repoPath)
    : repoPath
      ? repoBasename(repoPath)
      : 'Workspace';

  const renderFileItem = (file: StatusFile, isStagedSection: boolean) => {
    const { name, dir } = splitFilePath(file.path);
    const isActive =
      selectedFile !== null &&
      selectedFile.path === file.path &&
      selectedFile.staged === isStagedSection;
    return (
      <button
        key={`${file.path}:${isStagedSection ? 's' : 'u'}`}
        type="button"
        className={isActive ? 'list-item active' : 'list-item'}
        onClick={() => void handleSelectFile({ path: file.path, staged: isStagedSection })}
      >
        <div className="list-item-row">
          <span className={badgeClass(file)}>{badgeLetter(file)}</span>
          <span className="file-name" title={file.path}>
            {name}
          </span>
        </div>
        {dir && <span className="file-sub">{dir}</span>}
      </button>
    );
  };

  const showGroupedChanges = stagedFiles.length > 0 && unstagedFiles.length > 0;
  const isCleanTree = tab === 'changes' && !loading && (status?.files.length ?? 0) === 0;
  const isNotGitRepo = Boolean(
    error && /not a git repository|not a git repo/i.test(error),
  );

  return (
    <div className="studio">
      <header className="topbar">
        <div className="topbar-left">
          {repos.length > 1 ? (
            <div className="repo-select-wrap" title={repoPath}>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="18" cy="18" r="3" />
                <circle cx="6" cy="6" r="3" />
                <path d="M6 21V9a9 9 0 0 0 9 9" />
              </svg>
              <select
                className="repo-select"
                value={repoPath}
                onChange={(e) => selectRepo(e.target.value)}
                aria-label="Select git repository"
              >
                {repos.map((r) => (
                  <option key={r.path} value={r.path}>
                    {r.name}
                    {r.branch ? ` / ${r.branch}` : ''}
                    {r.changedCount > 0 ? ` (${r.changedCount})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <button
              type="button"
              className="repo-trigger"
              onClick={() => setShowPathInput((v) => !v)}
              title={status?.repoPath || repoPath || 'Change repository path'}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="18" cy="18" r="3" />
                <circle cx="6" cy="6" r="3" />
                <path d="M6 21V9a9 9 0 0 0 9 9" />
              </svg>
              <span className="repo-name">{displayRepoName}</span>
              {status?.branch && (
                <>
                  <span className="repo-sep" aria-hidden="true">
                    /
                  </span>
                  <span className="branch-label">{status.branch}</span>
                </>
              )}
              {status && (
                <span
                  className={
                    status.files.length > 0 ? 'repo-health-dot dirty' : 'repo-health-dot clean'
                  }
                  title={
                    status.files.length > 0
                      ? `${status.files.length} uncommitted change${status.files.length === 1 ? '' : 's'}`
                      : 'Working tree is clean'
                  }
                  aria-hidden="true"
                />
              )}
            </button>
          )}

          {status && (status.ahead > 0 || status.behind > 0) && (
            <span className="sync-meta" title="Ahead / behind upstream">
              {status.ahead > 0 ? `↑${status.ahead}` : ''}
              {status.ahead > 0 && status.behind > 0 ? ' ' : ''}
              {status.behind > 0 ? `↓${status.behind}` : ''}
            </span>
          )}
        </div>

        <div className="topbar-actions">
          {repos.length > 1 && (
            <button
              type="button"
              className="btn-icon"
              onClick={() => setShowPathInput((v) => !v)}
              title="Open folder or repo path"
              aria-label="Open folder or repo path"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className={loading ? 'btn-icon spinning' : 'btn-icon'}
            onClick={() => refreshActiveTab(true)}
            disabled={loading}
            title="Refresh (r)"
            aria-label="Refresh"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
          </button>
        </div>
      </header>

      {showPathInput && (
        <form
          className="repo-drawer"
          onSubmit={(e) => {
            e.preventDefault();
            void applyRepoPath(repoInput);
          }}
        >
          <input
            ref={repoInputRef}
            className="repo-input"
            type="text"
            spellCheck={false}
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="Repo or parent folder path"
            aria-label="Repository or parent folder path"
          />
          <button type="submit" className="btn-primary">
            Load
          </button>
          {hasRepoOverride && workspaceRoots.length > 0 && (
            <button type="button" className="btn-ghost" onClick={() => void resetToWorkspace()}>
              Workspace
            </button>
          )}
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setShowPathInput(false);
              setRepoInput(repoPath);
            }}
          >
            Cancel
          </button>
        </form>
      )}

      <nav className="tabs-bar" aria-label="Studio views">
        <div className="tabs">
          <button
            type="button"
            className={tab === 'changes' ? 'tab active' : 'tab'}
            onClick={() => {
              setTab('changes');
              setFilter('');
            }}
          >
            Changes
            {status && <span className="tab-count">{status.files.length}</span>}
          </button>
          <button
            type="button"
            className={tab === 'commits' ? 'tab active' : 'tab'}
            onClick={() => {
              setTab('commits');
              setFilter('');
            }}
          >
            Commits
            {commits.length > 0 && <span className="tab-count">{commits.length}</span>}
          </button>
          <button
            type="button"
            className={tab === 'worktrees' ? 'tab active' : 'tab'}
            onClick={() => {
              setTab('worktrees');
              setFilter('');
            }}
          >
            Worktrees
            {worktrees.length > 0 && <span className="tab-count">{worktrees.length}</span>}
          </button>
          <button
            type="button"
            className={tab === 'prs' ? 'tab active' : 'tab'}
            onClick={() => {
              setTab('prs');
              setFilter('');
            }}
          >
            PRs
            {prs.length > 0 && <span className="tab-count">{prs.length}</span>}
          </button>
        </div>

        {tab === 'prs' && (
          <div className="segmented" role="group" aria-label="PR state">
            {(['open', 'merged', 'closed', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={prState === s ? 'seg active' : 'seg'}
                onClick={() => setPrState(s)}
              >
                {s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        )}
      </nav>

      {error && !isNotGitRepo && (
        <div className="error-banner" role="alert">
          <span className="error-text">{error}</span>
          <div className="error-actions">
            <button type="button" className="btn-ghost" onClick={() => refreshActiveTab(true)}>
              Retry
            </button>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {isNotGitRepo ? (
        <main className="workspace single">
          <div className="empty-state empty-state--centered">
            <svg
              className="empty-icon"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="18" cy="18" r="3" />
              <circle cx="6" cy="6" r="3" />
              <path d="M6 21V9a9 9 0 0 0 9 9" />
            </svg>
            <p className="empty-title">Not a git repository</p>
            <p className="empty-text">
              {repoPath
                ? `${repoBasename(repoPath)} isn't initialized with Git yet.`
                : "This folder isn't initialized with Git yet."}
            </p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setShowPathInput(true)}
              >
                Open folder
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={async () => {
                  const ok = await sendToChat(
                    `Initialize a git repository in ${repoMention}`,
                  );
                  showToast(ok ? 'Sent to chat' : 'Could not send prompt');
                }}
              >
                Init with Milo
              </button>
            </div>
          </div>
        </main>
      ) : tab === 'worktrees' ? (
        <main className="workspace single">
          {worktrees.length === 0 ? (
            <div className="empty-state">
              <p className="empty-text">
                {loading ? 'Loading worktrees…' : 'No worktrees found.'}
              </p>
            </div>
          ) : (
            <div className="cards-grid">
              {worktrees.map((wt) => (
                <div key={wt.path} className="wt-card">
                  <div className="wt-head">
                    <span className="wt-branch">
                      {wt.branch || (wt.detached ? 'detached' : 'bare')}
                    </span>
                    <button
                      type="button"
                      className="commit-sha-btn"
                      title="Copy commit SHA"
                      onClick={async () => {
                        const ok = await copyText(wt.head);
                        if (ok) showToast(`Copied ${wt.head.slice(0, 7)}`);
                      }}
                    >
                      {wt.head.slice(0, 7)}
                    </button>
                  </div>
                  <div className="wt-path">{wt.path}</div>
                  <div className="wt-actions">
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        selectRepo(wt.path);
                        setTab('changes');
                      }}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={async () => {
                        const ok = await sendToChat(`Show git status for @${wt.path}`);
                        showToast(ok ? 'Sent to chat' : 'Could not send prompt');
                      }}
                    >
                      Status in chat
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      ) : (
        <main
          className={resizing ? 'workspace resizing' : 'workspace'}
          style={{ ['--sidebar-width' as string]: `${sidebarWidth}px` }}
        >
          <aside className="sidebar">
            <div className="sidebar-head">
              <div className="filter-wrap">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  ref={filterInputRef}
                  type="search"
                  className="filter-input"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={
                    tab === 'changes'
                      ? 'Filter files… (/)'
                      : tab === 'commits'
                        ? 'Filter commits… (/)'
                        : 'Filter PRs… (/)'
                  }
                />
              </div>
            </div>

            <div className="list" ref={listRef}>
              {tab === 'changes' && (
                <>
                  {filteredFiles.length > 0 && (
                    <button
                      type="button"
                      className={selectedFile === null ? 'list-item active' : 'list-item'}
                      onClick={() => void handleSelectFile(null)}
                    >
                      <div className="list-item-row">
                        <span className="status-badge all">∗</span>
                        <span className="file-name">All changes</span>
                        <span className="tab-count">{status?.files.length ?? 0}</span>
                      </div>
                    </button>
                  )}

                  {showGroupedChanges ? (
                    <>
                      <div className="list-section-label">
                        <span>Staged</span>
                        <span className="tab-count">{stagedFiles.length}</span>
                      </div>
                      {stagedFiles.map((f) => renderFileItem(f, true))}
                      <div className="list-section-label">
                        <span>Working tree</span>
                        <span className="tab-count">{unstagedFiles.length}</span>
                      </div>
                      {unstagedFiles.map((f) => renderFileItem(f, false))}
                    </>
                  ) : (
                    filteredFiles.map((f) => renderFileItem(f, f.staged && !f.unstaged))
                  )}

                  {filteredFiles.length === 0 &&
                    (loading ? (
                      <div className="skeleton-list" aria-label="Loading files">
                        <div className="skeleton-row" />
                        <div className="skeleton-row" />
                        <div className="skeleton-row" />
                      </div>
                    ) : (
                      <div className="empty-state">
                        <p className="empty-text">Working tree is clean.</p>
                        {isCleanTree && (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => setTab('commits')}
                          >
                            View commits
                          </button>
                        )}
                      </div>
                    ))}
                </>
              )}

              {tab === 'commits' && (
                <>
                  {filteredCommits.map((c) => (
                    <button
                      key={c.sha}
                      type="button"
                      className={selectedCommit === c.sha ? 'list-item active' : 'list-item'}
                      onClick={() => void handleSelectCommit(c)}
                    >
                      <span className="commit-subject" title={c.subject}>
                        {c.subject}
                      </span>
                      <div className="file-sub">
                        <span
                          className="commit-sha"
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyText(c.sha).then((ok) => {
                              if (ok) showToast(`Copied ${c.shortSha}`);
                            });
                          }}
                          title="Copy full SHA"
                        >
                          {c.shortSha}
                        </span>
                        <span>·</span>
                        <span>{c.relativeDate}</span>
                        <span>·</span>
                        <span className="truncate">{c.author}</span>
                      </div>
                    </button>
                  ))}
                  {filteredCommits.length === 0 && (
                    <div className="empty-state">
                      <p className="empty-text">
                        {loading ? 'Loading commits…' : 'No matching commits.'}
                      </p>
                    </div>
                  )}
                </>
              )}

              {tab === 'prs' && (
                <>
                  {filteredPrs.map((pr) => (
                    <button
                      key={pr.number}
                      type="button"
                      className={selectedPr === pr.number ? 'list-item active' : 'list-item'}
                      onClick={() => void handleSelectPr(pr)}
                    >
                      <div className="list-item-row">
                        <span className="commit-sha">#{pr.number}</span>
                        <span className="commit-subject" title={pr.title}>
                          {pr.title}
                        </span>
                      </div>
                      <div className="file-sub">
                        <span>{pr.author}</span>
                        <span>·</span>
                        <span className="truncate">{pr.headRefName}</span>
                        {pr.isDraft && (
                          <>
                            <span>·</span>
                            <span>Draft</span>
                          </>
                        )}
                      </div>
                    </button>
                  ))}
                  {filteredPrs.length === 0 && (
                    <div className="empty-state">
                      <p className="empty-text">
                        {loading ? 'Loading PRs…' : `No ${prState} PRs found.`}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          <div
            className="resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            onPointerDown={handleResizeStart}
          />

          <DiffViewer
            patch={activeDiff}
            theme={theme}
            diffStyle={diffStyle}
            onDiffStyleChange={handleDiffStyle}
            wrapLines={wrapLines}
            onWrapLinesChange={handleWrapLines}
            ignoreWhitespace={ignoreWhitespace}
            onIgnoreWhitespaceChange={tab === 'changes' || tab === 'commits' ? handleIgnoreWhitespace : undefined}
            title={diffTitle}
            subtitle={diffSubtitle}
            loading={loading}
            actionLabel={actionLabel}
            onAction={activeDiff ? () => void handleDiffAction() : undefined}
            externalUrl={tab === 'prs' ? activeExternalUrl : undefined}
            showShortcutsHint={!loading}
            onCopyPatch={
              activeDiff
                ? () => {
                    void copyText(activeDiff).then((ok) => {
                      showToast(ok ? 'Copied patch' : 'Could not copy');
                    });
                  }
                : undefined
            }
            emptyMessage={
              loading
                ? 'Loading diff…'
                : isCleanTree
                  ? 'No uncommitted changes.'
                  : tab === 'changes'
                    ? 'No diff for this selection.'
                    : 'Select an item to inspect its diff.'
            }
            emptyActionLabel={isCleanTree ? 'View commits' : undefined}
            onEmptyAction={isCleanTree ? () => setTab('commits') : undefined}
          />
        </main>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
