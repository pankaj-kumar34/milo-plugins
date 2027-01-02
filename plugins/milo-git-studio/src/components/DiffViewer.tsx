import { useMemo } from 'react';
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
  actionLabel?: string;
  onAction?: () => void;
  onCopyPatch?: () => void;
}

function splitPatchByFile(raw: string): Array<{ file: string; patch: string }> {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(/(?=^diff --git )/m).filter((p) => p.trim().length > 0);
  if (parts.length <= 1) {
    const match = trimmed.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
    return [{ file: match ? match[2] : 'patch.diff', patch: trimmed }];
  }
  return parts.map((chunk) => {
    const match = chunk.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
    return {
      file: match ? match[2] : 'patch.diff',
      patch: chunk.trim(),
    };
  });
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

export function DiffViewer({
  patch,
  theme,
  diffStyle,
  onDiffStyleChange,
  title,
  subtitle,
  loading = false,
  emptyMessage = 'No diff to display.',
  actionLabel,
  onAction,
  onCopyPatch,
}: DiffViewerProps) {
  const filePatches = useMemo(() => splitPatchByFile(patch), [patch]);
  const stats = useMemo(() => countDiffStats(patch), [patch]);
  const hasStats = patch.trim().length > 0 && (stats.additions > 0 || stats.deletions > 0);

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
                aria-label={`${stats.additions} additions, ${stats.deletions} deletions`}
              >
                <span className="stat-add">+{stats.additions}</span>
                <span className="stat-del">−{stats.deletions}</span>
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

      <div className={loading ? 'diff-body loading' : 'diff-body'}>
        {filePatches.length === 0 ? (
          <div className="empty-state">{emptyMessage}</div>
        ) : (
          filePatches.map((entry, idx) => (
            <div key={`${entry.file}-${idx}`} className="diff-file-card">
              <PatchDiff patch={entry.patch} options={options} disableWorkerPool />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
