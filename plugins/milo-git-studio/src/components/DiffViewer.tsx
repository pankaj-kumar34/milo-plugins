import { useEffect, useMemo, useState } from 'react';
import { PatchDiff } from '@pierre/diffs/react';
import type { DiffStyle, ThemeMode } from '../types';

interface DiffViewerProps {
  patch: string;
  theme: ThemeMode;
  diffStyle: DiffStyle;
  onDiffStyleChange: (next: DiffStyle) => void;
  title?: string;
  subtitle?: string;
  loading?: boolean;
  emptyMessage?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  actionLabel?: string;
  onAction?: () => void;
  onCopyPatch?: () => void;
  externalUrl?: string;
}

interface ParsedFilePatch {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
}

function countDiffStats(raw: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  const lines = raw.split('\n');
  for (const line of lines) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ')) continue;
    if (line.startsWith('+')) additions++;
    else if (line.startsWith('-')) deletions++;
  }
  return { additions, deletions };
}

function splitPatchByFile(raw: string): ParsedFilePatch[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(/(?=^diff --git )/m).filter((p) => p.trim().length > 0);
  if (parts.length <= 1) {
    const match = trimmed.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
    const stats = countDiffStats(trimmed);
    return [{ file: match ? match[2] : 'patch.diff', patch: trimmed, ...stats }];
  }
  return parts.map((chunk) => {
    const match = chunk.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
    const p = chunk.trim();
    const stats = countDiffStats(p);
    return {
      file: match ? match[2] : 'patch.diff',
      patch: p,
      ...stats,
    };
  });
}

function baseName(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? filePath : filePath.slice(idx + 1);
}

export function DiffViewer({
  patch,
  theme,
  diffStyle,
  onDiffStyleChange,
  title,
  subtitle,
  loading = false,
  emptyMessage = 'No diff to display.',
  emptyActionLabel,
  onEmptyAction,
  actionLabel,
  onAction,
  onCopyPatch,
  externalUrl,
}: DiffViewerProps) {
  const filePatches = useMemo(() => splitPatchByFile(patch), [patch]);
  const totals = useMemo(
    () =>
      filePatches.reduce(
        (acc, f) => ({ additions: acc.additions + f.additions, deletions: acc.deletions + f.deletions }),
        { additions: 0, deletions: 0 },
      ),
    [filePatches],
  );
  const hasStats = filePatches.length > 0 && (totals.additions > 0 || totals.deletions > 0);
  const isMultiFile = filePatches.length > 1;

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  // Reset collapse state when a new patch loads.
  useEffect(() => {
    setCollapsed(new Set());
  }, [patch]);

  const toggleFile = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allCollapsed = isMultiFile && collapsed.size === filePatches.length;

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsed(new Set());
    } else {
      setCollapsed(new Set(filePatches.map((f, i) => `${f.file}-${i}`)));
    }
  };

  const jumpToFile = (id: string, key: string) => {
    setCollapsed((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const options = useMemo(
    () => ({
      theme: { dark: 'pierre-dark' as const, light: 'pierre-light' as const },
      themeType: theme,
      diffStyle,
      overflow: 'scroll' as const,
      diffIndicators: 'bars' as const,
      hunkSeparators: 'line-info' as const,
    }),
    [theme, diffStyle],
  );

  return (
    <div className="diff-pane">
      <div className="diff-toolbar">
        <div className="diff-heading">
          <div className="diff-title-row">
            {title && (
              <span className="diff-title" title={title}>
                {title}
              </span>
            )}
            {hasStats && (
              <span
                className="diff-stats"
                aria-label={`${totals.additions} additions, ${totals.deletions} deletions`}
              >
                <span className="stat-add">+{totals.additions}</span>
                <span className="stat-del">−{totals.deletions}</span>
              </span>
            )}
          </div>
          {subtitle && (
            <span className="diff-subtitle" title={subtitle}>
              {subtitle}
            </span>
          )}
        </div>
        <div className="diff-controls">
          {isMultiFile && (
            <button
              type="button"
              className="btn-ghost"
              onClick={toggleAll}
              title={allCollapsed ? 'Expand all files' : 'Collapse all files'}
            >
              {allCollapsed ? 'Expand' : 'Collapse'}
            </button>
          )}
          <div className="segmented" role="group" aria-label="Diff layout">
            <button
              type="button"
              className={diffStyle === 'unified' ? 'seg active' : 'seg'}
              onClick={() => onDiffStyleChange('unified')}
              title="Unified diff (u)"
            >
              Unified
            </button>
            <button
              type="button"
              className={diffStyle === 'split' ? 'seg active' : 'seg'}
              onClick={() => onDiffStyleChange('split')}
              title="Split diff (s)"
            >
              Split
            </button>
          </div>
          {externalUrl && (
            <a
              className="btn-icon"
              href={externalUrl}
              target="_blank"
              rel="noreferrer"
              title="Open on GitHub"
              aria-label="Open on GitHub"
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
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            </a>
          )}
          {onCopyPatch && patch.trim() && (
            <button
              type="button"
              className="btn-icon"
              onClick={onCopyPatch}
              title="Copy patch"
              aria-label="Copy patch"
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
                <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
              </svg>
            </button>
          )}
          {actionLabel && onAction && (
            <button type="button" className="btn-primary" onClick={onAction}>
              {actionLabel}
            </button>
          )}
        </div>
      </div>

      {isMultiFile && (
        <div className="file-jump-bar" role="navigation" aria-label="Jump to file">
          {filePatches.map((entry, idx) => {
            const key = `${entry.file}-${idx}`;
            const elId = `diff-file-${idx}`;
            return (
              <button
                key={key}
                type="button"
                className="file-jump-chip"
                onClick={() => jumpToFile(elId, key)}
                title={entry.file}
              >
                <span>{baseName(entry.file)}</span>
                {(entry.additions > 0 || entry.deletions > 0) && (
                  <span className="jump-stat">
                    +{entry.additions}
                    {entry.deletions > 0 ? ` −${entry.deletions}` : ''}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className={loading ? 'diff-body loading' : 'diff-body'}>
        {filePatches.length === 0 ? (
          <div className="empty-state">
            <p className="empty-text">{emptyMessage}</p>
            {emptyActionLabel && onEmptyAction && (
              <button type="button" className="btn-ghost" onClick={onEmptyAction}>
                {emptyActionLabel}
              </button>
            )}
          </div>
        ) : (
          filePatches.map((entry, idx) => {
            const key = `${entry.file}-${idx}`;
            const isCollapsed = isMultiFile && collapsed.has(key);
            return (
              <div
                key={key}
                id={`diff-file-${idx}`}
                className={isCollapsed ? 'diff-file-card collapsed' : 'diff-file-card'}
              >
                {isMultiFile && (
                  <button
                    type="button"
                    className="diff-file-header"
                    onClick={() => toggleFile(key)}
                    aria-expanded={!isCollapsed}
                  >
                    <svg
                      className={isCollapsed ? 'chevron closed' : 'chevron'}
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
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                    <span className="diff-file-name" title={entry.file}>
                      {entry.file}
                    </span>
                    <span className="diff-stats">
                      {entry.additions > 0 && <span className="stat-add">+{entry.additions}</span>}
                      {entry.deletions > 0 && <span className="stat-del">−{entry.deletions}</span>}
                    </span>
                  </button>
                )}
                {!isCollapsed && (
                  <PatchDiff patch={entry.patch} options={options} disableWorkerPool />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
