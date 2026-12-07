/**
 * Google Sheets Cell Size Guard & Backup Payload Sanitizer.
 *
 * Google Sheets enforces a strict hard ceiling of 50,000 characters per single
 * cell (`Error: Your input contains more than the maximum of 50000 characters
 * in a single cell.`).
 *
 * Primary records live in Firebase Cloud Firestore (and Google Drive for photos).
 * These helpers ONLY sanitize/bound the serialized copy sent to Google Sheets
 * one-way backup endpoints (`upsertCommunityContestDelta` and universal row
 * `cn_sys_community_contest_store_v1`), guaranteeing that:
 *   1. No single Google Sheets cell ever approaches 50,000 characters.
 *   2. Every JSON-serialized cell remains 100% valid JSON.
 *   3. In-memory primary state and Firebase records are NEVER mutated.
 */

export const SHEETS_MAX_CELL_CHARS = 50_000;
export const SHEETS_SAFE_CELL_CHARS = 42_000;
export const SHEETS_UNIVERSAL_FULL_CONTENT_MAX_CHARS = 44_000;
export const SHEETS_INLINE_DATA_URL_MAX_CHARS = 8_000;

/**
 * Safely slices a string to `maxLen` without breaking UTF-16 surrogate pairs.
 */
export function clampSheetsString(val: unknown, maxLen = SHEETS_SAFE_CELL_CHARS): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'string' ? val : String(val);
  if (maxLen <= 0) return '';
  if (str.length <= maxLen) return str;
  let end = maxLen;
  const lastCode = str.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return str.slice(0, Math.max(0, end));
}

/**
 * Keeps `/api/...` and `https://...` image URLs intact while dropping oversized
 * inline `data:image/...` base64 payloads so Google Sheets cells stay under 50k chars.
 */
export function sanitizeSheetsImageRef(
  url: unknown,
  maxDataUrlLen = SHEETS_INLINE_DATA_URL_MAX_CHARS
): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^data:/i.test(trimmed)) {
    return trimmed.length <= maxDataUrlLen ? trimmed : '';
  }
  return clampSheetsString(trimmed, 2_000);
}

/**
 * Sanitizes an array of post photo URLs so `JSON.stringify(result).length <= maxJsonChars`.
 */
export function sanitizeSheetsPhotosArray(
  photos: unknown,
  maxJsonChars = SHEETS_SAFE_CELL_CHARS
): string[] {
  if (!Array.isArray(photos)) return [];
  const cleaned: string[] = [];
  for (const item of photos) {
    const safeUrl = sanitizeSheetsImageRef(item);
    if (!safeUrl) continue;
    const candidate = [...cleaned, safeUrl];
    if (JSON.stringify(candidate).length <= maxJsonChars) {
      cleaned.push(safeUrl);
    }
  }
  return cleaned;
}

/**
 * Ensures `JSON.stringify(items)` fits inside `maxJsonChars` by keeping as many
 * leading elements as possible without ever emitting truncated invalid JSON.
 */
export function clampJsonArrayToCellLimit<T>(
  items: unknown,
  maxJsonChars = SHEETS_SAFE_CELL_CHARS
): T[] {
  if (!Array.isArray(items)) return [];
  if (JSON.stringify(items).length <= maxJsonChars) {
    return items as T[];
  }
  const kept: T[] = [];
  for (const item of items as T[]) {
    const next = [...kept, item];
    if (JSON.stringify(next).length > maxJsonChars) {
      break;
    }
    kept.push(item);
  }
  return kept;
}

/**
 * Ensures `JSON.stringify(record)` fits inside `maxJsonChars`.
 */
export function clampJsonObjectToCellLimit<T extends Record<string, unknown>>(
  obj: unknown,
  maxJsonChars = SHEETS_SAFE_CELL_CHARS
): Partial<T> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  if (JSON.stringify(obj).length <= maxJsonChars) {
    return obj as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const nextVal = typeof v === 'string' ? clampSheetsString(v, 4_000) : v;
    const candidate = { ...out, [k]: nextVal };
    if (JSON.stringify(candidate).length <= maxJsonChars) {
      out[k] = nextVal;
    }
  }
  return out as Partial<T>;
}

function sanitizePostForSheets<T extends Record<string, any>>(post: T): T {
  return {
    ...post,
    title: clampSheetsString(post.title, 2_000),
    description: clampSheetsString(post.description, 32_000),
    location: clampSheetsString(post.location, 200),
    authorName: clampSheetsString(post.authorName, 200),
    hiddenReason: post.hiddenReason ? clampSheetsString(post.hiddenReason, 1_000) : post.hiddenReason,
    photos: sanitizeSheetsPhotosArray(post.photos, 38_000),
  };
}

function sanitizeContestEntryForSheets<T extends Record<string, any>>(entry: T): T {
  const safeThumb = sanitizeSheetsImageRef(entry.thumbnailUrl);
  return {
    ...entry,
    title: clampSheetsString(entry.title, 2_000),
    summary: clampSheetsString(entry.summary, 2_000),
    location: clampSheetsString(entry.location, 200),
    contributorName: clampSheetsString(entry.contributorName, 200),
    disqualificationReason: entry.disqualificationReason
      ? clampSheetsString(entry.disqualificationReason, 1_000)
      : entry.disqualificationReason,
    thumbnailUrl: safeThumb || undefined,
  };
}

function sanitizeContestMonthForSheets<T extends Record<string, any>>(month: T): T {
  return {
    ...month,
    competitionName: clampSheetsString(month.competitionName, 500),
    displayLabelEn: clampSheetsString(month.displayLabelEn, 200),
    displayLabelKn: clampSheetsString(month.displayLabelKn, 200),
    prizes: clampJsonArrayToCellLimit(month.prizes || [], 20_000),
    winners: clampJsonArrayToCellLimit(month.winners || [], 25_000),
    excludedUserIds: clampJsonArrayToCellLimit(month.excludedUserIds || [], 15_000),
    excludedUserReasons: clampJsonObjectToCellLimit(month.excludedUserReasons || {}, 20_000),
    frozenUserLeaderboard: month.frozenUserLeaderboard
      ? clampJsonArrayToCellLimit(month.frozenUserLeaderboard, 38_000)
      : undefined,
  };
}

/**
 * Returns a non-mutating Sheets-safe clone of a Community & Contest delta payload.
 * Guarantees every column written by `handleUpsertCommunityContestDelta_` fits
 * comfortably under Google Sheets' 50,000-character-per-cell limit.
 */
export function sanitizeDeltaForSheetsBackup<T extends Record<string, any>>(delta: T): T {
  if (!delta || typeof delta !== 'object') return delta;
  const clone: Record<string, any> = { ...delta };

  if (clone.user && typeof clone.user === 'object') {
    clone.user = {
      ...clone.user,
      fullName: clampSheetsString(clone.user.fullName, 200),
      suspendedReason: clone.user.suspendedReason
        ? clampSheetsString(clone.user.suspendedReason, 1_000)
        : clone.user.suspendedReason,
    };
  }

  if (clone.post && typeof clone.post === 'object') {
    clone.post = sanitizePostForSheets(clone.post);
  }
  if (Array.isArray(clone.extraPosts)) {
    clone.extraPosts = clone.extraPosts.map((p: any) =>
      p && typeof p === 'object' ? sanitizePostForSheets(p) : p
    );
  }

  if (clone.report && typeof clone.report === 'object') {
    clone.report = {
      ...clone.report,
      postTitle: clampSheetsString(clone.report.postTitle, 2_000),
      reason: clampSheetsString(clone.report.reason, 1_000),
      details: clampSheetsString(clone.report.details, 25_000),
    };
  }

  if (clone.contestMonth && typeof clone.contestMonth === 'object') {
    clone.contestMonth = sanitizeContestMonthForSheets(clone.contestMonth);
  }

  if (clone.contestEntry && typeof clone.contestEntry === 'object') {
    clone.contestEntry = sanitizeContestEntryForSheets(clone.contestEntry);
  }
  if (Array.isArray(clone.extraContestEntries)) {
    clone.extraContestEntries = clone.extraContestEntries.map((e: any) =>
      e && typeof e === 'object' ? sanitizeContestEntryForSheets(e) : e
    );
  }

  if (clone.contestAlert && typeof clone.contestAlert === 'object') {
    clone.contestAlert = {
      ...clone.contestAlert,
      articleTitle: clampSheetsString(clone.contestAlert.articleTitle, 2_000),
      reason: clampSheetsString(clone.contestAlert.reason, 2_000),
      adminNote: clone.contestAlert.adminNote
        ? clampSheetsString(clone.contestAlert.adminNote, 2_000)
        : clone.contestAlert.adminNote,
    };
  }

  if (clone.contestAuditLog && typeof clone.contestAuditLog === 'object') {
    clone.contestAuditLog = {
      ...clone.contestAuditLog,
      details: clampSheetsString(clone.contestAuditLog.details, 4_000),
    };
  }

  if (clone.contentConfig && typeof clone.contentConfig === 'object') {
    clone.contentConfig = clampJsonObjectToCellLimit(clone.contentConfig, 40_000);
  }
  if (clone.contestContentConfig && typeof clone.contestContentConfig === 'object') {
    clone.contestContentConfig = clampJsonObjectToCellLimit(clone.contestContentConfig, 40_000);
  }

  return clone as T;
}

export interface CompactUniversalStateLike {
  users: any[];
  sessions: any[];
  posts: any[];
  reports: any[];
  activeMonthKey: string;
  months: any[];
  entries: any[];
  viewBuckets: any[];
  alerts: any[];
  auditLogs: any[];
  contentConfig: any;
  diagnostics?: any[];
}

function splitStringChunks(str: string, chunkSize: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    chunks.push(str.slice(i, i + chunkSize));
  }
  return chunks.length > 0 ? chunks : ['{}'];
}

/**
 * Builds `fullContent` chunks for the universal News row (`cn_sys_community_contest_store_v1`)
 * while strictly guaranteeing that `JSON.stringify(chunks).length <= maxTotalCellChars`
 * (`44,000` chars by default, safely below Google Sheets' 50,000-char News.fullContent cell cap).
 */
export function buildBoundedUniversalRowChunks(
  state: CompactUniversalStateLike,
  chunkSize = 32_000,
  maxTotalCellChars = SHEETS_UNIVERSAL_FULL_CONTENT_MAX_CHARS
): string[] {
  const nowMs = Date.now();
  const basePosts = Array.isArray(state.posts)
    ? state.posts.slice(0, 300).map((p) => sanitizePostForSheets(p))
    : [];
  const baseEntries = Array.isArray(state.entries)
    ? state.entries.slice(0, 300).map((e) => sanitizeContestEntryForSheets(e))
    : [];
  const baseMonths = Array.isArray(state.months)
    ? state.months.slice(0, 24).map((m) => sanitizeContestMonthForSheets(m))
    : [];

  let candidate: CompactUniversalStateLike = {
    users: Array.isArray(state.users) ? state.users.slice(0, 500) : [],
    sessions: Array.isArray(state.sessions)
      ? state.sessions.filter((s) => Number(s?.expiresAtMs) > nowMs).slice(-300)
      : [],
    posts: basePosts,
    reports: Array.isArray(state.reports) ? state.reports.slice(0, 200) : [],
    activeMonthKey: state.activeMonthKey,
    months: baseMonths,
    entries: baseEntries,
    viewBuckets: Array.isArray(state.viewBuckets) ? state.viewBuckets.slice(-800) : [],
    alerts: Array.isArray(state.alerts) ? state.alerts.slice(0, 100) : [],
    auditLogs: Array.isArray(state.auditLogs) ? state.auditLogs.slice(0, 150) : [],
    contentConfig: state.contentConfig ? clampJsonObjectToCellLimit(state.contentConfig, 8_000) : {},
    diagnostics: Array.isArray(state.diagnostics) ? state.diagnostics.slice(0, 100) : [],
  };

  const fits = (obj: CompactUniversalStateLike): string[] | null => {
    const chunks = splitStringChunks(JSON.stringify(obj), chunkSize);
    if (JSON.stringify(chunks).length <= maxTotalCellChars) {
      return chunks;
    }
    return null;
  };

  let okChunks = fits(candidate);
  if (okChunks) return okChunks;

  // Stage 1: Drop volatile logs/sessions/viewBuckets/diagnostics first
  candidate = {
    ...candidate,
    diagnostics: [],
    sessions: [],
    auditLogs: candidate.auditLogs.slice(0, 25),
    alerts: candidate.alerts.slice(0, 25),
    reports: candidate.reports.slice(0, 25),
    viewBuckets: candidate.viewBuckets.slice(-150),
  };
  okChunks = fits(candidate);
  if (okChunks) return okChunks;

  // Stage 2: Compact post descriptions & frozen leaderboards inside fallback row
  candidate = {
    ...candidate,
    viewBuckets: [],
    auditLogs: [],
    alerts: [],
    reports: [],
    months: candidate.months.map((m) => ({
      ...m,
      frozenUserLeaderboard: undefined,
    })),
    posts: candidate.posts.map((p) => ({
      ...p,
      description: clampSheetsString(p.description, 400),
    })),
    entries: candidate.entries.map((e) => ({
      ...e,
      summary: clampSheetsString(e.summary, 240),
    })),
  };
  okChunks = fits(candidate);
  if (okChunks) return okChunks;

  // Stage 3: Progressively shrink newest slices of posts, entries, users until cell fits
  const scales = [120, 60, 30, 15, 5];
  for (const limit of scales) {
    candidate = {
      ...candidate,
      users: candidate.users.slice(0, limit),
      posts: candidate.posts.slice(0, limit),
      entries: candidate.entries.slice(0, limit),
    };
    okChunks = fits(candidate);
    if (okChunks) return okChunks;
  }

  // Final guaranteed fit: active month configuration + compact latest entries
  const minimal: CompactUniversalStateLike = {
    users: [],
    sessions: [],
    posts: [],
    reports: [],
    activeMonthKey: candidate.activeMonthKey,
    months: candidate.months.slice(0, 3),
    entries: candidate.entries.slice(0, 5),
    viewBuckets: [],
    alerts: [],
    auditLogs: [],
    contentConfig: {},
    diagnostics: [],
  };
  const minimalChunks = fits(minimal);
  if (minimalChunks) return minimalChunks;

  return splitStringChunks(
    JSON.stringify({
      users: [],
      sessions: [],
      posts: [],
      reports: [],
      activeMonthKey: clampSheetsString(candidate.activeMonthKey, 40),
      months: [],
      entries: [],
      viewBuckets: [],
      alerts: [],
      auditLogs: [],
      contentConfig: {},
      diagnostics: [],
    }),
    chunkSize
  );
}
