/**
 * Firebase Domain Sync & Strict Schema Sanitizer Layer (Edge + Node.js compatible).
 *
 * Bridges CoffeeNadu News domain models with the deployed `firestore.rules`
 * (`astral-vehicle-xzbz0`, database `ai-studio-coffeenadunews-b0503475-de26-44f7-8fda-2ecede19587a`):
 *
 * - Primary on Firebase Firestore:
 *   1. Admin Login, RBAC & Panel Settings (`/adminRoles`, `/adminSettings`, `/adminAuditLogs`)
 *   2. User Registration, Sessions & Community Submissions (`/communityUsers`, `/communitySessions`, `/communityPosts`, `/communityReports`)
 *   3. Monthly News Contest & Leaderboard (`/contestMonths`, `/contestEntries`, `/contestViewBuckets`, `/contestAlerts`, `/contestAuditLogs`, `/contestConfig`)
 *   4. Local Ads (`/ads`)
 *   5. Other Platform Data (`/platformListings`, `/platformConfig`)
 *
 * - Editorial News (`News`), Events (`Events`), Article Views (`ArticleViews`), and Google Drive
 *   images remain untouched on Google Apps Script / Google Sheets / Google Drive.
 */

import type {
  Admin2AccountPublic,
  Admin2AuditLog,
  Admin2LoginHistoryItem,
  Admin2Notification,
  Admin2WebsiteSettings,
  AdminPermission,
  AdminRole,
} from '../types/admin2';
import type { AdPlatformSettings, Advertisement } from '../types/ads';
import type {
  CommunityPostRecord,
  CommunityReportRecord,
  CommunityUserPrivate,
} from '../types/community';
import type {
  ContestAuditLogRecord,
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestSuspiciousAlert,
} from '../types/contest';
import type {
  FeedCategoryConfig,
  HomepageAnnouncementConfig,
  HomepageSectionConfig,
  LocalityOption,
  PlatformDisplaySettings,
  PlatformListing,
  PlatformQuiz,
  PlatformReport,
  WeatherConfig,
  WeatherRainfallRecord,
} from '../types/platform';
import {
  canonicalizeMonthKey,
  createDefaultContestEditableContent,
  getEntryCompetitionDisplayScore,
  getGenuineEligibleViews,
  getManualScoreAdjustment,
  normalizeEntryScoreFields,
} from './contestHelpers';
import {
  type FirestoreBatchWriteOp,
  type FirestoreRequestOptions,
  firestoreBatchCommit,
  firestoreDeleteDocument,
  firestoreGetDocument,
  firestoreQueryCollection,
  firestoreUpsertDocument,
  resolveFirestoreAuth,
} from './firestoreRestClient';

export interface SyncSessionItem {
  tokenHash: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface SyncViewBucketItem {
  entryId: string;
  visitorHash: string;
  lastEligibleAtMs: number;
  hitCount: number;
}

export interface FirebaseCommunityContestSnapshot {
  users: CommunityUserPrivate[];
  sessions: SyncSessionItem[];
  posts: CommunityPostRecord[];
  reports: CommunityReportRecord[];
  activeMonthKey: string;
  months: ContestMonthRecord[];
  entries: ContestEntryRecord[];
  viewBuckets: SyncViewBucketItem[];
  alerts: ContestSuspiciousAlert[];
  auditLogs: ContestAuditLogRecord[];
  contentConfig: ContestEditableContent;
}

export interface FirebaseCommunityContestDelta {
  user?: CommunityUserPrivate;
  session?: SyncSessionItem;
  revokeSessionTokenHash?: string;
  revokeSessionsForUserId?: string;
  post?: CommunityPostRecord;
  extraPosts?: CommunityPostRecord[];
  deletePostId?: string;
  report?: CommunityReportRecord;
  activeMonthKey?: string;
  contestMonth?: ContestMonthRecord;
  contestEntry?: ContestEntryRecord;
  extraContestEntries?: ContestEntryRecord[];
  deleteContestEntryByPostId?: string;
  contestAlert?: ContestSuspiciousAlert;
  contestAuditLog?: ContestAuditLogRecord;
  viewBuckets?: SyncViewBucketItem[];
  contentConfig?: ContestEditableContent;
  /** Bumps `contestConfig/current.updatedAt` so live `onSnapshot` listeners and edge caches invalidate immediately. */
  bumpContestVersion?: boolean;
  /** True when creating a brand-new post/contest entry so unauthenticated workers can persist directly via public createOnly Firestore rules. */
  isNewSubmission?: boolean;
}

export interface FirebaseBackupStatusMeta {
  lastFirebaseSyncAt: string | null;
  lastSheetsBackupAt: string | null;
  lastSheetsBackupStatus: 'ok' | 'failed' | 'never';
  lastSheetsBackupError: string | null;
  lastMigrationAt: string | null;
  migratedCounts?: {
    users: number;
    posts: number;
    contestMonths: number;
    contestEntries: number;
    ads: number;
    platformListings: number;
  };
}

export interface PlatformConfigPayload {
  localities?: LocalityOption[];
  homepageSections?: HomepageSectionConfig[];
  homepageAnnouncement?: HomepageAnnouncementConfig;
  feedCategories?: FeedCategoryConfig[];
  displaySettings?: PlatformDisplaySettings;
  quizzes?: PlatformQuiz[];
  weatherConfig?: WeatherConfig;
  weatherLogs?: WeatherRainfallRecord[];
  reports?: PlatformReport[];
}

// =============================================================================
// SAFE ID & STRING HELPERS (Match `firestore.rules` `isValidId` & `.size()`)
// =============================================================================

export function toFirestoreSafeId(raw: unknown, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (!cleaned) {
    return `${fallbackPrefix}_${Date.now().toString(36)}`;
  }
  return cleaned.slice(0, 128);
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
  const effective = s || fallback;
  return effective.slice(0, maxLen);
}

function isoOrNow(val: unknown): string {
  const s = clampStr(val, 64, '');
  return s || new Date().toISOString();
}

// =============================================================================
// STRICT SCHEMA SANITIZERS (100% COMPLIANT WITH `firestore.rules`)
// =============================================================================

export function sanitizeCommunityUserForFirestore(
  user: CommunityUserPrivate
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const id = toFirestoreSafeId(user.id, 'usr');
  const rawMobile = clampStr(user.mobileNumber, 20, '0000000000');
  const mobileNumber = rawMobile.length >= 10 ? rawMobile : rawMobile.padEnd(10, '0');
  return {
    id,
    fullName: clampStr(user.fullName, 100, 'Citizen Reporter'),
    mobileNumber,
    registeredAt: isoOrNow(user.registeredAt || nowIso),
    lastActiveAt: isoOrNow(user.lastActiveAt || user.registeredAt || nowIso),
    status: user.status === 'suspended' ? 'suspended' : 'active',
  };
}

export function sanitizeCommunityPendingUserForFirestore(
  user: CommunityUserPrivate,
  contactDocId: string
): Record<string, unknown> {
  const base = sanitizeCommunityUserForFirestore(user);
  return {
    id: toFirestoreSafeId(contactDocId, 'cpuser'),
    userId: String(base.id),
    fullName: base.fullName,
    mobileNumber: base.mobileNumber,
    registeredAt: base.registeredAt,
    lastActiveAt: base.lastActiveAt,
    status: base.status,
  };
}

export function sanitizeCommunitySessionForFirestore(
  session: SyncSessionItem
): Record<string, unknown> {
  const rawHash = toFirestoreSafeId(session.tokenHash, 'sess');
  const tokenHash = rawHash.length >= 16 ? rawHash : rawHash.padEnd(16, '0');
  const createdAtMs = Math.max(1, Math.floor(Number(session.createdAtMs) || Date.now()));
  const expiresAtMs = Math.max(
    createdAtMs,
    Math.floor(Number(session.expiresAtMs) || createdAtMs + 86_400_000)
  );
  return {
    tokenHash,
    userId: toFirestoreSafeId(session.userId, 'usr'),
    createdAtMs,
    expiresAtMs,
  };
}

export function sanitizeCommunityPostForFirestore(
  post: CommunityPostRecord
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const id = toFirestoreSafeId(post.id, 'post');
  const photos = Array.isArray(post.photos)
    ? post.photos
        .filter((p) => typeof p === 'string' && p.trim().length > 0 && p.length <= 350_000)
        .slice(0, 5)
    : [];

  const status: 'published' | 'hidden' | 'removed' =
    post.status === 'hidden' || post.status === 'removed' ? post.status : 'published';

  const doc: Record<string, unknown> = {
    id,
    slug: clampStr(post.slug, 180, id),
    authorUserId: toFirestoreSafeId(post.authorUserId, 'usr'),
    authorName: clampStr(post.authorName, 100, 'ನಾಗರಿಕ ವರದಿಗಾರ'),
    title: clampStr(post.title, 240, 'ಸ್ಥಳೀಯ ಸುದ್ದಿ'),
    category: clampStr(post.category, 48, 'Local News'),
    description: clampStr(post.description, 6000, clampStr(post.title, 240, 'ಸ್ಥಳೀಯ ಸುದ್ದಿ')),
    location: clampStr(post.location, 120, 'ಕೊಪ್ಪ'),
    photos,
    status,
    createdAt: isoOrNow(post.createdAt || nowIso),
    updatedAt: isoOrNow(post.updatedAt || post.createdAt || nowIso),
    viewsCount: Math.max(0, Math.min(1_000_000_000, Math.floor(Number(post.viewsCount) || 0))),
    sharesCount: Math.max(0, Math.min(1_000_000_000, Math.floor(Number(post.sharesCount) || 0))),
  };

  if (post.price && String(post.price).trim()) {
    doc.price = clampStr(post.price, 80);
  }
  if (post.optionalPublicContact && String(post.optionalPublicContact).trim()) {
    doc.optionalPublicContact = clampStr(post.optionalPublicContact, 80);
  }
  if (post.hiddenReason && String(post.hiddenReason).trim()) {
    doc.hiddenReason = clampStr(post.hiddenReason, 300);
  }
  return doc;
}

export function sanitizeCommunityReportForFirestore(
  report: CommunityReportRecord
): Record<string, unknown> {
  const id = toFirestoreSafeId(report.id, 'rep');
  const doc: Record<string, unknown> = {
    id,
    postId: clampStr(report.postId, 160, 'unknown_post'),
    postTitle: clampStr(report.postTitle, 260, 'Reported Post'),
    reason: clampStr(report.reason, 200, 'General concern'),
    createdAt: isoOrNow(report.createdAt),
    status: report.status === 'resolved' ? 'resolved' : 'open',
  };
  if (report.postSlug && String(report.postSlug).trim()) {
    doc.postSlug = clampStr(report.postSlug, 180);
  }
  if (
    report.targetType === 'community' ||
    report.targetType === 'contest' ||
    report.targetType === 'news'
  ) {
    doc.targetType = report.targetType;
  }
  if (report.details && String(report.details).trim()) {
    doc.details = clampStr(report.details, 1000);
  }
  if (report.resolvedAt && String(report.resolvedAt).trim()) {
    doc.resolvedAt = clampStr(report.resolvedAt, 64);
  }
  if (report.resolvedBy && String(report.resolvedBy).trim()) {
    doc.resolvedBy = clampStr(report.resolvedBy, 180);
  }
  return doc;
}

export function sanitizeContestMonthForFirestore(
  month: ContestMonthRecord,
  isActiveMonth?: boolean
): Record<string, unknown> {
  const canonicalKey = toFirestoreSafeId(
    canonicalizeMonthKey(month.monthKey, month.startsAtIso),
    '2026-12'
  );
  const status: 'open' | 'closed' | 'finalized' =
    month.status === 'closed' || month.status === 'finalized' ? month.status : 'open';

  const doc: Record<string, unknown> = {
    monthKey: canonicalKey,
    displayLabelEn: clampStr(month.displayLabelEn, 80, canonicalKey),
    displayLabelKn: clampStr(month.displayLabelKn, 80, canonicalKey),
    startsAtIso: isoOrNow(month.startsAtIso),
    endsAtIso: isoOrNow(month.endsAtIso),
    status,
    participationEnabled: month.participationEnabled !== false,
    prizes: Array.isArray(month.prizes) ? month.prizes.slice(0, 10) : [],
    winnersPublished: Boolean(month.winnersPublished),
    winners: Array.isArray(month.winners) ? month.winners.slice(0, 10) : [],
    allowCarryOver: Boolean(month.allowCarryOver),
    updatedAt: isoOrNow(month.updatedAt),
  };

  if (month.periodId && String(month.periodId).trim()) {
    doc.periodId = toFirestoreSafeId(month.periodId, canonicalKey).slice(0, 64);
  }
  if (Array.isArray(month.excludedUserIds)) {
    doc.excludedUserIds = month.excludedUserIds
      .map((id) => String(id || '').trim())
      .filter(Boolean)
      .slice(0, 200);
  }
  if (month.excludedUserReasons && typeof month.excludedUserReasons === 'object') {
    const cleanReasons: Record<string, string> = {};
    for (const [uid, reason] of Object.entries(month.excludedUserReasons).slice(0, 200)) {
      const cleanUid = String(uid || '').trim();
      if (!cleanUid) continue;
      cleanReasons[cleanUid] = clampStr(reason, 240, '');
    }
    doc.excludedUserReasons = cleanReasons;
  }
  if (typeof month.manuallyConfigured === 'boolean') {
    doc.manuallyConfigured = month.manuallyConfigured;
  }
  if (month.createdAt && String(month.createdAt).trim()) {
    doc.createdAt = clampStr(month.createdAt, 64);
  }
  if (month.finalizedAt && String(month.finalizedAt).trim()) {
    doc.winnersPublishedAt = clampStr(month.finalizedAt, 64);
  }
  if (Array.isArray(month.frozenUserLeaderboard) && month.frozenUserLeaderboard.length > 0) {
    doc.frozenUserLeaderboard = month.frozenUserLeaderboard.slice(0, 200);
  }
  if (month.frozenAt && String(month.frozenAt).trim()) {
    doc.frozenAt = clampStr(month.frozenAt, 64);
  }
  if (typeof month.durationDays === 'number' && month.durationDays >= 1 && month.durationDays <= 366) {
    doc.periodDays = Math.floor(month.durationDays);
  }
  if (typeof isActiveMonth === 'boolean') {
    doc.isActiveMonth = isActiveMonth;
  }
  return doc;
}

export function decodeContestMonthFromFirestoreDoc(
  raw: Record<string, unknown>
): ContestMonthRecord {
  const month = raw as unknown as ContestMonthRecord;
  return {
    ...month,
    periodId: typeof raw.periodId === 'string' && raw.periodId ? raw.periodId : month.monthKey,
    participationEnabled: raw.participationEnabled === false ? false : true,
    excludedUserIds: Array.isArray(raw.excludedUserIds)
      ? raw.excludedUserIds.map((id) => String(id)).filter(Boolean)
      : [],
    excludedUserReasons:
      raw.excludedUserReasons && typeof raw.excludedUserReasons === 'object'
        ? (raw.excludedUserReasons as Record<string, string>)
        : {},
    allowCarryOver: Boolean(raw.allowCarryOver),
    manuallyConfigured:
      typeof raw.manuallyConfigured === 'boolean' ? raw.manuallyConfigured : undefined,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : month.updatedAt,
    finalizedAt:
      month.finalizedAt ||
      (typeof raw.winnersPublishedAt === 'string' ? raw.winnersPublishedAt : undefined),
    durationDays:
      typeof month.durationDays === 'number'
        ? month.durationDays
        : typeof raw.periodDays === 'number'
          ? raw.periodDays
          : undefined,
  };
}

export function sanitizeContestEntryForFirestore(
  entry: ContestEntryRecord
): Record<string, unknown> {
  const normalized = normalizeEntryScoreFields({ ...entry });
  const id = toFirestoreSafeId(normalized.id, 'entry');
  const genuine = Math.max(0, Math.min(1_000_000_000, getGenuineEligibleViews(normalized)));
  const manual = getManualScoreAdjustment(normalized);
  const display = Math.max(0, getEntryCompetitionDisplayScore(normalized));
  const compMonth = clampStr(
    canonicalizeMonthKey(normalized.competitionMonth, normalized.publishedAt),
    64,
    '2026-12'
  );

  const eligibility: 'eligible' | 'disqualified' =
    normalized.eligibility === 'disqualified' ? 'disqualified' : 'eligible';

  const doc: Record<string, unknown> = {
    id,
    postId: toFirestoreSafeId(normalized.postId || id, 'post'),
    postSlug: clampStr(normalized.slug, 180, id),
    competitionMonth: compMonth.length >= 7 ? compMonth : '2026-12',
    authorUserId: toFirestoreSafeId(normalized.contributorUserId, 'usr'),
    contributorName: clampStr(normalized.contributorName, 100, 'Citizen Reporter'),
    title: clampStr(normalized.title, 240, 'ಸ್ಥಳೀಯ ಸುದ್ದಿ'),
    location: clampStr(normalized.location, 120, 'ಕೊಪ್ಪ'),
    publishedAt: isoOrNow(normalized.publishedAt),
    updatedAt: isoOrNow(normalized.updatedAt || normalized.publishedAt),
    eligibleViews: genuine,
    genuineEligibleViews: genuine,
    genuine_eligible_views: genuine,
    manualScoreAdjustment: manual,
    manual_score_adjustment: manual,
    competitionDisplayScore: display,
    competition_display_score: display,
    totalPageViews: Math.max(0, Math.floor(Number(normalized.totalPageViews) || genuine)),
    suspiciousBlockedViews: Math.max(
      0,
      Math.floor(Number(normalized.suspiciousBlockedViews) || 0)
    ),
    eligibility,
    suspiciousFlagged: Boolean(normalized.suspiciousFlagged),
    isBestQualityWinner: false,
  };

  if (normalized.summary && String(normalized.summary).trim()) {
    doc.summary = clampStr(normalized.summary, 400);
  }
  if (
    normalized.thumbnailUrl &&
    String(normalized.thumbnailUrl).trim() &&
    String(normalized.thumbnailUrl).length <= 2000
  ) {
    doc.thumbnailUrl = clampStr(normalized.thumbnailUrl, 2000);
  }
  if (normalized.manualScoreUpdatedBy && String(normalized.manualScoreUpdatedBy).trim()) {
    doc.manualAdjustmentUpdatedBy = clampStr(normalized.manualScoreUpdatedBy, 180);
  }
  if (normalized.manualScoreUpdatedAt && String(normalized.manualScoreUpdatedAt).trim()) {
    doc.manualAdjustmentUpdatedAt = clampStr(normalized.manualScoreUpdatedAt, 64);
  }
  if (normalized.disqualificationReason && String(normalized.disqualificationReason).trim()) {
    doc.disqualificationReason = clampStr(normalized.disqualificationReason, 400);
  }
  if (normalized.lastEligibleViewAt && String(normalized.lastEligibleViewAt).trim()) {
    doc.lastEligibleViewAt = clampStr(normalized.lastEligibleViewAt, 64);
  }
  if (normalized.lastViewedAt && String(normalized.lastViewedAt).trim()) {
    doc.lastViewedAt = clampStr(normalized.lastViewedAt, 64);
  }
  if (normalized.clientSubmissionId && String(normalized.clientSubmissionId).trim()) {
    doc.clientSubmissionId = clampStr(normalized.clientSubmissionId, 128);
  }
  return doc;
}

export function decodeContestEntryFromFirestoreDoc(
  raw: Record<string, unknown>
): ContestEntryRecord {
  const base = raw as unknown as ContestEntryRecord;
  return normalizeEntryScoreFields({
    ...base,
    slug: String(base.slug || raw.postSlug || base.id || ''),
    contributorUserId: String(base.contributorUserId || raw.authorUserId || 'usr'),
    summary: String(base.summary || ''),
    createdAt: String(base.createdAt || base.publishedAt || new Date().toISOString()),
    manualScoreUpdatedBy:
      base.manualScoreUpdatedBy ||
      (typeof raw.manualAdjustmentUpdatedBy === 'string'
        ? raw.manualAdjustmentUpdatedBy
        : undefined),
    manualScoreUpdatedAt:
      base.manualScoreUpdatedAt ||
      (typeof raw.manualAdjustmentUpdatedAt === 'string'
        ? raw.manualAdjustmentUpdatedAt
        : undefined),
  });
}

export function makeViewBucketDocId(bucket: SyncViewBucketItem): string {
  return toFirestoreSafeId(`${bucket.entryId}_${bucket.visitorHash}`, 'vb');
}

export function sanitizeContestViewBucketForFirestore(
  bucket: SyncViewBucketItem
): Record<string, unknown> {
  const id = makeViewBucketDocId(bucket);
  const rawHash = clampStr(bucket.visitorHash, 128, 'visitor_0000');
  const visitorHash = rawHash.length >= 8 ? rawHash : rawHash.padEnd(8, '0');
  return {
    id,
    entryId: clampStr(bucket.entryId, 128, 'entry'),
    visitorHash,
    lastEligibleAtMs: Math.max(0, Math.floor(Number(bucket.lastEligibleAtMs) || 0)),
    hitCount: Math.max(0, Math.floor(Number(bucket.hitCount) || 1)),
  };
}

export function sanitizeContestAlertForFirestore(
  alert: ContestSuspiciousAlert
): Record<string, unknown> {
  const id = toFirestoreSafeId(alert.id, 'alert');
  const severity: 'medium' | 'high' = alert.severity === 'high' ? 'high' : 'medium';
  const status: 'open' | 'reviewed' | 'dismissed' =
    alert.status === 'investigated'
      ? 'reviewed'
      : alert.status === 'dismissed'
        ? 'dismissed'
        : 'open';

  const doc: Record<string, unknown> = {
    id,
    entryId: clampStr(alert.entryId, 128, 'entry'),
    competitionMonth: clampStr(
      canonicalizeMonthKey(alert.competitionMonth, alert.detectedAt),
      64,
      '2026-12'
    ),
    severity,
    reason: clampStr(alert.reason, 400, 'Suspicious view spike'),
    blockedHits: Math.max(0, Math.floor(Number(alert.blockedCount) || 0)),
    detectedAt: isoOrNow(alert.detectedAt),
    status,
  };
  if (alert.articleSlug && String(alert.articleSlug).trim()) {
    doc.postId = clampStr(alert.articleSlug, 128);
  }
  if (alert.articleTitle && String(alert.articleTitle).trim()) {
    doc.title = clampStr(alert.articleTitle, 240);
  }
  return doc;
}

export function decodeContestAlertFromFirestoreDoc(
  raw: Record<string, unknown>
): ContestSuspiciousAlert {
  const base = raw as unknown as ContestSuspiciousAlert;
  return {
    ...base,
    articleSlug: String(base.articleSlug || raw.postId || ''),
    articleTitle: String(base.articleTitle || raw.title || ''),
    blockedCount: Math.max(0, Number(base.blockedCount ?? raw.blockedHits) || 0),
    severity: base.severity === 'high' ? 'high' : 'medium',
    status:
      raw.status === 'reviewed' || base.status === 'investigated'
        ? 'investigated'
        : base.status === 'dismissed'
          ? 'dismissed'
          : 'open',
  };
}

export function sanitizeContestAuditLogForFirestore(
  log: ContestAuditLogRecord
): Record<string, unknown> {
  const id = toFirestoreSafeId(log.id, 'clog');
  const doc: Record<string, unknown> = {
    id,
    competitionMonth: clampStr(
      canonicalizeMonthKey(log.competitionMonth, log.timestamp),
      64,
      '2026-12'
    ),
    action: clampStr(log.action, 100, 'CONTEST_ACTION'),
    actorEmail: clampStr(log.actorEmail, 180, 'admin@coffeenadu.in'),
    details: clampStr(log.details, 1200, '-'),
    timestamp: isoOrNow(log.timestamp),
  };
  if (log.targetId && String(log.targetId).trim()) {
    doc.targetId = clampStr(log.targetId, 160);
  }
  return doc;
}

export function sanitizeContestConfigForFirestore(
  activeMonthKey: string,
  contentConfig: ContestEditableContent,
  updatedBy?: string,
  updatedAtOverride?: string
): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    id: 'current',
    activeMonthKey: clampStr(canonicalizeMonthKey(activeMonthKey), 64, '2026-12'),
    contentConfig: (contentConfig || createDefaultContestEditableContent()) as unknown as Record<
      string,
      unknown
    >,
    updatedAt: isoOrNow(updatedAtOverride || contentConfig?.updatedAt),
  };
  const actor = clampStr(updatedBy || contentConfig?.updatedBy, 180);
  if (actor) {
    doc.updatedBy = actor;
  }
  return doc;
}

export async function fetchContestConfigVersionFromFirebase(
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; activeMonthKey?: string; updatedAt?: string }> {
  const res = await firestoreGetDocument<{
    id: string;
    activeMonthKey?: string;
    updatedAt?: string;
  }>('contestConfig', 'current', { ...opts, publicOnly: true, timeoutMs: opts?.timeoutMs ?? 4_000 });
  if (!res.ok || !res.data) {
    return { ok: false };
  }
  return {
    ok: true,
    activeMonthKey: res.data.activeMonthKey,
    updatedAt: res.data.updatedAt,
  };
}

// =============================================================================
// ADVERTISEMENTS SANITIZER & DECODER (`/ads/{adId}`)
// =============================================================================

export function sanitizeAdForFirestore(ad: Advertisement): Record<string, unknown> {
  const id = toFirestoreSafeId(ad.id, 'ad');
  // Map application status ('inactive' -> 'paused') and approvalStatus ('pending_approval' -> 'pending')
  // to `firestore.rules` allowlisted values while keeping the full original `ad` inside `payload`.
  const ruleStatus: 'active' | 'paused' | 'draft' | 'scheduled' | 'expired' | 'archived' =
    ad.status === 'active'
      ? 'active'
      : ad.status === 'draft'
        ? 'draft'
        : 'paused';

  const ruleApproval: 'approved' | 'pending' | 'rejected' =
    ad.approvalStatus === 'rejected'
      ? 'rejected'
      : ad.approvalStatus === 'pending_approval'
        ? 'pending'
        : 'approved';

  const doc: Record<string, unknown> = {
    id,
    adNumber: clampStr(ad.adNumber, 40, 'AD001'),
    title: clampStr(ad.title, 240, 'Local Advertisement'),
    status: ruleStatus,
    approvalStatus: ruleApproval,
    payload: { ...ad, id } as unknown as Record<string, unknown>,
    impressions: Math.max(0, Math.floor(Number(ad.views) || 0)),
    clicks: Math.max(0, Math.floor(Number(ad.clicks) || 0)),
    createdAt: isoOrNow(ad.createdAt),
    updatedAt: isoOrNow(ad.updatedAt || ad.createdAt),
  };
  if (ad.advertiserName && String(ad.advertiserName).trim()) {
    doc.advertiserName = clampStr(ad.advertiserName, 160);
  }
  if (ad.category && String(ad.category).trim()) {
    doc.category = clampStr(ad.category, 80);
  }
  return doc;
}

export function decodeAdFromFirestoreDoc(raw: Record<string, unknown>): Advertisement | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload =
    raw.payload && typeof raw.payload === 'object'
      ? (raw.payload as Partial<Advertisement>)
      : (raw as Partial<Advertisement>);
  const id = String(payload.id || raw.id || '').trim();
  if (!id) return null;

  const views = Math.max(
    Number(payload.views) || 0,
    Number(raw.impressions) || 0
  );
  const clicks = Math.max(
    Number(payload.clicks) || 0,
    Number(raw.clicks) || 0
  );

  const status: Advertisement['status'] =
    payload.status === 'active' ||
    payload.status === 'inactive' ||
    payload.status === 'paused' ||
    payload.status === 'draft'
      ? payload.status
      : raw.status === 'active'
        ? 'active'
        : raw.status === 'draft'
          ? 'draft'
          : 'paused';

  const approvalStatus: Advertisement['approvalStatus'] =
    payload.approvalStatus === 'approved' ||
    payload.approvalStatus === 'pending_approval' ||
    payload.approvalStatus === 'rejected'
      ? payload.approvalStatus
      : raw.approvalStatus === 'rejected'
        ? 'rejected'
        : raw.approvalStatus === 'pending'
          ? 'pending_approval'
          : 'approved';

  return {
    id,
    adNumber: String(payload.adNumber || raw.adNumber || 'AD001'),
    title: String(payload.title || raw.title || 'Advertisement'),
    campaignName: payload.campaignName,
    advertiserName: payload.advertiserName || (raw.advertiserName as string | undefined),
    description: String(payload.description || ''),
    mainImageUrl: String(payload.mainImageUrl || ''),
    mainImageThumbUrl: payload.mainImageThumbUrl,
    mainImageDriveId: payload.mainImageDriveId,
    additionalImages: Array.isArray(payload.additionalImages) ? payload.additionalImages : [],
    contactNumber: payload.contactNumber,
    whatsappNumber: payload.whatsappNumber,
    businessAddress: payload.businessAddress,
    websiteUrl: payload.websiteUrl,
    ctaType: payload.ctaType || 'contact_now',
    ctaLabel: payload.ctaLabel,
    ctaUrl: payload.ctaUrl,
    category: String(payload.category || raw.category || 'Business'),
    status,
    approvalStatus,
    approvalNotes: payload.approvalNotes,
    previewToken: payload.previewToken,
    publishDate: String(payload.publishDate || new Date().toISOString().slice(0, 10)),
    expiryDate: String(payload.expiryDate || '2027-12-31'),
    schedule: payload.schedule,
    priority: payload.priority || 'medium',
    targetDevice: payload.targetDevice || 'all',
    displayFrequency: payload.displayFrequency || 'every_visit',
    maxImpressionsPerVisitor: Number(payload.maxImpressionsPerVisitor) || 0,
    placements: payload.placements,
    rotation: payload.rotation,
    sharing: payload.sharing,
    views,
    clicks,
    counters: payload.counters,
    createdAt: String(payload.createdAt || raw.createdAt || new Date().toISOString()),
    updatedAt: String(payload.updatedAt || raw.updatedAt || new Date().toISOString()),
    createdBy: String(payload.createdBy || 'admin'),
    updatedBy: String(payload.updatedBy || 'admin'),
  };
}

// =============================================================================
// ADMIN PANEL ROLES, SETTINGS & AUDIT LOGS SANITIZERS
// =============================================================================

export function sanitizeAdminRoleForFirestore(
  account: Partial<Admin2AccountPublic> & {
    id: string;
    email: string;
    fullName: string;
    role: AdminRole;
    permissions: AdminPermission[];
    status: 'active' | 'pending_activation' | 'suspended';
    protectedSuperAdmin: boolean;
    createdAt: string;
    createdBy: string;
    updatedAt?: string;
  }
): Record<string, unknown> {
  const id = toFirestoreSafeId(account.id, 'adm');
  const role: AdminRole = [
    'super_admin',
    'admin',
    'editor',
    'reporter',
    'analyst',
    'custom',
  ].includes(account.role)
    ? account.role
    : 'editor';

  const status: 'active' | 'pending_activation' | 'suspended' =
    account.status === 'pending_activation' || account.status === 'suspended'
      ? account.status
      : 'active';

  const doc: Record<string, unknown> = {
    id,
    fullName: clampStr(account.fullName, 120, 'Admin User'),
    email: clampStr(account.email.toLowerCase(), 180, 'admin@coffeenadu.in'),
    role,
    permissions: Array.isArray(account.permissions)
      ? account.permissions.map((p) => String(p)).slice(0, 40)
      : ['dashboard.view'],
    status,
    protectedSuperAdmin: Boolean(account.protectedSuperAdmin),
    createdAt: isoOrNow(account.createdAt),
    createdBy: clampStr(account.createdBy, 180, 'system'),
  };
  if (account.customRoleLabel && String(account.customRoleLabel).trim()) {
    doc.customRoleLabel = clampStr(account.customRoleLabel, 80);
  }
  if (account.lastLoginAt && String(account.lastLoginAt).trim()) {
    doc.lastLoginAt = clampStr(account.lastLoginAt, 64);
  }
  if (account.updatedAt && String(account.updatedAt).trim()) {
    doc.updatedAt = clampStr(account.updatedAt, 64);
  }
  return doc;
}

export function sanitizeAdminSettingForFirestore(
  settingId: string,
  payload: Record<string, unknown>,
  updatedBy?: string
): Record<string, unknown> {
  const id = toFirestoreSafeId(settingId, 'setting');
  const doc: Record<string, unknown> = {
    id,
    payload: payload || {},
    updatedAt: new Date().toISOString(),
  };
  if (updatedBy && String(updatedBy).trim()) {
    doc.updatedBy = clampStr(updatedBy, 180);
  }
  return doc;
}

export function sanitizeAdminAuditLogForFirestore(entry: {
  id: string;
  kind: 'audit' | 'login' | 'notification';
  actorEmail?: string;
  action: string;
  target?: string;
  details?: string;
  createdAt?: string;
}): Record<string, unknown> {
  const id = toFirestoreSafeId(entry.id, 'alog');
  const doc: Record<string, unknown> = {
    id,
    kind: entry.kind,
    action: clampStr(entry.action, 160, 'ADMIN_EVENT'),
    createdAt: isoOrNow(entry.createdAt),
  };
  if (entry.actorEmail && String(entry.actorEmail).trim()) {
    doc.actorEmail = clampStr(entry.actorEmail, 180);
  }
  if (entry.target && String(entry.target).trim()) {
    doc.target = clampStr(entry.target, 240);
  }
  if (entry.details && String(entry.details).trim()) {
    doc.details = clampStr(entry.details, 2000);
  }
  return doc;
}

// =============================================================================
// PLATFORM DIRECTORY & CONFIG SANITIZERS (`/platformListings`, `/platformConfig`)
// =============================================================================

export function sanitizePlatformListingForFirestore(
  listing: PlatformListing
): Record<string, unknown> {
  const id = toFirestoreSafeId(listing.id, 'lst');
  // Map `'expired' | 'sold'` to `'archived'` for `firestore.rules` top-level `status` enum,
  // while keeping exact original status inside `payload`.
  const ruleStatus: 'approved' | 'pending' | 'rejected' | 'archived' =
    listing.status === 'approved'
      ? 'approved'
      : listing.status === 'pending'
        ? 'pending'
        : listing.status === 'rejected'
          ? 'rejected'
          : 'archived';

  return {
    id,
    moduleId: clampStr(listing.module, 48, 'businesses'),
    status: ruleStatus,
    title: clampStr(listing.title || listing.titleEn, 240, 'Directory Listing'),
    payload: { ...listing, id } as unknown as Record<string, unknown>,
    createdAt: isoOrNow(listing.createdAt),
    updatedAt: isoOrNow(listing.updatedAt || listing.createdAt),
  };
}

export function decodePlatformListingFromFirestoreDoc(
  raw: Record<string, unknown>
): PlatformListing | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload =
    raw.payload && typeof raw.payload === 'object'
      ? (raw.payload as Partial<PlatformListing>)
      : (raw as Partial<PlatformListing>);
  const id = String(payload.id || raw.id || '').trim();
  if (!id) return null;
  return {
    ...(payload as PlatformListing),
    id,
    module: (payload.module || raw.moduleId || 'businesses') as PlatformListing['module'],
    title: String(payload.title || raw.title || 'Listing'),
    status: (payload.status || raw.status || 'approved') as PlatformListing['status'],
    createdAt: String(payload.createdAt || raw.createdAt || new Date().toISOString()),
    updatedAt: String(payload.updatedAt || raw.updatedAt || new Date().toISOString()),
  };
}

export function sanitizePlatformConfigForFirestore(
  docId: string,
  payload: PlatformConfigPayload,
  updatedBy?: string
): Record<string, unknown> {
  const id = toFirestoreSafeId(docId, 'main');
  const doc: Record<string, unknown> = {
    id,
    payload: (payload || {}) as unknown as Record<string, unknown>,
    updatedAt: new Date().toISOString(),
  };
  if (updatedBy && String(updatedBy).trim()) {
    doc.updatedBy = clampStr(updatedBy, 180);
  }
  return doc;
}

// =============================================================================
// COMMUNITY, REGISTRATION & CONTEST FIREBASE SYNC OPERATIONS
// =============================================================================

export async function loadCommunityContestFromFirebase(
  opts?: FirestoreRequestOptions & { includePrivateCollections?: boolean }
): Promise<{
  ok: boolean;
  monthsOk?: boolean;
  hasData: boolean;
  versionUpdatedAt?: string;
  snapshot: Partial<FirebaseCommunityContestSnapshot>;
}> {
  const canReadPrivate =
    opts?.includePrivateCollections !== false &&
    !opts?.publicOnly &&
    (await resolveFirestoreAuth(opts)).mode !== 'public_api_key';

  // Execute public and (when authorized) private Firestore collection reads in a single parallel round-trip
  const [
    monthsRes,
    entriesRes,
    configRes,
    postsRes,
    usersRes,
    sessionsRes,
    reportsRes,
    bucketsRes,
    alertsRes,
    logsRes,
    pendingUsersRes,
  ] = await Promise.all([
    firestoreQueryCollection<Record<string, unknown>>('contestMonths', { limit: 36 }, opts),
    firestoreQueryCollection<Record<string, unknown>>('contestEntries', { limit: 400 }, opts),
    firestoreGetDocument<{
      id: string;
      activeMonthKey: string;
      contentConfig: ContestEditableContent;
      updatedAt?: string;
    }>('contestConfig', 'current', opts),
    firestoreQueryCollection<CommunityPostRecord>(
      'communityPosts',
      canReadPrivate
        ? { limit: 400 }
        : {
            filters: [{ field: 'status', op: 'EQUAL', value: 'published' }],
            limit: 400,
          },
      opts
    ),
    canReadPrivate
      ? firestoreQueryCollection<CommunityUserPrivate>('communityUsers', { limit: 600 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<SyncSessionItem>('communitySessions', { limit: 400 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<CommunityReportRecord>('communityReports', { limit: 250 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<SyncViewBucketItem>('contestViewBuckets', { limit: 800 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<Record<string, unknown>>('contestAlerts', { limit: 150 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<ContestAuditLogRecord>('contestAuditLogs', { limit: 250 }, opts)
      : Promise.resolve(null),
    canReadPrivate
      ? firestoreQueryCollection<
          CommunityUserPrivate & { userId?: string }
        >('communityPendingUsers', { limit: 400 }, opts)
      : Promise.resolve(null),
  ]);

  let effectivePostsRes = postsRes;
  if (canReadPrivate && !postsRes.ok) {
    effectivePostsRes = await firestoreQueryCollection<CommunityPostRecord>(
      'communityPosts',
      {
        filters: [{ field: 'status', op: 'EQUAL', value: 'published' }],
        limit: 400,
      },
      opts
    );
  }

  let users: CommunityUserPrivate[] | undefined;
  let sessions: SyncSessionItem[] | undefined;
  let reports: CommunityReportRecord[] | undefined;
  let viewBuckets: SyncViewBucketItem[] | undefined;
  let alerts: ContestSuspiciousAlert[] | undefined;
  let auditLogs: ContestAuditLogRecord[] | undefined;

  if (usersRes?.ok) users = usersRes.items;
  if (pendingUsersRes?.ok && pendingUsersRes.items.length > 0) {
    const mergedById = new Map<string, CommunityUserPrivate>();
    for (const u of users || []) {
      if (u?.id) mergedById.set(u.id, { ...u });
    }
    for (const pending of pendingUsersRes.items) {
      const uid = String(pending.userId || pending.id || '').trim();
      if (!uid) continue;
      const normalizedPending: CommunityUserPrivate = {
        id: uid,
        fullName: String(pending.fullName || 'Citizen Reporter'),
        mobileNumber: String(pending.mobileNumber || '0000000000'),
        registeredAt: String(pending.registeredAt || pending.lastActiveAt || new Date().toISOString()),
        lastActiveAt: String(pending.lastActiveAt || pending.registeredAt || new Date().toISOString()),
        status: pending.status === 'suspended' ? 'suspended' : 'active',
      };
      const existing = mergedById.get(uid);
      if (!existing) {
        mergedById.set(uid, normalizedPending);
      } else {
        const existingTs = Date.parse(existing.lastActiveAt || '') || 0;
        const pendingTs = Date.parse(normalizedPending.lastActiveAt || '') || 0;
        if (pendingTs >= existingTs) {
          mergedById.set(uid, {
            ...existing,
            fullName: normalizedPending.fullName || existing.fullName,
            mobileNumber: normalizedPending.mobileNumber || existing.mobileNumber,
            lastActiveAt: normalizedPending.lastActiveAt || existing.lastActiveAt,
          });
        }
      }
    }
    users = Array.from(mergedById.values());
  }
  if (sessionsRes?.ok) sessions = sessionsRes.items;
  if (reportsRes?.ok) reports = reportsRes.items;
  if (bucketsRes?.ok) viewBuckets = bucketsRes.items;
  if (alertsRes?.ok) alerts = alertsRes.items.map((item) => decodeContestAlertFromFirestoreDoc(item));
  if (logsRes?.ok) auditLogs = logsRes.items;

  const anyOk = monthsRes.ok || entriesRes.ok || effectivePostsRes.ok || configRes.ok;
  const hasData =
    (monthsRes.items?.length || 0) > 0 ||
    (entriesRes.items?.length || 0) > 0 ||
    (effectivePostsRes.items?.length || 0) > 0 ||
    (users?.length || 0) > 0 ||
    Boolean(configRes.ok && configRes.data);

  const snapshot: Partial<FirebaseCommunityContestSnapshot> = {};
  if (monthsRes.ok && monthsRes.items.length > 0) {
    snapshot.months = monthsRes.items.map((item) => decodeContestMonthFromFirestoreDoc(item));
  }
  if (entriesRes.ok && entriesRes.items.length > 0) {
    snapshot.entries = entriesRes.items.map((item) => decodeContestEntryFromFirestoreDoc(item));
  }
  if (effectivePostsRes.ok && effectivePostsRes.items.length > 0) snapshot.posts = effectivePostsRes.items;
  if (configRes.ok && configRes.data) {
    if (configRes.data.activeMonthKey) snapshot.activeMonthKey = configRes.data.activeMonthKey;
    if (configRes.data.contentConfig) snapshot.contentConfig = configRes.data.contentConfig;
  }
  if (users && users.length > 0) snapshot.users = users;
  if (sessions && sessions.length > 0) snapshot.sessions = sessions;
  if (reports && reports.length > 0) snapshot.reports = reports;
  if (viewBuckets && viewBuckets.length > 0) snapshot.viewBuckets = viewBuckets;
  if (alerts && alerts.length > 0) snapshot.alerts = alerts;
  if (auditLogs && auditLogs.length > 0) snapshot.auditLogs = auditLogs;

  const versionUpdatedAt =
    configRes.ok && configRes.data?.updatedAt ? String(configRes.data.updatedAt) : undefined;

  return { ok: anyOk, monthsOk: monthsRes.ok, hasData, versionUpdatedAt, snapshot };
}

export async function pushCommunityContestDeltaToFirebase(
  delta: FirebaseCommunityContestDelta,
  fullState?: Partial<FirebaseCommunityContestSnapshot>,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; committed: number; deferredRequiresAuth?: boolean; error?: string }> {
  const auth = await resolveFirestoreAuth(opts);
  const canUsePublicCreate = delta.isNewSubmission === true;
  const createOnlyFlag = auth.mode === 'public_api_key' && canUsePublicCreate;
  const ops: FirestoreBatchWriteOp[] = [];

  if (delta.user) {
    const doc = sanitizeCommunityUserForFirestore(delta.user);
    ops.push({ type: 'upsert', collection: 'communityUsers', docId: String(doc.id), data: doc });
    if (createOnlyFlag && (delta.contestEntry?.id || delta.post?.id)) {
      const contactDocId = toFirestoreSafeId(
        `cpuser_${delta.contestEntry?.id || delta.post?.id}`,
        'cpuser'
      );
      const pendingDoc = sanitizeCommunityPendingUserForFirestore(delta.user, contactDocId);
      ops.push({
        type: 'upsert',
        collection: 'communityPendingUsers',
        docId: contactDocId,
        data: pendingDoc,
        createOnly: true,
      });
    }
  }

  if (delta.session) {
    const doc = sanitizeCommunitySessionForFirestore(delta.session);
    ops.push({
      type: 'upsert',
      collection: 'communitySessions',
      docId: String(doc.tokenHash),
      data: doc,
    });
  }

  if (delta.revokeSessionTokenHash) {
    const safeHash = toFirestoreSafeId(delta.revokeSessionTokenHash, 'sess');
    if (safeHash.length >= 16) {
      ops.push({ type: 'delete', collection: 'communitySessions', docId: safeHash });
    }
  }

  if (delta.post) {
    const doc = sanitizeCommunityPostForFirestore(delta.post);
    ops.push({
      type: 'upsert',
      collection: 'communityPosts',
      docId: String(doc.id),
      data: doc,
      createOnly: canUsePublicCreate,
    });
  }

  if (Array.isArray(delta.extraPosts)) {
    for (const p of delta.extraPosts) {
      const doc = sanitizeCommunityPostForFirestore(p);
      ops.push({ type: 'upsert', collection: 'communityPosts', docId: String(doc.id), data: doc });
    }
  }

  if (delta.deletePostId) {
    const safePostId = toFirestoreSafeId(delta.deletePostId, 'post');
    ops.push({ type: 'delete', collection: 'communityPosts', docId: safePostId });
  }

  if (delta.report) {
    const doc = sanitizeCommunityReportForFirestore(delta.report);
    ops.push({ type: 'upsert', collection: 'communityReports', docId: String(doc.id), data: doc });
  }

  if (delta.contestMonth) {
    const activeKey = delta.activeMonthKey || fullState?.activeMonthKey;
    const isActive = activeKey
      ? canonicalizeMonthKey(delta.contestMonth.monthKey) === canonicalizeMonthKey(activeKey)
      : undefined;
    const doc = sanitizeContestMonthForFirestore(delta.contestMonth, isActive);
    ops.push({
      type: 'upsert',
      collection: 'contestMonths',
      docId: String(doc.monthKey),
      data: doc,
    });
  }

  if (delta.contestEntry) {
    const doc = sanitizeContestEntryForFirestore(delta.contestEntry);
    ops.push({
      type: 'upsert',
      collection: 'contestEntries',
      docId: String(doc.id),
      data: doc,
      createOnly: canUsePublicCreate,
    });
  }

  if (Array.isArray(delta.extraContestEntries)) {
    for (const e of delta.extraContestEntries) {
      const doc = sanitizeContestEntryForFirestore(e);
      ops.push({ type: 'upsert', collection: 'contestEntries', docId: String(doc.id), data: doc });
    }
  }

  if (delta.deleteContestEntryByPostId && fullState?.entries) {
    const matching = fullState.entries.filter((e) => e.postId === delta.deleteContestEntryByPostId);
    for (const m of matching) {
      ops.push({
        type: 'delete',
        collection: 'contestEntries',
        docId: toFirestoreSafeId(m.id, 'entry'),
      });
    }
  }

  if (delta.contestAlert) {
    const doc = sanitizeContestAlertForFirestore(delta.contestAlert);
    ops.push({ type: 'upsert', collection: 'contestAlerts', docId: String(doc.id), data: doc });
  }

  if (delta.contestAuditLog) {
    const doc = sanitizeContestAuditLogForFirestore(delta.contestAuditLog);
    ops.push({ type: 'upsert', collection: 'contestAuditLogs', docId: String(doc.id), data: doc });
  }

  if (Array.isArray(delta.viewBuckets) && delta.viewBuckets.length > 0) {
    // Only write the most recently updated view buckets (cap to last 25 per delta for speed)
    const recentBuckets = delta.viewBuckets.slice(-25);
    for (const b of recentBuckets) {
      const doc = sanitizeContestViewBucketForFirestore(b);
      ops.push({
        type: 'upsert',
        collection: 'contestViewBuckets',
        docId: String(doc.id),
        data: doc,
      });
    }
  }

  if (delta.contentConfig || delta.activeMonthKey || delta.bumpContestVersion) {
    const activeKey = delta.activeMonthKey || fullState?.activeMonthKey || '2026-12';
    const contentCfg =
      delta.contentConfig || fullState?.contentConfig || createDefaultContestEditableContent();
    const bumpedAt = delta.bumpContestVersion ? new Date().toISOString() : contentCfg?.updatedAt;
    const doc = sanitizeContestConfigForFirestore(activeKey, contentCfg, undefined, bumpedAt);
    ops.push({ type: 'upsert', collection: 'contestConfig', docId: 'current', data: doc });
  }

  if (ops.length === 0) {
    return { ok: true, committed: 0 };
  }

  let res = await firestoreBatchCommit(ops, opts);
  // If an authenticated/ADC write failed on a brand-new citizen submission (e.g. missing IAM role on Cloud Run),
  // retry cleanly using public createOnly rules so the submission is still guaranteed to persist in Firestore.
  if (!res.ok && (res.status === 401 || res.status === 403) && canUsePublicCreate && auth.mode !== 'public_api_key') {
    const fallbackOps = [...ops];
    if (delta.user && (delta.contestEntry?.id || delta.post?.id)) {
      const contactDocId = toFirestoreSafeId(
        `cpuser_${delta.contestEntry?.id || delta.post?.id}`,
        'cpuser'
      );
      fallbackOps.push({
        type: 'upsert',
        collection: 'communityPendingUsers',
        docId: contactDocId,
        data: sanitizeCommunityPendingUserForFirestore(delta.user, contactDocId),
        createOnly: true,
      });
    }
    res = await firestoreBatchCommit(fallbackOps, { ...opts, publicOnly: true });
  }
  const deferredRequiresAuth =
    !res.ok && res.status === 403 && auth.mode === 'public_api_key';
  return {
    ok: res.ok,
    committed: res.committed,
    ...(deferredRequiresAuth ? { deferredRequiresAuth: true } : {}),
    error: res.error,
  };
}

export async function migrateFullCommunityContestToFirebase(
  state: FirebaseCommunityContestSnapshot,
  opts?: FirestoreRequestOptions
): Promise<{
  ok: boolean;
  committed: number;
  counts: {
    users: number;
    sessions: number;
    posts: number;
    reports: number;
    months: number;
    entries: number;
    viewBuckets: number;
    alerts: number;
    auditLogs: number;
  };
  error?: string;
}> {
  const ops: FirestoreBatchWriteOp[] = [];
  const nowMs = Date.now();

  for (const u of state.users || []) {
    if (!u?.id) continue;
    const doc = sanitizeCommunityUserForFirestore(u);
    ops.push({ type: 'upsert', collection: 'communityUsers', docId: String(doc.id), data: doc });
  }

  const activeSessions = (state.sessions || []).filter((s) => s?.tokenHash && s.expiresAtMs > nowMs);
  for (const s of activeSessions) {
    const doc = sanitizeCommunitySessionForFirestore(s);
    ops.push({
      type: 'upsert',
      collection: 'communitySessions',
      docId: String(doc.tokenHash),
      data: doc,
    });
  }

  for (const p of state.posts || []) {
    if (!p?.id) continue;
    const doc = sanitizeCommunityPostForFirestore(p);
    ops.push({ type: 'upsert', collection: 'communityPosts', docId: String(doc.id), data: doc });
  }

  for (const r of state.reports || []) {
    if (!r?.id) continue;
    const doc = sanitizeCommunityReportForFirestore(r);
    ops.push({ type: 'upsert', collection: 'communityReports', docId: String(doc.id), data: doc });
  }

  const canonicalActive = canonicalizeMonthKey(state.activeMonthKey);
  for (const m of state.months || []) {
    if (!m?.monthKey) continue;
    const isActive = canonicalizeMonthKey(m.monthKey) === canonicalActive;
    const doc = sanitizeContestMonthForFirestore(m, isActive);
    ops.push({
      type: 'upsert',
      collection: 'contestMonths',
      docId: String(doc.monthKey),
      data: doc,
    });
  }

  for (const e of state.entries || []) {
    if (!e?.id) continue;
    const doc = sanitizeContestEntryForFirestore(e);
    ops.push({ type: 'upsert', collection: 'contestEntries', docId: String(doc.id), data: doc });
  }

  for (const b of (state.viewBuckets || []).slice(-500)) {
    if (!b?.entryId || !b?.visitorHash) continue;
    const doc = sanitizeContestViewBucketForFirestore(b);
    ops.push({
      type: 'upsert',
      collection: 'contestViewBuckets',
      docId: String(doc.id),
      data: doc,
    });
  }

  for (const a of state.alerts || []) {
    if (!a?.id) continue;
    const doc = sanitizeContestAlertForFirestore(a);
    ops.push({ type: 'upsert', collection: 'contestAlerts', docId: String(doc.id), data: doc });
  }

  for (const l of (state.auditLogs || []).slice(0, 200)) {
    if (!l?.id) continue;
    const doc = sanitizeContestAuditLogForFirestore(l);
    ops.push({ type: 'upsert', collection: 'contestAuditLogs', docId: String(doc.id), data: doc });
  }

  const configDoc = sanitizeContestConfigForFirestore(
    state.activeMonthKey || '2026-12',
    state.contentConfig || createDefaultContestEditableContent()
  );
  ops.push({ type: 'upsert', collection: 'contestConfig', docId: 'current', data: configDoc });

  const res = await firestoreBatchCommit(ops, opts);
  return {
    ok: res.ok,
    committed: res.committed,
    counts: {
      users: (state.users || []).length,
      sessions: activeSessions.length,
      posts: (state.posts || []).length,
      reports: (state.reports || []).length,
      months: (state.months || []).length,
      entries: (state.entries || []).length,
      viewBuckets: Math.min(500, (state.viewBuckets || []).length),
      alerts: (state.alerts || []).length,
      auditLogs: Math.min(200, (state.auditLogs || []).length),
    },
    error: res.error,
  };
}

// =============================================================================
// LOCAL ADVERTISEMENTS FIREBASE OPERATIONS (`/ads`, `/adminSettings/adPlatform`)
// =============================================================================

export async function loadPublicActiveAdsFromFirebase(
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; ads: Advertisement[] }> {
  const res = await firestoreQueryCollection<Record<string, unknown>>(
    'ads',
    {
      filters: [
        { field: 'status', op: 'EQUAL', value: 'active' },
        { field: 'approvalStatus', op: 'EQUAL', value: 'approved' },
      ],
      limit: 200,
    },
    { ...opts, publicOnly: true }
  );
  if (!res.ok) return { ok: false, ads: [] };
  const ads = res.items
    .map((item) => decodeAdFromFirestoreDoc(item))
    .filter((a): a is Advertisement => a !== null);
  return { ok: true, ads };
}

export async function loadAllAdsFromFirebase(
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; ads: Advertisement[]; settings: AdPlatformSettings | null }> {
  const [adsRes, settingsRes] = await Promise.all([
    firestoreQueryCollection<Record<string, unknown>>('ads', { limit: 300 }, opts),
    firestoreGetDocument<{ id: string; payload: AdPlatformSettings }>(
      'adminSettings',
      'adPlatform',
      opts
    ),
  ]);

  if (!adsRes.ok) {
    // Fallback to public active ads query if unauthenticated
    const pub = await loadPublicActiveAdsFromFirebase(opts);
    return { ok: pub.ok, ads: pub.ads, settings: null };
  }

  const ads = adsRes.items
    .map((item) => decodeAdFromFirestoreDoc(item))
    .filter((a): a is Advertisement => a !== null);

  const settings =
    settingsRes.ok && settingsRes.data?.payload ? settingsRes.data.payload : null;
  return { ok: true, ads, settings };
}

export async function saveAdToFirebase(
  ad: Advertisement,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdForFirestore(ad);
  const res = await firestoreUpsertDocument('ads', String(doc.id), doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function saveAdsBatchToFirebase(
  ads: Advertisement[],
  adSettings?: AdPlatformSettings | null,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; committed: number; error?: string }> {
  const ops: FirestoreBatchWriteOp[] = ads.map((ad) => {
    const doc = sanitizeAdForFirestore(ad);
    return {
      type: 'upsert',
      collection: 'ads',
      docId: String(doc.id),
      data: doc,
    };
  });
  if (adSettings) {
    const settingDoc = sanitizeAdminSettingForFirestore(
      'adPlatform',
      adSettings as unknown as Record<string, unknown>,
      adSettings.updatedBy
    );
    ops.push({
      type: 'upsert',
      collection: 'adminSettings',
      docId: 'adPlatform',
      data: settingDoc,
    });
  }
  const res = await firestoreBatchCommit(ops, opts);
  return { ok: res.ok, committed: res.committed, error: res.error };
}

export async function deleteAdFromFirebase(
  adId: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const safeId = toFirestoreSafeId(adId, 'ad');
  const res = await firestoreDeleteDocument('ads', safeId, opts);
  return { ok: res.ok, error: res.error };
}

export async function saveAdPlatformSettingsToFirebase(
  settings: AdPlatformSettings,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdminSettingForFirestore(
    'adPlatform',
    settings as unknown as Record<string, unknown>,
    settings.updatedBy
  );
  const res = await firestoreUpsertDocument('adminSettings', 'adPlatform', doc, opts);
  return { ok: res.ok, error: res.error };
}

// =============================================================================
// ADMIN PANEL ROLES, WEBSITE SETTINGS, BACKUP STATUS & AUDIT LOGS
// =============================================================================

export async function loadAdminPanelStateFromFirebase(
  opts?: FirestoreRequestOptions
): Promise<{
  ok: boolean;
  websiteSettings: Admin2WebsiteSettings | null;
  roles: Array<Record<string, unknown>>;
  auditLogs: Admin2AuditLog[];
  loginHistory: Admin2LoginHistoryItem[];
  notifications: Admin2Notification[];
  backupStatus: FirebaseBackupStatusMeta | null;
}> {
  const [webSetRes, backupRes, rolesRes, logsRes] = await Promise.all([
    firestoreGetDocument<{ id: string; payload: Admin2WebsiteSettings }>(
      'adminSettings',
      'website',
      opts
    ),
    firestoreGetDocument<{ id: string; payload: FirebaseBackupStatusMeta }>(
      'adminSettings',
      'backupStatus',
      opts
    ),
    firestoreQueryCollection<Record<string, unknown>>('adminRoles', { limit: 100 }, opts),
    firestoreQueryCollection<{
      id: string;
      kind: 'audit' | 'login' | 'notification';
      actorEmail?: string;
      action: string;
      target?: string;
      details?: string;
      createdAt: string;
    }>('adminAuditLogs', { limit: 250 }, opts),
  ]);

  const auditLogs: Admin2AuditLog[] = [];
  const loginHistory: Admin2LoginHistoryItem[] = [];
  const notifications: Admin2Notification[] = [];

  if (logsRes.ok) {
    for (const row of logsRes.items) {
      if (row.kind === 'login') {
        let parsed: Partial<Admin2LoginHistoryItem> = {};
        if (row.details) {
          try {
            parsed = JSON.parse(row.details) as Partial<Admin2LoginHistoryItem>;
          } catch {
            // plain string details
          }
        }
        loginHistory.push({
          id: row.id,
          timestamp: row.createdAt,
          email: row.actorEmail || parsed.email || 'admin@coffeenadu.in',
          provider: parsed.provider === 'admin2_password' ? 'admin2_password' : 'firebase',
          success: parsed.success !== false,
          reason: parsed.reason || row.action,
          ip: parsed.ip,
          userAgent: parsed.userAgent,
        });
      } else if (row.kind === 'notification') {
        notifications.push({
          id: row.id,
          timestamp: row.createdAt,
          category: 'security',
          severity: 'info',
          title: row.action,
          message: row.details || row.target || '',
          read: false,
        });
      } else {
        auditLogs.push({
          id: row.id,
          timestamp: row.createdAt,
          actorEmail: row.actorEmail || 'admin@coffeenadu.in',
          actorRole: 'super_admin',
          action: row.action,
          targetType: row.target?.split(':')[0] || 'system',
          targetId: row.target?.split(':')[1] || row.target || 'global',
          details: row.details || '',
          severity: 'info',
        });
      }
    }
  }

  return {
    ok: webSetRes.ok || rolesRes.ok || logsRes.ok,
    websiteSettings: webSetRes.ok && webSetRes.data?.payload ? webSetRes.data.payload : null,
    roles: rolesRes.ok ? rolesRes.items : [],
    auditLogs: auditLogs.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    loginHistory: loginHistory.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    notifications: notifications.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    backupStatus: backupRes.ok && backupRes.data?.payload ? backupRes.data.payload : null,
  };
}

export async function saveAdminWebsiteSettingsToFirebase(
  settings: Admin2WebsiteSettings,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdminSettingForFirestore(
    'website',
    settings as unknown as Record<string, unknown>,
    settings.updatedBy
  );
  const res = await firestoreUpsertDocument('adminSettings', 'website', doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function saveAdminRoleToFirebase(
  account: Parameters<typeof sanitizeAdminRoleForFirestore>[0],
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdminRoleForFirestore(account);
  const res = await firestoreUpsertDocument('adminRoles', String(doc.id), doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function deleteAdminRoleFromFirebase(
  accountId: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const safeId = toFirestoreSafeId(accountId, 'adm');
  const res = await firestoreDeleteDocument('adminRoles', safeId, opts);
  return { ok: res.ok, error: res.error };
}

export async function appendAdminAuditLogToFirebase(
  entry: Parameters<typeof sanitizeAdminAuditLogForFirestore>[0],
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdminAuditLogForFirestore(entry);
  const res = await firestoreUpsertDocument('adminAuditLogs', String(doc.id), doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function saveBackupStatusToFirebase(
  status: FirebaseBackupStatusMeta,
  updatedBy?: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizeAdminSettingForFirestore(
    'backupStatus',
    status as unknown as Record<string, unknown>,
    updatedBy
  );
  const res = await firestoreUpsertDocument('adminSettings', 'backupStatus', doc, opts);
  return { ok: res.ok, error: res.error };
}

// =============================================================================
// PLATFORM DIRECTORY & CONFIG FIREBASE OPERATIONS (`/platformListings`, `/platformConfig`)
// =============================================================================

export async function loadPlatformStateFromFirebase(
  opts?: FirestoreRequestOptions & { approvedOnly?: boolean }
): Promise<{
  ok: boolean;
  config: PlatformConfigPayload | null;
  listings: PlatformListing[];
}> {
  const [cfgRes, listingsRes] = await Promise.all([
    firestoreGetDocument<{ id: string; payload: PlatformConfigPayload }>(
      'platformConfig',
      'main',
      opts
    ),
    firestoreQueryCollection<Record<string, unknown>>(
      'platformListings',
      opts?.approvedOnly
        ? {
            filters: [{ field: 'status', op: 'EQUAL', value: 'approved' }],
            limit: 400,
          }
        : { limit: 400 },
      opts
    ),
  ]);

  let listings: PlatformListing[] = [];
  if (listingsRes.ok) {
    listings = listingsRes.items
      .map((item) => decodePlatformListingFromFirestoreDoc(item))
      .filter((l): l is PlatformListing => l !== null);
  } else if (!opts?.approvedOnly) {
    // Retry approved-only via public key if unauthenticated full list returned 403
    const pubRes = await firestoreQueryCollection<Record<string, unknown>>(
      'platformListings',
      {
        filters: [{ field: 'status', op: 'EQUAL', value: 'approved' }],
        limit: 400,
      },
      { ...opts, publicOnly: true }
    );
    if (pubRes.ok) {
      listings = pubRes.items
        .map((item) => decodePlatformListingFromFirestoreDoc(item))
        .filter((l): l is PlatformListing => l !== null);
    }
  }

  return {
    ok: cfgRes.ok || listings.length > 0,
    config: cfgRes.ok && cfgRes.data?.payload ? cfgRes.data.payload : null,
    listings,
  };
}

export async function savePlatformConfigToFirebase(
  payload: PlatformConfigPayload,
  updatedBy?: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizePlatformConfigForFirestore('main', payload, updatedBy);
  const res = await firestoreUpsertDocument('platformConfig', 'main', doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function savePlatformListingToFirebase(
  listing: PlatformListing,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const doc = sanitizePlatformListingForFirestore(listing);
  const res = await firestoreUpsertDocument('platformListings', String(doc.id), doc, opts);
  return { ok: res.ok, error: res.error };
}

export async function deletePlatformListingFromFirebase(
  listingId: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; error?: string }> {
  const safeId = toFirestoreSafeId(listingId, 'lst');
  const res = await firestoreDeleteDocument('platformListings', safeId, opts);
  return { ok: res.ok, error: res.error };
}

export async function savePlatformBatchToFirebase(
  config: PlatformConfigPayload,
  listings: PlatformListing[],
  updatedBy?: string,
  opts?: FirestoreRequestOptions
): Promise<{ ok: boolean; committed: number; error?: string }> {
  const ops: FirestoreBatchWriteOp[] = [];
  const cfgDoc = sanitizePlatformConfigForFirestore('main', config, updatedBy);
  ops.push({ type: 'upsert', collection: 'platformConfig', docId: 'main', data: cfgDoc });

  for (const l of listings) {
    if (!l?.id) continue;
    const doc = sanitizePlatformListingForFirestore(l);
    ops.push({
      type: 'upsert',
      collection: 'platformListings',
      docId: String(doc.id),
      data: doc,
    });
  }
  const res = await firestoreBatchCommit(ops, opts);
  return { ok: res.ok, committed: res.committed, error: res.error };
}
