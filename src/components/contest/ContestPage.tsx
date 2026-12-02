import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Copy, Share2, Trophy } from 'lucide-react';
import {
  subscribeToPublicManagedContests,
  type PublicManagedContestsSnapshot,
} from '../../services/advancedContestService';
import {
  fetchContestOverview,
  getCachedContestOverview,
  subscribeToContestOverview,
} from '../../services/contestClient';
import type { ContestPublicOverview } from '../../types/contest';
import { buildContestPageShareText } from '../../utils/contestHelpers';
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
import { ContestDetailsPage } from './ContestDetailsPage';
import { ContestSubmitModal } from './ContestSubmitModal';
import { ManagedContestPublicBanner } from './ManagedContestPublicBanner';

interface ContestPageProps {
  contestDetailId?: string | null;
  initialSection?: ContestSectionId | null;
  initialOpenSubmit?: boolean;
  sectionNonce?: number;
  submitNonce?: number;
  onBackHome: () => void;
  onBackToContests?: () => void;
  onOpenContestDetail?: (contestId: string) => void;
  onOpenCommunityPost: (slug: string) => void;
  onContestSubmitted?: () => void;
}

function readRequestedContestPeriod(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const params = new URLSearchParams(window.location.search);
  return params.get('month')?.trim() || params.get('period')?.trim() || undefined;
}

export const ContestPage: React.FC<ContestPageProps> = ({
  contestDetailId,
  initialSection,
  initialOpenSubmit = false,
  sectionNonce = 0,
  submitNonce = 0,
  onBackHome,
  onBackToContests,
  onOpenContestDetail,
  onOpenCommunityPost,
  onContestSubmitted,
}) => {
  const [publicSnapshot, setPublicSnapshot] = useState<PublicManagedContestsSnapshot | null>(null);
  const [managedLegacyEnded, setManagedLegacyEnded] = useState<boolean>(false);

  const requestedPeriod = readRequestedContestPeriod();
  const primaryActive =
    publicSnapshot?.primaryActiveContest || publicSnapshot?.activeContests?.[0] || null;
  const activeContestForView =
    requestedPeriod && primaryActive && requestedPeriod !== primaryActive.linkedMonthKey
      ? null
      : primaryActive;
  const targetPeriod = requestedPeriod || activeContestForView?.linkedMonthKey || undefined;

  const [overview, setOverview] = useState<ContestPublicOverview | null>(() =>
    getCachedContestOverview(targetPeriod)
  );
  const [loading, setLoading] = useState<boolean>(
    () => !getCachedContestOverview(targetPeriod)
  );
  const [error, setError] = useState('');
  const [submitModalOpen, setSubmitModalOpen] = useState(initialOpenSubmit);
  const [copiedContestUrl, setCopiedContestUrl] = useState(false);
  const [reportingEntry, setReportingEntry] = useState<CommunityReportTarget | null>(null);

  const shareOrigin =
    typeof window !== 'undefined'
      ? (window as unknown as { __COFFEENADU_SHARE_ORIGIN__?: string })
          .__COFFEENADU_SHARE_ORIGIN__ || window.location.origin
      : 'https://coffeenadu.in';

  useEffect(() => {
    const unsub = subscribeToPublicManagedContests((snap) => {
      setPublicSnapshot(snap);
      setManagedLegacyEnded(snap.isLegacyMonthlyEnded);
    });
    return () => unsub();
  }, []);

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const data = await fetchContestOverview(targetPeriod);
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'ಸ್ಪರ್ಧೆಯ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
      );
    } finally {
      setLoading(false);
    }
  }, [targetPeriod]);

  useEffect(() => {
    const unsub = subscribeToContestOverview((state) => {
      if (state.overview) {
        setOverview(state.overview);
      }
      setLoading(state.loading);
      setError(state.error);
    }, targetPeriod);

    const handleMutated = () => {
      void loadOverview();
    };
    window.addEventListener('coffeenadu:data-mutated', handleMutated);
    return () => {
      unsub();
      window.removeEventListener('coffeenadu:data-mutated', handleMutated);
    };
  }, [loadOverview, targetPeriod]);

  useEffect(() => {
    if (initialOpenSubmit || submitNonce > 0) {
      setSubmitModalOpen(true);
    }
  }, [initialOpenSubmit, submitNonce]);

  const resolvedSection =
    initialSection ||
    (typeof window !== 'undefined' ? parseContestHashSection(window.location.hash) : null);

  if (contestDetailId) {
    return (
      <ContestDetailsPage
        contestId={contestDetailId}
        initialSection={resolvedSection}
        sectionNonce={sectionNonce}
        onBackToContests={onBackToContests || onBackHome}
        onBackHome={onBackHome}
        onOpenContestDetail={onOpenContestDetail}
        onOpenCommunityPost={onOpenCommunityPost}
        onContestSubmitted={() => {
          void loadOverview();
          onContestSubmitted?.();
        }}
      />
    );
  }

  const activeMonth = overview?.activeMonth ?? null;
  const showCompleteContest =
    Boolean(requestedPeriod) ||
    Boolean(activeContestForView) ||
    !managedLegacyEnded;

  const handleCopyContestLink = async () => {
    try {
      await navigator.clipboard.writeText(`${shareOrigin}/contest`);
      setCopiedContestUrl(true);
      window.setTimeout(() => setCopiedContestUrl(false), 2500);
    } catch {
      // ignore clipboard fallback
    }
  };

  const handleShareContestWhatsApp = () => {
    const msg = activeContestForView
      ? `🏆 ${activeContestForView.contestName} — ₹${activeContestForView.totalPrizeAmountInr.toLocaleString('en-IN')} ಬಹುಮಾನ\nವಿವರಗಳು & ಲೈವ್ ಲೀಡರ್‌ಬೋರ್ಡ್ ನೋಡಿ:\n${shareOrigin}/contest`
      : buildContestPageShareText(activeMonth?.displayLabelKn);
    window.location.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const durationDays = activeContestForView
    ? computeContestDurationDays(activeContestForView.startsAtIso, activeContestForView.endsAtIso)
    : activeMonth?.durationDays;

  const modalMonthLabel =
    activeContestForView?.contestName ||
    (activeMonth ? `${activeMonth.displayLabelKn} (${activeMonth.displayLabelEn})` : '');

  const hasPreviousManagedContests = Boolean(
    publicSnapshot?.endedContests?.some((c) => c.id !== activeContestForView?.id)
  );
  const hasSecondaryOrUpcoming = Boolean(
    publicSnapshot &&
      (publicSnapshot.upcomingContests.length > 0 ||
        publicSnapshot.activeContests.some((c) => c.id !== activeContestForView?.id))
  );

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-slate-900">
      {/* Strictly Ad-Free Dedicated Contest Top Utility Strip */}
      <div className="border-b border-emerald-900/15 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-bold text-emerald-900 transition hover:text-emerald-700 sm:text-sm cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ (Coffeenadu Home)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyContestLink}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {copiedContestUrl ? 'ಲಿಂಕ್ ಕಾಪಿ ಆಗಿದೆ' : 'coffeenadu.in/contest'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleShareContestWhatsApp}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#168A45] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#127239] cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share Contest</span>
            </button>
          </div>
        </div>
      </div>

      {showCompleteContest ? (
        <>
          <CompleteContestView
            contest={activeContestForView}
            overview={overview}
            participationAllowed={
              activeContestForView ? activeContestForView.status === 'active' : undefined
            }
            loading={loading}
            error={error}
            initialSection={resolvedSection}
            sectionNonce={sectionNonce}
            routeBasePath="/contest"
            previousArchiveSlot={
              hasPreviousManagedContests ? (
                <ManagedContestPublicBanner
                  variant="page"
                  sections={['previous']}
                  excludeContestIds={activeContestForView ? [activeContestForView.id] : []}
                  onOpenContestDetail={onOpenContestDetail}
                />
              ) : undefined
            }
            onOpenSubmitModal={() => setSubmitModalOpen(true)}
            onOpenCommunityPost={onOpenCommunityPost}
            onReportEntry={(target) => setReportingEntry(target)}
            onRetryLoad={() => void loadOverview()}
          />

          {hasSecondaryOrUpcoming && (
            <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-6">
              <ManagedContestPublicBanner
                variant="page"
                sections={['active', 'upcoming']}
                excludeContestIds={activeContestForView ? [activeContestForView.id] : []}
                onOpenContestDetail={onOpenContestDetail}
              />
            </div>
          )}
        </>
      ) : (
        <>
          <header
            data-testid="contests-listing-header"
            className="border-b border-emerald-950/20 bg-gradient-to-r from-[#0B2D1F] via-[#103D2B] to-[#0F3928] text-white"
          >
            <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 space-y-2.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-amber-300">
                <Trophy className="h-4 w-4" />
                <span>COFFEENADU NEWS CONTESTS</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white">
                🏆 ಸ್ಪರ್ಧೆಗಳು (Contests)
              </h1>
              <p className="max-w-2xl text-sm sm:text-base text-emerald-50/90">
                ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸುದ್ದಿ ಸ್ಪರ್ಧೆಗಳು — ಪ್ರಸ್ತುತ, ಮುಂಬರುವ ಮತ್ತು ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳ ಸಂಪೂರ್ಣ ವಿವರಗಳು ಹಾಗೂ ವಿಜೇತರ ಪಟ್ಟಿ.
              </p>
              <div
                data-testid="no-active-contest-notice"
                className="mt-3 inline-flex items-center gap-2 rounded-lg border border-amber-300/40 bg-amber-400/15 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-100"
              >
                <span>
                  ಪ್ರಸ್ತುತ ಯಾವುದೇ ಸಕ್ರಿಯ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿಲ್ಲ. ಮುಂಬರುವ ಅಥವಾ ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳ ವಿವರಗಳನ್ನು ಕೆಳಗೆ ನೋಡಿ.
                </span>
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
            <ManagedContestPublicBanner
              variant="page"
              onOpenContestDetail={onOpenContestDetail}
            />
          </main>
        </>
      )}

      <ContestSubmitModal
        isOpen={submitModalOpen}
        monthLabel={modalMonthLabel}
        isMonthOpen={
          activeContestForView
            ? activeContestForView.status === 'active'
            : activeMonth
            ? activeMonth.isAcceptingEntries
            : true
        }
        contestName={activeContestForView?.contestName}
        contestCategory={activeContestForView?.category}
        durationDays={durationDays}
        totalPrizeInr={activeContestForView?.totalPrizeAmountInr ?? activeMonth?.totalBudgetInr}
        maxSubmissionsPerUser={activeContestForView?.maxSubmissionsPerUser}
        submissionGuidelines={activeContestForView?.submissionGuidelines}
        onClose={() => setSubmitModalOpen(false)}
        onSubmitted={() => {
          void loadOverview();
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
