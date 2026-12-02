import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  RefreshCw,
  Share2,
} from 'lucide-react';
import {
  fetchPublicManagedContestDetail,
  fetchPublicManagedContests,
  subscribeToPublicManagedContests,
} from '../../services/advancedContestService';
import {
  fetchContestOverview,
  getCachedContestOverview,
  subscribeToContestOverview,
} from '../../services/contestClient';
import type {
  AdvancedContestFinalLeaderboardRow,
  AdvancedContestRecord,
} from '../../types/advancedContest';
import type { ContestPublicOverview } from '../../types/contest';
import { CONTEST_NOT_STARTED_MESSAGE_KN } from '../../utils/advancedContestHelpers';
import { computeContestDurationDays } from '../../utils/contestPresentation';
import {
  parseContestHashSection,
  type ContestSectionId,
} from '../../utils/navigationHelpers';
import {
  CommunityReportModal,
  type CommunityReportTarget,
} from '../community/CommunityModals';
import { CompleteContestView } from './CompleteContestView';
import { ContestSubmitModal } from './ContestSubmitModal';
import { ManagedContestPublicBanner } from './ManagedContestPublicBanner';

interface ContestDetailsPageProps {
  contestId: string;
  initialSection?: ContestSectionId | null;
  sectionNonce?: number;
  onBackToContests: () => void;
  onBackHome: () => void;
  onOpenContestDetail?: (contestId: string) => void;
  onOpenCommunityPost: (slug: string) => void;
  onContestSubmitted?: () => void;
}

export const ContestDetailsPage: React.FC<ContestDetailsPageProps> = ({
  contestId,
  initialSection = null,
  sectionNonce = 0,
  onBackToContests,
  onBackHome,
  onOpenContestDetail,
  onOpenCommunityPost,
  onContestSubmitted,
}) => {
  const [contest, setContest] = useState<AdvancedContestRecord | null>(null);
  const [rankings, setRankings] = useState<AdvancedContestFinalLeaderboardRow[]>([]);
  const [isFrozenSnapshot, setIsFrozenSnapshot] = useState<boolean>(false);
  const [participationAllowed, setParticipationAllowed] = useState<boolean>(false);
  const [notStartedMsg, setNotStartedMsg] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [submitModalOpen, setSubmitModalOpen] = useState<boolean>(false);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [overview, setOverview] = useState<ContestPublicOverview | null>(null);
  const [reportingEntry, setReportingEntry] = useState<CommunityReportTarget | null>(null);
  const [hasPreviousManagedContests, setHasPreviousManagedContests] = useState<boolean>(false);

  const shareOrigin =
    typeof window !== 'undefined'
      ? (window as unknown as { __COFFEENADU_SHARE_ORIGIN__?: string })
          .__COFFEENADU_SHARE_ORIGIN__ || window.location.origin
      : 'https://coffeenadu.in';

  const loadDetail = useCallback(async () => {
    setError('');
    try {
      const detail = await fetchPublicManagedContestDetail(contestId);
      setContest(detail.contest);
      setRankings(Array.isArray(detail.rankings) ? detail.rankings : []);
      setIsFrozenSnapshot(Boolean(detail.isFrozenSnapshot));
      setParticipationAllowed(Boolean(detail.participationAllowed));
      setNotStartedMsg(detail.notStartedMessageKn || '');
      if (detail.contest?.linkedMonthKey) {
        const cached = getCachedContestOverview(detail.contest.linkedMonthKey);
        if (cached) setOverview(cached);
        void fetchContestOverview(detail.contest.linkedMonthKey)
          .then((ov) => setOverview(ov))
          .catch(() => {});
      }
    } catch (err) {
      // Fallback gracefully from public list cache if detail endpoint missed
      try {
        const listSnap = await fetchPublicManagedContests();
        const found = listSnap.contests.find((c) => c.id === contestId);
        if (found) {
          setContest(found);
          setRankings(found.finalLeaderboardSnapshot || []);
          setIsFrozenSnapshot(found.status === 'ended');
          setParticipationAllowed(found.status === 'active');
          setNotStartedMsg(found.status === 'upcoming' ? CONTEST_NOT_STARTED_MESSAGE_KN : '');
          setLoading(false);
          return;
        }
      } catch {
        // ignore secondary fallback error
      }
      setError(err instanceof Error ? err.message : 'Contest not found.');
    } finally {
      setLoading(false);
    }
  }, [contestId]);

  useEffect(() => {
    setLoading(true);
    setOverview(null);
    void loadDetail();
    const onMutated = () => void loadDetail();
    window.addEventListener('coffeenadu:managed-contests-updated', onMutated);
    window.addEventListener('coffeenadu:data-mutated', onMutated);
    return () => {
      window.removeEventListener('coffeenadu:managed-contests-updated', onMutated);
      window.removeEventListener('coffeenadu:data-mutated', onMutated);
    };
  }, [loadDetail]);

  const linkedMonthKey = contest?.linkedMonthKey?.trim() || '';
  useEffect(() => {
    if (!linkedMonthKey) return;
    const unsub = subscribeToContestOverview((state) => {
      if (state.overview) {
        setOverview(state.overview);
      }
    }, linkedMonthKey);
    return () => unsub();
  }, [linkedMonthKey]);

  useEffect(() => {
    const unsub = subscribeToPublicManagedContests((snap) => {
      setHasPreviousManagedContests(
        snap.endedContests.some((c) => c.id !== contestId)
      );
    });
    return () => unsub();
  }, [contestId]);

  const detailUrl = `${shareOrigin}/contest/${encodeURIComponent(contestId)}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(detailUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareWhatsApp = () => {
    if (!contest) return;
    const text = `🏆 ${contest.contestName} — ₹${contest.totalPrizeAmountInr.toLocaleString('en-IN')} ಬಹುಮಾನ\nವಿವರಗಳು & ಲೈವ್ ಲೀಡರ್‌ಬೋರ್ಡ್ ನೋಡಿ:\n${detailUrl}`;
    window.location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  if (loading && !contest) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] px-4 py-10">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-44 animate-pulse rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (!contest) {
    return (
      <div
        className="min-h-screen bg-[#F6F8F6] px-4 py-16 text-center"
        data-testid="contest-detail-not-found"
      >
        <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-sm space-y-4">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="font-serif text-xl font-bold text-slate-900">
            ಸ್ಪರ್ಧೆ ಕಂಡುಬಂದಿಲ್ಲ (Contest Not Found)
          </h1>
          <p className="text-sm text-slate-600">
            {error || 'ಈ ಸ್ಪರ್ಧೆಯನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ ಅಥವಾ ಇನ್ನೂ ಸಾರ್ವಜನಿಕವಾಗಿ ಪ್ರಕಟಿಸಿಲ್ಲ.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onBackToContests}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F3928] px-4 py-2 text-sm font-bold text-white hover:bg-[#144B35] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>ಎಲ್ಲಾ ಸ್ಪರ್ಧೆಗಳು (All Contests)</span>
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              ಮುಖಪುಟ (Home)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const resolvedInitialSection =
    initialSection ||
    (typeof window !== 'undefined' ? parseContestHashSection(window.location.hash) : null);
  const durationDays = computeContestDurationDays(contest.startsAtIso, contest.endsAtIso);
  const isActive = contest.status === 'active';

  return (
    <div
      className="min-h-screen bg-[#F6F8F6] text-slate-900"
      data-testid={`contest-details-page-${contest.id}`}
    >
      {/* Top Navigation Bar */}
      <div className="border-b border-emerald-900/15 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid="back-to-all-contests-btn"
              onClick={onBackToContests}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-bold text-emerald-900 transition hover:text-emerald-700 sm:text-sm cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>ಎಲ್ಲಾ ಸ್ಪರ್ಧೆಗಳು (All Contests)</span>
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Home
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedUrl ? 'ಕಾಪಿ ಆಗಿದೆ' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#168A45] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#127239] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>
      </div>

      <CompleteContestView
        contest={contest}
        overview={overview}
        fallbackRankings={rankings}
        isFrozenSnapshot={isFrozenSnapshot}
        participationAllowed={participationAllowed}
        notStartedMessageKn={notStartedMsg}
        loading={loading}
        error={error}
        initialSection={resolvedInitialSection}
        sectionNonce={sectionNonce}
        routeBasePath={`/contest/${encodeURIComponent(contest.id)}`}
        previousArchiveSlot={
          hasPreviousManagedContests ? (
            <ManagedContestPublicBanner
              variant="page"
              sections={['previous']}
              excludeContestIds={[contest.id]}
              onOpenContestDetail={onOpenContestDetail}
            />
          ) : undefined
        }
        onOpenSubmitModal={() => setSubmitModalOpen(true)}
        onOpenCommunityPost={onOpenCommunityPost}
        onReportEntry={(target) => setReportingEntry(target)}
        onRetryLoad={() => void loadDetail()}
      />

      <ContestSubmitModal
        isOpen={submitModalOpen}
        monthLabel={contest.contestName}
        isMonthOpen={isActive && participationAllowed}
        contestName={contest.contestName}
        contestCategory={contest.category}
        durationDays={durationDays}
        totalPrizeInr={contest.totalPrizeAmountInr}
        maxSubmissionsPerUser={contest.maxSubmissionsPerUser}
        submissionGuidelines={contest.submissionGuidelines}
        onClose={() => setSubmitModalOpen(false)}
        onSubmitted={() => {
          void loadDetail();
          onContestSubmitted?.();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('coffeenadu:data-mutated'));
          }
        }}
        onOpenArticle={onOpenCommunityPost}
      />

      <CommunityReportModal
        post={reportingEntry}
        onClose={() => setReportingEntry(null)}
      />
    </div>
  );
};
