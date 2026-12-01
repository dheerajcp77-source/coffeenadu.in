import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import {
  createAdminManagedContest,
  deleteAdminManagedContest,
  endAdminManagedContest,
  fetchAdminManagedContests,
  saveAdminManagedContestWinners,
  startAdminManagedContest,
  updateAdminManagedContest,
  updateAdminManagedContestAnnouncement,
} from '../../../services/advancedContestService';
import type {
  AdvancedContestRecord,
  AdvancedContestStatus,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
  SaveAdvancedWinnersInput,
} from '../../../types/advancedContest';
import type { AdminContestEntryView } from '../../../types/contest';
import {
  LEGACY_MONTHLY_CONTEST_ID,
  groupContestsByStatus,
} from '../../../utils/advancedContestHelpers';
import { ContestAnnouncementsView } from './ContestAnnouncementsView';
import { ContestHistoryView } from './ContestHistoryView';
import { CreateEditContestModal } from './CreateEditContestModal';
import { EndCurrentContestModal } from './EndCurrentContestModal';
import { ManageAllContestsView } from './ManageAllContestsView';
import { WinnersManagerView } from './WinnersManagerView';

interface AdvancedContestManagerPanelProps {
  darkMode: boolean;
  entries?: AdminContestEntryView[];
  onRefreshParentContest?: () => void;
  onJumpToSubmissionsTab?: () => void;
  onJumpToParticipantsTab?: () => void;
}

type ActiveSubView = 'none' | 'manage' | 'winners' | 'announcements' | 'history';

/**
 * Independent Advanced Contest Management System Control Bar & Workspace.
 * Mounted cleanly inside Admin2ContestSection without altering any existing features.
 *
 * Provides the exact 6 independent admin buttons:
 * 1. 🏁 End Current Contest
 * 2. ➕ Create New Contest
 * 3. 📋 Manage All Contests
 * 4. 🏆 Manage Winners
 * 5. 📢 Contest Announcements
 * 6. 📊 Contest History
 */
export const AdvancedContestManagerPanel: React.FC<AdvancedContestManagerPanelProps> = ({
  darkMode,
  entries = [],
  onRefreshParentContest,
  onJumpToSubmissionsTab,
  onJumpToParticipantsTab,
}) => {
  const [contests, setContests] = useState<AdvancedContestRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string>('');
  const [error, setError] = useState<string>('');

  const [activeView, setActiveView] = useState<ActiveSubView>('none');
  const [focusedContestId, setFocusedContestId] = useState<string>('');
  const [endModalTarget, setEndModalTarget] = useState<AdvancedContestRecord | null>(null);
  const [createEditModalOpen, setCreateEditModalOpen] = useState<boolean>(false);
  const [editingContest, setEditingContest] = useState<AdvancedContestRecord | null>(null);

  const loadContests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminManagedContests();
      setContests(data.contests || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load Contest Management records.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContests();
  }, [loadContests]);

  const grouped = useMemo(() => groupContestsByStatus(contests), [contests]);

  // Primary active contest (defaults to existing ₹1,500 monthly contest if active, else first active, else legacy record)
  const currentActiveContest = useMemo(() => {
    const activeLegacy = contests.find(
      (c) => c.id === LEGACY_MONTHLY_CONTEST_ID && !c.archived && c.status === 'active'
    );
    if (activeLegacy) return activeLegacy;
    if (grouped.active.length > 0) return grouped.active[0];
    const legacy = contests.find((c) => c.id === LEGACY_MONTHLY_CONTEST_ID);
    return legacy || contests[0] || null;
  }, [contests, grouped.active]);

  const runMutation = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await fn();
      await loadContests();
      onRefreshParentContest?.();
      setFeedback(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contest action failed.');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEndContest = async (contestId: string, input: EndCurrentContestInput) => {
    await runMutation(async () => {
      await endAdminManagedContest(contestId, input);
    }, 'Contest ended, announcement published to all users, and all prior submissions & records preserved.');
  };

  const handleSaveCreateOrEdit = async (
    input: CreateOrUpdateAdvancedContestInput,
    existingId?: string
  ) => {
    await runMutation(
      async () => {
        if (existingId) {
          await updateAdminManagedContest(existingId, input);
        } else {
          await createAdminManagedContest(input);
        }
      },
      existingId
        ? `Updated contest "${input.contestName}" successfully.`
        : `Created new contest "${input.contestName}" (${input.status.toUpperCase()}).`
    );
  };

  const handleChangeStatus = async (
    contest: AdvancedContestRecord,
    nextStatus: AdvancedContestStatus
  ) => {
    await runMutation(async () => {
      await updateAdminManagedContest(contest.id, { status: nextStatus });
    }, `Updated "${contest.contestName}" status to ${nextStatus.toUpperCase()}.`);
  };

  const handleStartContest = async (contest: AdvancedContestRecord) => {
    await runMutation(async () => {
      await startAdminManagedContest(contest.id);
    }, `Started contest "${contest.contestName}" — participation is now open.`);
  };

  const handleDeleteContest = async (contest: AdvancedContestRecord) => {
    await runMutation(async () => {
      await deleteAdminManagedContest(contest.id);
    }, `Deleted contest "${contest.contestName}" cleanly. All news articles, community posts, and user records remain untouched.`);
  };

  const handleToggleArchive = async (contest: AdvancedContestRecord, archived: boolean) => {
    await runMutation(async () => {
      await updateAdminManagedContest(contest.id, { archived });
    }, archived
      ? `Archived "${contest.contestName}" safely (all submissions and records remain preserved).`
      : `Restored "${contest.contestName}" from archive.`);
  };

  const handleSaveWinners = async (contestId: string, input: SaveAdvancedWinnersInput) => {
    await runMutation(async () => {
      await saveAdminManagedContestWinners(contestId, input);
    }, input.publish
      ? 'Winners saved and published publicly in Kannada!'
      : 'Winners saved privately as draft.');
  };

  const handleSaveAnnouncement = async (
    contestId: string,
    payload: {
      customAnnouncement: string;
      endAnnouncementKn: string;
      endAnnouncementPublished: boolean;
    }
  ) => {
    await runMutation(async () => {
      await updateAdminManagedContestAnnouncement(contestId, payload);
    }, 'Contest announcement saved and synced for public visitors.');
  };

  const toggleView = (target: ActiveSubView) => {
    setActiveView((prev) => (prev === target ? 'none' : target));
  };

  const panelBg = darkMode
    ? 'bg-slate-900/95 border-emerald-800/60 text-slate-100'
    : 'bg-gradient-to-br from-emerald-50/80 via-white to-amber-50/50 border-emerald-200 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <section
      aria-label="Advanced Contest Management System"
      data-testid="advanced-contest-manager-panel"
      className="space-y-4"
    >
      <div className={`rounded-2xl border p-5 shadow-sm space-y-4 ${panelBg}`}>
        {/* Top Header + Live Counts */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <span>Contest Management System</span>
              <span className="text-slate-400">·</span>
              <span>Independent Module</span>
            </div>
            <h3 className="mt-1 font-serif text-xl font-extrabold">
              🏆 Contest Control Center
            </h3>
            <p className={`mt-0.5 text-xs ${muted}`}>
              End the current ₹1,500 contest with Kannada announcement & winners, or create and
              manage future contests of any duration without affecting existing records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200">
              Active: {grouped.active.length}
            </span>
            <span className="rounded-lg bg-sky-100 px-2.5 py-1 text-sky-900 dark:bg-sky-950/70 dark:text-sky-200">
              Upcoming: {grouped.upcoming.length}
            </span>
            <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200">
              Ended: {grouped.ended.length}
            </span>
            <span className="rounded-lg bg-slate-200 px-2.5 py-1 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              Draft: {grouped.draft.length}
            </span>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadContests()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh managed contests"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* 6 Dedicated Independent Admin Buttons (Responsive Grid) */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {/* Button 1: End Current Contest */}
          <button
            type="button"
            disabled={busy || !currentActiveContest}
            data-testid="btn-end-current-contest"
            onClick={() => {
              if (currentActiveContest) setEndModalTarget(currentActiveContest);
            }}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            <span>🏁 End Current Contest</span>
          </button>

          {/* Button 2: Create New Contest */}
          <button
            type="button"
            disabled={busy}
            data-testid="btn-create-new-contest"
            onClick={() => {
              setEditingContest(null);
              setCreateEditModalOpen(true);
            }}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            <span>➕ Create New Contest</span>
          </button>

          {/* Button 3: Manage All Contests */}
          <button
            type="button"
            data-testid="btn-manage-all-contests"
            onClick={() => toggleView('manage')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-extrabold transition cursor-pointer ${
              activeView === 'manage'
                ? 'border-emerald-700 bg-emerald-900 text-white'
                : darkMode
                ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>📋 Manage All Contests</span>
          </button>

          {/* Button 4: Manage Winners */}
          <button
            type="button"
            data-testid="btn-manage-winners"
            onClick={() => toggleView('winners')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-extrabold transition cursor-pointer ${
              activeView === 'winners'
                ? 'border-amber-600 bg-amber-600 text-white'
                : darkMode
                ? 'border-amber-700/60 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50'
                : 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
            }`}
          >
            <span>🏆 Manage Winners</span>
          </button>

          {/* Button 5: Contest Announcements */}
          <button
            type="button"
            data-testid="btn-contest-announcements"
            onClick={() => toggleView('announcements')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-extrabold transition cursor-pointer ${
              activeView === 'announcements'
                ? 'border-sky-700 bg-sky-700 text-white'
                : darkMode
                ? 'border-sky-800 bg-sky-950/40 text-sky-200 hover:bg-sky-900/50'
                : 'border-sky-300 bg-sky-50 text-sky-950 hover:bg-sky-100'
            }`}
          >
            <span>📢 Contest Announcements</span>
          </button>

          {/* Button 6: Contest History */}
          <button
            type="button"
            data-testid="btn-contest-history"
            onClick={() => toggleView('history')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-extrabold transition cursor-pointer ${
              activeView === 'history'
                ? 'border-slate-700 bg-slate-800 text-white'
                : darkMode
                ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>📊 Contest History</span>
          </button>
        </div>

        {/* Feedback / Error Banners */}
        {feedback && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {feedback}
            </span>
            <button type="button" onClick={() => setFeedback('')} aria-label="Dismiss message">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Active Sub-View Workspace */}
      {activeView === 'manage' && (
        <ManageAllContestsView
          contests={contests}
          darkMode={darkMode}
          busy={busy}
          onEditContest={(c) => {
            setEditingContest(c);
            setCreateEditModalOpen(true);
          }}
          onStartContest={handleStartContest}
          onChangeStatus={handleChangeStatus}
          onEndContest={(c) => setEndModalTarget(c)}
          onOpenAnnouncements={(c) => {
            setFocusedContestId(c.id);
            setActiveView('announcements');
          }}
          onOpenWinners={(c) => {
            setFocusedContestId(c.id);
            setActiveView('winners');
          }}
          onViewSubmissionsAndParticipants={() => {
            setActiveView('none');
            onJumpToSubmissionsTab?.();
          }}
          onViewParticipants={() => {
            setActiveView('none');
            (onJumpToParticipantsTab || onJumpToSubmissionsTab)?.();
          }}
          onToggleArchive={handleToggleArchive}
          onDeleteContest={handleDeleteContest}
        />
      )}

      {activeView === 'winners' && (
        <WinnersManagerView
          contests={contests}
          initialContestId={focusedContestId || currentActiveContest?.id}
          entries={entries}
          darkMode={darkMode}
          busy={busy}
          onSaveWinners={handleSaveWinners}
        />
      )}

      {activeView === 'announcements' && (
        <ContestAnnouncementsView
          contests={contests}
          initialContestId={focusedContestId || currentActiveContest?.id}
          darkMode={darkMode}
          busy={busy}
          onSaveAnnouncement={handleSaveAnnouncement}
        />
      )}

      {activeView === 'history' && (
        <ContestHistoryView
          contests={contests}
          darkMode={darkMode}
          busy={busy}
          onRestoreArchived={(c) => handleToggleArchive(c, false)}
          onOpenWinners={(c) => {
            setFocusedContestId(c.id);
            setActiveView('winners');
          }}
          onDeleteContest={handleDeleteContest}
        />
      )}

      {/* Modals */}
      {endModalTarget && (
        <EndCurrentContestModal
          contest={endModalTarget}
          entries={entries}
          darkMode={darkMode}
          busy={busy}
          onClose={() => setEndModalTarget(null)}
          onConfirmPublishEnd={handleConfirmEndContest}
        />
      )}

      {createEditModalOpen && (
        <CreateEditContestModal
          existingContest={editingContest}
          darkMode={darkMode}
          busy={busy}
          onClose={() => {
            setCreateEditModalOpen(false);
            setEditingContest(null);
          }}
          onSave={handleSaveCreateOrEdit}
        />
      )}
    </section>
  );
};
