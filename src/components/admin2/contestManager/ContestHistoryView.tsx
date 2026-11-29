import React from 'react';
import { Award, Calendar, History, RotateCcw } from 'lucide-react';
import type { AdvancedContestRecord } from '../../../types/advancedContest';
import { formatWinnerLineKannada } from '../../../utils/advancedContestHelpers';

interface ContestHistoryViewProps {
  contests: AdvancedContestRecord[];
  darkMode: boolean;
  busy?: boolean;
  onRestoreArchived: (contest: AdvancedContestRecord) => Promise<void>;
  onOpenWinners: (contest: AdvancedContestRecord) => void;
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
}) => {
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
          <History className="h-5 w-5 text-emerald-500" />
          <span>📊 Contest History & Preserved Records</span>
        </h3>
        <p className={`text-xs ${muted}`}>
          All ended and archived contests remain preserved permanently. Submissions, user records,
          points, announcements, and winners are never deleted.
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
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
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

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenWinners(contest)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>Manage Winners</span>
                  </button>
                  {contest.archived && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRestoreArchived(contest)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/40 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore</span>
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
    </div>
  );
};
