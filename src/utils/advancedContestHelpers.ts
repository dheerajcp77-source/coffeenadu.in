import type {
  AdvancedContestAdditionalPrize,
  AdvancedContestFinalLeaderboardRow,
  AdvancedContestRecord,
  AdvancedContestStatus,
  AdvancedContestWinnerItem,
  AdvancedWinnerPlace,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
} from '../types/advancedContest';
import type {
  ContestEditableContent,
  ContestMonthRecord,
  ContestUserLeaderboardEntry,
} from '../types/contest';

// =============================================================================
// OFFICIAL KANNADA COPY CONSTANTS (EXACT SPECIFICATION)
// =============================================================================

export const DEFAULT_CONTEST_END_ANNOUNCEMENT_KN =
  'ಪ್ರಸ್ತುತ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಧನ್ಯವಾದಗಳು. ವಿಜೇತರ ಪಟ್ಟಿಯನ್ನು ಕೆಳಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಸ್ಪರ್ಧೆಯ ವಿವರಗಳಿಗಾಗಿ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಜೊತೆ ಸಂಪರ್ಕದಲ್ಲಿರಿ!';

export const CONTEST_NOT_STARTED_MESSAGE_KN =
  'ಈ ಸ್ಪರ್ಧೆ ಇನ್ನೂ ಪ್ರಾರಂಭವಾಗಿಲ್ಲ. ಸ್ಪರ್ಧೆ ಆರಂಭವಾದ ನಂತರ ನೀವು ಭಾಗವಹಿಸಬಹುದು.';

export const PUBLIC_CONTEST_ACTIVE_HEADING_KN = '🏆 ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿದೆ!';
export const PUBLIC_CONTEST_UPCOMING_HEADING_KN = '🎉 ಹೊಸ ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ!';
export const PUBLIC_CONTEST_ENDED_HEADING_KN = '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ!';
export const PREVIOUS_CONTESTS_HEADING_KN = 'ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳು';
export const PREVIOUS_CONTESTS_HEADING_EN = 'Previous Contests';

export const PUBLIC_WINNERS_HEADING_KN = '🏆 ಸ್ಪರ್ಧೆಯ ವಿಜೇತರು';
export const PUBLIC_WINNERS_THANKYOU_KN =
  'ಪ್ರತಿಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ತಂಡದಿಂದ ಹೃತ್ಪೂರ್ವಕ ಧನ್ಯವಾದಗಳು ಮತ್ತು ಅಭಿನಂದನೆಗಳು!';

export const WINNER_PLACE_LABELS: Record<
  AdvancedWinnerPlace,
  { emoji: string; labelKn: string; labelEn: string; defaultOrder: number }
> = {
  first: { emoji: '🥇', labelKn: 'ಪ್ರಥಮ ಬಹುಮಾನ', labelEn: '1st Prize', defaultOrder: 1 },
  second: { emoji: '🥈', labelKn: 'ದ್ವಿತೀಯ ಬಹುಮಾನ', labelEn: '2nd Prize', defaultOrder: 2 },
  third: { emoji: '🥉', labelKn: 'ತೃತೀಯ ಬಹುಮಾನ', labelEn: '3rd Prize', defaultOrder: 3 },
  special: { emoji: '🏅', labelKn: 'ವಿಶೇಷ ಬಹುಮಾನ', labelEn: 'Special Award', defaultOrder: 4 },
};

export const LEGACY_MONTHLY_CONTEST_ID = 'contest_monthly_1500_primary';

export const CONTEST_CATEGORIES = [
  'ಸ್ಥಳೀಯ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Local News)',
  'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Weekly Contest)',
  'ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Special Contest)',
  'ಗ್ರಾಮೀಣ ವರದಿ ಸ್ಪರ್ಧೆ (Rural Reporting)',
  'ವರ್ಷದ ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Annual Special)',
  'ಮಾಸಿಕ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Monthly Contest)',
  'ಸಮುದಾಯ ವರದಿ ಸ್ಪರ್ಧೆ (Community Report)',
] as const;

export const ALLOWED_ADVANCED_STATUSES: ReadonlyArray<AdvancedContestStatus> = [
  'draft',
  'upcoming',
  'active',
  'ended',
];

// =============================================================================
// SANITIZATION & ID HELPERS
// =============================================================================

function cleanSingleLine(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const effective = s || fallback;
  return effective.slice(0, maxLen);
}

function cleanMultiline(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\r\n/g, '\n')
    .trim();
  const effective = s || fallback;
  return effective.slice(0, maxLen);
}

function toSafeNumber(raw: unknown, min = 0, max = 100_000_000, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function sanitizeManagedContestId(raw: unknown, fallbackPrefix = 'contest'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (!cleaned) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${fallbackPrefix}_${Date.now().toString(36)}_${rand}`;
  }
  return cleaned.slice(0, 100);
}

export function normalizeContestStatus(raw: unknown): AdvancedContestStatus {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower === 'draft' || lower === 'upcoming' || lower === 'active' || lower === 'ended') {
    return lower;
  }
  return 'draft';
}

export function sanitizeBannerImageUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.length > 250_000) return '';
  if (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('/api/media/') ||
    s.startsWith('data:image/')
  ) {
    return s;
  }
  return '';
}

export function sanitizeAdditionalPrizes(
  raw: unknown
): AdvancedContestAdditionalPrize[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 15)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<AdvancedContestAdditionalPrize>;
      const title = cleanSingleLine(obj.title, 120);
      const amountInr = toSafeNumber(obj.amountInr, 0, 10_000_000, 0);
      const description = cleanSingleLine(obj.description, 300);
      return {
        id: sanitizeManagedContestId(obj.id, `aprize_${idx + 1}`).slice(0, 64),
        title,
        amountInr,
        ...(description ? { description } : {}),
      };
    })
    .filter((p) => p.title.length > 0 || p.amountInr > 0);
}

export function sanitizeAdvancedWinnersList(raw: unknown): AdvancedContestWinnerItem[] {
  if (!Array.isArray(raw)) return [];
  const list: AdvancedContestWinnerItem[] = [];
  raw.slice(0, 25).forEach((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Partial<AdvancedContestWinnerItem>;
    const winnerName = cleanSingleLine(obj.winnerName, 120);
    if (!winnerName) return;

    const place: AdvancedWinnerPlace =
      obj.place === 'first' ||
      obj.place === 'second' ||
      obj.place === 'third' ||
      obj.place === 'special'
        ? obj.place
        : idx === 0
        ? 'first'
        : idx === 1
        ? 'second'
        : idx === 2
        ? 'third'
        : 'special';

    const meta = WINNER_PLACE_LABELS[place];
    const rankOrder = toSafeNumber(
      obj.rankOrder,
      1,
      50,
      place === 'special' ? Math.max(4, idx + 1) : meta.defaultOrder
    );
    const labelKn = cleanSingleLine(obj.labelKn, 80, meta.labelKn);
    const labelEn = cleanSingleLine(obj.labelEn, 80, meta.labelEn);
    const prizeAmountInr = toSafeNumber(obj.prizeAmountInr, 0, 10_000_000, 0);
    const hasViews =
      obj.views !== undefined &&
      obj.views !== null &&
      String(obj.views).trim() !== '' &&
      Number.isFinite(Number(obj.views));
    const views = hasViews ? toSafeNumber(obj.views, 0, 100_000_000, 0) : undefined;
    const description = cleanSingleLine(obj.description, 300);
    const entryId = cleanSingleLine(obj.entryId, 120);
    const articleTitle = cleanSingleLine(obj.articleTitle, 240);
    const articleSlug = cleanSingleLine(obj.articleSlug, 180);

    list.push({
      id: sanitizeManagedContestId(obj.id, `win_${place}_${idx + 1}`).slice(0, 64),
      place,
      rankOrder,
      labelKn,
      labelEn,
      winnerName,
      prizeAmountInr,
      ...(views !== undefined ? { views } : {}),
      ...(description ? { description } : {}),
      ...(entryId ? { entryId } : {}),
      ...(articleTitle ? { articleTitle } : {}),
      ...(articleSlug ? { articleSlug } : {}),
    });
  });

  return list.sort((a, b) => a.rankOrder - b.rankOrder);
}

export function sanitizeFinalLeaderboardSnapshot(
  raw: unknown
): AdvancedContestFinalLeaderboardRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: AdvancedContestFinalLeaderboardRow[] = [];
  raw.slice(0, 50).forEach((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Partial<AdvancedContestFinalLeaderboardRow>;
    const displayName = cleanSingleLine(obj.displayName, 120);
    if (!displayName) return;
    const rank = toSafeNumber(obj.rank, 1, 500, idx + 1);
    const totalViews = toSafeNumber(obj.totalViews, 0, 100_000_000, 0);
    const eligibleArticleCount = toSafeNumber(obj.eligibleArticleCount, 0, 5000, 0);
    const userId = cleanSingleLine(obj.userId, 120);
    const topArticleTitle = cleanSingleLine(obj.topArticleTitle, 240);
    const topArticleSlug = cleanSingleLine(obj.topArticleSlug, 180);
    rows.push({
      rank,
      ...(userId ? { userId } : {}),
      displayName,
      totalViews,
      eligibleArticleCount,
      ...(topArticleTitle ? { topArticleTitle } : {}),
      ...(topArticleSlug ? { topArticleSlug } : {}),
    });
  });
  return rows.sort((a, b) => a.rank - b.rank);
}

export function toFinalLeaderboardRowsFromUserLeaderboard(
  leaderboard: ContestUserLeaderboardEntry[]
): AdvancedContestFinalLeaderboardRow[] {
  if (!Array.isArray(leaderboard)) return [];
  return leaderboard.slice(0, 50).map((row, idx) => {
    const topArticle = row.topArticles?.[0];
    return {
      rank: row.rank || idx + 1,
      userId: row.participantKey,
      displayName: cleanSingleLine(row.displayName, 120, 'ಸ್ಪರ್ಧಿ'),
      totalViews: Math.max(0, Math.round(row.totalVerifiedViews || 0)),
      eligibleArticleCount: Math.max(0, Math.round(row.eligibleArticleCount || 0)),
      ...(topArticle?.title ? { topArticleTitle: cleanSingleLine(topArticle.title, 240) } : {}),
      ...(topArticle?.slug ? { topArticleSlug: cleanSingleLine(topArticle.slug, 180) } : {}),
    };
  });
}

/**
 * Automatically maps top participants ranked by combined total views to structured winners
 * using the contest's configured prize tiers (1st, 2nd, 3rd + additional prizes up to numberOfWinners).
 */
export function buildAutoFinalizedWinnersFromLeaderboard(
  contest: Pick<
    AdvancedContestRecord,
    | 'firstPrizeAmountInr'
    | 'secondPrizeAmountInr'
    | 'thirdPrizeAmountInr'
    | 'additionalPrizes'
    | 'numberOfWinners'
  >,
  leaderboard: ContestUserLeaderboardEntry[]
): AdvancedContestWinnerItem[] {
  const ranked = [...(leaderboard || [])]
    .filter((row) => row && row.displayName && row.eligibleArticleCount > 0)
    .sort((a, b) => (b.totalVerifiedViews || 0) - (a.totalVerifiedViews || 0));

  const maxWinners = Math.max(1, Math.min(25, contest.numberOfWinners || 3));
  const winners: AdvancedContestWinnerItem[] = [];

  for (let i = 0; i < Math.min(ranked.length, maxWinners); i += 1) {
    const participant = ranked[i];
    const topArticle = participant.topArticles?.[0];
    const rankOrder = i + 1;
    const place: AdvancedWinnerPlace =
      rankOrder === 1
        ? 'first'
        : rankOrder === 2
        ? 'second'
        : rankOrder === 3
        ? 'third'
        : 'special';
    const meta = WINNER_PLACE_LABELS[place];
    const extraPrize =
      rankOrder > 3 ? (contest.additionalPrizes || [])[rankOrder - 4] : undefined;
    const prizeAmountInr =
      rankOrder === 1
        ? contest.firstPrizeAmountInr
        : rankOrder === 2
        ? contest.secondPrizeAmountInr
        : rankOrder === 3
        ? contest.thirdPrizeAmountInr
        : extraPrize?.amountInr ?? 0;

    const labelKn =
      rankOrder > 3 && extraPrize?.title
        ? cleanSingleLine(extraPrize.title, 80, `${rankOrder}ನೇ ವಿಶೇಷ ಬಹುಮಾನ`)
        : meta.labelKn;
    const labelEn =
      rankOrder === 1
        ? '1st Place'
        : rankOrder === 2
        ? '2nd Place'
        : rankOrder === 3
        ? '3rd Place'
        : `Special ${rankOrder}th`;

    winners.push({
      id: `auto_win_${rankOrder}_${sanitizeManagedContestId(participant.participantKey || i + 1, 'u').slice(0, 24)}`,
      place,
      rankOrder,
      labelKn,
      labelEn,
      winnerName: cleanSingleLine(participant.displayName, 120),
      prizeAmountInr: Math.max(0, Math.round(prizeAmountInr || 0)),
      views: Math.max(0, Math.round(participant.totalVerifiedViews || 0)),
      description:
        participant.eligibleArticleCount > 1
          ? `${participant.eligibleArticleCount} ಅರ್ಹ ಸುದ್ದಿಗಳ ಒಟ್ಟು ವೀಕ್ಷಣೆಗಳು`
          : topArticle?.title || undefined,
      ...(topArticle?.id ? { entryId: topArticle.id } : {}),
      ...(topArticle?.title ? { articleTitle: cleanSingleLine(topArticle.title, 240) } : {}),
      ...(topArticle?.slug ? { articleSlug: cleanSingleLine(topArticle.slug, 180) } : {}),
    });
  }

  return sanitizeAdvancedWinnersList(winners);
}

// =============================================================================
// SEEDING THE EXISTING ₹1,500 CONTEST (ZERO DESTRUCTIVE MIGRATION)
// =============================================================================

/**
 * Generates an initial ManagedContest record representing the existing ₹1,500 monthly
 * contest so the "End Current Contest" button works seamlessly on day one without
 * touching or mutating any existing database records.
 */
export function createSeedCurrentContestFromMonth(
  activeMonth?: ContestMonthRecord | null,
  contentConfig?: ContestEditableContent | null,
  nowIso: string = new Date().toISOString()
): AdvancedContestRecord {
  const prizes = Array.isArray(activeMonth?.prizes) ? activeMonth.prizes : [];
  const p1 = prizes.find((p) => p.rank === 1)?.amountInr ?? 800;
  const p2 = prizes.find((p) => p.rank === 2)?.amountInr ?? 400;
  const p3 = prizes.find((p) => p.rank === 3)?.amountInr ?? 200;
  const p4 = prizes.find((p) => p.rank === 4)?.amountInr ?? 100;
  const totalBudget =
    prizes.length > 0 ? prizes.reduce((s, p) => s + (Number(p.amountInr) || 0), 0) : 1500;

  const isClosed =
    activeMonth?.status === 'closed' ||
    activeMonth?.status === 'finalized' ||
    activeMonth?.participationEnabled === false;

  const rulesText = contentConfig?.competitionRules?.length
    ? contentConfig.competitionRules.map((r) => `${r.titleKn}: ${r.descKn}`).join('\n')
    : '1. ಉಚಿತ ಭಾಗವಹಿಸುವಿಕೆ (No Entry Fee).\n2. ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಗಳಿಗೆ ಮಾತ್ರ ಅವಕಾಶ.\n3. 24 ಗಂಟೆಯಲ್ಲಿ 1 ಓದುಗರಿಂದ 1 ಅರ್ಹ ವೀಕ್ಷಣೆ.';

  const eligibilityText = contentConfig?.eligibilityCriteriaKn?.length
    ? contentConfig.eligibilityCriteriaKn.join('\n')
    : 'ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಮತ್ತು ಸುತ್ತಮುತ್ತಲಿನ ಮಲೆನಾಡು ಭಾಗದ ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿಗಳು ಮಾತ್ರ ಅರ್ಹ.';

  const existingWinners: AdvancedContestWinnerItem[] =
    activeMonth?.winnersPublished && Array.isArray(activeMonth.winners)
      ? activeMonth.winners.map((w, idx) => {
          const place: AdvancedWinnerPlace =
            w.rank === 1 ? 'first' : w.rank === 2 ? 'second' : w.rank === 3 ? 'third' : 'special';
          const meta = WINNER_PLACE_LABELS[place];
          return {
            id: `legacy_win_${w.rank}_${idx + 1}`,
            place,
            rankOrder: w.rank,
            labelKn: w.prizeLabelKn || meta.labelKn,
            labelEn: w.prizeLabelEn || meta.labelEn,
            winnerName: w.contributorName,
            prizeAmountInr: w.prizeAmountInr,
            views: typeof w.eligibleViews === 'number' ? Math.max(0, Math.round(w.eligibleViews)) : undefined,
            description: w.selectionNote || w.articleTitle || undefined,
            entryId: w.entryId,
            articleTitle: w.articleTitle,
            articleSlug: w.articleSlug,
          };
        })
      : [];

  return {
    id: LEGACY_MONTHLY_CONTEST_ID,
    linkedMonthKey: activeMonth?.monthKey || '2026-11',
    contestName:
      contentConfig?.mainHeadingKn ||
      'ಕಾಫಿನಾಡು – ಅತಿ ಹೆಚ್ಚು ಓದಲ್ಪಟ್ಟ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (₹1,500)',
    contestNameEn:
      activeMonth?.competitionName ||
      contentConfig?.mainHeadingEn ||
      'COFFEENADU – MOST VIEWED NEWS CHALLENGE 2026',
    description:
      contentConfig?.subtitleKn ||
      'ನಿಮ್ಮೂರಿನ ಮೂಲ ಸ್ಥಳೀಯ ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ, ಓದುಗರೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಿ ಮತ್ತು ₹1,500 ನಗದು ಬಹುಮಾನ ಗೆಲ್ಲಿ.',
    category: 'ಮಾಸಿಕ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Monthly Contest)',
    startsAtIso: activeMonth?.startsAtIso || nowIso,
    endsAtIso:
      activeMonth?.endsAtIso ||
      new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
    totalPrizeAmountInr: totalBudget,
    firstPrizeAmountInr: p1,
    secondPrizeAmountInr: p2,
    thirdPrizeAmountInr: p3,
    additionalPrizes:
      p4 > 0
        ? [
            {
              id: 'prize_4_quality',
              title: '4ನೇ ಬಹುಮಾನ — ಅತ್ಯುತ್ತಮ ಗುಣಮಟ್ಟದ ಮೂಲ ಸುದ್ದಿ (ಆಡ್ಮಿನ್ ಆಯ್ಕೆ)',
              amountInr: p4,
              description: 'ಮೂಲ ಸುದ್ದಿ, ನಿಖರತೆ ಮತ್ತು ಸ್ಥಳೀಯ ಉಪಯುಕ್ತತೆ ಆಧರಿಸಿ ಆಡ್ಮಿನ್ ಆಯ್ಕೆ',
            },
          ]
        : [],
    numberOfWinners: Math.max(3, prizes.length || 4),
    rulesAndConditions: rulesText,
    eligibilityRequirements: eligibilityText,
    submissionGuidelines:
      contentConfig?.participationInstructionsKn ||
      'ನಿಮ್ಮ ಹೆಸರು, 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಸುದ್ದಿ ಶೀರ್ಷಿಕೆ, ಸ್ಥಳ ಮತ್ತು ಫೋಟೋ (ಐಚ್ಛಿಕ) ಸೇರಿಸಿ ಪ್ರಕಟಿಸಿ.',
    maxSubmissionsPerUser: 0,
    bannerImageUrl: '',
    contactInfo: 'ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸಂಪಾದಕೀಯ ತಂಡ (coffeenadu.in)',
    customAnnouncement: contentConfig?.announcementBannerKn || '',
    endAnnouncementKn: DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
    endAnnouncementPublished: false,
    status: isClosed ? 'ended' : 'active',
    archived: false,
    winners: existingWinners,
    winnersPublished: Boolean(activeMonth?.winnersPublished && existingWinners.length > 0),
    winnersPublishedAt: activeMonth?.finalizedAt,
    createdAt: activeMonth?.createdAt || nowIso,
    updatedAt: activeMonth?.updatedAt || nowIso,
    createdBy: 'system',
    updatedBy: 'system',
  };
}

// =============================================================================
// VALIDATION & CREATION / UPDATE / END WORKFLOWS (PURE LOGIC)
// =============================================================================

export function validateAdvancedContestInput(
  input: Partial<CreateOrUpdateAdvancedContestInput>
): { ok: true } | { ok: false; error: string } {
  const name = cleanSingleLine(input.contestName, 160);
  if (name.length < 2) {
    return { ok: false, error: 'Contest name is required (at least 2 characters).' };
  }
  const startMs = Date.parse(String(input.startsAtIso || ''));
  const endMs = Date.parse(String(input.endsAtIso || ''));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { ok: false, error: 'Valid start date/time and end date/time are required.' };
  }
  if (endMs <= startMs) {
    return { ok: false, error: 'Contest end date/time must be after the start date/time.' };
  }
  const totalPrize = Number(input.totalPrizeAmountInr);
  if (!Number.isFinite(totalPrize) || totalPrize < 0) {
    return { ok: false, error: 'Total prize amount must be 0 or greater.' };
  }
  return { ok: true };
}

export function buildManagedContestRecord(
  input: CreateOrUpdateAdvancedContestInput,
  existing: AdvancedContestRecord | null,
  actorEmail: string,
  nowIso: string = new Date().toISOString()
): AdvancedContestRecord {
  const id = existing
    ? existing.id
    : sanitizeManagedContestId(input.id, 'contest');
  const linkedMonthKey = cleanSingleLine(
    input.linkedMonthKey || existing?.linkedMonthKey || id,
    64,
    id
  );
  const firstPrize = toSafeNumber(input.firstPrizeAmountInr, 0, 10_000_000, 0);
  const secondPrize = toSafeNumber(input.secondPrizeAmountInr, 0, 10_000_000, 0);
  const thirdPrize = toSafeNumber(input.thirdPrizeAmountInr, 0, 10_000_000, 0);
  const additionalPrizes = sanitizeAdditionalPrizes(
    input.additionalPrizes ?? existing?.additionalPrizes ?? []
  );
  const computedSum =
    firstPrize +
    secondPrize +
    thirdPrize +
    additionalPrizes.reduce((sum, p) => sum + p.amountInr, 0);
  const totalPrizeAmountInr = toSafeNumber(
    input.totalPrizeAmountInr,
    0,
    100_000_000,
    computedSum
  );

  const requestedStatus = normalizeContestStatus(input.status ?? existing?.status ?? 'upcoming');
  // Lifecycle guard: Creating a brand-new contest MUST NOT automatically activate participation.
  // Admins explicitly click START CONTEST to transition Draft / Upcoming -> Active.
  const status: AdvancedContestStatus =
    !existing && requestedStatus === 'active' ? 'upcoming' : requestedStatus;

  const endAnnouncementKn = cleanMultiline(
    input.endAnnouncementKn ?? existing?.endAnnouncementKn ?? DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
    2500,
    DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
  );

  return {
    id,
    linkedMonthKey,
    contestName: cleanSingleLine(input.contestName, 160, existing?.contestName || 'ಸುದ್ದಿ ಸ್ಪರ್ಧೆ'),
    contestNameEn: cleanSingleLine(input.contestNameEn ?? existing?.contestNameEn ?? '', 160),
    description: cleanMultiline(input.description ?? existing?.description ?? '', 2500),
    category: cleanSingleLine(
      input.category ?? existing?.category ?? CONTEST_CATEGORIES[0],
      100,
      CONTEST_CATEGORIES[0]
    ),
    startsAtIso: cleanSingleLine(input.startsAtIso, 64, nowIso),
    endsAtIso: cleanSingleLine(input.endsAtIso, 64, nowIso),
    totalPrizeAmountInr,
    firstPrizeAmountInr: firstPrize,
    secondPrizeAmountInr: secondPrize,
    thirdPrizeAmountInr: thirdPrize,
    additionalPrizes,
    numberOfWinners: toSafeNumber(
      input.numberOfWinners ?? existing?.numberOfWinners ?? 3,
      1,
      50,
      3
    ),
    rulesAndConditions: cleanMultiline(
      input.rulesAndConditions ?? existing?.rulesAndConditions ?? '',
      4000
    ),
    eligibilityRequirements: cleanMultiline(
      input.eligibilityRequirements ?? existing?.eligibilityRequirements ?? '',
      2000
    ),
    submissionGuidelines: cleanMultiline(
      input.submissionGuidelines ?? existing?.submissionGuidelines ?? '',
      2000
    ),
    maxSubmissionsPerUser: toSafeNumber(
      input.maxSubmissionsPerUser ?? existing?.maxSubmissionsPerUser ?? 0,
      0,
      500,
      0
    ),
    bannerImageUrl: sanitizeBannerImageUrl(
      input.bannerImageUrl !== undefined ? input.bannerImageUrl : existing?.bannerImageUrl
    ),
    contactInfo: cleanSingleLine(
      input.contactInfo ?? existing?.contactInfo ?? 'ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸಂಪಾದಕೀಯ ತಂಡ',
      240
    ),
    customAnnouncement: cleanMultiline(
      input.customAnnouncement ?? existing?.customAnnouncement ?? '',
      2000
    ),
    endAnnouncementKn,
    endAnnouncementPublished: existing?.endAnnouncementPublished ?? false,
    endAnnouncementPublishedAt: existing?.endAnnouncementPublishedAt,
    status,
    archived: typeof input.archived === 'boolean' ? input.archived : Boolean(existing?.archived),
    winners: existing?.winners ? [...existing.winners] : [],
    winnersPublished: Boolean(existing?.winnersPublished),
    winnersPublishedAt: existing?.winnersPublishedAt,
    startedAt: status === 'active' ? existing?.startedAt || nowIso : existing?.startedAt,
    startedBy: status === 'active' ? existing?.startedBy || actorEmail : existing?.startedBy,
    endedAt: status === 'ended' ? existing?.endedAt || nowIso : existing?.endedAt,
    endedBy: status === 'ended' ? existing?.endedBy || actorEmail : existing?.endedBy,
    autoFinalized: existing?.autoFinalized,
    finalLeaderboardSnapshot: existing?.finalLeaderboardSnapshot
      ? [...existing.finalLeaderboardSnapshot]
      : undefined,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    createdBy: existing?.createdBy || actorEmail,
    updatedBy: actorEmail,
  };
}

/**
 * Explicit admin-controlled lifecycle transition: Draft / Upcoming -> Active.
 * Only after calling START CONTEST are users allowed to submit entries to this contest.
 */
export function applyStartContestTransition(
  contest: AdvancedContestRecord,
  actorEmail: string,
  nowIso: string = new Date().toISOString()
): { ok: true; updated: AdvancedContestRecord } | { ok: false; error: string } {
  if (contest.status === 'ended') {
    return {
      ok: false,
      error:
        'Completed contests cannot be started directly. Create a new contest or edit its status/dates first.',
    };
  }
  const endMs = Date.parse(contest.endsAtIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isFinite(endMs) && Number.isFinite(nowMs) && endMs <= nowMs) {
    return {
      ok: false,
      error:
        'Contest end date/time is in the past. Please extend the end date before starting the contest.',
    };
  }

  const updated: AdvancedContestRecord = {
    ...contest,
    status: 'active',
    archived: false,
    startedAt: contest.startedAt || nowIso,
    startedBy: contest.startedBy || actorEmail,
    updatedAt: nowIso,
    updatedBy: actorEmail,
  };
  return { ok: true, updated };
}

/**
 * Checks whether an active contest has passed its scheduled end date/time
 * and should be automatically finalized with a permanent winners & views snapshot.
 */
export function shouldAutoFinalizeContest(
  contest: AdvancedContestRecord,
  nowMs: number = Date.now()
): boolean {
  if (!contest || contest.archived || contest.status !== 'active') return false;
  const endMs = Date.parse(contest.endsAtIso);
  return Number.isFinite(endMs) && nowMs > endMs;
}

/**
 * Automatically finalizes an expired active contest, preserving any manually configured winners
 * or generating winners from the combined total-views participant leaderboard, and freezes
 * a permanent historical snapshot so completed results are never recalculated from future views.
 */
export function applyAutoFinalizeContestTransition(
  contest: AdvancedContestRecord,
  userLeaderboard: ContestUserLeaderboardEntry[],
  nowIso: string = new Date().toISOString()
): AdvancedContestRecord {
  const frozenRows = toFinalLeaderboardRowsFromUserLeaderboard(userLeaderboard);
  const nextWinners =
    contest.winners && contest.winners.length > 0
      ? sanitizeAdvancedWinnersList(contest.winners)
      : buildAutoFinalizedWinnersFromLeaderboard(contest, userLeaderboard);
  const hasWinners = nextWinners.length > 0;

  return {
    ...contest,
    status: 'ended',
    autoFinalized: true,
    endAnnouncementKn: contest.endAnnouncementKn || DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
    endAnnouncementPublished: true,
    endAnnouncementPublishedAt: contest.endAnnouncementPublishedAt || nowIso,
    winners: nextWinners,
    winnersPublished: hasWinners,
    winnersPublishedAt: hasWinners ? contest.winnersPublishedAt || nowIso : contest.winnersPublishedAt,
    finalLeaderboardSnapshot:
      contest.finalLeaderboardSnapshot && contest.finalLeaderboardSnapshot.length > 0
        ? contest.finalLeaderboardSnapshot
        : frozenRows,
    endedAt: contest.endedAt || contest.endsAtIso || nowIso,
    endedBy: contest.endedBy || 'system:auto-finalize',
    updatedAt: nowIso,
    updatedBy: 'system:auto-finalize',
  };
}

/**
 * Safely ends a contest while preventing duplicate contest-ending operations unless
 * `allowUpdateIfAlreadyEnded` is explicitly requested (e.g., editing an already-ended announcement).
 * Never mutates or deletes any existing submissions or leaderboard entries.
 */
export function applyEndContestTransition(
  contest: AdvancedContestRecord,
  input: EndCurrentContestInput,
  actorEmail: string,
  nowIso: string = new Date().toISOString()
): { ok: true; updated: AdvancedContestRecord } | { ok: false; error: string; alreadyEnded?: boolean } {
  if (
    contest.status === 'ended' &&
    contest.endAnnouncementPublished &&
    !input.allowUpdateIfAlreadyEnded
  ) {
    return {
      ok: false,
      alreadyEnded: true,
      error:
        'This contest has already been ended and its announcement is published. Duplicate contest-ending operation was prevented.',
    };
  }

  const announcementKn = cleanMultiline(
    input.announcementKn,
    2500,
    DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
  );
  if (announcementKn.length < 5) {
    return { ok: false, error: 'Please enter a valid Kannada announcement before publishing.' };
  }

  const nextWinners = Array.isArray(input.winners)
    ? sanitizeAdvancedWinnersList(input.winners)
    : contest.winners || [];
  const shouldPublishWinners =
    typeof input.publishWinners === 'boolean'
      ? input.publishWinners && nextWinners.length > 0
      : contest.winnersPublished || nextWinners.length > 0;

  const updated: AdvancedContestRecord = {
    ...contest,
    status: 'ended',
    endAnnouncementKn: announcementKn,
    endAnnouncementPublished: true,
    endAnnouncementPublishedAt: contest.endAnnouncementPublishedAt || nowIso,
    winners: nextWinners,
    winnersPublished: shouldPublishWinners,
    winnersPublishedAt: shouldPublishWinners
      ? contest.winnersPublishedAt || nowIso
      : contest.winnersPublishedAt,
    endedAt: contest.endedAt || nowIso,
    endedBy: contest.endedBy || actorEmail,
    updatedAt: nowIso,
    updatedBy: actorEmail,
  };

  return { ok: true, updated };
}

// =============================================================================
// FIRESTORE STRICT SCHEMA SANITIZER & DECODER (100% COMPLIANT WITH firestore.rules)
// =============================================================================

export function sanitizeManagedContestForFirestore(
  contest: AdvancedContestRecord
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const id = sanitizeManagedContestId(contest.id, 'contest');
  const status = normalizeContestStatus(contest.status);
  const winners = sanitizeAdvancedWinnersList(contest.winners || []);
  const additionalPrizes = sanitizeAdditionalPrizes(contest.additionalPrizes || []);

  const doc: Record<string, unknown> = {
    id,
    linkedMonthKey: cleanSingleLine(contest.linkedMonthKey, 64, id),
    contestName: cleanSingleLine(contest.contestName, 160, 'ಸುದ್ದಿ ಸ್ಪರ್ಧೆ'),
    description: cleanMultiline(contest.description, 2500, ''),
    category: cleanSingleLine(contest.category, 100, CONTEST_CATEGORIES[0]),
    startsAtIso: cleanSingleLine(contest.startsAtIso, 64, nowIso),
    endsAtIso: cleanSingleLine(contest.endsAtIso, 64, nowIso),
    totalPrizeAmountInr: toSafeNumber(contest.totalPrizeAmountInr, 0, 100_000_000, 0),
    firstPrizeAmountInr: toSafeNumber(contest.firstPrizeAmountInr, 0, 10_000_000, 0),
    secondPrizeAmountInr: toSafeNumber(contest.secondPrizeAmountInr, 0, 10_000_000, 0),
    thirdPrizeAmountInr: toSafeNumber(contest.thirdPrizeAmountInr, 0, 10_000_000, 0),
    additionalPrizes,
    numberOfWinners: toSafeNumber(contest.numberOfWinners, 1, 50, 3),
    rulesAndConditions: cleanMultiline(contest.rulesAndConditions, 4000, ''),
    eligibilityRequirements: cleanMultiline(contest.eligibilityRequirements, 2000, ''),
    submissionGuidelines: cleanMultiline(contest.submissionGuidelines, 2000, ''),
    maxSubmissionsPerUser: toSafeNumber(contest.maxSubmissionsPerUser, 0, 500, 0),
    contactInfo: cleanSingleLine(contest.contactInfo, 240, ''),
    customAnnouncement: cleanMultiline(contest.customAnnouncement, 2000, ''),
    endAnnouncementKn: cleanMultiline(
      contest.endAnnouncementKn,
      2500,
      DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
    ),
    endAnnouncementPublished: Boolean(contest.endAnnouncementPublished),
    status,
    archived: Boolean(contest.archived),
    winners,
    winnersPublished: Boolean(contest.winnersPublished),
    createdAt: cleanSingleLine(contest.createdAt, 64, nowIso),
    updatedAt: cleanSingleLine(contest.updatedAt, 64, nowIso),
    createdBy: cleanSingleLine(contest.createdBy, 180, 'admin'),
    updatedBy: cleanSingleLine(contest.updatedBy, 180, 'admin'),
  };

  if (contest.contestNameEn && contest.contestNameEn.trim()) {
    doc.contestNameEn = cleanSingleLine(contest.contestNameEn, 160);
  }
  const cleanBanner = sanitizeBannerImageUrl(contest.bannerImageUrl);
  if (cleanBanner) {
    doc.bannerImageUrl = cleanBanner;
  }
  if (contest.endAnnouncementPublishedAt && contest.endAnnouncementPublishedAt.trim()) {
    doc.endAnnouncementPublishedAt = cleanSingleLine(contest.endAnnouncementPublishedAt, 64);
  }
  if (contest.winnersPublishedAt && contest.winnersPublishedAt.trim()) {
    doc.winnersPublishedAt = cleanSingleLine(contest.winnersPublishedAt, 64);
  }
  if (contest.endedAt && contest.endedAt.trim()) {
    doc.endedAt = cleanSingleLine(contest.endedAt, 64);
  }
  if (contest.endedBy && contest.endedBy.trim()) {
    doc.endedBy = cleanSingleLine(contest.endedBy, 180);
  }
  if (contest.startedAt && contest.startedAt.trim()) {
    doc.startedAt = cleanSingleLine(contest.startedAt, 64);
  }
  if (contest.startedBy && contest.startedBy.trim()) {
    doc.startedBy = cleanSingleLine(contest.startedBy, 180);
  }
  if (typeof contest.autoFinalized === 'boolean') {
    doc.autoFinalized = contest.autoFinalized;
  }
  if (Array.isArray(contest.finalLeaderboardSnapshot) && contest.finalLeaderboardSnapshot.length > 0) {
    doc.finalLeaderboardSnapshot = sanitizeFinalLeaderboardSnapshot(contest.finalLeaderboardSnapshot);
  }

  return doc;
}

export function decodeManagedContestFromFirestoreDoc(
  raw: Record<string, unknown>
): AdvancedContestRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 128);
  if (!id) return null;
  const nowIso = new Date().toISOString();
  const snapshotRows = sanitizeFinalLeaderboardSnapshot(raw.finalLeaderboardSnapshot);
  return {
    id,
    linkedMonthKey: cleanSingleLine(raw.linkedMonthKey, 64, id),
    contestName: cleanSingleLine(raw.contestName, 160, 'ಸುದ್ದಿ ಸ್ಪರ್ಧೆ'),
    contestNameEn: raw.contestNameEn ? cleanSingleLine(raw.contestNameEn, 160) : undefined,
    description: cleanMultiline(raw.description, 2500, ''),
    category: cleanSingleLine(raw.category, 100, CONTEST_CATEGORIES[0]),
    startsAtIso: cleanSingleLine(raw.startsAtIso, 64, nowIso),
    endsAtIso: cleanSingleLine(raw.endsAtIso, 64, nowIso),
    totalPrizeAmountInr: toSafeNumber(raw.totalPrizeAmountInr, 0, 100_000_000, 0),
    firstPrizeAmountInr: toSafeNumber(raw.firstPrizeAmountInr, 0, 10_000_000, 0),
    secondPrizeAmountInr: toSafeNumber(raw.secondPrizeAmountInr, 0, 10_000_000, 0),
    thirdPrizeAmountInr: toSafeNumber(raw.thirdPrizeAmountInr, 0, 10_000_000, 0),
    additionalPrizes: sanitizeAdditionalPrizes(raw.additionalPrizes),
    numberOfWinners: toSafeNumber(raw.numberOfWinners, 1, 50, 3),
    rulesAndConditions: cleanMultiline(raw.rulesAndConditions, 4000, ''),
    eligibilityRequirements: cleanMultiline(raw.eligibilityRequirements, 2000, ''),
    submissionGuidelines: cleanMultiline(raw.submissionGuidelines, 2000, ''),
    maxSubmissionsPerUser: toSafeNumber(raw.maxSubmissionsPerUser, 0, 500, 0),
    bannerImageUrl: sanitizeBannerImageUrl(raw.bannerImageUrl),
    contactInfo: cleanSingleLine(raw.contactInfo, 240, ''),
    customAnnouncement: cleanMultiline(raw.customAnnouncement, 2000, ''),
    endAnnouncementKn: cleanMultiline(
      raw.endAnnouncementKn,
      2500,
      DEFAULT_CONTEST_END_ANNOUNCEMENT_KN
    ),
    endAnnouncementPublished: Boolean(raw.endAnnouncementPublished),
    endAnnouncementPublishedAt: raw.endAnnouncementPublishedAt
      ? cleanSingleLine(raw.endAnnouncementPublishedAt, 64)
      : undefined,
    status: normalizeContestStatus(raw.status),
    archived: Boolean(raw.archived),
    winners: sanitizeAdvancedWinnersList(raw.winners),
    winnersPublished: Boolean(raw.winnersPublished),
    winnersPublishedAt: raw.winnersPublishedAt
      ? cleanSingleLine(raw.winnersPublishedAt, 64)
      : undefined,
    startedAt: raw.startedAt ? cleanSingleLine(raw.startedAt, 64) : undefined,
    startedBy: raw.startedBy ? cleanSingleLine(raw.startedBy, 180) : undefined,
    endedAt: raw.endedAt ? cleanSingleLine(raw.endedAt, 64) : undefined,
    endedBy: raw.endedBy ? cleanSingleLine(raw.endedBy, 180) : undefined,
    autoFinalized: typeof raw.autoFinalized === 'boolean' ? raw.autoFinalized : undefined,
    finalLeaderboardSnapshot: snapshotRows.length > 0 ? snapshotRows : undefined,
    createdAt: cleanSingleLine(raw.createdAt, 64, nowIso),
    updatedAt: cleanSingleLine(raw.updatedAt, 64, nowIso),
    createdBy: cleanSingleLine(raw.createdBy, 180, 'admin'),
    updatedBy: cleanSingleLine(raw.updatedBy, 180, 'admin'),
  };
}

// =============================================================================
// GROUPING & PUBLIC DISPLAY SELECTORS
// =============================================================================

export interface GroupedManagedContests {
  active: AdvancedContestRecord[];
  upcoming: AdvancedContestRecord[];
  ended: AdvancedContestRecord[];
  draft: AdvancedContestRecord[];
  archived: AdvancedContestRecord[];
}

export function groupContestsByStatus(
  contests: AdvancedContestRecord[]
): GroupedManagedContests {
  const sorted = [...contests].sort(
    (a, b) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '')
  );
  return {
    active: sorted.filter((c) => !c.archived && c.status === 'active'),
    upcoming: sorted.filter((c) => !c.archived && c.status === 'upcoming'),
    ended: sorted.filter((c) => !c.archived && c.status === 'ended'),
    draft: sorted.filter((c) => !c.archived && c.status === 'draft'),
    archived: sorted.filter((c) => c.archived),
  };
}

/**
 * Selects which contests should appear on the public website in strict priority order:
 *   1. Active Contests (most recently started/updated first)
 *   2. Upcoming Contests (soonest start date first)
 *   3. Previous / Completed Contests (most recently ended first, separate section)
 * Strictly filters out `draft` and `archived` contests.
 */
export function selectPublicDisplayContests(contests: AdvancedContestRecord[]): {
  activeContests: AdvancedContestRecord[];
  upcomingContests: AdvancedContestRecord[];
  endedContests: AdvancedContestRecord[];
  primaryActiveContest: AdvancedContestRecord | null;
  primaryEndedWithAnnouncement: AdvancedContestRecord | null;
  isLegacyMonthlyEnded: boolean;
} {
  const visible = contests.filter((c) => !c.archived && c.status !== 'draft');
  const byRecentStart = (a: AdvancedContestRecord, b: AdvancedContestRecord) =>
    Date.parse(b.startedAt || b.updatedAt || b.createdAt || '') -
    Date.parse(a.startedAt || a.updatedAt || a.createdAt || '');
  const byUpcomingStart = (a: AdvancedContestRecord, b: AdvancedContestRecord) =>
    Date.parse(a.startsAtIso || a.createdAt || '') -
    Date.parse(b.startsAtIso || b.createdAt || '');

  const activeContests = visible.filter((c) => c.status === 'active').sort(byRecentStart);
  const upcomingContests = visible.filter((c) => c.status === 'upcoming').sort(byUpcomingStart);
  const endedContests = visible
    .filter((c) => c.status === 'ended')
    .sort((a, b) => Date.parse(b.endedAt || b.updatedAt || '') - Date.parse(a.endedAt || a.updatedAt || ''));

  const primaryActiveContest = activeContests[0] || null;
  const primaryEndedWithAnnouncement =
    endedContests.find((c) => c.endAnnouncementPublished || (c.winnersPublished && c.winners.length > 0)) ||
    null;

  const legacyRecord = contests.find((c) => c.id === LEGACY_MONTHLY_CONTEST_ID);
  const isLegacyMonthlyEnded = Boolean(legacyRecord && legacyRecord.status === 'ended');

  return {
    activeContests,
    upcomingContests,
    endedContests,
    primaryActiveContest,
    primaryEndedWithAnnouncement,
    isLegacyMonthlyEnded,
  };
}

export function formatWinnerLineKannada(
  winner: AdvancedContestWinnerItem,
  options?: { includeViews?: boolean }
): string {
  const meta = WINNER_PLACE_LABELS[winner.place] || WINNER_PLACE_LABELS.special;
  const label = winner.labelKn || meta.labelKn;
  const prizeSuffix = winner.prizeAmountInr > 0 ? ` – ₹${winner.prizeAmountInr.toLocaleString('en-IN')}` : '';
  const includeViews = options?.includeViews !== false;
  const viewsSuffix =
    includeViews && typeof winner.views === 'number' && Number.isFinite(winner.views)
      ? ` – ${Math.max(0, Math.round(winner.views)).toLocaleString('en-IN')} ವೀಕ್ಷಣೆಗಳು`
      : '';
  return `${meta.emoji} ${label} – ${winner.winnerName}${prizeSuffix}${viewsSuffix}`;
}

export function formatWinnerLineEnglish(winner: AdvancedContestWinnerItem): string {
  const meta = WINNER_PLACE_LABELS[winner.place] || WINNER_PLACE_LABELS.special;
  const rankLabel =
    winner.place === 'first'
      ? '1st Place'
      : winner.place === 'second'
      ? '2nd Place'
      : winner.place === 'third'
      ? '3rd Place'
      : winner.labelEn || `Special ${winner.rankOrder}th`;
  const prizeSuffix = winner.prizeAmountInr > 0 ? ` – ₹${winner.prizeAmountInr.toLocaleString('en-IN')}` : '';
  const viewsSuffix =
    typeof winner.views === 'number' && Number.isFinite(winner.views)
      ? ` – ${Math.max(0, Math.round(winner.views)).toLocaleString('en-IN')} views`
      : '';
  return `${meta.emoji} ${rankLabel} – ${winner.winnerName}${prizeSuffix}${viewsSuffix}`;
}
