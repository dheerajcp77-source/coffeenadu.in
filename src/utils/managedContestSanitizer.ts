import type { ContestMonthRecord } from '../types/contest';
import {
  DEFAULT_KANNADA_END_ANNOUNCEMENT,
  DEFAULT_KANNADA_WINNERS_CLOSING,
  DEFAULT_LEGACY_MONTHLY_CONTEST_ID,
  type ManagedContestAdditionalPrize,
  type ManagedContestAnnouncement,
  type ManagedContestCreateInput,
  type ManagedContestEntry,
  type ManagedContestParticipantContact,
  type ManagedContestRecord,
  type ManagedContestStatus,
  type ManagedContestWinner,
} from '../types/managedContest';

export function toSafeContestId(raw: unknown, fallbackPrefix = 'contest'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!cleaned) {
    return `${fallbackPrefix}-${Date.now().toString(36)}`;
  }
  return cleaned.slice(0, 128);
}

function clampText(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
  const effective = s || fallback;
  return effective.slice(0, maxLen);
}

function toSafeNumber(val: unknown, min = 0, max = 100_000_000, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function isoOrNow(val: unknown, fallback?: string): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  if (raw && raw.length <= 64) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return raw;
  }
  return fallback || new Date().toISOString();
}

export function normalizeContestStatus(raw: unknown): ManagedContestStatus {
  if (raw === 'draft' || raw === 'upcoming' || raw === 'active' || raw === 'ended' || raw === 'archived') {
    return raw;
  }
  return 'draft';
}

export function sanitizeAdditionalPrizes(raw: unknown): ManagedContestAdditionalPrize[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 20)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<ManagedContestAdditionalPrize> & {
        title?: string;
        labelKn?: string;
      };
      const prize: ManagedContestAdditionalPrize = {
        id: toSafeContestId(obj.id || `prize-${idx + 4}`, 'prize'),
        label: clampText(obj.label || obj.title || obj.labelKn, 120, `Special Prize #${idx + 1}`),
        amountInr: toSafeNumber(obj.amountInr, 0, 100_000_000, 0),
      };
      const desc = clampText(obj.description, 400);
      if (desc) prize.description = desc;
      return prize;
    });
}

export function sanitizeManagedWinners(raw: unknown): ManagedContestWinner[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<ManagedContestWinner> & {
        rankOrder?: number;
        place?: string;
        labelKn?: string;
        labelEn?: string;
        prizeAmountInr?: number;
      };
      const placeRank =
        obj.place === 'first'
          ? 1
          : obj.place === 'second'
          ? 2
          : obj.place === 'third'
          ? 3
          : obj.place === 'special'
          ? 4
          : 0;
      const rawRank = Number(obj.rank ?? obj.rankOrder) || placeRank || idx + 1;
      const rank = Math.max(1, Math.min(50, Math.floor(rawRank)));
      const awardType: 'main' | 'special' =
        obj.awardType === 'special' || obj.place === 'special' || rank > 3 ? 'special' : 'main';
      const winner: ManagedContestWinner = {
        id: toSafeContestId(obj.id || `winner-${rank}-${idx}`, 'win'),
        rank,
        awardType,
        prizeLabelKn: clampText(
          obj.prizeLabelKn || obj.labelKn,
          140,
          rank === 1
            ? 'ಪ್ರಥಮ ಬಹುಮಾನ'
            : rank === 2
            ? 'ದ್ವಿತೀಯ ಬಹುಮಾನ'
            : rank === 3
            ? 'ತೃತೀಯ ಬಹುಮಾನ'
            : 'ವಿಶೇಷ ಬಹುಮಾನ'
        ),
        winnerName: clampText(obj.winnerName, 120, 'ವಿಜೇತರು'),
        amountInr: toSafeNumber(obj.amountInr ?? obj.prizeAmountInr, 0, 100_000_000, 0),
      };
      const prizeLabelEn = clampText(obj.prizeLabelEn || obj.labelEn, 140);
      if (prizeLabelEn) winner.prizeLabelEn = prizeLabelEn;
      const description = clampText(obj.description, 500);
      if (description) winner.description = description;
      const entryId = clampText(obj.entryId, 128);
      if (entryId) winner.entryId = entryId;
      const articleTitle = clampText(obj.articleTitle, 240);
      if (articleTitle) winner.articleTitle = articleTitle;
      const articleSlug = clampText(obj.articleSlug, 180);
      if (articleSlug) winner.articleSlug = articleSlug;
      const publishedAt = clampText(obj.publishedAt, 64);
      if (publishedAt) winner.publishedAt = publishedAt;
      return winner;
    })
    .filter((w) => Boolean(w.winnerName.trim()))
    .sort((a, b) => a.rank - b.rank);
}

export function sanitizeManagedAnnouncements(raw: unknown): ManagedContestAnnouncement[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 40)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Partial<ManagedContestAnnouncement>;
      const kind: ManagedContestAnnouncement['kind'] =
        obj.kind === 'end' || obj.kind === 'winner' || obj.kind === 'upcoming' ? obj.kind : 'general';
      const entry: ManagedContestAnnouncement = {
        id: toSafeContestId(obj.id || `ann-${idx + 1}`, 'ann'),
        message: clampText(obj.message, 4000, DEFAULT_KANNADA_END_ANNOUNCEMENT),
        kind,
        publishedAt: isoOrNow(obj.publishedAt),
        publishedBy: clampText(obj.publishedBy, 180, 'admin'),
        active: obj.active !== false,
      };
      const title = clampText(obj.title, 180);
      if (title) entry.title = title;
      return entry;
    })
    .filter((a) => Boolean(a.message.trim()));
}

/**
 * Strips undefined keys and clamps field bounds to match `isValidManagedContest` in `firestore.rules`.
 */
export function sanitizeManagedContestForFirestore(
  record: ManagedContestRecord
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const id = toSafeContestId(record.id, 'contest');
  const firstPrize = toSafeNumber(record.firstPrizeAmount, 0, 100_000_000, 0);
  const secondPrize = toSafeNumber(record.secondPrizeAmount, 0, 100_000_000, 0);
  const thirdPrize = toSafeNumber(record.thirdPrizeAmount, 0, 100_000_000, 0);
  const additionalPrizes = sanitizeAdditionalPrizes(record.additionalPrizes);
  const summedPrizes =
    firstPrize + secondPrize + thirdPrize + additionalPrizes.reduce((s, p) => s + p.amountInr, 0);
  const totalPrizeAmount =
    record.totalPrizeAmount > 0 ? toSafeNumber(record.totalPrizeAmount, 0, 100_000_000, summedPrizes) : summedPrizes;

  const doc: Record<string, unknown> = {
    id,
    name: clampText(record.name, 240, 'CoffeeNadu News Contest'),
    description: clampText(record.description, 6000, ''),
    category: clampText(record.category, 80, 'Local News'),
    startDateIso: isoOrNow(record.startDateIso, nowIso),
    endDateIso: isoOrNow(record.endDateIso, nowIso),
    totalPrizeAmount,
    firstPrizeAmount: firstPrize,
    secondPrizeAmount: secondPrize,
    thirdPrizeAmount: thirdPrize,
    additionalPrizes,
    winnerCount: toSafeNumber(record.winnerCount, 1, 50, 3),
    rulesAndConditions: clampText(record.rulesAndConditions, 8000, ''),
    eligibilityRequirements: clampText(record.eligibilityRequirements, 4000, ''),
    submissionGuidelines: clampText(record.submissionGuidelines, 4000, ''),
    maxSubmissionsPerUser: toSafeNumber(record.maxSubmissionsPerUser, 1, 100, 5),
    contactInfo: clampText(record.contactInfo, 500, ''),
    customAnnouncement: clampText(record.customAnnouncement, 4000, ''),
    announcements: sanitizeManagedAnnouncements(record.announcements),
    status: normalizeContestStatus(record.status),
    isLegacyMonthlyContest: Boolean(record.isLegacyMonthlyContest),
    winners: sanitizeManagedWinners(record.winners),
    winnersPublished: Boolean(record.winnersPublished),
    submissionCount: toSafeNumber(record.submissionCount, 0, 10_000_000, 0),
    participantCount: toSafeNumber(record.participantCount, 0, 10_000_000, 0),
    createdAt: isoOrNow(record.createdAt, nowIso),
    updatedAt: isoOrNow(record.updatedAt, nowIso),
    createdBy: clampText(record.createdBy, 180, 'admin'),
    updatedBy: clampText(record.updatedBy, 180, 'admin'),
  };

  const nameKn = clampText(record.nameKn, 240);
  if (nameKn) doc.nameKn = nameKn;

  const bannerImageUrl = clampText(record.bannerImageUrl, 350_000);
  if (bannerImageUrl) doc.bannerImageUrl = bannerImageUrl;

  const endAnnouncement = clampText(record.endAnnouncement, 4000);
  if (endAnnouncement) doc.endAnnouncement = endAnnouncement;

  if (typeof record.showEndAnnouncement === 'boolean') {
    doc.showEndAnnouncement = record.showEndAnnouncement;
  }

  const linkedMonthKey = clampText(record.linkedMonthKey, 64);
  if (linkedMonthKey) doc.linkedMonthKey = linkedMonthKey;

  const winnersPublishedAt = clampText(record.winnersPublishedAt, 64);
  if (winnersPublishedAt) doc.winnersPublishedAt = winnersPublishedAt;

  const endedAt = clampText(record.endedAt, 64);
  if (endedAt) doc.endedAt = endedAt;

  const endedBy = clampText(record.endedBy, 180);
  if (endedBy) doc.endedBy = endedBy;

  const archivedAt = clampText(record.archivedAt, 64);
  if (archivedAt) doc.archivedAt = archivedAt;

  const archivedBy = clampText(record.archivedBy, 180);
  if (archivedBy) doc.archivedBy = archivedBy;

  return doc;
}

export function decodeManagedContestRecord(raw: Record<string, unknown>): ManagedContestRecord {
  const nowIso = new Date().toISOString();
  const id = toSafeContestId(raw.id, 'contest');
  const rawStatus = normalizeContestStatus(raw.status);
  const status: ManagedContestStatus =
    raw.archived === true && rawStatus !== 'ended' ? 'archived' : rawStatus;
  const firstPrize = toSafeNumber(raw.firstPrizeAmount ?? raw.firstPrizeAmountInr, 0, 100_000_000, 0);
  const secondPrize = toSafeNumber(raw.secondPrizeAmount ?? raw.secondPrizeAmountInr, 0, 100_000_000, 0);
  const thirdPrize = toSafeNumber(raw.thirdPrizeAmount ?? raw.thirdPrizeAmountInr, 0, 100_000_000, 0);
  const additionalPrizes = sanitizeAdditionalPrizes(raw.additionalPrizes);
  const sumPrizes =
    firstPrize + secondPrize + thirdPrize + additionalPrizes.reduce((s, p) => s + p.amountInr, 0);
  const totalPrize = toSafeNumber(
    raw.totalPrizeAmount ?? raw.totalPrizeAmountInr,
    0,
    100_000_000,
    sumPrizes || 1500
  );
  const endAnnouncementText =
    clampText(raw.endAnnouncement ?? raw.endAnnouncementKn, 4000) || undefined;
  const showEndAnn = Boolean(raw.showEndAnnouncement ?? raw.endAnnouncementPublished);

  return {
    id,
    name: clampText(raw.name || raw.contestNameEn || raw.contestName, 240, 'CoffeeNadu News Contest'),
    nameKn: clampText(raw.nameKn || raw.contestName, 240) || undefined,
    description: clampText(raw.description, 6000, ''),
    category: clampText(raw.category, 80, 'Weekly News Contest'),
    startDateIso: isoOrNow(raw.startDateIso || raw.startsAtIso, nowIso),
    endDateIso: isoOrNow(raw.endDateIso || raw.endsAtIso, nowIso),
    totalPrizeAmount: totalPrize,
    firstPrizeAmount: firstPrize,
    secondPrizeAmount: secondPrize,
    thirdPrizeAmount: thirdPrize,
    additionalPrizes,
    winnerCount: toSafeNumber(raw.winnerCount ?? raw.numberOfWinners, 1, 50, 3),
    rulesAndConditions: clampText(raw.rulesAndConditions, 8000, ''),
    eligibilityRequirements: clampText(raw.eligibilityRequirements, 4000, ''),
    submissionGuidelines: clampText(raw.submissionGuidelines, 4000, ''),
    maxSubmissionsPerUser: toSafeNumber(raw.maxSubmissionsPerUser, 1, 100, 5),
    bannerImageUrl: clampText(raw.bannerImageUrl, 350_000) || undefined,
    contactInfo: clampText(raw.contactInfo, 500, ''),
    customAnnouncement: clampText(raw.customAnnouncement, 4000, ''),
    endAnnouncement: endAnnouncementText,
    showEndAnnouncement: showEndAnn,
    announcements: sanitizeManagedAnnouncements(raw.announcements),
    status,
    isLegacyMonthlyContest:
      Boolean(raw.isLegacyMonthlyContest) ||
      id === DEFAULT_LEGACY_MONTHLY_CONTEST_ID ||
      id === 'contest_monthly_1500_primary',
    linkedMonthKey: clampText(raw.linkedMonthKey, 64) || undefined,
    winners: sanitizeManagedWinners(raw.winners),
    winnersPublished: Boolean(raw.winnersPublished),
    winnersPublishedAt: clampText(raw.winnersPublishedAt, 64) || undefined,
    endedAt: clampText(raw.endedAt, 64) || undefined,
    endedBy: clampText(raw.endedBy, 180) || undefined,
    archivedAt: clampText(raw.archivedAt, 64) || undefined,
    archivedBy: clampText(raw.archivedBy, 180) || undefined,
    submissionCount: toSafeNumber(raw.submissionCount, 0, 10_000_000, 0),
    participantCount: toSafeNumber(raw.participantCount, 0, 10_000_000, 0),
    createdAt: isoOrNow(raw.createdAt, nowIso),
    updatedAt: isoOrNow(raw.updatedAt, nowIso),
    createdBy: clampText(raw.createdBy, 180, 'admin'),
    updatedBy: clampText(raw.updatedBy, 180, 'admin'),
  };
}

export function sanitizeManagedContestEntryForFirestore(
  entry: ManagedContestEntry
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const doc: Record<string, unknown> = {
    id: toSafeContestId(entry.id, 'centry'),
    contestId: toSafeContestId(entry.contestId, 'contest'),
    contributorName: clampText(entry.contributorName, 120, 'ನಾಗರಿಕ ವರದಿಗಾರ'),
    title: clampText(entry.title, 240, 'ಸ್ಥಳೀಯ ವರದಿ'),
    summary: clampText(entry.summary, 2000, ''),
    location: clampText(entry.location, 120, 'ಕೊಪ್ಪ'),
    viewsCount: toSafeNumber(entry.viewsCount, 0, 1_000_000_000, 0),
    points: toSafeNumber(entry.points, 0, 1_000_000_000, 0),
    status:
      entry.status === 'pending' || entry.status === 'disqualified' ? entry.status : 'approved',
    submittedAt: isoOrNow(entry.submittedAt, nowIso),
    updatedAt: isoOrNow(entry.updatedAt, nowIso),
  };

  if (entry.contributorUserId && entry.contributorUserId.trim()) {
    doc.contributorUserId = clampText(entry.contributorUserId, 128);
  }
  if (entry.articleUrl && entry.articleUrl.trim()) {
    doc.articleUrl = clampText(entry.articleUrl, 500);
  }
  if (entry.imageUrl && entry.imageUrl.trim()) {
    doc.imageUrl = clampText(entry.imageUrl, 350_000);
  }
  if (entry.disqualificationReason && entry.disqualificationReason.trim()) {
    doc.disqualificationReason = clampText(entry.disqualificationReason, 400);
  }

  return doc;
}

export function decodeManagedContestEntry(raw: Record<string, unknown>): ManagedContestEntry {
  const nowIso = new Date().toISOString();
  return {
    id: toSafeContestId(raw.id, 'centry'),
    contestId: toSafeContestId(raw.contestId, 'contest'),
    contributorUserId: clampText(raw.contributorUserId, 128) || undefined,
    contributorName: clampText(raw.contributorName, 120, 'ನಾಗರಿಕ ವರದಿಗಾರ'),
    title: clampText(raw.title, 240, 'ಸ್ಥಳೀಯ ವರದಿ'),
    summary: clampText(raw.summary, 2000, ''),
    location: clampText(raw.location, 120, 'ಕೊಪ್ಪ'),
    articleUrl: clampText(raw.articleUrl, 500) || undefined,
    imageUrl: clampText(raw.imageUrl, 350_000) || undefined,
    viewsCount: toSafeNumber(raw.viewsCount, 0, 1_000_000_000, 0),
    points: toSafeNumber(raw.points, 0, 1_000_000_000, 0),
    status:
      raw.status === 'pending' || raw.status === 'disqualified' ? raw.status : 'approved',
    disqualificationReason: clampText(raw.disqualificationReason, 400) || undefined,
    submittedAt: isoOrNow(raw.submittedAt, nowIso),
    updatedAt: isoOrNow(raw.updatedAt, nowIso),
  };
}

export function sanitizeManagedContestContactForFirestore(
  contact: ManagedContestParticipantContact
): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    id: toSafeContestId(contact.id, 'ccontact'),
    contestId: toSafeContestId(contact.contestId, 'contest'),
    entryId: toSafeContestId(contact.entryId, 'centry'),
    contributorName: clampText(contact.contributorName, 120, 'ನಾಗರಿಕ ವರದಿಗಾರ'),
    submittedAt: isoOrNow(contact.submittedAt),
  };
  if (contact.contactPhone && contact.contactPhone.trim()) {
    doc.contactPhone = clampText(contact.contactPhone, 30);
  }
  if (contact.contactEmail && contact.contactEmail.trim()) {
    doc.contactEmail = clampText(contact.contactEmail, 180);
  }
  return doc;
}

/**
 * Creates the initial bridged ManagedContestRecord representing the existing ₹1,500 monthly contest.
 * Never mutates or deletes any legacy contestMonths or contestEntries records.
 */
export function buildLegacyMonthlyContestSeed(opts?: {
  selectedMonth?: ContestMonthRecord | null;
  submissionCount?: number;
  participantCount?: number;
  actorEmail?: string;
}): ManagedContestRecord {
  const month = opts?.selectedMonth;
  const nowIso = new Date().toISOString();
  const firstPrize = month?.prizes?.find((p) => p.rank === 1)?.amountInr ?? 800;
  const secondPrize = month?.prizes?.find((p) => p.rank === 2)?.amountInr ?? 400;
  const thirdPrize = month?.prizes?.find((p) => p.rank === 3)?.amountInr ?? 200;
  const fourthPrize = month?.prizes?.find((p) => p.rank === 4)?.amountInr ?? 100;
  const totalBudget =
    month?.prizes && month.prizes.length > 0
      ? month.prizes.reduce((sum, p) => sum + (Number(p.amountInr) || 0), 0)
      : 1500;

  const isLegacyEnded =
    month?.status === 'finalized' ||
    month?.status === 'closed';

  const mappedWinners: ManagedContestWinner[] = Array.isArray(month?.winners)
    ? month.winners.map((w) => ({
        id: `legacy-win-${w.rank}`,
        rank: w.rank,
        awardType: w.prizeType === 'quality' || w.rank > 3 ? 'special' : 'main',
        prizeLabelKn: w.prizeLabelKn,
        prizeLabelEn: w.prizeLabelEn,
        winnerName: w.contributorName,
        amountInr: w.prizeAmountInr,
        description: w.selectionNote || w.articleTitle,
        entryId: w.entryId,
        articleTitle: w.articleTitle,
        articleSlug: w.articleSlug,
        publishedAt: w.selectedAt,
      }))
    : [];

  return {
    id: DEFAULT_LEGACY_MONTHLY_CONTEST_ID,
    name: month?.competitionName || 'COFFEENADU – MOST VIEWED NEWS CHALLENGE 2026',
    nameKn: month?.displayLabelKn
      ? `ಕಾಫಿನಾಡು ನ್ಯೂಸ್ ಸ್ಪರ್ಧೆ — ${month.displayLabelKn} (₹${totalBudget.toLocaleString('en-IN')})`
      : `ಕಾಫಿನಾಡು ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (₹${totalBudget.toLocaleString('en-IN')})`,
    description:
      'ನಿಮ್ಮೂರಿನ ಸುದ್ದಿ ಪ್ರಕಟಿಸಿ, ಎಲ್ಲರೊಂದಿಗೆ ಹಂಚಿಕೊಳ್ಳಿ ಮತ್ತು ₹1,500 ನಗದು ಬಹುಮಾನ ಗೆಲ್ಲಿ! (Koppa, Sringeri, Jayapura, Balehonnur & surrounding Malnad region).',
    category: 'Weekly News Contest',
    startDateIso: month?.startsAtIso || nowIso,
    endDateIso:
      month?.endsAtIso || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    totalPrizeAmount: totalBudget,
    firstPrizeAmount: firstPrize,
    secondPrizeAmount: secondPrize,
    thirdPrizeAmount: thirdPrize,
    additionalPrizes: [
      {
        id: 'prize-quality-4',
        label: '4ನೇ ಬಹುಮಾನ — ಅತ್ಯುತ್ತಮ ಗುಣಮಟ್ಟದ ಮೂಲ ಸುದ್ದಿ (ಆಡ್ಮಿನ್ ಆಯ್ಕೆ)',
        amountInr: fourthPrize,
        description: 'Best Quality Original News selected by editorial jury',
      },
    ],
    winnerCount: Math.max(4, month?.prizes?.length || 4),
    rulesAndConditions:
      '1. ಸುದ್ದಿ ಸಂಪೂರ್ಣವಾಗಿ ಮೂಲ ಹಾಗೂ ಸತ್ಯಾಸತ್ಯತೆಯಿಂದ ಕೂಡಿರಬೇಕು. 2. ನಕಲಿ ವೀಕ್ಷಣೆ/ಬಾಟ್ ಟ್ರಾಫಿಕ್ ಅನುಮತಿಸುವುದಿಲ್ಲ. 3. ಅಂತಿಮ ನಿರ್ಣಯ ಸಂಪಾದಕೀಯ ತಂಡದ್ದಾಗಿರುತ್ತದೆ.',
    eligibilityRequirements:
      'ಕೊಪ್ಪ, ಶೃಂಗೇರಿ, ಜಯಪುರ, ಬಾಳೆಹೊನ್ನೂರು ಮತ್ತು ಮಲೆನಾಡು ಭಾಗದ ನೋಂದಾಯಿತ ಓದುಗರು ಭಾಗವಹಿಸಬಹುದು.',
    submissionGuidelines:
      'ಕನಿಷ್ಠ 100 ಪದಗಳ ಸ್ಪಷ್ಟ ಕನ್ನಡ ವರದಿ, ನಿಖರ ಸ್ಥಳ ಮತ್ತು ಲಭ್ಯವಿದ್ದರೆ ಮೂಲ ಫೋಟೋದೊಂದಿಗೆ ಪ್ರಕಟಿಸಿ.',
    maxSubmissionsPerUser: 15,
    contactInfo: 'editor@coffeenadu.in · https://coffeenadu.in/contest',
    customAnnouncement: '',
    endAnnouncement: isLegacyEnded ? DEFAULT_KANNADA_END_ANNOUNCEMENT : undefined,
    showEndAnnouncement: isLegacyEnded,
    announcements: [],
    status: isLegacyEnded ? 'ended' : 'active',
    isLegacyMonthlyContest: true,
    linkedMonthKey: month?.monthKey,
    winners: mappedWinners,
    winnersPublished: Boolean(month?.winnersPublished && mappedWinners.length > 0),
    winnersPublishedAt: month?.finalizedAt,
    endedAt: isLegacyEnded ? month?.finalizedAt || nowIso : undefined,
    endedBy: isLegacyEnded ? month?.finalizedBy || opts?.actorEmail : undefined,
    submissionCount: opts?.submissionCount ?? 0,
    participantCount: opts?.participantCount ?? 0,
    createdAt: month?.createdAt || nowIso,
    updatedAt: month?.updatedAt || nowIso,
    createdBy: opts?.actorEmail || 'system',
    updatedBy: opts?.actorEmail || 'system',
  };
}

export function buildManagedContestFromCreateInput(
  input: ManagedContestCreateInput,
  actorEmail: string
): ManagedContestRecord {
  const nowIso = new Date().toISOString();
  const slugBase = toSafeContestId(input.name.toLowerCase(), 'contest').slice(0, 48);
  const id = toSafeContestId(`${slugBase}-${Date.now().toString(36)}`, 'contest');
  const firstPrize = toSafeNumber(input.firstPrizeAmount, 0, 100_000_000, 0);
  const secondPrize = toSafeNumber(input.secondPrizeAmount, 0, 100_000_000, 0);
  const thirdPrize = toSafeNumber(input.thirdPrizeAmount, 0, 100_000_000, 0);
  const additionalPrizes = sanitizeAdditionalPrizes(input.additionalPrizes);
  const autoSum =
    firstPrize + secondPrize + thirdPrize + additionalPrizes.reduce((s, p) => s + p.amountInr, 0);
  const totalPrizeAmount =
    input.totalPrizeAmount > 0 ? toSafeNumber(input.totalPrizeAmount, 0, 100_000_000, autoSum) : autoSum;

  const customAnn = clampText(input.customAnnouncement, 4000);
  const initialAnnouncements: ManagedContestAnnouncement[] = customAnn
    ? [
        {
          id: `ann-${Date.now().toString(36)}`,
          title: 'Contest Announcement',
          message: customAnn,
          kind: input.status === 'upcoming' ? 'upcoming' : input.status === 'ended' ? 'end' : 'general',
          publishedAt: nowIso,
          publishedBy: actorEmail,
          active: true,
        },
      ]
    : [];

  return {
    id,
    name: clampText(input.name, 240, 'New CoffeeNadu Contest'),
    nameKn: clampText(input.nameKn, 240) || undefined,
    description: clampText(input.description, 6000, ''),
    category: clampText(input.category, 80, 'Weekly News Contest'),
    startDateIso: isoOrNow(input.startDateIso, nowIso),
    endDateIso: isoOrNow(input.endDateIso, new Date(Date.now() + 7 * 86_400_000).toISOString()),
    totalPrizeAmount,
    firstPrizeAmount: firstPrize,
    secondPrizeAmount: secondPrize,
    thirdPrizeAmount: thirdPrize,
    additionalPrizes,
    winnerCount: toSafeNumber(input.winnerCount, 1, 50, 3),
    rulesAndConditions: clampText(input.rulesAndConditions, 8000, ''),
    eligibilityRequirements: clampText(input.eligibilityRequirements, 4000, ''),
    submissionGuidelines: clampText(input.submissionGuidelines, 4000, ''),
    maxSubmissionsPerUser: toSafeNumber(input.maxSubmissionsPerUser, 1, 100, 5),
    bannerImageUrl: clampText(input.bannerImageUrl, 350_000) || undefined,
    contactInfo: clampText(input.contactInfo, 500, 'editor@coffeenadu.in'),
    customAnnouncement: customAnn,
    endAnnouncement: input.status === 'ended' ? customAnn || DEFAULT_KANNADA_END_ANNOUNCEMENT : undefined,
    showEndAnnouncement: input.status === 'ended',
    announcements: initialAnnouncements,
    status: normalizeContestStatus(input.status),
    isLegacyMonthlyContest: false,
    linkedMonthKey: id,
    winners: [],
    winnersPublished: false,
    endedAt: input.status === 'ended' ? nowIso : undefined,
    endedBy: input.status === 'ended' ? actorEmail : undefined,
    submissionCount: 0,
    participantCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actorEmail,
    updatedBy: actorEmail,
  };
}

export function isManagedContestOpenForSubmissions(
  contest: ManagedContestRecord,
  nowMs = Date.now()
): boolean {
  if (!contest || contest.status !== 'active') return false;
  const endMs = Date.parse(contest.endDateIso);
  if (Number.isFinite(endMs) && nowMs > endMs) return false;
  return true;
}

export interface FormattedKannadaWinnerLine {
  id: string;
  rank: number;
  medal: string;
  labelKn: string;
  winnerName: string;
  amountInr: number;
  description?: string;
  articleTitle?: string;
  articleSlug?: string;
  formattedLine: string;
}

export function buildFormattedKannadaWinners(contest: Pick<ManagedContestRecord, 'winners' | 'winnersPublished'>): {
  heading: string;
  lines: FormattedKannadaWinnerLine[];
  closingMessage: string;
} {
  const winners = Array.isArray(contest.winners) ? [...contest.winners].sort((a, b) => a.rank - b.rank) : [];
  const lines: FormattedKannadaWinnerLine[] = winners.map((w) => {
    const medal = w.rank === 1 ? '🥇' : w.rank === 2 ? '🥈' : w.rank === 3 ? '🥉' : '🏅';
    const labelKn =
      w.rank === 1
        ? 'ಪ್ರಥಮ ಬಹುಮಾನ'
        : w.rank === 2
        ? 'ದ್ವಿತೀಯ ಬಹುಮಾನ'
        : w.rank === 3
        ? 'ತೃತೀಯ ಬಹುಮಾನ'
        : w.prizeLabelKn || 'ವಿಶೇಷ ಬಹುಮಾನ';
    return {
      id: w.id,
      rank: w.rank,
      medal,
      labelKn,
      winnerName: w.winnerName,
      amountInr: w.amountInr,
      description: w.description,
      articleTitle: w.articleTitle,
      articleSlug: w.articleSlug,
      formattedLine: `${medal} ${labelKn} – ${w.winnerName}`,
    };
  });

  return {
    heading: '🏆 ಸ್ಪರ್ಧೆಯ ವಿಜೇತರು',
    lines,
    closingMessage: DEFAULT_KANNADA_WINNERS_CLOSING,
  };
}
