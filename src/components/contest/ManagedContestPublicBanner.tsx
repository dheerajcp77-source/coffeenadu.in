import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Eye,
  Info,
  Lock,
  PenSquare,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  subscribeToPublicManagedContests,
  type PublicManagedContestsSnapshot,
} from '../../services/advancedContestService';
import type { AdvancedContestRecord } from '../../types/advancedContest';
import {
  CONTEST_NOT_STARTED_MESSAGE_KN,
  LEGACY_MONTHLY_CONTEST_ID,
  PREVIOUS_CONTESTS_HEADING_EN,
  PREVIOUS_CONTESTS_HEADING_KN,
  PUBLIC_CONTEST_ACTIVE_HEADING_KN,
  PUBLIC_CONTEST_ENDED_HEADING_KN,
  PUBLIC_CONTEST_UPCOMING_HEADING_KN,
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  formatWinnerLineKannada,
} from '../../utils/advancedContestHelpers';

import type { ContestSectionId } from '../../utils/navigationHelpers';

interface ManagedContestPublicBannerProps {
  variant: 'homepage' | 'page';
  excludeContestIds?: string[];
  sections?: Array<'active' | 'upcoming' | 'previous'>;
  onParticipateClick?: () => void;
  onNavigateContest?: (options?: {
    contestId?: string;
    section?: ContestSectionId;
    openSubmit?: boolean;
  }) => void;
  onOpenContestDetail?: (contestId: string) => void;
  onSnapshotChange?: (snapshot: PublicManagedContestsSnapshot) => void;
}

function formatDateKn(iso: string): string {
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
    return iso.slice(0, 10);
  }
}

function formatDateRangeShort(startsAtIso: string, endsAtIso: string): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    return `${fmt.format(new Date(startsAtIso))} – ${fmt.format(new Date(endsAtIso))}`;
  } catch {
    return `${startsAtIso.slice(0, 10)} – ${endsAtIso.slice(0, 10)}`;
  }
}

export const ManagedContestPublicBanner: React.FC<ManagedContestPublicBannerProps> = ({
  variant,
  excludeContestIds = [],
  sections = ['active', 'upcoming', 'previous'],
  onNavigateContest,
  onOpenContestDetail,
  onSnapshotChange,
}) => {
  const [snapshot, setSnapshot] = useState<PublicManagedContestsSnapshot | null>(null);
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  onSnapshotChangeRef.current = onSnapshotChange;

  useEffect(() => {
    const unsub = subscribeToPublicManagedContests((next) => {
      setSnapshot(next);
      onSnapshotChangeRef.current?.(next);
    });
    return () => unsub();
  }, []);

  if (!snapshot) return null;

  const excludedSet = new Set(excludeContestIds);
  const showActiveSection = sections.includes('active');
  const showUpcomingSection = sections.includes('upcoming');
  const showPreviousSection = sections.includes('previous');

  const openDetail = (contestId: string, section?: ContestSectionId) => {
    if (section && onNavigateContest) {
      onNavigateContest({ contestId, section });
      return;
    }
    if (onOpenContestDetail && !section) {
      onOpenContestDetail(contestId);
    } else if (onNavigateContest) {
      onNavigateContest({ contestId, section });
    }
  };

  const upcomingContests = showUpcomingSection
    ? snapshot.upcomingContests.filter((c) => !excludedSet.has(c.id))
    : [];
  const extraActiveContests = showActiveSection
    ? snapshot.activeContests.filter(
        (c) => c.id !== LEGACY_MONTHLY_CONTEST_ID && !excludedSet.has(c.id)
      )
    : [];
  const legacyActiveAnnouncement =
    showActiveSection && !excludedSet.has(LEGACY_MONTHLY_CONTEST_ID)
      ? snapshot.activeContests.find(
          (c) => c.id === LEGACY_MONTHLY_CONTEST_ID && c.customAnnouncement.trim().length > 0
        )
      : undefined;
  const previousContests = showPreviousSection
    ? snapshot.endedContests.filter((c) => !excludedSet.has(c.id))
    : [];
  const hasCurrentOrUpcoming =
    extraActiveContests.length > 0 ||
    upcomingContests.length > 0 ||
    !snapshot.isLegacyMonthlyEnded;

  const hasAnythingToShow =
    previousContests.length > 0 ||
    upcomingContests.length > 0 ||
    extraActiveContests.length > 0 ||
    Boolean(legacyActiveAnnouncement);

  if (!hasAnythingToShow) return null;

  const renderActiveCard = (contest: AdvancedContestRecord) => (
    <div
      key={contest.id}
      data-testid={`public-active-contest-${contest.id}`}
      className="overflow-hidden rounded-xl border border-[#1E3A8A]/40 bg-gradient-to-br from-[#0F172A] via-[#172554] to-[#1E3A8A] p-5 sm:p-6 text-white shadow-sm space-y-4"
    >
      {contest.bannerImageUrl && (
        <img
          src={contest.bannerImageUrl}
          alt={contest.contestName}
          className="h-44 w-full rounded-lg object-cover border border-white/15"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-emerald-200 uppercase">
              <CheckCircle2 className="h-3.5 w-3.5" />
              ACTIVE
            </span>
            <span className="rounded-md bg-[#2563EB]/30 border border-[#60A5FA]/50 px-2.5 py-0.5 text-[#DBEAFE]">
              ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')} ಬಹುಮಾನ
            </span>
            <span className="text-slate-200/85">{contest.category}</span>
          </div>
          <h3 className="font-serif text-xl sm:text-2xl font-extrabold text-white">
            {PUBLIC_CONTEST_ACTIVE_HEADING_KN}
          </h3>
          <p className="text-base sm:text-lg font-bold text-[#93C5FD]">{contest.contestName}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid={`view-contest-details-${contest.id}`}
            onClick={() => openDetail(contest.id)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-white/20 cursor-pointer"
          >
            <span>View Contest</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            data-testid={`participate-contest-btn-${contest.id}`}
            onClick={() => openDetail(contest.id)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#1D4ED8] cursor-pointer shadow-sm"
          >
            <PenSquare className="h-4 w-4" />
            <span>ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿ (Participate)</span>
          </button>

          {variant === 'homepage' && onNavigateContest && (
            <>
              <button
                type="button"
                onClick={() => openDetail(contest.id, 'leaderboard')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                <Trophy className="h-3.5 w-3.5 text-[#60A5FA]" />
                <span>Live Leaderboard</span>
              </button>
              <button
                type="button"
                onClick={() => openDetail(contest.id, 'rules')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/15 cursor-pointer"
              >
                <span>Rules &amp; Guidelines</span>
              </button>
            </>
          )}
        </div>
      </div>

      {contest.description && (
        <p className="text-sm leading-relaxed text-slate-200/90 whitespace-pre-line">
          {contest.description}
        </p>
      )}

      {contest.customAnnouncement && (
        <div className="rounded-lg border border-[#60A5FA]/40 bg-[#2563EB]/20 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#DBEAFE]">
          📢 {contest.customAnnouncement}
        </div>
      )}

      {/* Prizes strip */}
      <div className="grid grid-cols-3 gap-2 sm:max-w-lg text-center">
        <div className="rounded-lg bg-white/10 border border-[#60A5FA]/35 px-2 py-2">
          <div className="text-[11px] font-bold text-[#93C5FD]">🥇 ಪ್ರಥಮ</div>
          <div className="text-sm font-extrabold tabular-nums">
            ₹{contest.firstPrizeAmountInr.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-lg bg-white/10 border border-white/15 px-2 py-2">
          <div className="text-[11px] font-bold text-slate-200">🥈 ದ್ವಿತೀಯ</div>
          <div className="text-sm font-extrabold tabular-nums">
            ₹{contest.secondPrizeAmountInr.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-lg bg-white/10 border border-white/15 px-2 py-2">
          <div className="text-[11px] font-bold text-slate-200">🥉 ತೃತೀಯ</div>
          <div className="text-sm font-extrabold tabular-nums">
            ₹{contest.thirdPrizeAmountInr.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-200/90">
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3.5 w-3.5 text-[#60A5FA]" />
          ಆರಂಭ: {formatDateKn(contest.startsAtIso)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3.5 w-3.5 text-[#60A5FA]" />
          ಅಂತ್ಯ: {formatDateKn(contest.endsAtIso)}
        </span>
        {contest.contactInfo && (
          <span className="inline-flex items-center gap-1">
            <Info className="h-3.5 w-3.5 text-[#60A5FA]" />
            {contest.contactInfo}
          </span>
        )}
      </div>

      {variant === 'page' && (contest.rulesAndConditions || contest.submissionGuidelines) && (
        <div className="grid gap-3 sm:grid-cols-2 text-xs text-slate-200/90 pt-2 border-t border-white/15">
          {contest.rulesAndConditions && (
            <div className="whitespace-pre-line">
              <strong className="block text-[#93C5FD] mb-1">ನಿಯಮಗಳು:</strong>
              {contest.rulesAndConditions}
            </div>
          )}
          {contest.submissionGuidelines && (
            <div className="whitespace-pre-line">
              <strong className="block text-[#93C5FD] mb-1">ಭಾಗವಹಿಸುವ ವಿಧಾನ:</strong>
              {contest.submissionGuidelines}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const renderUpcomingCard = (contest: AdvancedContestRecord) => (
    <div
      key={contest.id}
      data-testid={`public-upcoming-contest-${contest.id}`}
      className="overflow-hidden rounded-xl border border-[#BFDBFE] bg-gradient-to-br from-[#EFF6FF] via-white to-[#DBEAFE]/50 p-5 sm:p-6 text-[#0F172A] shadow-sm space-y-3"
    >
      {contest.bannerImageUrl && (
        <img
          src={contest.bannerImageUrl}
          alt={contest.contestName}
          className="h-40 w-full rounded-lg object-cover border border-[#BFDBFE]"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2.5 py-0.5 text-[11px] font-extrabold uppercase text-white">
              <Sparkles className="h-3 w-3" />
              UPCOMING
            </span>
            <span className="rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-0.5 text-xs font-extrabold text-[#2563EB]">
              ಒಟ್ಟು ಬಹುಮಾನ: ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
            </span>
            <span className="text-xs font-semibold text-slate-600">{contest.category}</span>
          </div>
          <h3 className="font-serif text-xl sm:text-2xl font-extrabold text-[#0F172A]">
            {PUBLIC_CONTEST_UPCOMING_HEADING_KN}
          </h3>
          <p className="text-base font-bold text-[#0F172A]">{contest.contestName}</p>
        </div>

        <button
          type="button"
          data-testid={`view-contest-details-${contest.id}`}
          onClick={() => openDetail(contest.id)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-white px-4 py-2 text-xs font-bold text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
        >
          <span>View Details</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {contest.description && (
        <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
          {contest.description}
        </p>
      )}

      <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 flex items-start gap-2 text-xs font-bold text-[#0F172A]">
        <Lock className="h-4 w-4 shrink-0 text-[#2563EB] mt-0.5" />
        <span>{CONTEST_NOT_STARTED_MESSAGE_KN}</span>
      </div>

      {contest.customAnnouncement && (
        <div className="rounded-lg border border-[#BFDBFE] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#0F172A]">
          📢 {contest.customAnnouncement}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-semibold text-slate-700">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 text-[#2563EB]" />
          ಆರಂಭ: {formatDateKn(contest.startsAtIso)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 text-[#3B82F6]" />
          ಅಂತ್ಯ: {formatDateKn(contest.endsAtIso)}
        </span>
      </div>

      {variant === 'page' && contest.rulesAndConditions && (
        <div className="rounded-lg border border-slate-200 bg-white/80 p-3 text-xs text-slate-700 whitespace-pre-line">
          <strong className="block text-[#0F172A] mb-1">ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು:</strong>
          {contest.rulesAndConditions}
        </div>
      )}
    </div>
  );

  const renderEndedCard = (contest: AdvancedContestRecord, compactOnHomepage: boolean) => (
    <div
      key={contest.id}
      data-testid={`public-ended-contest-${contest.id}`}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white p-5 text-[#0F172A] shadow-xs space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
              COMPLETED
            </span>
            <span className="rounded-md bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-0.5 text-xs font-extrabold text-[#2563EB]">
              ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
            </span>
            <span className="text-xs font-semibold text-slate-600">{contest.category}</span>
          </div>
          <h4 className="font-serif text-lg sm:text-xl font-extrabold text-[#0F172A]">
            {contest.contestName}
          </h4>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>{formatDateRangeShort(contest.startsAtIso, contest.endsAtIso)}</span>
          </p>
        </div>

        <button
          type="button"
          data-testid={`view-contest-details-${contest.id}`}
          onClick={() => openDetail(contest.id)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
        >
          <Award className="h-4 w-4 text-[#DBEAFE]" />
          <span>View Details &amp; Winners</span>
        </button>
      </div>

      {!compactOnHomepage && contest.endAnnouncementPublished && contest.endAnnouncementKn && (
        <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5 text-xs sm:text-sm leading-relaxed font-medium text-slate-800 whitespace-pre-line">
          <span className="block text-[11px] font-extrabold uppercase text-rose-800 mb-1">
            {PUBLIC_CONTEST_ENDED_HEADING_KN}
          </span>
          {contest.endAnnouncementKn}
        </div>
      )}

      {contest.winnersPublished && contest.winners.length > 0 && (
        <div
          data-testid={`public-winners-block-${contest.id}`}
          className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 sm:p-4 space-y-2.5"
        >
          <h5 className="font-serif text-sm sm:text-base font-extrabold text-[#0F172A]">
            {PUBLIC_WINNERS_HEADING_KN}
          </h5>
          <ul className="space-y-1.5 text-xs sm:text-sm font-bold text-[#0F172A]">
            {contest.winners.slice(0, compactOnHomepage ? 3 : 10).map((winner) => {
              const hasViews = typeof winner.views === 'number' && Number.isFinite(winner.views);
              return (
                <li
                  key={winner.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-white px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div>{formatWinnerLineKannada(winner, { includeViews: false })}</div>
                    {winner.description && !compactOnHomepage && (
                      <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                        {winner.description}
                      </p>
                    )}
                  </div>
                  {hasViews && (
                    <span
                      data-testid={`winner-views-badge-${winner.id}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-[#2563EB]"
                    >
                      <Eye className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                      <span>{Math.max(0, Math.round(winner.views!)).toLocaleString('en-IN')} ವೀಕ್ಷಣೆಗಳು</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {!compactOnHomepage && (
            <p className="pt-0.5 text-xs font-bold text-[#2563EB]">
              {PUBLIC_WINNERS_THANKYOU_KN}
            </p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6" data-testid="managed-contest-public-banner">
      {/* 1. Active Contests First */}
      {legacyActiveAnnouncement && (
        <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-sm font-bold text-[#0F172A] flex items-start gap-2.5">
          <Trophy className="h-4 w-4 shrink-0 text-[#2563EB] mt-0.5" />
          <span className="whitespace-pre-line">{legacyActiveAnnouncement.customAnnouncement}</span>
        </div>
      )}

      {extraActiveContests.length > 0 && (
        <section className="space-y-4" data-testid="active-contests-section">
          {extraActiveContests.map(renderActiveCard)}
        </section>
      )}

      {/* 2. Upcoming Contests Second */}
      {upcomingContests.length > 0 && (
        <section className="space-y-4" data-testid="upcoming-contests-section">
          {upcomingContests.map(renderUpcomingCard)}
        </section>
      )}

      {/* 3. Previous Contests / ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳು (Always Separate & After Active/Upcoming) */}
      {previousContests.length > 0 && (
        <section
          className="space-y-4 pt-2 border-t border-slate-200/80"
          data-testid="previous-contests-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                Completed Contest Archive
              </p>
              <h3 className="font-serif text-lg sm:text-xl font-extrabold text-slate-900">
                🏁 {PREVIOUS_CONTESTS_HEADING_KN} ({PREVIOUS_CONTESTS_HEADING_EN})
              </h3>
            </div>
            <span className="rounded-md bg-slate-200/80 px-2.5 py-1 text-xs font-bold text-slate-700">
              {previousContests.length} Completed
            </span>
          </div>

          <div
            className={
              variant === 'homepage' && hasCurrentOrUpcoming
                ? 'grid gap-4 md:grid-cols-2'
                : 'space-y-4'
            }
          >
            {previousContests.map((contest) =>
              renderEndedCard(contest, variant === 'homepage' && hasCurrentOrUpcoming)
            )}
          </div>
        </section>
      )}
    </div>
  );
};
