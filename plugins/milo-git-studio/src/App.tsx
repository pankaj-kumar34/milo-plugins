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

const REPO_KEY = 'milo-git-studio.repoPath';
const DIFF_STYLE_KEY = 'milo-git-studio.diffStyle';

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

  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [worktrees, setWorktrees] = useState<WorktreeItem[]>([]);
  const [prs, setPrs] = useState<PrItem[]>([]);
  const [prState, setPrState] = useState<'open' | 'merged' | 'closed' | 'all'>('open');

  const [filter, setFilter] = useState('');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedCommit, setSelectedCommit] = useState<string | null>(null);
  const [selectedPr, setSelectedPr] = useState<number | null>(null);

  const [activeDiff, setActiveDiff] = useState('');
  const [diffTitle, setDiffTitle] = useState('');
  const [diffSubtitle, setDiffSubtitle] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const filterInputRef = useRef<HTMLInputElement>(null);
  const repoInputRef = useRef<HTMLInputElement>(null);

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

  // Init context from Milo host and discover child git repos if root is a multi-repo folder.
  useEffect(() => {
    let active = true;
    (async () => {
      const ctx = await getMiloContext();
      if (!active) return;
      setTheme(ctx.theme);
      let saved = '';
      try {
        saved = localStorage.getItem(REPO_KEY) || '';
      } catch {
        // ignore
      }
      const preferred = saved || ctx.workspaceRoot;
      const roots =
        ctx.workspaceRoots.length > 0 ? ctx.workspaceRoots : preferred ? [preferred] : [];
      if (active) {
        await discoverRepos(roots, preferred);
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

  const loadDiffForFile = useCallback(async (targetRepo: string, file: string | null) => {
    const args: Record<string, unknown> = {};
    if (targetRepo) args.repoPath = targetRepo;
    if (file) args.file = file;
    const res = await callStudioTool<StudioDiff>('studio_diff', args);
    setActiveDiff(res.diff || '');
    setDiffTitle(file ? splitFilePath(file).name : 'All changes');
    setDiffSubtitle(
      file ? splitFilePath(file).dir || res.repoPath || targetRepo : res.repoPath || targetRepo,
    );
  }, []);

  const loadStatusAndDiff = useCallback(
    async (targetRepo: string) => {
      setLoading(true);
      setError(null);
      try {
        const args = targetRepo ? { repoPath: targetRepo } : {};
        const st = await callStudioTool<StudioStatus>('studio_status', args);
        setStatus(st);
        const nextFile =
          selectedFile && st.files.some((f) => f.path === selectedFile)
            ? selectedFile
            : (st.files[0]?.path ?? null);
        setSelectedFile(nextFile);
        await loadDiffForFile(st.repoPath || targetRepo, nextFile);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [loadDiffForFile, selectedFile],
  );

  const loadCommits = useCallback(async (targetRepo: string) => {
    setLoading(true);
    setError(null);
    try {
      const args = targetRepo ? { repoPath: targetRepo, limit: 40 } : { limit: 40 };
      const res = await callStudioTool<StudioLog>('studio_log', args);
      setCommits(res.commits);
      const first = res.commits[0];
      if (first) {
        setSelectedCommit(first.sha);
        const showArgs = targetRepo
          ? { repoPath: targetRepo, commit: first.sha }
          : { commit: first.sha };
        const show = await callStudioTool<StudioShow>('studio_show', showArgs);
        setActiveDiff(show.diff || '');
        setDiffTitle(show.subject);
        setDiffSubtitle(`${first.shortSha} · ${show.author} · ${show.date}`);
      } else {
        setActiveDiff('');
        setDiffTitle('No commits');
        setDiffSubtitle('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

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

  const loadPrs = useCallback(
    async (targetRepo: string, state: 'open' | 'merged' | 'closed' | 'all') => {
      setLoading(true);
      setError(null);
      try {
        const args = targetRepo ? { repoPath: targetRepo, state } : { state };
        const res = await callStudioTool<StudioPrs>('studio_prs', args);
        setPrs(res.prs);
        const first = res.prs[0];
        if (first) {
          setSelectedPr(first.number);
          const diffArgs = targetRepo
            ? { repoPath: targetRepo, number: first.number }
            : { number: first.number };
          const prDiff = await callStudioTool<StudioPrDiff>('studio_pr_diff', diffArgs);
          setActiveDiff(prDiff.diff || '');
          setDiffTitle(`#${first.number} ${first.title}`);
          setDiffSubtitle(`${first.author} · ${first.headRefName} → ${first.baseRefName}`);
        } else {
          setActiveDiff('');
          setDiffTitle(`No ${state} pull requests`);
          setDiffSubtitle('');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPrs([]);
        setActiveDiff('');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const refreshActiveTab = useCallback(() => {
    if (tab === 'changes') void loadStatusAndDiff(repoPath);
    else if (tab === 'commits') void loadCommits(repoPath);
    else if (tab === 'worktrees') void loadWorktrees(repoPath);
    else if (tab === 'prs') void loadPrs(repoPath, prState);
  }, [tab, repoPath, prState, loadStatusAndDiff, loadCommits, loadWorktrees, loadPrs]);

  useEffect(() => {
    refreshActiveTab();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, repoPath, prState]);

  const selectRepo = (next: string) => {
    const clean = next.trim();
    setRepoInput(clean);
    setRepoPath(clean);
    setShowPathInput(false);
    try {
      if (clean) localStorage.setItem(REPO_KEY, clean);
      else localStorage.removeItem(REPO_KEY);
    } catch {
      // ignore
    }
  };

  const applyRepoPath = async (next: string) => {
    const clean = next.trim();
    setRepoInput(clean);
    if (!clean) {
      selectRepo('');
      return;
    }
    try {
      localStorage.setItem(REPO_KEY, clean);
    } catch {
      // ignore
    }
    await discoverRepos([clean], clean);
  };

  const handleSelectFile = useCallback(
    async (file: string | null) => {
      setSelectedFile(file);
      setLoading(true);
      setError(null);
      try {
        await loadDiffForFile(repoPath, file);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [loadDiffForFile, repoPath],
  );

  const handleSelectCommit = useCallback(
    async (commit: CommitItem) => {
      setSelectedCommit(commit.sha);
      setLoading(true);
      setError(null);
      try {
        const args = repoPath ? { repoPath, commit: commit.sha } : { commit: commit.sha };
        const show = await callStudioTool<StudioShow>('studio_show', args);
        setActiveDiff(show.diff || '');
        setDiffTitle(show.subject);
        setDiffSubtitle(`${commit.shortSha} · ${show.author} · ${show.date}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [repoPath],
  );

  const handleSelectPr = useCallback(
    async (pr: PrItem) => {
      setSelectedPr(pr.number);
      setLoading(true);
      setError(null);
      try {
        const args = repoPath ? { repoPath, number: pr.number } : { number: pr.number };
        const res = await callStudioTool<StudioPrDiff>('studio_pr_diff', args);
        setActiveDiff(res.diff || '');
        setDiffTitle(`#${pr.number} ${pr.title}`);
        setDiffSubtitle(`${pr.author} · ${pr.headRefName} → ${pr.baseRefName}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [repoPath],
  );

  const filteredFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = status?.files ?? [];
    if (!q) return list;
    return list.filter((f) => f.path.toLowerCase().includes(q) || f.label.toLowerCase().includes(q));
  }, [status, filter]);

  const { stagedFiles, unstagedFiles } = useMemo(() => {
    const staged: StatusFile[] = [];
    const unstaged: StatusFile[] = [];
    for (const f of filteredFiles) {
      if (f.staged) staged.push(f);
      if (f.unstaged || f.untracked || !f.staged) unstaged.push(f);
    }
    return { stagedFiles: staged, unstagedFiles: unstaged };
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
        refreshActiveTab();
      } else if (e.key === 'u' && tab !== 'worktrees') {
        handleDiffStyle('unified');
      } else if (e.key === 's' && tab !== 'worktrees') {
        handleDiffStyle('split');
      } else if (e.key === 'j' || e.key === 'ArrowDown' || e.key === 'k' || e.key === 'ArrowUp') {
        const dir = e.key === 'j' || e.key === 'ArrowDown' ? 1 : -1;
        if (tab === 'changes' && filteredFiles.length > 0) {
          e.preventDefault();
          const curIdx = filteredFiles.findIndex((f) => f.path === selectedFile);
          const nextIdx =
            curIdx === -1
              ? dir > 0
                ? 0
                : filteredFiles.length - 1
              : (curIdx + dir + filteredFiles.length) % filteredFiles.length;
          void handleSelectFile(filteredFiles[nextIdx].path);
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
    filteredFiles,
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
      prompt = selectedFile
        ? `Review the git diff for ${selectedFile} in ${repoMention}`
        : `Review the current uncommitted diff in ${repoMention}`;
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

  const renderFileItem = (file: StatusFile) => {
    const { name, dir } = splitFilePath(file.path);
    return (
      <button
        key={`${file.path}-${file.staged ? 's' : 'u'}`}
        type="button"
        className={selectedFile === file.path ? 'list-item active' : 'list-item'}
        onClick={() => void handleSelectFile(file.path)}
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
            onClick={refreshActiveTab}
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

      {error && (
        <div className="error-banner" role="alert">
          <span className="error-text">{error}</span>
          <div className="error-actions">
            <button type="button" className="btn-ghost" onClick={refreshActiveTab}>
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

      {tab === 'worktrees' ? (
        <main className="workspace single">
          {worktrees.length === 0 ? (
            <div className="empty-state">
              {loading ? 'Loading worktrees…' : 'No worktrees found.'}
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
        <main className="workspace">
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
                      ? 'Filter files…'
                      : tab === 'commits'
                        ? 'Filter commits…'
                        : 'Filter PRs…'
                  }
                />
              </div>
            </div>

            <div className="list">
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
                      {stagedFiles.map(renderFileItem)}
                      <div className="list-section-label">
                        <span>Working tree</span>
                        <span className="tab-count">{unstagedFiles.length}</span>
                      </div>
                      {unstagedFiles.map(renderFileItem)}
                    </>
                  ) : (
                    filteredFiles.map(renderFileItem)
                  )}

                  {filteredFiles.length === 0 && (
                    <div className="empty-state">
                      {loading ? 'Checking status…' : 'Working tree is clean.'}
                    </div>
                  )}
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
                      {loading ? 'Loading commits…' : 'No matching commits.'}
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
                      {loading ? 'Loading PRs…' : `No ${prState} PRs found.`}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          <DiffViewer
            patch={activeDiff}
            theme={theme}
            diffStyle={diffStyle}
            onDiffStyleChange={handleDiffStyle}
            title={diffTitle}
            subtitle={diffSubtitle}
            loading={loading}
            actionLabel={actionLabel}
            onAction={activeDiff ? () => void handleDiffAction() : undefined}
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
                : tab === 'changes'
                  ? 'No uncommitted diff for this selection.'
                  : 'Select an item to inspect its diff.'
            }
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
