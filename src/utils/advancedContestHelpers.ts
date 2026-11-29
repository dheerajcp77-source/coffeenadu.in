import type {
  AdvancedContestAdditionalPrize,
  AdvancedContestRecord,
  AdvancedContestStatus,
  AdvancedContestWinnerItem,
  AdvancedWinnerPlace,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
} from '../types/advancedContest';
import type { ContestEditableContent, ContestMonthRecord } from '../types/contest';

// =============================================================================
// OFFICIAL KANNADA COPY CONSTANTS (EXACT SPECIFICATION)
// =============================================================================

export const DEFAULT_CONTEST_END_ANNOUNCEMENT_KN =
  'ಪ್ರಸ್ತುತ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಸ್ಪರ್ಧೆಯಲ್ಲಿ ಭಾಗವಹಿಸಿದ ಎಲ್ಲಾ ಸ್ಪರ್ಧಿಗಳಿಗೆ ಧನ್ಯವಾದಗಳು. ವಿಜೇತರ ಪಟ್ಟಿಯನ್ನು ಕೆಳಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಮುಂದಿನ ಸ್ಪರ್ಧೆಯ ವಿವರಗಳಿಗಾಗಿ ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಜೊತೆ ಸಂಪರ್ಕದಲ್ಲಿರಿ!';

export const PUBLIC_CONTEST_ACTIVE_HEADING_KN = '🏆 ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿದೆ!';
export const PUBLIC_CONTEST_UPCOMING_HEADING_KN = '🎉 ಹೊಸ ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ!';
export const PUBLIC_CONTEST_ENDED_HEADING_KN = '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ!';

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

  const status = normalizeContestStatus(input.status ?? existing?.status ?? 'draft');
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
    endedAt: status === 'ended' ? existing?.endedAt || nowIso : existing?.endedAt,
    endedBy: status === 'ended' ? existing?.endedBy || actorEmail : existing?.endedBy,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    createdBy: existing?.createdBy || actorEmail,
    updatedBy: actorEmail,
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

  return doc;
}

export function decodeManagedContestFromFirestoreDoc(
  raw: Record<string, unknown>
): AdvancedContestRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 128);
  if (!id) return null;
  const nowIso = new Date().toISOString();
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
    endedAt: raw.endedAt ? cleanSingleLine(raw.endedAt, 64) : undefined,
    endedBy: raw.endedBy ? cleanSingleLine(raw.endedBy, 180) : undefined,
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
 * Selects which contests should appear on the public website.
 * Strictly filters out `draft` and `archived` contests.
 */
export function selectPublicDisplayContests(contests: AdvancedContestRecord[]): {
  activeContests: AdvancedContestRecord[];
  upcomingContests: AdvancedContestRecord[];
  endedContests: AdvancedContestRecord[];
  primaryEndedWithAnnouncement: AdvancedContestRecord | null;
  isLegacyMonthlyEnded: boolean;
} {
  const visible = contests.filter((c) => !c.archived && c.status !== 'draft');
  const byRecent = (a: AdvancedContestRecord, b: AdvancedContestRecord) =>
    Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '');

  const activeContests = visible.filter((c) => c.status === 'active').sort(byRecent);
  const upcomingContests = visible.filter((c) => c.status === 'upcoming').sort(byRecent);
  const endedContests = visible
    .filter((c) => c.status === 'ended')
    .sort((a, b) => Date.parse(b.endedAt || b.updatedAt || '') - Date.parse(a.endedAt || a.updatedAt || ''));

  const primaryEndedWithAnnouncement =
    endedContests.find((c) => c.endAnnouncementPublished || (c.winnersPublished && c.winners.length > 0)) ||
    null;

  const legacyRecord = contests.find((c) => c.id === LEGACY_MONTHLY_CONTEST_ID);
  const isLegacyMonthlyEnded = Boolean(legacyRecord && legacyRecord.status === 'ended');

  return {
    activeContests,
    upcomingContests,
    endedContests,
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
  const prizeSuffix = winner.prizeAmountInr > 0 ? ` (₹${winner.prizeAmountInr.toLocaleString('en-IN')})` : '';
  const includeViews = options?.includeViews !== false;
  const viewsSuffix =
    includeViews && typeof winner.views === 'number' && Number.isFinite(winner.views)
      ? ` · ${Math.max(0, Math.round(winner.views)).toLocaleString('en-IN')} ವೀಕ್ಷಣೆಗಳು`
      : '';
  return `${meta.emoji} ${label} – ${winner.winnerName}${prizeSuffix}${viewsSuffix}`;
}
