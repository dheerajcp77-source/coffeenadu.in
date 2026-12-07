import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  Flag,
  Megaphone,
  PlayCircle,
  PauseCircle,
  RotateCcw,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  AdvancedContestRecord,
  AdvancedContestStatus,
} from '../../../types/advancedContest';
import {
  formatWinnerLineKannada,
  groupContestsByStatus,
} from '../../../utils/advancedContestHelpers';

interface ManageAllContestsViewProps {
  contests: AdvancedContestRecord[];
  darkMode: boolean;
  busy?: boolean;
  onEditContest: (contest: AdvancedContestRecord) => void;
  onStartContest: (contest: AdvancedContestRecord) => Promise<void>;
  onChangeStatus: (contest: AdvancedContestRecord, nextStatus: AdvancedContestStatus) => Promise<void>;
  onEndContest: (contest: AdvancedContestRecord) => void;
  onOpenAnnouncements: (contest: AdvancedContestRecord) => void;
  onOpenWinners: (contest: AdvancedContestRecord) => void;
  onViewSubmissionsAndParticipants: () => void;
  onViewParticipants?: () => void;
  onToggleArchive: (contest: AdvancedContestRecord, archived: boolean) => Promise<void>;
  onDeleteContest: (contest: AdvancedContestRecord) => Promise<void>;
}

function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

export const ManageAllContestsView: React.FC<ManageAllContestsViewProps> = ({
  contests,
  darkMode,
  busy = false,
  onEditContest,
  onStartContest,
  onChangeStatus,
  onEndContest,
  onOpenAnnouncements,
  onOpenWinners,
  onViewSubmissionsAndParticipants,
  onViewParticipants,
  onToggleArchive,
  onDeleteContest,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [startConfirmTarget, setStartConfirmTarget] = useState<AdvancedContestRecord | null>(null);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<AdvancedContestRecord | null>(null);

  const grouped = groupContestsByStatus(contests);

  const sections: Array<{
    key: 'active' | 'upcoming' | 'ended' | 'draft';
    title: string;
    badgeClass: string;
    items: AdvancedContestRecord[];
  }> = [
    {
      key: 'active',
      title: '🏆 Active Contests',
      badgeClass: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
      items: grouped.active,
    },
    {
      key: 'upcoming',
      title: '🎉 Upcoming Contests',
      badgeClass: 'bg-sky-100 text-sky-900 dark:bg-sky-950/70 dark:text-sky-200',
      items: grouped.upcoming,
    },
    {
      key: 'ended',
      title: '🏁 Ended Contests',
      badgeClass: 'bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200',
      items: grouped.ended,
    },
    {
      key: 'draft',
      title: '📝 Draft Contests',
      badgeClass: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
      items: grouped.draft,
    },
  ];

  const cardBg = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subCardBg = darkMode
    ? 'bg-slate-950/60 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  const renderContestCard = (contest: AdvancedContestRecord) => {
    const isExpanded = expandedId === contest.id;
    return (
      <div
        key={contest.id}
        data-testid={`managed-contest-card-${contest.id}`}
        className={`rounded-xl border p-4 space-y-3 ${subCardBg}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h5 className="font-bold text-sm sm:text-base">{contest.contestName}</h5>
              <span className="rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 text-xs font-extrabold text-[#2563EB] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-[#60A5FA]">
                ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
              </span>
              {contest.archived && (
                <span className="rounded-md bg-slate-300 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-slate-700 dark:text-slate-200">
                  ARCHIVED
                </span>
              )}
            </div>
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${muted}`}>
              <span>{contest.category}</span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDateShort(contest.startsAtIso)} → {formatDateShort(contest.endsAtIso)}
              </span>
              <span>Winners: {contest.winners.length} ({contest.winnersPublished ? 'Published' : 'Unpublished'})</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpandedId(isExpanded ? null : contest.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200/70 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
          </button>
        </div>

        {/* Action Buttons Row */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid={`admin-edit-contest-btn-${contest.id}`}
            onClick={() => onEditContest(contest)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit Contest</span>
          </button>

          <a
            href={`/contest/${encodeURIComponent(contest.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`admin-view-contest-${contest.id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#EFF6FF] dark:border-slate-700 dark:bg-slate-900 dark:text-[#60A5FA] dark:hover:bg-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>View Contest</span>
          </a>

          {(contest.status === 'draft' || contest.status === 'upcoming') && !contest.archived && (
            <button
              type="button"
              disabled={busy}
              data-testid={`admin-start-contest-btn-${contest.id}`}
              onClick={() => setStartConfirmTarget(contest)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-xs font-extrabold text-white hover:bg-[#1D4ED8] cursor-pointer"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Start Contest</span>
            </button>
          )}

          {contest.status === 'active' && !contest.archived && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onChangeStatus(contest, 'draft')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              <span>Pause (Draft)</span>
            </button>
          )}

          {contest.status !== 'ended' && !contest.archived && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onEndContest(contest)}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>End Contest</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenAnnouncements(contest)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
          >
            <Megaphone className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Announcements</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenWinners(contest)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
          >
            <Award className="h-3.5 w-3.5" />
            <span>{contest.status === 'ended' ? 'View / Manage Final Winners' : 'Manage Winners'}</span>
          </button>

          <button
            type="button"
            onClick={() => (onViewParticipants ? onViewParticipants() : onViewSubmissionsAndParticipants())}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-[#EFF6FF] dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Trophy className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span>View Live Rankings / Participants</span>
          </button>

          <button
            type="button"
            onClick={onViewSubmissionsAndParticipants}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5" />
            <span>Submissions</span>
          </button>

          {!contest.archived ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onToggleArchive(contest, true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-400/50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              title="Archive contest (hides from public while preserving submissions and results)"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Archive</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onToggleArchive(contest, false)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-[#EFF6FF] dark:border-blue-800/60 dark:text-[#60A5FA] dark:hover:bg-blue-950/40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restore from Archive</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            data-testid={`admin-delete-contest-btn-${contest.id}`}
            onClick={() => setDeleteConfirmTarget(contest)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Contest</span>
          </button>
        </div>

        {/* Expanded Details */}
        {isExpanded && (
          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 grid gap-3 sm:grid-cols-2 text-xs">
            <div className="space-y-1.5">
              <p>
                <strong>Description:</strong> {contest.description || '—'}
              </p>
              <p>
                <strong>Prizes Breakdown:</strong> 1st ₹{contest.firstPrizeAmountInr} · 2nd ₹
                {contest.secondPrizeAmountInr} · 3rd ₹{contest.thirdPrizeAmountInr}
                {contest.additionalPrizes.length > 0 &&
                  ` · +${contest.additionalPrizes.length} special`}
              </p>
              <p>
                <strong>Max Submissions / User:</strong>{' '}
                {contest.maxSubmissionsPerUser > 0 ? contest.maxSubmissionsPerUser : 'Unlimited'}
              </p>
              <p>
                <strong>Contact:</strong> {contest.contactInfo || '—'}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="whitespace-pre-line">
                <strong>Rules:</strong> {contest.rulesAndConditions || '—'}
              </p>
              <p className="whitespace-pre-line">
                <strong>Eligibility:</strong> {contest.eligibilityRequirements || '—'}
              </p>
              {contest.winners.length > 0 && (
                <div className="pt-1">
                  <strong>Winners:</strong>
                  <ul className="mt-1 space-y-0.5">
                    {contest.winners.map((w) => (
                      <li key={w.id}>{formatWinnerLineKannada(w)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`rounded-xl border p-5 space-y-6 ${cardBg}`}
      data-testid="manage-all-contests-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold">📋 Manage All Contests</h3>
          <p className={`text-xs ${muted}`}>
            Organize Active, Upcoming, Ended, and Draft contests. Archiving hides a contest from
            public lists without ever deleting submissions or historical records.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowArchived((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <Archive className="h-3.5 w-3.5" />
          <span>
            {showArchived ? 'Hide Archived' : `Show Archived (${grouped.archived.length})`}
          </span>
        </button>
      </div>

      {sections.map((section) => (
        <div key={section.key} className="space-y-3">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-extrabold">{section.title}</h4>
            <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${section.badgeClass}`}>
              {section.items.length}
            </span>
          </div>
          {section.items.length === 0 ? (
            <p className={`text-xs italic ${muted}`}>No contests in this section.</p>
          ) : (
            <div className="space-y-3">{section.items.map(renderContestCard)}</div>
          )}
        </div>
      ))}

      {showArchived && (
        <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <h4 className="text-sm font-extrabold">
            🗄️ Archived Contests ({grouped.archived.length})
          </h4>
          {grouped.archived.length === 0 ? (
            <p className={`text-xs italic ${muted}`}>No archived contests.</p>
          ) : (
            <div className="space-y-3">{grouped.archived.map(renderContestCard)}</div>
          )}
        </div>
      )}

      {/* Confirmation Modal: Start Contest */}
      {startConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="start-contest-confirm-modal"
        >
          <div className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4 ${cardBg}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[#2563EB] dark:text-[#60A5FA]">
                <PlayCircle className="h-5 w-5" />
                <h4 className="font-serif text-lg font-bold">Start Contest Now?</h4>
              </div>
              <button
                type="button"
                onClick={() => setStartConfirmTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed">
              Starting <strong>{startConfirmTarget.contestName}</strong> will transition it from{' '}
              <strong>{startConfirmTarget.status.toUpperCase()}</strong> to{' '}
              <strong>ACTIVE</strong> and open user participation.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStartConfirmTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="confirm-start-contest-btn"
                onClick={async () => {
                  const target = startConfirmTarget;
                  setStartConfirmTarget(null);
                  await onStartContest(target);
                }}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] cursor-pointer"
              >
                ▶ Confirm Start Contest
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Contest */}
      {deleteConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="delete-contest-confirm-modal"
        >
          <div className={`w-full max-w-lg rounded-2xl border p-5 shadow-2xl space-y-4 ${cardBg}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
                <h4 className="font-serif text-lg font-bold">Delete Contest?</h4>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <p>
                Are you sure you want to permanently remove contest record{' '}
                <strong>{deleteConfirmTarget.contestName}</strong>{' '}
                <span className="font-mono text-xs opacity-75">({deleteConfirmTarget.id})</span>?
              </p>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-3 text-xs text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-200">
                All published news articles, community posts, user profiles, and other contests will remain 100% preserved and untouched. Only this contest card/record is removed.
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              {!deleteConfirmTarget.archived && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const target = deleteConfirmTarget;
                    setDeleteConfirmTarget(null);
                    await onToggleArchive(target, true);
                  }}
                  className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-bold text-[#2563EB] hover:bg-[#DBEAFE] dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200 cursor-pointer"
                >
                  Archive Instead
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                data-testid="confirm-delete-contest-btn"
                onClick={async () => {
                  const target = deleteConfirmTarget;
                  setDeleteConfirmTarget(null);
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
