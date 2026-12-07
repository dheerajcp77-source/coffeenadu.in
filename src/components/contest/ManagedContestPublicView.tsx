import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  Megaphone,
  PenSquare,
  Phone,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_KANNADA_END_ANNOUNCEMENT,
  DEFAULT_KANNADA_WINNERS_CLOSING,
  type ManagedContestEntry,
  type ManagedContestRecord,
} from '../../types/managedContest';
import {
  buildFormattedKannadaWinners,
  isManagedContestOpenForSubmissions,
} from '../../utils/managedContestSanitizer';
import {
  submitCustomManagedContestEntry,
  subscribeToManagedContestEntries,
  subscribeToPublicManagedContests,
} from '../../services/managedContestStore';

interface ManagedContestPublicViewProps {
  mode?: 'active' | 'ended' | 'all';
  activeMonthKey?: string;
  onOpenLegacySubmit?: () => void;
}

function formatKannadaDateTime(iso: string): string {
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

const CustomContestEntriesPreview: React.FC<{ contestId: string }> = ({ contestId }) => {
  const [entries, setEntries] = useState<ManagedContestEntry[]>([]);

  useEffect(() => {
    return subscribeToManagedContestEntries(contestId, false, setEntries);
  }, [contestId]);

  if (entries.length === 0) return null;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
          ಸಲ್ಲಿಕೆಯಾದ ವರದಿಗಳು ({entries.length})
        </h4>
      </div>
      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
        {entries.slice(0, 6).map((entry) => (
          <div
            key={entry.id}
            className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
          >
            <p className="font-bold text-[#0F172A]">{entry.title}</p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {entry.contributorName} · {entry.location}
            </p>
            {entry.summary && (
              <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{entry.summary}</p>
            )}
            {entry.articleUrl && (
              <a
                href={entry.articleUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-flex items-center gap-1 font-semibold text-[#2563EB] underline"
              >
                <span>ವರದಿ ಓದಿ</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export const ManagedContestPublicView: React.FC<ManagedContestPublicViewProps> = ({
  mode = 'active',
  activeMonthKey,
  onOpenLegacySubmit,
}) => {
  const [contests, setContests] = useState<ManagedContestRecord[]>([]);
  const [submitContest, setSubmitContest] = useState<ManagedContestRecord | null>(null);
  const [expandedRulesId, setExpandedRulesId] = useState<string | null>(null);
  const [failedBannerIds, setFailedBannerIds] = useState<Record<string, boolean>>({});

  // Custom contest submission modal form state
  const [subName, setSubName] = useState('');
  const [subLocation, setSubLocation] = useState('ಕೊಪ್ಪ');
  const [subPhone, setSubPhone] = useState('');
  const [subTitle, setSubTitle] = useState('');
  const [subSummary, setSubSummary] = useState('');
  const [subArticleUrl, setSubArticleUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState('');
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    const unsub = subscribeToPublicManagedContests((state) => {
      setContests(state.contests);
    });
    return unsub;
  }, []);

  const visibleContests = useMemo(
    () =>
      contests.filter((c) => {
        if (mode === 'active') {
          return c.status === 'active' || c.status === 'upcoming';
        }
        if (mode === 'ended') {
          return c.status === 'ended';
        }
        return c.status === 'active' || c.status === 'upcoming' || c.status === 'ended';
      }),
    [contests, mode]
  );

  // For 'active' mode: skip rendering if only the legacy active contest exists without custom announcements.
  // For 'ended' mode (inside Previous Winners section): always render any ended contests & winners.
  const shouldRenderSection = useMemo(() => {
    if (visibleContests.length === 0) return false;
    if (mode === 'ended') return true;
    return visibleContests.some(
      (c) =>
        !c.isLegacyMonthlyContest ||
        c.status !== 'active' ||
        Boolean(c.endAnnouncement) ||
        c.winnersPublished ||
        c.announcements.some((a) => a.active)
    );
  }, [visibleContests, mode]);

  if (!shouldRenderSection) {
    return null;
  }

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitContest) return;
    setSubmitting(true);
    setSubmitError('');
    setSubmitFeedback('');
    try {
      await submitCustomManagedContestEntry(submitContest.id, {
        contributorName: subName,
        location: subLocation,
        contactPhone: subPhone,
        title: subTitle,
        summary: subSummary,
        articleUrl: subArticleUrl,
      });
      setSubmitFeedback('ನಿಮ್ಮ ಸ್ಪರ್ಧಾ ವರದಿ ಯಶಸ್ವಿಯಾಗಿ ಸಲ್ಲಿಕೆಯಾಗಿದೆ! ಧನ್ಯವಾದಗಳು.');
      setSubTitle('');
      setSubSummary('');
      setSubArticleUrl('');
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'ವರದಿ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Live Contests & Official Announcements"
      data-testid="managed-contests-public-section"
      className="space-y-6"
    >
      {visibleContests.map((contest) => {
        const isEnded = contest.status === 'ended';
        const isUpcoming = contest.status === 'upcoming';
        const isOpenNow = isManagedContestOpenForSubmissions(contest);
        const activeAnnouncements = contest.announcements.filter((a) => a.active);
        const formattedWinners = buildFormattedKannadaWinners(contest);
        const showRules = expandedRulesId === contest.id;

        const headingText = isEnded
          ? '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ!'
          : isUpcoming
          ? '🎉 ಹೊಸ ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ!'
          : '🏆 ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿದೆ!';

        const borderTone = isEnded
          ? 'border-rose-300 bg-white'
          : isUpcoming
          ? 'border-[#BFDBFE] bg-white'
          : 'border-[#BFDBFE] bg-white';

        const headerBannerTone = isEnded
          ? 'bg-gradient-to-r from-rose-950 via-rose-900 to-[#0F172A] text-white'
          : isUpcoming
          ? 'bg-gradient-to-r from-[#0F172A] via-[#172554] to-[#1E3A8A] text-white'
          : 'bg-gradient-to-r from-[#0F172A] via-[#172554] to-[#1E3A8A] text-white';

        return (
          <article
            key={contest.id}
            data-testid={`public-contest-card-${contest.id}`}
            className={`overflow-hidden rounded-2xl border shadow-sm ${borderTone}`}
          >
            {/* Status Header Bar */}
            <div className={`px-5 py-5 sm:px-7 ${headerBannerTone}`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                    <span>{contest.category}</span>
                    <span className="text-white/40">•</span>
                    <span data-testid={`public-contest-status-${contest.id}`}>
                      {isEnded ? 'ENDED · ಮುಕ್ತಾಯಗೊಂಡಿದೆ' : isUpcoming ? 'UPCOMING · ಶೀಘ್ರದಲ್ಲಿ' : 'ACTIVE · ಪ್ರಗತಿಯಲ್ಲಿದೆ'}
                    </span>
                  </div>
                  <h2 className="font-serif text-xl font-extrabold leading-snug text-white sm:text-2xl">
                    {headingText}
                  </h2>
                  <p className="text-base font-bold text-[#93C5FD]">
                    {contest.nameKn || contest.name}
                  </p>
                  {contest.nameKn && contest.nameKn !== contest.name && (
                    <p className="text-xs text-white/80">{contest.name}</p>
                  )}
                </div>

                <div className="rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-right backdrop-blur-sm">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#93C5FD]">
                    ಒಟ್ಟು ಬಹುಮಾನ (Total Prize)
                  </p>
                  <p className="font-serif text-2xl font-extrabold tabular-nums text-white sm:text-3xl">
                    ₹{contest.totalPrizeAmount.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
            </div>

            {contest.bannerImageUrl && !failedBannerIds[contest.id] && (
              <div className="max-h-60 w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                <img
                  src={contest.bannerImageUrl}
                  alt={contest.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedBannerIds((prev) => ({ ...prev, [contest.id]: true }))
                  }
                  className="h-full max-h-60 w-full object-cover"
                />
              </div>
            )}

            <div className="space-y-5 p-5 sm:p-7">
              {/* ENDED ANNOUNCEMENT BLOCK */}
              {isEnded && (
                <div
                  data-testid={`contest-end-announcement-${contest.id}`}
                  className="rounded-xl border border-rose-200 bg-rose-50/90 p-4 sm:p-5"
                >
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-rose-800">
                    <Flag className="h-4 w-4" />
                    <span>ಅಧಿಕೃತ ಮುಕ್ತಾಯ ಪ್ರಕಟಣೆ (Official Contest End Announcement)</span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-sm font-semibold leading-relaxed text-rose-950 sm:text-base">
                    {contest.endAnnouncement || DEFAULT_KANNADA_END_ANNOUNCEMENT}
                  </p>
                  <p className="mt-2 text-xs font-medium text-rose-800/80">
                    ಈ ಸ್ಪರ್ಧೆಗೆ ಹೊಸ ಪ್ರವೇಶಗಳನ್ನು ಸ್ವೀಕರಿಸಲಾಗುವುದಿಲ್ಲ. ಈಗಾಗಲೇ ಸಲ್ಲಿಕೆಯಾದ ಎಲ್ಲಾ ವರದಿಗಳು ಮತ್ತು ವೀಕ್ಷಣೆಗಳು ಸುರಕ್ಷಿತವಾಗಿವೆ.
                  </p>
                </div>
              )}

              {/* PUBLISHED KANNADA WINNERS BLOCK (Exact Template) */}
              {contest.winnersPublished && formattedWinners.lines.length > 0 && (
                <div
                  data-testid={`contest-winners-block-${contest.id}`}
                  className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-5 text-[#0F172A]"
                >
                  <h3 className="font-serif text-xl font-extrabold text-[#0F172A]">
                    {formattedWinners.heading}
                  </h3>

                  <div className="mt-3.5 space-y-2.5">
                    {formattedWinners.lines.map((line) => (
                      <div
                        key={line.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-white px-4 py-3 shadow-xs"
                      >
                        <div>
                          <p className="text-sm font-extrabold text-[#0F172A] sm:text-base">
                            {line.formattedLine}
                          </p>
                          {line.description && (
                            <p className="mt-0.5 text-xs text-slate-600">{line.description}</p>
                          )}
                        </div>
                        {line.amountInr > 0 && (
                          <span className="font-serif text-lg font-extrabold tabular-nums text-[#2563EB]">
                            ₹{line.amountInr.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <p className="mt-4 border-t border-[#BFDBFE] pt-3 text-sm font-bold leading-relaxed text-[#0F172A]">
                    {DEFAULT_KANNADA_WINNERS_CLOSING}
                  </p>
                </div>
              )}

              {/* Active / Upcoming Announcements (Non-duplicate if already shown in End block) */}
              {!isEnded &&
                (contest.customAnnouncement || activeAnnouncements.length > 0) && (
                  <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#2563EB]">
                      <Megaphone className="h-4 w-4" />
                      <span>ಪ್ರಮುಖ ಪ್ರಕಟಣೆ (Announcement)</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-sm font-semibold text-[#0F172A]">
                      {activeAnnouncements[0]?.message || contest.customAnnouncement}
                    </p>
                  </div>
                )}

              {/* Contest Description & Schedule */}
              <div className="grid gap-4 lg:grid-cols-[1.35fr_0.95fr]">
                <div className="space-y-3">
                  {contest.description && (
                    <p className="text-sm leading-relaxed text-slate-700">
                      {contest.description}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-4 w-4 text-[#2563EB]" />
                      ಆರಂಭ: <strong className="text-[#0F172A]">{formatKannadaDateTime(contest.startDateIso)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-[#2563EB]" />
                      ಅಂತಿಮ: <strong className="text-[#0F172A]">{formatKannadaDateTime(contest.endDateIso)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Users className="h-4 w-4 text-[#2563EB]" />
                      ಸಲ್ಲಿಕೆಗಳು: <strong className="text-[#0F172A]">{contest.submissionCount}</strong>
                    </span>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {!isEnded && !isUpcoming && isOpenNow && (
                      <button
                        type="button"
                        data-testid={`public-contest-submit-btn-${contest.id}`}
                        onClick={() => {
                          const matchesPrimaryPeriod =
                            contest.isLegacyMonthlyContest ||
                            Boolean(
                              activeMonthKey &&
                                (contest.id === activeMonthKey ||
                                  contest.linkedMonthKey === activeMonthKey)
                            );
                          if (matchesPrimaryPeriod && onOpenLegacySubmit) {
                            onOpenLegacySubmit();
                          } else {
                            setSubmitFeedback('');
                            setSubmitError('');
                            setSubmitContest(contest);
                          }
                        }}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] cursor-pointer"
                      >
                        <PenSquare className="h-4 w-4" />
                        <span>ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿ (Submit Entry)</span>
                      </button>
                    )}

                    {isUpcoming && (
                      <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-bold text-[#0F172A]">
                        <Clock className="h-4 w-4 text-[#2563EB]" />
                        <span>ಶೀಘ್ರದಲ್ಲೇ ಸಲ್ಲಿಕೆಗಳು ಆರಂಭವಾಗಲಿವೆ</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRulesId(showRules ? null : contest.id)
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-[#0F172A] hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      <BookOpen className="h-4 w-4 text-[#2563EB]" />
                      <span>{showRules ? 'ನಿಯಮಗಳನ್ನು ಮರೆಮಾಡಿ' : 'ನಿಯಮಗಳು ಮತ್ತು ಸೂಚನೆಗಳು'}</span>
                    </button>
                  </div>
                </div>

                {/* Prize Breakdown Box */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                    ಬಹುಮಾನಗಳ ವಿವರ (Prize Breakdown)
                  </p>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-[#3B82F6] bg-[#EFF6FF] p-2">
                      <div className="text-[10px] font-bold text-[#2563EB]">🥇 1ನೇ</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[#0F172A]">
                        ₹{contest.firstPrizeAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2">
                      <div className="text-[10px] font-bold text-slate-600">🥈 2ನೇ</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[#0F172A]">
                        ₹{contest.secondPrizeAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2">
                      <div className="text-[10px] font-bold text-slate-600">🥉 3ನೇ</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[#0F172A]">
                        ₹{contest.thirdPrizeAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                  {contest.additionalPrizes.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {contest.additionalPrizes.map((ap) => (
                        <div
                          key={ap.id}
                          className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-semibold text-slate-700">{ap.label}</span>
                          <span className="font-bold tabular-nums text-[#2563EB]">
                            ₹{ap.amountInr.toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Expandable Rules, Eligibility, Guidelines & Contact */}
              {showRules && (
                <div className="grid gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <h4 className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                      <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
                      <span>ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು (Rules &amp; Conditions)</span>
                    </h4>
                    <p className="mt-1.5 whitespace-pre-line leading-relaxed text-slate-700">
                      {contest.rulesAndConditions || '—'}
                    </p>
                  </div>

                  <div>
                    <h4 className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                      <CheckCircle2 className="h-4 w-4 text-[#2563EB]" />
                      <span>ಅರ್ಹತೆ ಮತ್ತು ಸಲ್ಲಿಕೆ ಸೂಚನೆಗಳು (Eligibility &amp; Guidelines)</span>
                    </h4>
                    <p className="mt-1.5 whitespace-pre-line leading-relaxed text-slate-700">
                      {contest.eligibilityRequirements}
                      {contest.submissionGuidelines ? `\n\n${contest.submissionGuidelines}` : ''}
                    </p>
                    <p className="mt-2 font-semibold text-slate-800">
                      ಪ್ರತಿ ಬಳಕೆದಾರರಿಗೆ ಗರಿಷ್ಠ ಸಲ್ಲಿಕೆಗಳು: {contest.maxSubmissionsPerUser}
                    </p>
                    {contest.contactInfo && (
                      <p className="mt-1 inline-flex items-center gap-1 font-semibold text-[#2563EB]">
                        <Phone className="h-3.5 w-3.5" />
                        <span>ಸಂಪರ್ಕ: {contest.contactInfo}</span>
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Custom contest entries preview */}
              {!contest.isLegacyMonthlyContest && (
                <CustomContestEntriesPreview contestId={contest.id} />
              )}
            </div>
          </article>
        );
      })}

      {/* Custom Managed Contest Submission Modal */}
      {submitContest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Submit entry to ${submitContest.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  {submitContest.category}
                </p>
                <h3 className="font-serif text-lg font-bold text-[#0F172A]">
                  {submitContest.nameKn || submitContest.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSubmitContest(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close submission modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {submitFeedback && (
              <div className="mt-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-xs font-semibold text-[#0F172A]">
                {submitFeedback}
              </div>
            )}
            {submitError && (
              <div className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
                {submitError}
              </div>
            )}

            <form onSubmit={(e) => void handleCustomSubmit(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-800">
                  ನಿಮ್ಮ ಹೆಸರು (Contributor Name) *
                </label>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="ಪೂರ್ಣ ಹೆಸರು"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F172A]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    ಊರು / ಸ್ಥಳ (Location) *
                  </label>
                  <input
                    type="text"
                    required
                    value={subLocation}
                    onChange={(e) => setSubLocation(e.target.value)}
                    placeholder="ಕೊಪ್ಪ, ಶೃಂಗೇರಿ..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (Private Contact)
                  </label>
                  <input
                    type="tel"
                    value={subPhone}
                    onChange={(e) => setSubPhone(e.target.value)}
                    placeholder="ಬಹುಮಾನ ಸಂಪರ್ಕಕ್ಕಾಗಿ"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800">
                  ವರದಿ ಶೀರ್ಷಿಕೆ (News Headline) *
                </label>
                <input
                  type="text"
                  required
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                  placeholder="ಸ್ಪಷ್ಟ ಕನ್ನಡ ಶೀರ್ಷಿಕೆ"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F172A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800">
                  ವರದಿ ವಿವರಣೆ (Report Summary) *
                </label>
                <textarea
                  required
                  rows={4}
                  value={subSummary}
                  onChange={(e) => setSubSummary(e.target.value)}
                  placeholder="ನಿಮ್ಮೂರಿನ ಸುದ್ದಿ ವಿವರ..."
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-[#0F172A]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800">
                  ಲೇಖನ ಲಿಂಕ್ (Optional Link)
                </label>
                <input
                  type="url"
                  value={subArticleUrl}
                  onChange={(e) => setSubArticleUrl(e.target.value)}
                  placeholder="https://coffeenadu.in/..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F172A]"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSubmitContest(null)}
                  className="min-h-[42px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  {submitting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>ವರದಿ ಸಲ್ಲಿಸಿ</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
