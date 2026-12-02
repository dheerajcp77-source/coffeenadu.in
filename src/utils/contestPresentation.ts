import type {
  AdvancedContestFinalLeaderboardRow,
  AdvancedContestRecord,
} from '../types/advancedContest.ts';
import type { ContestPrizeTier, ContestUserLeaderboardEntry } from '../types/contest.ts';

export type ContestCadenceKind = 'weekly' | 'monthly' | 'custom';

export interface ContestDurationMeta {
  kind: ContestCadenceKind;
  durationDays: number;
  cadenceLabelEn: string;
  cadenceLabelKn: string;
  leaderboardKickerEn: string;
  prizesKickerEn: string;
  prizesHeadingPrefixKn: string;
  rulesHeadingEn: string;
  resultsHeadingEn: string;
  countdownActiveLabelKn: string;
  eligibleNewsHeadingKn: string;
  emptyStateHeadingKn: string;
  qualityAnnouncementNoteKn: string;
  submitPeriodNoticeKn: string;
}

export function computeContestDurationDays(
  startsAtIso?: string,
  endsAtIso?: string,
  fallbackDays = 30
): number {
  const startMs = Date.parse(String(startsAtIso || ''));
  const endMs = Date.parse(String(endsAtIso || ''));
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
    const rawDays = Math.ceil((endMs - startMs) / (24 * 60 * 60 * 1000));
    return Math.max(1, rawDays);
  }
  return Math.max(1, Math.round(fallbackDays || 30));
}

export function deriveContestDurationMeta(input: {
  category?: string;
  contestName?: string;
  contestNameEn?: string;
  startsAtIso?: string;
  endsAtIso?: string;
  durationDays?: number;
}): ContestDurationMeta {
  const durationDays = computeContestDurationDays(
    input.startsAtIso,
    input.endsAtIso,
    input.durationDays ?? 30
  );
  const combinedText = `${input.category || ''} ${input.contestName || ''} ${input.contestNameEn || ''}`.toLowerCase();

  let kind: ContestCadenceKind;
  if (
    combinedText.includes('weekly') ||
    combinedText.includes('ವಾರದ') ||
    durationDays <= 10
  ) {
    kind = 'weekly';
  } else if (
    combinedText.includes('monthly') ||
    combinedText.includes('ಮಾಸಿಕ') ||
    combinedText.includes('ತಿಂಗಳ') ||
    (durationDays >= 26 && durationDays <= 35)
  ) {
    kind = 'monthly';
  } else {
    kind = 'custom';
  }

  if (kind === 'weekly') {
    const dayLabel = durationDays === 7 ? '7-Day Weekly' : `${durationDays}-Day Weekly`;
    return {
      kind,
      durationDays,
      cadenceLabelEn: 'Weekly Contest',
      cadenceLabelKn: 'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      leaderboardKickerEn: `${dayLabel} Automatic Views Leaderboard`,
      prizesKickerEn: 'Weekly Cash Prize Structure',
      prizesHeadingPrefixKn: 'ವಾರದ ನಗದು ಬಹುಮಾನಗಳು',
      rulesHeadingEn: 'Weekly Contest Rules & Guidelines',
      resultsHeadingEn: 'Weekly Results & Winners',
      countdownActiveLabelKn: `${durationDays} ದಿನಗಳ ವಾರದ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಕ್ಕೆ ಬಾಕಿ ಸಮಯ`,
      eligibleNewsHeadingKn: 'ಈ ವಾರದ ಸ್ಪರ್ಧೆಯ ಎಲ್ಲಾ ಅರ್ಹ ಸುದ್ದಿಗಳು',
      emptyStateHeadingKn: `ಈ ${durationDays} ದಿನಗಳ ವಾರದ ಸ್ಪರ್ಧೆ ಪ್ರಾರಂಭವಾಗಿದೆ!`,
      qualityAnnouncementNoteKn:
        'ವಾರದ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯದ ನಂತರ ಆಡ್ಮಿನ್ ಪರಿಶೀಲನೆಯಿಂದ ಘೋಷಿಸಲಾಗುವುದು',
      submitPeriodNoticeKn: `${durationDays} ದಿನಗಳ ವಾರದ ಸ್ಪರ್ಧಾ ಅವಧಿಯಲ್ಲಿ`,
    };
  }

  if (kind === 'monthly') {
    return {
      kind,
      durationDays,
      cadenceLabelEn: 'Monthly Contest',
      cadenceLabelKn: 'ತಿಂಗಳ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      leaderboardKickerEn: `${durationDays}-Day Automatic Views Leaderboard`,
      prizesKickerEn: 'Monthly Cash Prize Structure',
      prizesHeadingPrefixKn: 'ತಿಂಗಳ ನಗದು ಬಹುಮಾನಗಳು',
      rulesHeadingEn: 'Monthly Contest Rules & Guidelines',
      resultsHeadingEn: 'Monthly Results & Previous Winners',
      countdownActiveLabelKn: `${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಕ್ಕೆ ಬಾಕಿ ಸಮಯ`,
      eligibleNewsHeadingKn: 'ಈ ತಿಂಗಳ ಎಲ್ಲಾ ಅರ್ಹ ಸ್ಪರ್ಧಾ ಸುದ್ದಿಗಳು',
      emptyStateHeadingKn: `ಈ ${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧೆ ಪ್ರಾರಂಭವಾಗಿದೆ!`,
      qualityAnnouncementNoteKn:
        'ತಿಂಗಳ ಅಂತ್ಯದಲ್ಲಿ ಆಡ್ಮಿನ್ ಪರಿಶೀಲನೆಯ ನಂತರ ಘೋಷಿಸಲಾಗುವುದು',
      submitPeriodNoticeKn: `${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧಾ ಅವಧಿಯಲ್ಲಿ`,
    };
  }

  return {
    kind,
    durationDays,
    cadenceLabelEn: `${durationDays}-Day Contest`,
    cadenceLabelKn: 'ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
    leaderboardKickerEn: `${durationDays}-Day Automatic Views Leaderboard`,
    prizesKickerEn: 'Contest Cash Prize Structure',
    prizesHeadingPrefixKn: 'ಸ್ಪರ್ಧೆಯ ನಗದು ಬಹುಮಾನಗಳು',
    rulesHeadingEn: 'Contest Rules & Guidelines',
    resultsHeadingEn: 'Contest Results & Winners',
    countdownActiveLabelKn: `${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಕ್ಕೆ ಬಾಕಿ ಸಮಯ`,
    eligibleNewsHeadingKn: 'ಈ ಸ್ಪರ್ಧೆಯ ಎಲ್ಲಾ ಅರ್ಹ ಸುದ್ದಿಗಳು',
    emptyStateHeadingKn: `ಈ ${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧೆ ಪ್ರಾರಂಭವಾಗಿದೆ!`,
    qualityAnnouncementNoteKn:
      'ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯದ ನಂತರ ಆಡ್ಮಿನ್ ಪರಿಶೀಲನೆಯಿಂದ ಘೋಷಿಸಲಾಗುವುದು',
    submitPeriodNoticeKn: `${durationDays} ದಿನಗಳ ಸ್ಪರ್ಧಾ ಅವಧಿಯಲ್ಲಿ`,
  };
}

export function buildPrizeTiersFromManagedContest(
  contest: Pick<
    AdvancedContestRecord,
    | 'firstPrizeAmountInr'
    | 'secondPrizeAmountInr'
    | 'thirdPrizeAmountInr'
    | 'additionalPrizes'
  >
): ContestPrizeTier[] {
  const tiers: ContestPrizeTier[] = [
    {
      rank: 1,
      labelEn: '1st Prize — Most Viewed Eligible News',
      labelKn: 'ಪ್ರಥಮ ಬಹುಮಾನ — ಅತಿ ಹೆಚ್ಚು ವೀಕ್ಷಣೆ',
      amountInr: Math.max(0, Math.round(contest.firstPrizeAmountInr || 0)),
      type: 'views',
    },
    {
      rank: 2,
      labelEn: '2nd Prize — Second Most Viewed News',
      labelKn: 'ದ್ವಿತೀಯ ಬಹುಮಾನ — 2ನೇ ಅತಿ ಹೆಚ್ಚು ವೀಕ್ಷಣೆ',
      amountInr: Math.max(0, Math.round(contest.secondPrizeAmountInr || 0)),
      type: 'views',
    },
    {
      rank: 3,
      labelEn: '3rd Prize — Third Most Viewed News',
      labelKn: 'ತೃತೀಯ ಬಹುಮಾನ — 3ನೇ ಅತಿ ಹೆಚ್ಚು ವೀಕ್ಷಣೆ',
      amountInr: Math.max(0, Math.round(contest.thirdPrizeAmountInr || 0)),
      type: 'views',
    },
  ];

  (contest.additionalPrizes || []).forEach((extra, idx) => {
    const rankNum = (4 + idx) as 4;
    tiers.push({
      rank: rankNum,
      labelEn: `4th Prize — ${extra.description || extra.title || 'Special Award'}`,
      labelKn: extra.title || `${4 + idx}ನೇ ವಿಶೇಷ ಬಹುಮಾನ`,
      amountInr: Math.max(0, Math.round(extra.amountInr || 0)),
      type: 'quality',
    });
  });

  return tiers;
}

export function parseMultilineTextItems(text?: string): string[] {
  if (!text) return [];
  return String(text)
    .split(/\r?\n+/)
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s*/, '')
        .replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '')
        .trim()
    )
    .filter((line) => line.length > 0);
}

export function mapSnapshotRowsToUserLeaderboard(
  rows: AdvancedContestFinalLeaderboardRow[],
  contest: Pick<AdvancedContestRecord, 'linkedMonthKey' | 'contestName' | 'contestNameEn'>
): ContestUserLeaderboardEntry[] {
  return (rows || []).map((row, idx) => ({
    rank: row.rank || idx + 1,
    participantKey: row.userId || `snap_${idx}_${row.displayName}`,
    displayName: row.displayName,
    eligibleArticleCount: row.eligibleArticleCount || 0,
    totalVerifiedViews: row.totalViews || 0,
    totalPageViews: row.totalViews || 0,
    competitionPeriodId: contest.linkedMonthKey,
    competitionPeriodLabelEn: contest.contestNameEn || contest.contestName,
    competitionPeriodLabelKn: contest.contestName,
    isFrozenSnapshot: true,
    topArticles:
      row.topArticleSlug && row.topArticleTitle
        ? [
            {
              id: `snap_art_${idx}`,
              slug: row.topArticleSlug,
              title: row.topArticleTitle,
              eligibleViews: row.totalViews || 0,
              publishedAt: '',
            },
          ]
        : [],
  }));
}

export function formatIstDateRangeLabel(startsAtIso: string, endsAtIso: string): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    const startMs = Date.parse(startsAtIso);
    const endMs = Date.parse(endsAtIso);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return `${startsAtIso.slice(0, 10)} – ${endsAtIso.slice(0, 10)}`;
    }
    return `${fmt.format(new Date(startMs))} – ${fmt.format(new Date(endMs))}`;
  } catch {
    return `${startsAtIso.slice(0, 10)} – ${endsAtIso.slice(0, 10)}`;
  }
}

export function formatIstMonthYearLabel(iso: string): string {
  try {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    return new Intl.DateTimeFormat('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}
