import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileText,
  Info,
  Lock,
  PenSquare,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import {
  fetchPublicManagedContestDetail,
  fetchPublicManagedContests,
} from '../../services/advancedContestService';
import type {
  AdvancedContestFinalLeaderboardRow,
  AdvancedContestRecord,
} from '../../types/advancedContest';
import {
  CONTEST_NOT_STARTED_MESSAGE_KN,
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  WINNER_PLACE_LABELS,
} from '../../utils/advancedContestHelpers';
import { ContestSubmitModal } from './ContestSubmitModal';

interface ContestDetailsPageProps {
  contestId: string;
  onBackToContests: () => void;
  onBackHome: () => void;
  onOpenCommunityPost: (slug: string) => void;
  onContestSubmitted?: () => void;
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

export const ContestDetailsPage: React.FC<ContestDetailsPageProps> = ({
  contestId,
  onBackToContests,
  onBackHome,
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
    void loadDetail();
    const onMutated = () => void loadDetail();
    window.addEventListener('coffeenadu:managed-contests-updated', onMutated);
    window.addEventListener('coffeenadu:data-mutated', onMutated);
    return () => {
      window.removeEventListener('coffeenadu:managed-contests-updated', onMutated);
      window.removeEventListener('coffeenadu:data-mutated', onMutated);
    };
  }, [loadDetail]);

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
    const text = `🏆 ${contest.contestName} — ₹${contest.totalPrizeAmountInr.toLocaleString('en-IN')} ಬಹುಮಾನ\nವಿವರಗಳು & ವಿಜೇತರನ್ನು ನೋಡಿ:\n${detailUrl}`;
    window.location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  if (loading && !contest) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] px-4 py-10">
        <div className="mx-auto max-w-5xl space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-56 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-44 animate-pulse rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (!contest) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] px-4 py-16 text-center" data-testid="contest-detail-not-found">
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

  const isActive = contest.status === 'active';
  const isUpcoming = contest.status === 'upcoming';
  const isEnded = contest.status === 'ended';

  const statusMeta = isActive
    ? {
        badge: 'ACTIVE · ನಡೆಯುತ್ತಿದೆ',
        badgeClass: 'bg-emerald-500/20 text-emerald-100 border-emerald-300/40',
        heroClass: 'bg-gradient-to-br from-[#0B2D1F] via-[#103D2B] to-[#0F3928] text-white',
      }
    : isUpcoming
    ? {
        badge: 'UPCOMING · ಶೀಘ್ರದಲ್ಲೇ',
        badgeClass: 'bg-sky-700 text-white border-sky-500/40',
        heroClass: 'bg-gradient-to-br from-sky-50 via-white to-emerald-50/70 text-slate-900 border border-sky-200',
      }
    : {
        badge: 'COMPLETED · ಮುಕ್ತಾಯಗೊಂಡಿದೆ',
        badgeClass: 'bg-rose-700 text-white border-rose-500/40',
        heroClass: 'bg-gradient-to-br from-rose-50 via-white to-amber-50/60 text-slate-900 border border-rose-200',
      };

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-slate-900" data-testid={`contest-details-page-${contest.id}`}>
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

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        {/* Hero / Header Card */}
        <section className={`overflow-hidden rounded-2xl p-6 sm:p-8 shadow-sm space-y-5 ${statusMeta.heroClass}`}>
          {contest.bannerImageUrl && (
            <img
              src={contest.bannerImageUrl}
              alt={contest.contestName}
              className="h-52 w-full rounded-xl object-cover border border-black/10"
            />
          )}

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 uppercase tracking-wider ${statusMeta.badgeClass}`}>
                  {isActive ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                  {statusMeta.badge}
                </span>
                <span
                  className={`rounded-md border px-2.5 py-1 text-xs font-extrabold ${
                    isActive
                      ? 'bg-amber-300 border-amber-200 text-slate-950'
                      : 'bg-amber-100 border-amber-300 text-amber-900'
                  }`}
                >
                  ಒಟ್ಟು ಬಹುಮಾನ: ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')}
                </span>
                <span className={`text-xs font-semibold ${isActive ? 'text-emerald-100/90' : 'text-slate-600'}`}>
                  {contest.category}
                </span>
              </div>

              <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-tight">
                {contest.contestName}
              </h1>
              {contest.contestNameEn && (
                <p className={`text-sm font-semibold ${isActive ? 'text-emerald-100/85' : 'text-slate-600'}`}>
                  {contest.contestNameEn}
                </p>
              )}
              {contest.description && (
                <p className={`text-sm sm:text-base leading-relaxed whitespace-pre-line pt-1 ${isActive ? 'text-emerald-50/95' : 'text-slate-700'}`}>
                  {contest.description}
                </p>
              )}
            </div>

            {isActive && participationAllowed && (
              <button
                type="button"
                data-testid="detail-participate-btn"
                onClick={() => setSubmitModalOpen(true)}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-[#0F3928] shadow-sm hover:bg-amber-50 cursor-pointer"
              >
                <PenSquare className="h-4 w-4" />
                <span>ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿ (Participate)</span>
              </button>
            )}
          </div>

          <div className={`flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-4 text-xs font-semibold ${isActive ? 'border-white/15 text-emerald-100' : 'border-slate-200 text-slate-700'}`}>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-amber-500" />
              ಆರಂಭ (Start): {formatDateTimeIst(contest.startsAtIso)} IST
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-emerald-500" />
              ಅಂತ್ಯ (End): {formatDateTimeIst(contest.endsAtIso)} IST
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-sky-500" />
              Submissions / User:{' '}
              {contest.maxSubmissionsPerUser > 0 ? contest.maxSubmissionsPerUser : 'Unlimited (ಅನಿಯಮಿತ)'}
            </span>
          </div>

          {isUpcoming && (
            <div
              data-testid="contest-not-started-notice"
              className="rounded-xl border-2 border-sky-300 bg-sky-100/80 px-4 py-3.5 flex items-start gap-2.5 text-sm font-bold text-sky-950"
            >
              <Lock className="h-5 w-5 shrink-0 text-sky-700 mt-0.5" />
              <div>
                <p>{notStartedMsg || CONTEST_NOT_STARTED_MESSAGE_KN}</p>
                <p className="mt-0.5 text-xs font-semibold text-sky-800">
                  This contest has not been started by the Admin yet. Submissions will open only after the Admin clicks Start Contest.
                </p>
              </div>
            </div>
          )}

          {contest.customAnnouncement && !isEnded && (
            <div className="rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs sm:text-sm font-bold text-amber-950">
              📢 {contest.customAnnouncement}
            </div>
          )}
        </section>

        {/* Completed Contest: End Announcement & Permanent Final Winners */}
        {isEnded && (
          <section className="space-y-4" data-testid="completed-contest-results-section">
            {contest.endAnnouncementKn && (
              <div className="rounded-xl border border-rose-200 bg-white p-5 shadow-2xs space-y-2">
                <h2 className="font-serif text-lg font-extrabold text-rose-950">
                  🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯ ಪ್ರಕಟಣೆ (Official Closing Announcement)
                </h2>
                <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                  {contest.endAnnouncementKn}
                </p>
              </div>
            )}

            <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-emerald-50/40 p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl sm:text-2xl font-extrabold text-amber-950">
                    {PUBLIC_WINNERS_HEADING_KN} (Final Winners)
                  </h2>
                  <p className="text-xs font-medium text-slate-600 mt-0.5">
                    Ranked by combined verified views across each participant&apos;s eligible articles during the contest window.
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
                              onClick={() => onOpenCommunityPost(winner.articleSlug!)}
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
          </section>
        )}

        {/* Prize Breakdown */}
        <section className="space-y-4">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Award className="h-5 w-5 text-amber-600" />
            <span>ಬಹುಮಾನ ವಿವರಗಳು (Prize Pool Breakdown — ₹{contest.totalPrizeAmountInr.toLocaleString('en-IN')})</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-amber-400 bg-amber-50/70 p-4">
              <div className="text-xs font-bold uppercase text-amber-800">🥇 1st Place · ಪ್ರಥಮ</div>
              <div className="mt-2 font-serif text-3xl font-extrabold tabular-nums text-slate-950">
                ₹{contest.firstPrizeAmountInr.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-bold uppercase text-slate-500">🥈 2nd Place · ದ್ವಿತೀಯ</div>
              <div className="mt-2 font-serif text-3xl font-extrabold tabular-nums text-slate-950">
                ₹{contest.secondPrizeAmountInr.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-bold uppercase text-slate-500">🥉 3rd Place · ತೃತೀಯ</div>
              <div className="mt-2 font-serif text-3xl font-extrabold tabular-nums text-slate-950">
                ₹{contest.thirdPrizeAmountInr.toLocaleString('en-IN')}
              </div>
            </div>
            {contest.additionalPrizes.map((extra) => (
              <div key={extra.id} className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="text-xs font-bold uppercase text-emerald-800 flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{extra.title}</span>
                </div>
                <div className="mt-2 font-serif text-3xl font-extrabold tabular-nums text-slate-950">
                  ₹{extra.amountInr.toLocaleString('en-IN')}
                </div>
                {extra.description && (
                  <p className="mt-1.5 text-xs text-slate-600">{extra.description}</p>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Combined Total Views Participant Rankings (Live when Active, Frozen Snapshot when Completed) */}
        {(isActive || isEnded) && (
          <section className="space-y-4" data-testid="contest-detail-rankings-section">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                  <Users className="h-5 w-5 text-emerald-700" />
                  <span>
                    {isEnded
                      ? 'ಅಂತಿಮ ಸ್ಪರ್ಧಿಗಳ ಶ್ರೇಯಾಂಕ (Frozen Final Participant Rankings)'
                      : 'ಲೈವ್ ಸ್ಪರ್ಧಿಗಳ ಶ್ರೇಯಾಂಕ (Live Combined Views Rankings)'}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Participant Total Views = Sum of verified eligible views across all articles published in this contest period.
                </p>
              </div>
              {isFrozenSnapshot && (
                <span className="rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                  Frozen Snapshot
                </span>
              )}
            </div>

            {rankings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
                {isActive
                  ? 'ಇನ್ನೂ ಯಾವುದೇ ಸ್ಪರ್ಧಿ ಸುದ್ದಿ ಪ್ರಕಟಿಸಿಲ್ಲ. ಮೊದಲಿಗರಾಗಿ ಭಾಗವಹಿಸಿ!'
                  : 'ಈ ಸ್ಪರ್ಧೆಗೆ ಯಾವುದೇ ಶ್ರೇಯಾಂಕದ ದಾಖಲೆಗಳು ಲಭ್ಯವಿಲ್ಲ.'}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Rank</th>
                        <th className="px-4 py-3">Participant Name</th>
                        <th className="px-4 py-3 text-right">Eligible News</th>
                        <th className="px-4 py-3 text-right">Combined Total Views</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rankings.map((row) => (
                        <tr
                          key={`${row.rank}-${row.userId || row.displayName}`}
                          className={row.rank <= 3 ? 'bg-amber-50/35' : ''}
                        >
                          <td className="px-4 py-3 font-mono font-extrabold text-slate-800">
                            #{row.rank}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-bold text-slate-900">{row.displayName}</p>
                            {row.topArticleSlug && row.topArticleTitle && (
                              <button
                                type="button"
                                onClick={() => onOpenCommunityPost(row.topArticleSlug!)}
                                className="text-xs text-emerald-800 hover:underline cursor-pointer"
                              >
                                {row.topArticleTitle}
                              </button>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-700">
                            {row.eligibleArticleCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-extrabold tabular-nums text-emerald-900">
                            <span className="inline-flex items-center gap-1">
                              <Eye className="h-3.5 w-3.5 text-emerald-700" />
                              {row.totalViews.toLocaleString('en-IN')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Rules, Eligibility & Guidelines */}
        <section className="grid gap-4 md:grid-cols-2">
          {contest.rulesAndConditions && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <h3 className="font-serif text-base font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-emerald-700" />
                <span>ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು (Rules &amp; Conditions)</span>
              </h3>
              <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                {contest.rulesAndConditions}
              </p>
            </div>
          )}

          {contest.eligibilityRequirements && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <h3 className="font-serif text-base font-bold text-slate-900 flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-600" />
                <span>ಅರ್ಹತಾ ಮಾನದಂಡಗಳು (Eligibility Requirements)</span>
              </h3>
              <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                {contest.eligibilityRequirements}
              </p>
            </div>
          )}

          {contest.submissionGuidelines && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <h3 className="font-serif text-base font-bold text-slate-900 flex items-center gap-2">
                <PenSquare className="h-4 w-4 text-emerald-700" />
                <span>ಸಲ್ಲಿಕೆ ಮಾರ್ಗಸೂಚಿಗಳು (Submission Guidelines)</span>
              </h3>
              <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                {contest.submissionGuidelines}
              </p>
            </div>
          )}

          {contest.contactInfo && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <h3 className="font-serif text-base font-bold text-slate-900 flex items-center gap-2">
                <Info className="h-4 w-4 text-sky-700" />
                <span>ಸಂಪರ್ಕ ಮಾಹಿತಿ (Contact Information)</span>
              </h3>
              <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                {contest.contactInfo}
              </p>
            </div>
          )}
        </section>
      </main>

      <ContestSubmitModal
        isOpen={submitModalOpen}
        monthLabel={contest.contestName}
        isMonthOpen={isActive && participationAllowed}
        onClose={() => setSubmitModalOpen(false)}
        onSubmitted={() => {
          void loadDetail();
          onContestSubmitted?.();
        }}
        onOpenArticle={onOpenCommunityPost}
      />
    </div>
  );
};
