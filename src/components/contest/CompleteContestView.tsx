import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  ExternalLink,
  FileText,
  Flag,
  HelpCircle,
  Info,
  ListChecks,
  Lock,
  MapPin,
  PenSquare,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import malnadBannerImg from '../../assets/images/malnad_contest_banner_1795833076071.jpg';
import type {
  AdvancedContestFinalLeaderboardRow,
  AdvancedContestRecord,
} from '../../types/advancedContest';
import type {
  ContestPublicOverview,
  ContestUserLeaderboardEntry,
  PublicContestEntry,
} from '../../types/contest';
import {
  CONTEST_NOT_STARTED_MESSAGE_KN,
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  WINNER_PLACE_LABELS,
} from '../../utils/advancedContestHelpers';
import {
  CONTEST_KANNADA_HEADING,
  CONTEST_KANNADA_SUBTITLE,
  CONTEST_OFFICIAL_NAME,
  buildContestArticleShareText,
  buildContestPageShareText,
  computeCountdownParts,
  createDefaultContestEditableContent,
  createDefaultContestPrizes,
} from '../../utils/contestHelpers';
import {
  buildPrizeTiersFromManagedContest,
  deriveContestDurationMeta,
  formatIstDateRangeLabel,
  formatIstMonthYearLabel,
  mapSnapshotRowsToUserLeaderboard,
  parseMultilineTextItems,
} from '../../utils/contestPresentation';
import type { ContestSectionId } from '../../utils/navigationHelpers';
import type { CommunityReportTarget } from '../community/CommunityModals';

interface CompleteContestViewProps {
  contest?: AdvancedContestRecord | null;
  overview: ContestPublicOverview | null;
  fallbackRankings?: AdvancedContestFinalLeaderboardRow[];
  isFrozenSnapshot?: boolean;
  participationAllowed?: boolean;
  notStartedMessageKn?: string;
  loading?: boolean;
  error?: string;
  initialSection?: ContestSectionId | null;
  sectionNonce?: number;
  previewMode?: boolean;
  routeBasePath?: string;
  previousArchiveSlot?: React.ReactNode;
  onOpenSubmitModal: () => void;
  onOpenCommunityPost: (slug: string) => void;
  onReportEntry?: (target: CommunityReportTarget) => void;
  onRetryLoad?: () => void;
}

const DEFAULT_PRIZES = createDefaultContestPrizes();

function formatDateKn(iso: string): string {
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

function formatDateTimeIst(iso: string): string {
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

type CompleteContestShortcutId =
  | ContestSectionId
  | 'overview'
  | 'how-to-participate'
  | 'submit-news'
  | 'participants';

export const CompleteContestView: React.FC<CompleteContestViewProps> = ({
  contest = null,
  overview,
  fallbackRankings = [],
  isFrozenSnapshot = false,
  participationAllowed,
  notStartedMessageKn,
  loading = false,
  error = '',
  initialSection = null,
  sectionNonce = 0,
  previewMode = false,
  routeBasePath = '/contest',
  previousArchiveSlot,
  onOpenSubmitModal,
  onOpenCommunityPost,
  onReportEntry,
  onRetryLoad,
}) => {
  const [leaderboardView, setLeaderboardView] = useState<'users' | 'articles'>('users');
  const [expandedParticipantKey, setExpandedParticipantKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [activeShortcut, setActiveShortcut] = useState<CompleteContestShortcutId>('overview');
  const [previewSubmitNotice, setPreviewSubmitNotice] = useState(false);

  const activeMonth = overview?.activeMonth ?? null;
  const content = overview?.contentConfig || createDefaultContestEditableContent();

  const isManaged = Boolean(contest);
  const status = contest
    ? contest.status
    : activeMonth?.status === 'closed' || activeMonth?.status === 'finalized'
    ? 'ended'
    : 'active';
  const isActive = status === 'active';
  const isUpcoming = status === 'upcoming';
  const isEnded = status === 'ended';

  const startsAtIso = contest?.startsAtIso || activeMonth?.startsAtIso || '';
  const endsAtIso = contest?.endsAtIso || activeMonth?.endsAtIso || '';

  const durationMeta = useMemo(
    () =>
      deriveContestDurationMeta({
        category: contest?.category || activeMonth?.displayLabelEn,
        contestName: contest?.contestName || activeMonth?.displayLabelKn,
        contestNameEn: contest?.contestNameEn || content.mainHeadingEn,
        startsAtIso,
        endsAtIso,
        durationDays: contest ? undefined : activeMonth?.durationDays,
      }),
    [
      contest,
      activeMonth?.displayLabelEn,
      activeMonth?.displayLabelKn,
      content.mainHeadingEn,
      activeMonth?.durationDays,
      startsAtIso,
      endsAtIso,
    ]
  );

  // Countdown target: endsAtIso when active/ended, startsAtIso when upcoming
  const countdownTargetIso = isUpcoming ? startsAtIso : endsAtIso;
  const [countdown, setCountdown] = useState(() =>
    countdownTargetIso ? computeCountdownParts(countdownTargetIso) : null
  );

  useEffect(() => {
    if (!countdownTargetIso) {
      setCountdown(null);
      return;
    }
    setCountdown(computeCountdownParts(countdownTargetIso));
    const timer = window.setInterval(() => {
      setCountdown(computeCountdownParts(countdownTargetIso));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdownTargetIso]);

  // Strict Contest-ID / Period Isolation: only use `overview` leaderboard & entries when `overview.activeMonth`
  // matches `contest.linkedMonthKey` (never mix another contest's data into this contest).
  const overviewMatchesContest = useMemo(() => {
    if (!overview?.activeMonth) return false;
    if (!contest) return true;
    const key = (contest.linkedMonthKey || contest.id).trim();
    return (
      overview.activeMonth.monthKey === key ||
      overview.activeMonth.periodId === key
    );
  }, [contest, overview]);

  const userLeaderboard: ContestUserLeaderboardEntry[] = useMemo(() => {
    if (isUpcoming) return [];
    if (isEnded && contest?.finalLeaderboardSnapshot && contest.finalLeaderboardSnapshot.length > 0) {
      return mapSnapshotRowsToUserLeaderboard(contest.finalLeaderboardSnapshot, contest);
    }
    const liveRows = overview?.userLeaderboard || [];
    if (overviewMatchesContest && liveRows.length > 0) {
      return liveRows;
    }
    if (contest && fallbackRankings.length > 0) {
      return mapSnapshotRowsToUserLeaderboard(fallbackRankings, contest);
    }
    return overviewMatchesContest ? liveRows : [];
  }, [isUpcoming, isEnded, contest, overviewMatchesContest, overview, fallbackRankings]);

  const allEntries: PublicContestEntry[] = useMemo(() => {
    if (isUpcoming) return [];
    if (overviewMatchesContest && overview) {
      return overview.allEligibleEntries || [];
    }
    return [];
  }, [isUpcoming, overviewMatchesContest, overview]);

  const topViewLeaders: PublicContestEntry[] = useMemo(() => {
    if (isUpcoming) return [];
    if (overviewMatchesContest && overview) {
      return overview.topThree || (overview.topFour || []).slice(0, 3);
    }
    return [];
  }, [isUpcoming, overviewMatchesContest, overview]);

  const prizes = useMemo(() => {
    if (contest) {
      return buildPrizeTiersFromManagedContest(contest);
    }
    return (activeMonth?.prizes || DEFAULT_PRIZES).slice(0, 4);
  }, [contest, activeMonth]);

  const totalBudget = contest
    ? contest.totalPrizeAmountInr
    : activeMonth?.totalBudgetInr ?? prizes.reduce((s, p) => s + p.amountInr, 0);

  const qualityPrize = prizes.find((p) => p.type === 'quality') || prizes[3] || null;
  const qualityWinner = overviewMatchesContest
    ? overview?.fourthQualityWinner ?? overview?.fifthQualityWinner ?? null
    : null;

  const totalParticipantsCount = userLeaderboard.length;
  const totalEligibleArticlesCount = overviewMatchesContest
    ? overview?.totalEligibleCount ?? allEntries.length
    : userLeaderboard.reduce((s, r) => s + (r.eligibleArticleCount || 0), 0);

  const periodRangeLabel =
    startsAtIso && endsAtIso ? formatIstDateRangeLabel(startsAtIso, endsAtIso) : '';
  const monthYearLabel = startsAtIso ? formatIstMonthYearLabel(startsAtIso) : '';

  const participationPaused = !isManaged && activeMonth?.participationEnabled === false;
  const canSubmit = previewMode
    ? isActive
    : isManaged
    ? isActive && (participationAllowed !== undefined ? participationAllowed : true)
    : isActive && (activeMonth ? activeMonth.isAcceptingEntries : true);

  const displayHeadingKn = contest?.contestName || content.mainHeadingKn || CONTEST_KANNADA_HEADING;
  const displaySubtitleEn =
    contest?.contestNameEn || content.mainHeadingEn || CONTEST_OFFICIAL_NAME;
  const displayDescription =
    contest?.description || content.subtitleKn || CONTEST_KANNADA_SUBTITLE;
  const displayAnnouncement = contest
    ? contest.customAnnouncement
    : content.showAnnouncementBanner
    ? content.announcementBannerKn
    : '';
  const displayBannerUrl = contest?.bannerImageUrl?.trim() || malnadBannerImg;
  const displayPeriodLabel = contest
    ? `${durationMeta.cadenceLabelKn}${monthYearLabel ? ` · ${monthYearLabel}` : ''}`
    : activeMonth
    ? `${activeMonth.displayLabelKn} (${activeMonth.displayLabelEn})`
    : durationMeta.cadenceLabelKn;

  const dynamicRuleItems = useMemo(() => {
    if (contest) {
      const ruleLines = parseMultilineTextItems(contest.rulesAndConditions);
      const eligLines = parseMultilineTextItems(contest.eligibilityRequirements);
      const combined = [
        ...ruleLines.map((line, i) => ({
          id: `crule-${i}`,
          titleKn: `ನಿಯಮ #${i + 1}`,
          descKn: line,
        })),
        ...eligLines.map((line, i) => ({
          id: `celig-${i}`,
          titleKn: `ಅರ್ಹತೆ #${i + 1}`,
          descKn: line,
        })),
      ];
      if (combined.length > 0) return combined;
    }
    return content.competitionRules;
  }, [contest, content.competitionRules]);

  const howToSteps = useMemo(() => {
    const customSteps = contest ? parseMultilineTextItems(contest.submissionGuidelines) : [];
    const maxLimitDesc =
      contest && contest.maxSubmissionsPerUser > 0
        ? `ಪ್ರತಿ ನೋಂದಾಯಿತ ಬಳಕೆದಾರರು ಈ ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಗರಿಷ್ಠ ${contest.maxSubmissionsPerUser} ಅರ್ಹ ಸುದ್ದಿಗಳನ್ನು ಸಲ್ಲಿಸಬಹುದು.`
        : `ನೋಂದಾಯಿತ ಬಳಕೆದಾರರು ${durationMeta.submitPeriodNoticeKn} ಅನಿಯಮಿತ ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಗಳನ್ನು ಉಚಿತವಾಗಿ ಪ್ರಕಟಿಸಬಹುದು.`;

    return [
      {
        step: 1,
        title: 'ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿ ಸಿದ್ಧಪಡಿಸಿ (Prepare Original News)',
        desc:
          customSteps[0] ||
          contest?.eligibilityRequirements ||
          content.introKn ||
          'ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಮತ್ತು ಮಲೆನಾಡು ಭಾಗದ ಉಪಯುಕ್ತ ಹಾಗೂ ನಿಖರ ಸುದ್ದಿಯನ್ನು ಬರೆಯಿರಿ.',
      },
      {
        step: 2,
        title: 'ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ ಬಟನ್ ಕ್ಲಿಕ್ ಮಾಡಿ (Submit News)',
        desc: customSteps[1] || maxLimitDesc,
      },
      {
        step: 3,
        title: 'ಓದುಗರೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಿ & ವೀಕ್ಷಣೆ ಗಳಿಸಿ (Share & Earn Views)',
        desc:
          customSteps[2] ||
          'ನಿಮ್ಮ ಎಲ್ಲಾ ಅರ್ಹ ಸುದ್ದಿಗಳ 24-ಗಂಟೆಗಳ ಪರಿಶೀಲಿತ ಓದುಗರ ವೀಕ್ಷಣೆಗಳು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನಿಮ್ಮ ಒಟ್ಟು ಲೀಡರ್‌ಬೋರ್ಡ್ ಸ್ಕೋರ್‌ಗೆ ಸೇರುತ್ತವೆ.',
      },
    ];
  }, [contest, durationMeta.submitPeriodNoticeKn, content.introKn]);

  const filteredEntries = searchQuery.trim()
    ? allEntries.filter((entry) => {
        const q = searchQuery.trim().toLowerCase();
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.contributorName.toLowerCase().includes(q) ||
          entry.location.toLowerCase().includes(q)
        );
      })
    : allEntries;

  const hiddenSet = new Set(content.hiddenSections || []);
  const vis = isManaged
    ? {
        prizes: true,
        leaderboard: true,
        fourthPrizeCard: Boolean(qualityPrize),
        rules: true,
        faqs: false,
        winners: true,
        notice: Boolean(content.showImportantNotice && content.importantNoticeKn),
        footer: true,
      }
    : {
        prizes: !hiddenSet.has('prizes'),
        leaderboard: !hiddenSet.has('leaderboard'),
        fourthPrizeCard: !hiddenSet.has('prizes') && Boolean(qualityPrize),
        rules: !hiddenSet.has('rules'),
        faqs: !hiddenSet.has('faqs'),
        winners: !hiddenSet.has('winners'),
        notice: !hiddenSet.has('notice'),
        footer: true,
      };

  const navigateToShortcut = (sectionId: CompleteContestShortcutId, updateHistory = true) => {
    setActiveShortcut(sectionId);
    if (sectionId === 'participants') {
      setLeaderboardView('users');
    }
    const targetDomId = sectionId === 'participants' ? 'leaderboard' : sectionId;
    const el = document.getElementById(targetDomId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (updateHistory && !previewMode && typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', `${routeBasePath}#${sectionId}`);
      } catch {
        // ignore history API restriction
      }
    }
  };

  useEffect(() => {
    if (!initialSection) return;
    const timeout = window.setTimeout(() => {
      navigateToShortcut(initialSection, false);
    }, 150);
    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSection, sectionNonce]);

  const handlePrimarySubmitClick = () => {
    if (previewMode) {
      setPreviewSubmitNotice(true);
      window.setTimeout(() => setPreviewSubmitNotice(false), 3500);
      return;
    }
    onOpenSubmitModal();
  };

  const handleShareEntryWhatsApp = (entry: PublicContestEntry) => {
    const msg = buildContestArticleShareText({
      title: entry.title,
      slug: entry.slug,
      location: entry.location,
      contributorName: entry.contributorName,
    });
    window.location.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const handleShareMainContest = () => {
    const msg = contest
      ? `🏆 ${contest.contestName} — ₹${contest.totalPrizeAmountInr.toLocaleString('en-IN')} ಬಹುಮಾನ\nವಿವರಗಳು & ಲೈವ್ ಲೀಡರ್‌ಬೋರ್ಡ್ ನೋಡಿ:\nhttps://coffeenadu.in${routeBasePath}`
      : buildContestPageShareText(activeMonth?.displayLabelKn);
    window.location.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const shortcutItems: Array<{
    id: CompleteContestShortcutId;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'overview', label: 'Overview', icon: <Trophy className="h-3.5 w-3.5" /> },
    { id: 'rules', label: 'Rules & Guidelines', icon: <BookOpen className="h-3.5 w-3.5" /> },
    {
      id: 'how-to-participate',
      label: 'How to Participate',
      icon: <ListChecks className="h-3.5 w-3.5" />,
    },
    { id: 'submit-news', label: 'Submit News', icon: <PenSquare className="h-3.5 w-3.5" /> },
    { id: 'leaderboard', label: 'Live Leaderboard', icon: <Award className="h-3.5 w-3.5" /> },
    { id: 'participants', label: 'Participants', icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'winners', label: 'Winners / Results', icon: <Sparkles className="h-3.5 w-3.5" /> },
  ];

  return (
    <div data-testid="complete-contest-view">
      {previewMode && (
        <div
          data-testid="admin-contest-preview-banner"
          className="border-b border-indigo-300 bg-indigo-50 px-4 py-2 text-center text-xs font-bold text-indigo-950"
        >
          👁️ Live Admin Preview — Displaying the exact public contest page layout with your current changes
        </div>
      )}

      {displayAnnouncement && (
        <div
          data-testid="contest-announcement-banner"
          className="border-b border-amber-300/60 bg-amber-50 px-4 py-2.5 text-center text-xs font-bold text-amber-950 sm:text-sm"
        >
          📢 {displayAnnouncement}
        </div>
      )}

      {/* Hero Section (#overview) */}
      <header
        id="overview"
        className="relative overflow-hidden border-b border-emerald-950/20 bg-[#0D3424] text-white scroll-mt-24"
      >
        <img
          src={displayBannerUrl}
          alt={displayHeadingKn}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-[#0A2A1D]/92 via-[#0E3928]/88 to-[#0B2D1F]/95"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:py-14">
          <div className="grid gap-8 lg:grid-cols-[1.35fr_0.65fr] lg:items-end">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-bold uppercase tracking-[0.12em] text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <Trophy className="h-4 w-4" aria-hidden="true" />
                  {displaySubtitleEn}
                </span>
                <span className="text-emerald-300/60">|</span>
                <span className="text-white">{displayPeriodLabel}</span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                    isActive
                      ? 'border-emerald-300/50 bg-emerald-400/20 text-emerald-100'
                      : isUpcoming
                      ? 'border-sky-300/60 bg-sky-500/25 text-sky-100'
                      : 'border-rose-300/60 bg-rose-500/25 text-rose-100'
                  }`}
                >
                  {isActive ? 'ACTIVE' : isUpcoming ? 'UPCOMING' : 'COMPLETED'}
                </span>
                <span className="rounded-md border border-amber-300/50 bg-amber-400/20 px-2 py-0.5 text-[11px] font-extrabold text-amber-200">
                  ₹{totalBudget.toLocaleString('en-IN')} ಬಹುಮಾನ
                </span>
              </div>

              <h1
                data-testid="contest-main-heading"
                className="font-serif text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[42px]"
              >
                {displayHeadingKn}
              </h1>

              <p
                data-testid="contest-main-subtitle"
                className="max-w-2xl text-base leading-relaxed text-emerald-50/95 sm:text-lg whitespace-pre-line"
              >
                {displayDescription}
              </p>

              <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-100/85 sm:text-sm">
                <MapPin className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                <span>
                  {contest?.eligibilityRequirements ||
                    content.introKn ||
                    'ಮಲೆನಾಡು ಭಾಗದ ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಹಾಗೂ ಸುತ್ತಮುತ್ತಲಿನ ಗ್ರಾಮಗಳ ನಾಗರಿಕರಿಗೆ'}
                </span>
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  data-testid="contest-participate-btn"
                  onClick={handlePrimarySubmitClick}
                  disabled={!canSubmit}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-extrabold text-[#0D3424] shadow-sm transition hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                >
                  <PenSquare className="h-4 w-4" />
                  <span>
                    {isEnded
                      ? '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ (ENDED)'
                      : isUpcoming
                      ? '⏳ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ (UPCOMING)'
                      : !isManaged
                      ? content.buttonLabels.participateBtnKn
                      : 'ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ / ಭಾಗವಹಿಸಿ (Submit News)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateToShortcut('leaderboard')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 cursor-pointer"
                >
                  <Trophy className="h-4 w-4 text-amber-300" />
                  <span>Live Leaderboard</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateToShortcut('rules')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg border border-white/25 px-4 py-2.5 text-sm font-semibold text-emerald-50 transition hover:bg-white/10 cursor-pointer"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>{durationMeta.kind === 'weekly' ? 'Weekly Rules' : 'Contest Rules'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateToShortcut('winners')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg border border-white/25 px-4 py-2.5 text-sm font-semibold text-emerald-50 transition hover:bg-white/10 cursor-pointer"
                >
                  <Award className="h-4 w-4 text-amber-300" />
                  <span>{isEnded ? 'Final Winners' : 'Winners / Results'}</span>
                </button>
              </div>

              {previewSubmitNotice && (
                <div className="rounded-lg border border-amber-300/60 bg-amber-400/20 px-3.5 py-2 text-xs font-bold text-amber-100">
                  Preview Mode: Clicking &quot;Submit News&quot; on the live public page opens the News Submission Form modal.
                </div>
              )}

              {participationPaused && (
                <span
                  data-testid="contest-participation-paused-badge"
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-amber-300/60 bg-amber-400/20 px-3 py-1.5 text-xs font-bold text-amber-200"
                >
                  ಸ್ಪರ್ಧಾ ಪ್ರಕಟಣೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಸ್ಥಗಿತಗೊಳಿಸಲಾಗಿದೆ (Paused by Admin)
                </span>
              )}
            </div>

            {/* Live IST Countdown Panel */}
            <div
              data-testid="contest-countdown-panel"
              className="rounded-xl border border-white/20 bg-white/10 p-5 backdrop-blur-md"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-amber-200">
                <span className="inline-flex items-center gap-1.5 uppercase tracking-wider">
                  <Clock className="h-3.5 w-3.5" />
                  {!countdownTargetIso || !countdown
                    ? 'ಲೈವ್ ಸ್ಪರ್ಧಾ ಸಮಯ ಲೋಡ್ ಆಗುತ್ತಿದೆ...'
                    : participationPaused
                    ? 'ಸ್ಪರ್ಧಾ ಭಾಗವಹಿಸುವಿಕೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಸ್ಥಗಿತ'
                    : isUpcoming
                    ? 'ಸ್ಪರ್ಧೆ ಆರಂಭಕ್ಕೆ ಬಾಕಿ ಸಮಯ'
                    : isActive
                    ? durationMeta.countdownActiveLabelKn
                    : 'ಈ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ'}
                </span>
                <span className="text-white/80">IST</span>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                {[
                  { label: 'Days', value: countdown ? String(countdown.days).padStart(2, '0') : '--' },
                  { label: 'Hours', value: countdown ? String(countdown.hours).padStart(2, '0') : '--' },
                  { label: 'Mins', value: countdown ? String(countdown.minutes).padStart(2, '0') : '--' },
                  { label: 'Secs', value: countdown ? String(countdown.seconds).padStart(2, '0') : '--' },
                ].map((unit) => (
                  <div
                    key={unit.label}
                    className="rounded-lg border border-white/15 bg-[#092418]/70 px-2 py-2.5"
                  >
                    <div className="font-mono text-2xl font-extrabold tabular-nums text-white sm:text-3xl">
                      {unit.value}
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-200/80">
                      {unit.label}
                    </div>
                  </div>
                ))}
              </div>

              {periodRangeLabel ? (
                <div className="mt-3.5 space-y-1.5 border-t border-white/15 pt-3 text-xs text-emerald-100/90">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Calendar className="h-3.5 w-3.5 text-amber-300" />
                      {periodRangeLabel}
                    </span>
                    <span className="font-bold tabular-nums text-white">
                      {totalParticipantsCount} ಸ್ಪರ್ಧಿಗಳು · {totalEligibleArticlesCount} ಸುದ್ದಿಗಳು
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-100/75">
                    ಆರಂಭ: {formatDateTimeIst(startsAtIso)} IST · ಅಂತ್ಯ: {formatDateTimeIst(endsAtIso)} IST
                  </div>
                </div>
              ) : (
                <div className="mt-3.5 h-5 animate-pulse rounded bg-white/10" aria-hidden="true" />
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Quick In-Page Shortcut Navigation Bar (Mobile & Desktop Friendly) */}
      <nav
        aria-label="Contest sections shortcut navigation"
        data-testid="contest-shortcut-nav"
        className="sticky top-0 z-20 border-b border-emerald-900/15 bg-white/95 backdrop-blur-sm shadow-2xs"
      >
        <div className="mx-auto max-w-6xl px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
            {shortcutItems.map((item) => {
              const selected = activeShortcut === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`contest-shortcut-${item.id}`}
                  onClick={() => navigateToShortcut(item.id)}
                  className={`inline-flex shrink-0 min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    selected
                      ? 'border-[#0F3928] bg-[#0F3928] text-white shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-700/40 hover:bg-emerald-50 hover:text-emerald-900'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
        {isUpcoming && (
          <div
            data-testid="contest-not-started-notice"
            className="rounded-xl border-2 border-sky-300 bg-sky-50 px-5 py-4 flex items-start gap-3 text-sm font-bold text-sky-950"
          >
            <Lock className="h-5 w-5 shrink-0 text-sky-700 mt-0.5" />
            <div>
              <p>{notStartedMessageKn || CONTEST_NOT_STARTED_MESSAGE_KN}</p>
              <p className="mt-1 text-xs font-semibold text-sky-800">
                ಈ ಸ್ಪರ್ಧೆ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ. ಆಡ್ಮಿನ್ ಸ್ಪರ್ಧೆಯನ್ನು ಪ್ರಾರಂಭಿಸಿದ ನಂತರ ಸುದ್ದಿ ಸಲ್ಲಿಕೆ ಮತ್ತು ವೀಕ್ಷಣೆ ಗಣನೆ ಆರಂಭವಾಗುತ್ತದೆ.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {vis.notice && content.showImportantNotice && content.importantNoticeKn && !isManaged && (
          <div
            data-testid="contest-important-notice"
            className="rounded-xl border border-amber-300 bg-amber-50/90 px-5 py-4 text-xs font-semibold leading-relaxed text-amber-950 sm:text-sm"
          >
            {content.importantNoticeKn}
          </div>
        )}

        {/* Dynamic Cash Prize Breakdown Section */}
        {vis.prizes && (
          <section aria-labelledby="prizes-heading" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
                  {durationMeta.prizesKickerEn}
                </p>
                <h2
                  id="prizes-heading"
                  className="mt-1 font-serif text-2xl font-bold text-slate-900"
                >
                  {durationMeta.prizesHeadingPrefixKn} — ಒಟ್ಟು ₹{totalBudget.toLocaleString('en-IN')}
                </h2>
              </div>
              <p className="text-xs font-medium text-slate-600">
                {contest?.contactInfo || content.participationInstructionsKn}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {prizes.map((tier, idx) => {
                const isQuality = tier.type === 'quality';
                const isFirst = tier.rank === 1;
                return (
                  <div
                    key={`${tier.rank}-${idx}`}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      isFirst
                        ? 'border-amber-400 bg-amber-50/70'
                        : isQuality
                        ? 'border-emerald-800/30 bg-emerald-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          {tier.labelEn}
                        </span>
                        {isQuality ? (
                          <Sparkles className="h-4 w-4 text-emerald-800" />
                        ) : (
                          <Trophy
                            className={`h-4 w-4 ${
                              isFirst ? 'text-amber-600' : 'text-emerald-700'
                            }`}
                          />
                        )}
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-700">
                        {tier.labelKn}
                      </p>
                      <p className="mt-3 font-serif text-3xl font-extrabold tabular-nums text-slate-950">
                        ₹{tier.amountInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <p className="mt-3 border-t border-slate-200/80 pt-2.5 text-xs leading-snug text-slate-600">
                      {isQuality
                        ? 'ಮೂಲ ಸುದ್ದಿ, ನಿಖರತೆ, ಸ್ಥಳೀಯ ಮಹತ್ವ ಮತ್ತು ಉಪಯುಕ್ತತೆ ಆಧರಿಸಿ ಆಡ್ಮಿನ್ ಪ್ರತ್ಯೇಕ ಆಯ್ಕೆ'
                        : 'ಅತಿ ಹೆಚ್ಚು ಅರ್ಹ ಓದುಗರ ವೀಕ್ಷಣೆ ಪಡೆದ ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಗೆ'}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* How to Participate + Dedicated Submit News Section (#how-to-participate & #submit-news) */}
        <section
          id="how-to-participate"
          aria-labelledby="how-to-participate-heading"
          className="scroll-mt-28 space-y-5"
        >
          <div className="border-b border-slate-200 pb-3">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
              How to Participate &amp; Submit Entry
            </p>
            <h2
              id="how-to-participate-heading"
              className="mt-1 font-serif text-2xl font-bold text-slate-900"
            >
              ಭಾಗವಹಿಸುವ ವಿಧಾನ (How to Participate)
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {howToSteps.map((s) => (
              <div
                key={s.step}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F3928] font-mono text-xs font-extrabold text-amber-300">
                  {s.step}
                </span>
                <h3 className="text-sm font-bold text-slate-900">{s.title}</h3>
                <p className="text-xs leading-relaxed text-slate-600 whitespace-pre-line">
                  {s.desc}
                </p>
              </div>
            ))}
          </div>

          {/* Dedicated Submit News CTA Card (#submit-news) */}
          <div
            id="submit-news"
            data-testid="submit-news-section"
            className="scroll-mt-28 flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-emerald-800/20 bg-gradient-to-r from-[#0F3928] via-[#124531] to-[#0B2D1F] p-5 sm:p-6 text-white shadow-sm"
          >
            <div className="max-w-2xl space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                {displayHeadingKn} · {durationMeta.cadenceLabelEn}
              </p>
              <h3 className="font-serif text-lg sm:text-xl font-extrabold">
                ನಿಮ್ಮೂರಿನ ಸುದ್ದಿ ಪ್ರಕಟಿಸಲು ಸಿದ್ಧರಿದ್ದೀರಾ? (Submit News Entry)
              </h3>
              <p className="text-xs sm:text-sm text-emerald-50/90">
                {contest && contest.maxSubmissionsPerUser > 0
                  ? `ಪ್ರತಿ ಸ್ಪರ್ಧಿಗೆ ಗರಿಷ್ಠ ${contest.maxSubmissionsPerUser} ಸುದ್ದಿಗಳು · 100% ಉಚಿತ ಭಾಗವಹಿಸುವಿಕೆ.`
                  : '100% ಉಚಿತ ಭಾಗವಹಿಸುವಿಕೆ · ನಿಮ್ಮ ಎಲ್ಲಾ ಅರ್ಹ ಸುದ್ದಿಗಳ ವೀಕ್ಷಣೆಗಳು ಲೀಡರ್‌ಬೋರ್ಡ್‌ಗೆ ಸೇರುತ್ತವೆ.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="section-submit-news-btn"
                disabled={!canSubmit}
                onClick={handlePrimarySubmitClick}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-extrabold text-[#0D3424] shadow-sm transition hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
              >
                <PenSquare className="h-4 w-4" />
                <span>
                  {isEnded
                    ? '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ'
                    : isUpcoming
                    ? '⏳ ಸ್ಪರ್ಧೆ ಇನ್ನೂ ಆರಂಭವಾಗಿಲ್ಲ'
                    : 'ಈಗಲೇ ಸುದ್ದಿ ಸಲ್ಲಿಸಿ (Submit News)'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleShareMainContest}
                className="inline-flex min-h-[46px] items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>
            </div>
          </div>
        </section>

        {/* Live Leaderboard & Participants Section (#leaderboard & #participants) */}
        {vis.leaderboard && (
          <section
            id="leaderboard"
            aria-labelledby="leaderboard-heading"
            className="scroll-mt-28 space-y-5"
          >
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
                  {durationMeta.leaderboardKickerEn} · {displayPeriodLabel}
                  {periodRangeLabel ? ` (${periodRangeLabel})` : ''}
                </p>
                <h2
                  id="leaderboard-heading"
                  className="mt-1 font-serif text-2xl font-bold text-slate-900"
                >
                  {isEnded
                    ? 'ಅಂತಿಮ ಸ್ಪರ್ಧಾ ಲೀಡರ್‌ಬೋರ್ಡ್ (Final Rankings)'
                    : 'ಲೈವ್ ಸ್ಪರ್ಧಾ ಲೀಡರ್‌ಬೋರ್ಡ್ (Live Rankings)'}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  ಪ್ರತಿ ನೋಂದಾಯಿತ ಬಳಕೆದಾರರು ಪ್ರಕಟಿಸಿದ ಎಲ್ಲಾ ಅರ್ಹ ಮೂಲ ಸುದ್ದಿಗಳ ಪರಿಶೀಲಿತ ವೀಕ್ಷಣೆಗಳು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಒಟ್ಟುಗೂಡಿಸಲ್ಪಡುತ್ತವೆ.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>
                  {isFrozenSnapshot || isEnded
                    ? 'Frozen Official Competition Snapshot'
                    : isManaged && endsAtIso
                    ? `ಅಂತ್ಯ: ${formatDateTimeIst(endsAtIso)} IST ಕ್ಕೆ ವೀಕ್ಷಣೆ ಲೆಕ್ಕಾಚಾರ ಮುಕ್ತಾಯವಾಗುತ್ತದೆ.`
                    : content.closingDateNoticeKn}
                </span>
              </div>
            </div>

            {/* View Switcher Tabs: Participants Total Views vs Top News Articles */}
            <div
              id="participants"
              className="scroll-mt-28 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
                <button
                  type="button"
                  data-testid="leaderboard-tab-users"
                  onClick={() => setLeaderboardView('users')}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    leaderboardView === 'users'
                      ? 'bg-[#0F3928] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>ಬಳಕೆದಾರರ ಒಟ್ಟು ವೀಕ್ಷಣೆ / Participants ({userLeaderboard.length})</span>
                </button>
                <button
                  type="button"
                  data-testid="leaderboard-tab-articles"
                  onClick={() => setLeaderboardView('articles')}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    leaderboardView === 'articles'
                      ? 'bg-[#0F3928] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>ಅತಿ ಹೆಚ್ಚು ವೀಕ್ಷಣೆಯ ಸುದ್ದಿಗಳು ({topViewLeaders.length})</span>
                </button>
              </div>

              {periodRangeLabel && (
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                  <span>
                    ಅವಧಿ: <strong className="text-slate-900">{periodRangeLabel}</strong>
                  </span>
                </div>
              )}
            </div>

            {loading && !overview && userLeaderboard.length === 0 ? (
              <div className="space-y-2.5" data-testid="leaderboard-loading">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-16 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : error && !overview && userLeaderboard.length === 0 ? (
              <div
                data-testid="leaderboard-error"
                className="rounded-xl border border-red-200 bg-red-50/70 p-8 text-center"
              >
                <AlertTriangle className="mx-auto h-9 w-9 text-red-600" />
                <h3 className="mt-3 font-serif text-lg font-bold text-slate-900">
                  ಲೀಡರ್‌ಬೋರ್ಡ್ ಮಾಹಿತಿ ಲೋಡ್ ಆಗಲಿಲ್ಲ
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-700">{error}</p>
                {onRetryLoad && (
                  <button
                    type="button"
                    onClick={onRetryLoad}
                    className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F3928] px-5 py-2 text-sm font-bold text-white transition hover:bg-[#144B35] cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ (Retry)</span>
                  </button>
                )}
              </div>
            ) : isUpcoming ? (
              <div
                data-testid="user-leaderboard-upcoming"
                className="rounded-xl border border-sky-200 bg-white p-8 text-center"
              >
                <Clock className="mx-auto h-10 w-10 text-sky-600/70" />
                <h3 className="mt-3 font-serif text-xl font-bold text-slate-900">
                  {CONTEST_NOT_STARTED_MESSAGE_KN}
                </h3>
                <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
                  ಸ್ಪರ್ಧೆ ಆರಂಭವಾದ ತಕ್ಷಣ ಲೈವ್ ಲೀಡರ್‌ಬೋರ್ಡ್ ಮತ್ತು ಅರ್ಹ ಸುದ್ದಿಗಳ ಶ್ರೇಯಾಂಕ ಇಲ್ಲಿ ಪ್ರಕಟವಾಗುತ್ತದೆ.
                </p>
              </div>
            ) : leaderboardView === 'users' ? (
              userLeaderboard.length === 0 ? (
                <div
                  data-testid="user-leaderboard-empty"
                  className="rounded-xl border border-emerald-900/15 bg-white p-8 text-center"
                >
                  <Trophy className="mx-auto h-10 w-10 text-emerald-800/40" />
                  <h3 className="mt-3 font-serif text-xl font-bold text-slate-900">
                    {isEnded
                      ? 'ಈ ಸ್ಪರ್ಧೆಗೆ ಯಾವುದೇ ಶ್ರೇಯಾಂಕದ ದಾಖಲೆಗಳು ಲಭ್ಯವಿಲ್ಲ.'
                      : durationMeta.emptyStateHeadingKn}
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
                    {contest?.submissionGuidelines || content.participationInstructionsKn}
                  </p>
                  {canSubmit && (
                    <button
                      type="button"
                      onClick={handlePrimarySubmitClick}
                      className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F3928] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#144B35] cursor-pointer"
                    >
                      <PenSquare className="h-4 w-4" />
                      <span>ಮೊದಲ ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ</span>
                    </button>
                  )}
                </div>
              ) : (
                <div
                  data-testid="user-views-leaderboard"
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  {/* Desktop & Tablet Leaderboard Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-600">
                        <tr>
                          <th className="px-5 py-3.5">Rank</th>
                          <th className="px-5 py-3.5">Registered Contributor (ಬಳಕೆದಾರರು)</th>
                          <th className="px-5 py-3.5 text-right">Eligible News (ಪ್ರಕಟಿತ ಸುದ್ದಿ)</th>
                          <th className="px-5 py-3.5 text-right">Total Verified Views (ಒಟ್ಟು ವೀಕ್ಷಣೆ)</th>
                          <th className="px-5 py-3.5 text-right">Competition Period</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {userLeaderboard.map((row) => {
                          const isTop3 = row.rank <= 3;
                          const prizeTier = prizes.find(
                            (p) => p.rank === row.rank && p.type === 'views'
                          );
                          const isExpanded = expandedParticipantKey === row.participantKey;
                          const initial =
                            (row.displayName || 'C').trim().charAt(0).toUpperCase() || 'C';
                          return (
                            <React.Fragment key={row.participantKey}>
                              <tr
                                data-testid={`user-leaderboard-row-${row.rank}`}
                                className={`transition hover:bg-emerald-50/40 ${
                                  row.rank === 1 ? 'bg-amber-50/50' : ''
                                }`}
                              >
                                <td className="px-5 py-3.5">
                                  <span
                                    className={`inline-flex min-w-[36px] items-center justify-center rounded-md px-2 py-1 font-mono text-xs font-extrabold tabular-nums ${
                                      row.rank === 1
                                        ? 'bg-amber-400 text-slate-950'
                                        : isTop3
                                        ? 'bg-[#0F3928] text-white'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    #{row.rank}
                                  </span>
                                </td>
                                <td className="px-5 py-3.5">
                                  <div className="flex items-center gap-3">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0F3928] text-xs font-extrabold text-amber-300">
                                      {initial}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold text-slate-900">{row.displayName}</p>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                        {prizeTier && (
                                          <span className="font-bold text-emerald-800">
                                            {prizeTier.labelKn} · ₹{prizeTier.amountInr}
                                          </span>
                                        )}
                                        {(row.topArticles?.length ?? 0) > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedParticipantKey(
                                                isExpanded ? null : row.participantKey
                                              )
                                            }
                                            className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline cursor-pointer"
                                          >
                                            <span>
                                              {isExpanded ? 'ಸುದ್ದಿಗಳನ್ನು ಮರೆಮಾಡಿ' : 'ಸುದ್ದಿಗಳನ್ನು ನೋಡಿ'}
                                            </span>
                                            {isExpanded ? (
                                              <ChevronUp className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-3.5 text-right font-mono text-sm font-bold tabular-nums text-slate-800">
                                  {row.eligibleArticleCount}
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  <span className="inline-flex items-center justify-end gap-1.5 font-mono text-base font-extrabold tabular-nums text-emerald-950">
                                    <Eye className="h-4 w-4 text-emerald-700" />
                                    {row.totalVerifiedViews.toLocaleString('en-IN')}
                                  </span>
                                </td>
                                <td className="px-5 py-3.5 text-right text-xs font-medium text-slate-600">
                                  <div>
                                    {displayPeriodLabel ||
                                      row.competitionPeriodLabelEn ||
                                      row.competitionPeriodId}
                                  </div>
                                  {periodRangeLabel && (
                                    <div className="text-[11px] text-slate-400">
                                      {periodRangeLabel}
                                    </div>
                                  )}
                                </td>
                              </tr>
                              {isExpanded && (row.topArticles?.length ?? 0) > 0 && (
                                <tr className="bg-slate-50/90">
                                  <td colSpan={5} className="px-6 py-3">
                                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                      {row.displayName} — Eligible Articles in {displayHeadingKn}
                                    </p>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      {(row.topArticles || []).map((art) => (
                                        <button
                                          key={art.id}
                                          type="button"
                                          onClick={() => !previewMode && onOpenCommunityPost(art.slug)}
                                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs transition hover:border-emerald-600/40 cursor-pointer"
                                        >
                                          <span className="min-w-0 truncate font-semibold text-slate-900">
                                            {art.title}
                                          </span>
                                          <span className="shrink-0 font-mono font-bold tabular-nums text-emerald-800">
                                            {art.eligibleViews.toLocaleString('en-IN')} views
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Responsive Leaderboard Cards */}
                  <div className="divide-y divide-slate-100 md:hidden">
                    {userLeaderboard.map((row) => {
                      const isTop3 = row.rank <= 3;
                      const prizeTier = prizes.find(
                        (p) => p.rank === row.rank && p.type === 'views'
                      );
                      const isExpanded = expandedParticipantKey === row.participantKey;
                      const initial =
                        (row.displayName || 'C').trim().charAt(0).toUpperCase() || 'C';
                      return (
                        <div
                          key={row.participantKey}
                          data-testid={`user-leaderboard-card-${row.rank}`}
                          className={`p-4 ${row.rank === 1 ? 'bg-amber-50/50' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`inline-flex min-w-[32px] shrink-0 items-center justify-center rounded-md px-2 py-1 font-mono text-xs font-extrabold tabular-nums ${
                                  row.rank === 1
                                    ? 'bg-amber-400 text-slate-950'
                                    : isTop3
                                    ? 'bg-[#0F3928] text-white'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                #{row.rank}
                              </span>
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F3928] text-xs font-extrabold text-amber-300">
                                {initial}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-slate-900">
                                  {row.displayName}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {row.eligibleArticleCount} ಅರ್ಹ ಸುದ್ದಿ
                                  {prizeTier ? ` · ${prizeTier.labelKn} ₹${prizeTier.amountInr}` : ''}
                                </p>
                              </div>
                            </div>

                            <div className="shrink-0 text-right">
                              <div className="inline-flex items-center gap-1 font-mono text-base font-extrabold tabular-nums text-emerald-950">
                                <Eye className="h-3.5 w-3.5 text-emerald-700" />
                                {row.totalVerifiedViews.toLocaleString('en-IN')}
                              </div>
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                ಒಟ್ಟು ವೀಕ್ಷಣೆ
                              </div>
                            </div>
                          </div>

                          {(row.topArticles?.length ?? 0) > 0 && (
                            <div className="mt-2.5 border-t border-slate-100 pt-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedParticipantKey(
                                    isExpanded ? null : row.participantKey
                                  )
                                }
                                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 cursor-pointer"
                              >
                                <span>
                                  {isExpanded
                                    ? 'ಪ್ರಕಟಿತ ಸುದ್ದಿಗಳನ್ನು ಮರೆಮಾಡಿ'
                                    : `ಪ್ರಕಟಿತ ಸುದ್ದಿಗಳು (${row.eligibleArticleCount})`}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                              {isExpanded && (
                                <div className="mt-2 space-y-1.5">
                                  {(row.topArticles || []).map((art) => (
                                    <button
                                      key={art.id}
                                      type="button"
                                      onClick={() => !previewMode && onOpenCommunityPost(art.slug)}
                                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs cursor-pointer"
                                    >
                                      <span className="min-w-0 truncate font-semibold text-slate-900">
                                        {art.title}
                                      </span>
                                      <span className="shrink-0 font-mono font-bold tabular-nums text-emerald-800">
                                        {art.eligibleViews.toLocaleString('en-IN')}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ) : topViewLeaders.length === 0 ? (
              <div className="rounded-xl border border-emerald-900/15 bg-white p-8 text-center">
                <Trophy className="mx-auto h-10 w-10 text-emerald-800/40" />
                <h3 className="mt-3 font-serif text-xl font-bold text-slate-900">
                  {durationMeta.emptyStateHeadingKn}
                </h3>
                <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
                  {contest?.submissionGuidelines || content.participationInstructionsKn}
                </p>
                {canSubmit && (
                  <button
                    type="button"
                    onClick={handlePrimarySubmitClick}
                    className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F3928] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#144B35] cursor-pointer"
                  >
                    <PenSquare className="h-4 w-4" />
                    <span>ಮೊದಲ ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {topViewLeaders.map((entry, idx) => {
                  const rank = idx + 1;
                  const tier = prizes.find((p) => p.rank === rank);
                  const hasThumb = Boolean(entry.thumbnailUrl && !failedThumbIds[entry.id]);
                  const authorInitial =
                    (entry.contributorName || 'C').trim().charAt(0).toUpperCase() || 'C';
                  return (
                    <article
                      key={entry.id}
                      className={`flex flex-col justify-between overflow-hidden rounded-xl border bg-white transition hover:border-emerald-700/40 ${
                        rank === 1 ? 'border-amber-400 shadow-sm' : 'border-slate-200'
                      }`}
                    >
                      <div className="p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                                rank === 1
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-[#0F3928] text-white'
                              }`}
                            >
                              #{rank}
                            </span>
                            <span className="text-[11px] font-bold text-emerald-800">
                              {tier ? `${tier.labelKn} · ₹${tier.amountInr}` : `Rank #${rank}`}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatDateKn(entry.publishedAt)}
                          </span>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="flex flex-col items-center self-stretch shrink-0">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0F3928] text-xs font-extrabold text-amber-300">
                              {authorInitial}
                            </div>
                            <div className="mt-1.5 w-[2px] flex-1 rounded-full bg-slate-200" />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5 pb-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-bold text-slate-900">
                                {entry.contributorName}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-0.5 text-slate-600">
                                <MapPin className="h-3 w-3 text-slate-400" />
                                {entry.location}
                              </span>
                            </div>

                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <button
                                  type="button"
                                  onClick={() => !previewMode && onOpenCommunityPost(entry.slug)}
                                  className="block text-left font-serif text-base font-bold leading-snug text-slate-900 transition hover:text-emerald-800 line-clamp-2 cursor-pointer"
                                >
                                  {entry.title}
                                </button>
                                {entry.summary && (
                                  <p className="text-xs leading-relaxed text-slate-600 line-clamp-3 whitespace-pre-line">
                                    {entry.summary}
                                  </p>
                                )}
                              </div>

                              {hasThumb && (
                                <button
                                  type="button"
                                  onClick={() => !previewMode && onOpenCommunityPost(entry.slug)}
                                  className="h-20 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-[#F4F1EA] flex items-center justify-center cursor-pointer sm:h-24 sm:w-28"
                                >
                                  <img
                                    src={entry.thumbnailUrl}
                                    alt={entry.title}
                                    className="h-full w-full object-contain"
                                    loading="lazy"
                                    onError={() =>
                                      setFailedThumbIds((prev) => ({ ...prev, [entry.id]: true }))
                                    }
                                  />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-4 text-xs">
                          <div>
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                              Eligible Views
                            </span>
                            <span className="inline-flex items-center gap-1 text-sm font-extrabold tabular-nums text-emerald-950">
                              <Eye className="h-3.5 w-3.5 text-emerald-700" />
                              {entry.eligibleViews.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="border-l border-slate-200 pl-3">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Total Page Views
                            </span>
                            <span className="text-sm font-bold tabular-nums text-slate-700">
                              {entry.totalPageViews.toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => !previewMode && handleShareEntryWhatsApp(entry)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#168A45] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#127239] cursor-pointer"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>Share</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => !previewMode && onOpenCommunityPost(entry.slug)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 cursor-pointer"
                          >
                            <span>ಓದಿ</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                          {onReportEntry && (
                            <button
                              type="button"
                              data-testid={`contest-report-btn-${entry.id}`}
                              onClick={() =>
                                onReportEntry({
                                  id: entry.postId,
                                  slug: entry.slug,
                                  title: entry.title,
                                  targetType: 'contest',
                                })
                              }
                              title="Report this entry"
                              aria-label="Report this entry"
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                            >
                              <Flag className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Separate 4th Special Prize Card (Admin Selection / Additional Prize) */}
            {vis.fourthPrizeCard && qualityPrize && (
              <div className="rounded-xl border border-emerald-900/20 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
                      <Sparkles className="h-4 w-4 text-amber-600" />
                      <span>
                        {qualityPrize.labelEn} (₹{qualityPrize.amountInr.toLocaleString('en-IN')})
                      </span>
                    </div>
                    <h3 className="font-serif text-lg font-bold text-slate-900">
                      {qualityPrize.labelKn.startsWith('4ನೇ')
                        ? qualityPrize.labelKn
                        : `4ನೇ ಬಹುಮಾನ — ${qualityPrize.labelKn}`}
                    </h3>
                    <p className="max-w-3xl text-sm text-slate-600">
                      ಮೂಲ ಸುದ್ದಿ, ನಿಖರತೆ, ಸ್ಥಳೀಯ ಮಹತ್ವ ಮತ್ತು ಸಮುದಾಯದ ಉಪಯುಕ್ತತೆ ಆಧರಿಸಿ ಆಡ್ಮಿನ್ ತಂಡದಿಂದ ಪ್ರತ್ಯೇಕವಾಗಿ ಆಯ್ಕೆ ಮಾಡಲಾಗುತ್ತದೆ.
                    </p>
                  </div>

                  {qualityWinner ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm">
                      <p className="text-xs font-bold uppercase text-amber-900">
                        Announced Quality Winner
                      </p>
                      <p className="mt-0.5 font-bold text-slate-900">
                        {qualityWinner.contributorName}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          !previewMode && onOpenCommunityPost(qualityWinner.articleSlug)
                        }
                        className="mt-1 text-left text-xs font-semibold text-emerald-800 underline cursor-pointer"
                      >
                        {qualityWinner.articleTitle}
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
                      {durationMeta.qualityAnnouncementNoteKn}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* All Eligible Entries List */}
            {allEntries.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-slate-900">
                      {durationMeta.eligibleNewsHeadingKn} ({allEntries.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      ಸುದ್ದಿ ತೆರೆಯಿರಿ ಮತ್ತು ನಿಮ್ಮ ಸ್ನೇಹಿತರೊಂದಿಗೆ ಹಂಚಿಕೊಂಡು ವೀಕ್ಷಣೆ ಹೆಚ್ಚಿಸಿ
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ಸುದ್ದಿ, ಲೇಖಕರು ಅಥವಾ ಊರು ಹುಡುಕಿ..."
                      className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {filteredEntries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 w-7 shrink-0 font-mono text-xs font-bold tabular-nums text-slate-500">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => !previewMode && onOpenCommunityPost(entry.slug)}
                            className="text-left text-sm font-bold text-slate-900 hover:text-emerald-800 cursor-pointer"
                          >
                            {entry.title}
                          </button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-medium text-slate-700">
                              {entry.contributorName}
                            </span>
                            <span>{entry.location}</span>
                            <span>{formatDateKn(entry.publishedAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-xs font-extrabold tabular-nums text-emerald-900">
                            {entry.eligibleViews.toLocaleString('en-IN')} ಅರ್ಹ ವೀಕ್ಷಣೆ
                          </div>
                          <div className="text-[11px] tabular-nums text-slate-500">
                            ಒಟ್ಟು: {entry.totalPageViews.toLocaleString('en-IN')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => !previewMode && handleShareEntryWhatsApp(entry)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-emerald-700/25 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>Share</span>
                        </button>
                        {onReportEntry && (
                          <button
                            type="button"
                            data-testid={`contest-list-report-btn-${entry.id}`}
                            onClick={() =>
                              onReportEntry({
                                id: entry.postId,
                                slug: entry.slug,
                                title: entry.title,
                                targetType: 'contest',
                              })
                            }
                            title="Report this entry"
                            aria-label="Report this entry"
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                          >
                            <Flag className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Official Competition Rules & Guidelines (#rules) */}
        {vis.rules && (
          <section
            id="rules"
            aria-labelledby="rules-heading"
            className="scroll-mt-28 space-y-4"
          >
            <div className="border-b border-slate-200 pb-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
                {durationMeta.rulesHeadingEn} &amp; Fair-Play Policy
              </p>
              <h2
                id="rules-heading"
                className="mt-1 font-serif text-2xl font-bold text-slate-900"
              >
                ಸ್ಪರ್ಧೆಯ ಅಧಿಕೃತ ನಿಯಮಗಳು (Official Contest Rules)
              </h2>
              {!isManaged &&
                content.eligibilityCriteriaKn &&
                content.eligibilityCriteriaKn.length > 0 && (
                  <p className="mt-1.5 text-xs font-medium text-slate-600 sm:text-sm">
                    {content.eligibilityCriteriaKn.join(' · ')}
                  </p>
                )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {dynamicRuleItems.map((rule) => (
                <div
                  key={rule.id || rule.titleKn}
                  className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{rule.titleKn}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 whitespace-pre-line">
                      {rule.descKn}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* FAQs Section */}
        {vis.faqs && content.faqs && content.faqs.length > 0 && (
          <section
            id="faqs"
            aria-labelledby="faqs-heading"
            className="scroll-mt-28 space-y-4"
          >
            <div className="border-b border-slate-200 pb-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800 flex items-center gap-1.5">
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Frequently Asked Questions</span>
              </p>
              <h2
                id="faqs-heading"
                className="mt-1 font-serif text-2xl font-bold text-slate-900"
              >
                ಪದೇ ಪದೇ ಕೇಳಲಾಗುವ ಪ್ರಶ್ನೆಗಳು (FAQs)
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {content.faqs.map((faq) => (
                <div
                  key={faq.id || faq.questionKn}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5"
                >
                  <h3 className="text-sm font-bold text-slate-900">{faq.questionKn}</h3>
                  <p className="text-xs leading-relaxed text-slate-600">{faq.answerKn}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Winners / Results & Previous Contest History (#winners) */}
        {vis.winners && (
          <section
            id="winners"
            aria-labelledby="winners-heading"
            className="scroll-mt-28 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-800">
                {durationMeta.resultsHeadingEn} &amp; Hall of Winners
              </p>
              <h2
                id="winners-heading"
                className="mt-1 font-serif text-2xl font-bold text-slate-900"
              >
                {isEnded ? `${PUBLIC_WINNERS_HEADING_KN} (Final Results)` : 'ವಿಜೇತರ ಪಟ್ಟಿ ಮತ್ತು ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳು (Winners & Contest History)'}
              </h2>
            </div>

            {/* If this contest itself is ended, render its Official Closing Announcement + Frozen Winners */}
            {contest && isEnded && (
              <div className="space-y-4" data-testid="completed-contest-results-section">
                {contest.endAnnouncementKn && (
                  <div className="rounded-xl border border-rose-200 bg-white p-5 shadow-2xs space-y-2">
                    <h3 className="font-serif text-lg font-extrabold text-rose-950">
                      🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯ ಪ್ರಕಟಣೆ (Official Closing Announcement)
                    </h3>
                    <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                      {contest.endAnnouncementKn}
                    </p>
                  </div>
                )}

                <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-emerald-50/40 p-5 sm:p-6 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-xl font-extrabold text-amber-950">
                        {PUBLIC_WINNERS_HEADING_KN}
                      </h3>
                      <p className="text-xs font-medium text-slate-600 mt-0.5">
                        Ranked by combined verified views across each participant&apos;s eligible articles during the contest period.
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Frozen Historical Snapshot</span>
                    </span>
                  </div>

                  {contest.winners.length === 0 ? (
                    <p className="rounded-xl border border-amber-200 bg-white/80 p-4 text-sm font-medium text-slate-700">
                      ವಿಜೇತರ ಪಟ್ಟಿಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಪ್ರಕಟಿಸಲಾಗುವುದು.
                    </p>
                  ) : (
                    <ul className="space-y-2.5" data-testid="detail-final-winners-list">
                      {contest.winners.map((winner) => {
                        const meta = WINNER_PLACE_LABELS[winner.place] || WINNER_PLACE_LABELS.special;
                        const rankText =
                          winner.place === 'first'
                            ? '1st Place'
                            : winner.place === 'second'
                            ? '2nd Place'
                            : winner.place === 'third'
                            ? '3rd Place'
                            : winner.labelEn || `Special ${winner.rankOrder}th`;
                        const hasViews = typeof winner.views === 'number' && Number.isFinite(winner.views);

                        return (
                          <li
                            key={winner.id}
                            data-testid={`detail-winner-row-${winner.rankOrder}`}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-4 py-3 shadow-2xs"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base font-extrabold text-slate-900">
                                <span>{meta.emoji}</span>
                                <span>
                                  {rankText} ({winner.labelKn || meta.labelKn})
                                </span>
                                <span className="text-slate-400">–</span>
                                <span className="text-emerald-950">{winner.winnerName}</span>
                                {winner.prizeAmountInr > 0 && (
                                  <>
                                    <span className="text-slate-400">–</span>
                                    <span className="text-amber-800 tabular-nums">
                                      ₹{winner.prizeAmountInr.toLocaleString('en-IN')}
                                    </span>
                                  </>
                                )}
                              </div>
                              {winner.description && (
                                <p className="text-xs text-slate-600">{winner.description}</p>
                              )}
                              {winner.articleSlug && winner.articleTitle && (
                                <button
                                  type="button"
                                  onClick={() => !previewMode && onOpenCommunityPost(winner.articleSlug!)}
                                  className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
                                >
                                  {winner.articleTitle}
                                </button>
                              )}
                            </div>

                            {hasViews && (
                              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-mono text-xs sm:text-sm font-extrabold tabular-nums text-emerald-900">
                                <Eye className="h-4 w-4 text-emerald-700" />
                                <span>
                                  {Math.max(0, Math.round(winner.views!)).toLocaleString('en-IN')} views (ವೀಕ್ಷಣೆಗಳು)
                                </span>
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <p className="text-xs sm:text-sm font-bold text-emerald-900">
                    {PUBLIC_WINNERS_THANKYOU_KN}
                  </p>
                </div>
              </div>
            )}

            {/* If active contest has already published winners */}
            {contest && !isEnded && contest.winnersPublished && contest.winners.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-5 space-y-3">
                <h3 className="font-serif text-lg font-extrabold text-amber-950">
                  {PUBLIC_WINNERS_HEADING_KN}
                </h3>
                <ul className="space-y-2">
                  {contest.winners.map((w) => (
                    <li
                      key={w.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-900"
                    >
                      <span>
                        {(WINNER_PLACE_LABELS[w.place] || WINNER_PLACE_LABELS.special).emoji}{' '}
                        {w.labelKn} — {w.winnerName}
                      </span>
                      <span className="text-amber-800 tabular-nums">
                        ₹{w.prizeAmountInr.toLocaleString('en-IN')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Previous Completed Months Archive from ContestBackend */}
            {overview && overview.previousMonths.length > 0 && (
              <div className="space-y-4">
                {overview.previousMonths.map((monthGroup) => (
                  <div
                    key={monthGroup.monthKey}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-emerald-950/5 px-5 py-3">
                      <div>
                        <h3 className="font-serif text-base font-bold text-emerald-950">
                          {monthGroup.displayLabelKn} ({monthGroup.displayLabelEn})
                        </h3>
                        {monthGroup.startsAtIso && monthGroup.endsAtIso && (
                          <p className="text-[11px] font-medium text-emerald-900/70">
                            {formatDateKn(monthGroup.startsAtIso)} – {formatDateKn(monthGroup.endsAtIso)}
                          </p>
                        )}
                      </div>
                      <span className="text-xs font-semibold text-emerald-800">
                        {monthGroup.winners.length} ವಿಜೇತರು
                      </span>
                    </div>
                    {monthGroup.winners.length > 0 && (
                      <div className="divide-y divide-slate-100">
                        {monthGroup.winners.map((w) => (
                          <div
                            key={`${monthGroup.monthKey}-${w.rank}`}
                            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-emerald-800">
                                <span>{w.prizeLabelEn}</span>
                                <span className="text-slate-300">·</span>
                                <span>{w.prizeLabelKn}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => !previewMode && onOpenCommunityPost(w.articleSlug)}
                                className="mt-0.5 text-left font-serif text-base font-bold text-slate-900 hover:text-emerald-800 cursor-pointer"
                              >
                                {w.articleTitle}
                              </button>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                                <span>
                                  ವಿಜೇತರು: <strong className="text-slate-900">{w.contributorName}</strong>
                                </span>
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-bold tabular-nums text-emerald-900 border border-emerald-200">
                                  <Eye className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                  {w.eligibleViews.toLocaleString('en-IN')} ವೀಕ್ಷಣೆಗಳು (Views)
                                </span>
                                {w.prizeType !== 'views' && (
                                  <span className="text-slate-600">· ಆಡ್ಮಿನ್ ಗುಣಮಟ್ಟದ ಆಯ್ಕೆ</span>
                                )}
                              </p>
                            </div>
                            <div className="text-right">
                              <span className="font-serif text-xl font-extrabold tabular-nums text-emerald-900">
                                ₹{w.prizeAmountInr}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {monthGroup.userLeaderboard && monthGroup.userLeaderboard.length > 0 && (
                      <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Frozen Top Standings (Total Verified Views)
                        </p>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {monthGroup.userLeaderboard.slice(0, 5).map((u) => (
                            <div
                              key={`${monthGroup.monthKey}-${u.participantKey}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                            >
                              <span className="truncate font-semibold text-slate-900">
                                #{u.rank} {u.displayName} ({u.eligibleArticleCount})
                              </span>
                              <span className="shrink-0 font-mono font-bold tabular-nums text-emerald-800">
                                {u.totalVerifiedViews.toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {previousArchiveSlot}

            {!isEnded &&
              (!overview || overview.previousMonths.length === 0) &&
              !previousArchiveSlot && (
                <div className="rounded-xl border border-slate-200 bg-white p-7 text-center">
                  <Award className="mx-auto h-9 w-9 text-amber-500/80" />
                  <h3 className="mt-2.5 font-serif text-lg font-bold text-slate-900">
                    {isManaged
                      ? `${durationMeta.resultsHeadingEn} — ವಿಜೇತರ ಘೋಷಣೆ`
                      : content.winnerAnnouncementHeadingKn}
                  </h3>
                  <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-slate-600 sm:text-sm">
                    {isManaged && endsAtIso
                      ? `${durationMeta.cadenceLabelKn} ಮುಕ್ತಾಯಗೊಂಡ ನಂತರ (${formatDateTimeIst(endsAtIso)} IST) ವಿಜೇತರನ್ನು ಇಲ್ಲಿ ಪ್ರಕಟಿಸಲಾಗುತ್ತದೆ.`
                      : content.winnerAnnouncementNoteKn}
                  </p>
                </div>
              )}
          </section>
        )}

        {/* Contest Footer & Contact Notice */}
        {vis.footer && (contest?.contactInfo || content.footerInfoKn) && (
          <footer
            data-testid="contest-footer-info"
            className="rounded-xl border border-emerald-900/15 bg-white px-5 py-4 text-center text-xs leading-relaxed text-slate-600 flex flex-wrap items-center justify-center gap-2"
          >
            <Info className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{contest?.contactInfo || content.footerInfoKn}</span>
          </footer>
        )}
      </main>
    </div>
  );
};
