import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  ExternalLink,
  History,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { AdvancedContestRecord } from '../../../types/advancedContest';
import { formatWinnerLineKannada } from '../../../utils/advancedContestHelpers';

interface ContestHistoryViewProps {
  contests: AdvancedContestRecord[];
  darkMode: boolean;
  busy?: boolean;
  onRestoreArchived: (contest: AdvancedContestRecord) => Promise<void>;
  onOpenWinners: (contest: AdvancedContestRecord) => void;
  onDeleteContest?: (contest: AdvancedContestRecord) => Promise<void>;
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export const ContestHistoryView: React.FC<ContestHistoryViewProps> = ({
  contests,
  darkMode,
  busy = false,
  onRestoreArchived,
  onOpenWinners,
  onDeleteContest,
}) => {
  const [deleteTarget, setDeleteTarget] = useState<AdvancedContestRecord | null>(null);

  const historical = contests
    .filter((c) => c.status === 'ended' || c.archived)
    .sort(
      (a, b) =>
        Date.parse(b.endedAt || b.updatedAt || '') - Date.parse(a.endedAt || a.updatedAt || '')
    );

  const cardBg = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subCardBg = darkMode
    ? 'bg-slate-950/60 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div
      className={`rounded-xl border p-5 space-y-4 ${cardBg}`}
      data-testid="contest-history-view"
    >
      <div>
        <h3 className="font-serif text-lg font-bold flex items-center gap-2">
          <History className="h-5 w-5 text-[#3B82F6]" />
          <span>📊 Contest History &amp; Preserved Records</span>
        </h3>
        <p className={`text-xs ${muted}`}>
          All ended and archived contests remain preserved unless explicitly deleted. News
          articles, community posts, and user records are never deleted.
        </p>
      </div>

      {historical.length === 0 ? (
        <div className={`rounded-xl border p-5 text-center text-xs ${subCardBg} ${muted}`}>
          No ended or archived contests yet. Once a contest ends, its complete record,
          announcement, and published winners will appear here.
        </div>
      ) : (
        <div className="space-y-3">
          {historical.map((contest) => (
            <div key={contest.id} className={`rounded-xl border p-4 space-y-2.5 ${subCardBg}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-bold text-sm sm:text-base">{contest.contestName}</h4>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-950/70 dark:text-rose-200">
                      {contest.status.toUpperCase()}
                    </span>
                    {contest.archived && (
                      <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        ARCHIVED
                      </span>
                    )}
                    <span className="rounded bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 text-xs font-extrabold text-[#2563EB] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-[#60A5FA]">
                      ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className={`mt-1 text-xs flex items-center gap-1.5 ${muted}`}>
                    <Calendar className="h-3.5 w-3.5" />
                    <span>
                      {formatDate(contest.startsAtIso)} → {formatDate(contest.endsAtIso)}
                      {contest.endedAt ? ` · Ended on ${formatDate(contest.endedAt)}` : ''}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/contest/${encodeURIComponent(contest.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#EFF6FF] dark:border-slate-700 dark:bg-slate-900 dark:text-[#60A5FA]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>View Contest</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => onOpenWinners(contest)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>Manage Winners</span>
                  </button>
                  {contest.archived && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRestoreArchived(contest)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#EFF6FF] dark:border-blue-800/60 dark:text-[#60A5FA] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore</span>
                    </button>
                  )}
                  {onDeleteContest && (
                    <button
                      type="button"
                      disabled={busy}
                      data-testid={`history-delete-contest-btn-${contest.id}`}
                      onClick={() => setDeleteTarget(contest)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>

              {contest.endAnnouncementPublished && contest.endAnnouncementKn && (
                <div className="rounded-lg border border-slate-200 bg-white/80 p-3 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
                  <span className="font-bold block mb-1">Published End Announcement:</span>
                  <span className="whitespace-pre-line">{contest.endAnnouncementKn}</span>
                </div>
              )}

              {contest.winners.length > 0 && (
                <div className="space-y-1 text-xs">
                  <span className="font-bold">
                    Winners ({contest.winnersPublished ? 'Public' : 'Private'}):
                  </span>
                  <ul className="space-y-0.5 pl-1">
                    {contest.winners.map((w) => (
                      <li key={w.id}>{formatWinnerLineKannada(w)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {deleteTarget && onDeleteContest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="history-delete-confirm-modal"
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4 ${cardBg}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
                <h4 className="font-serif text-lg font-bold">Delete Previous Contest?</h4>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed">
              Delete <strong>{deleteTarget.contestName}</strong>{' '}
              <span className="font-mono text-xs opacity-75">({deleteTarget.id})</span> from the contest list?
              Published news articles, community posts, user profiles, and other contests remain preserved.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="confirm-history-delete-btn"
                onClick={async () => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  await onDeleteContest(target);
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 cursor-pointer"
              >
                🗑️ Delete This Contest Only
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
