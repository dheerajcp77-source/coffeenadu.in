/**
 * Shared Cloudflare Pages Store for Coffeenadu Community & Monthly News Contest.
 *
 * Hybrid Firebase + Google Sheets One-Way Backup Architecture:
 * - PRIMARY SOURCE OF TRUTH: Firebase Cloud Firestore (`astral-vehicle-xzbz0`,
 *   database `ai-studio-coffeenadunews-b0503475-de26-44f7-8fda-2ecede19587a`)
 *   via Edge-compatible `firebaseDomainSync.ts` & `firestoreRestClient.ts`.
 * - ONE-WAY BACKUP ONLY: Google Apps Script (`APPS_SCRIPT_WEBAPP_URL` + `APPS_SCRIPT_API_SECRET`)
 *   receives non-blocking one-way backup writes after Firebase mutations and supports
 *   manual "Backup Now to Google Sheets" from the Admin Dashboard.
 * - Editorial News (`News`), Events (`Events`), and Google Drive images (`/api/media/drive/<fileId>`)
 *   remain untouched on Google Apps Script / Drive / Sheets.
 */

import type {
  CommunityPostRecord,
  CommunityReportRecord,
  CommunityUserPrivate,
} from '../src/types/community';
import type {
  ContestAuditLogRecord,
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestSuspiciousAlert,
  ContestSystemDiagnosticRecord,
} from '../src/types/contest';
import {
  MAX_COMMUNITY_PHOTOS,
  validateCommunityPhotoInput,
} from '../src/utils/communityHelpers';
import {
  canonicalizeMonthKey,
  createDefaultContestEditableContent,
  createInitialContestMonthRecord,
  dedupeAndCanonicalizeMonths,
  getGenuineEligibleViews,
  normalizeEntryScoreFields,
  reconcileOrphanedContestPosts,
  resolveCanonicalActiveMonthKey,
  sanitizeContestEditableContent,
  shouldAutoExtendUntouchedNov2026Month,
  upgradeActiveMonthPrizesIfLegacy,
  upgradeLegacyContestContentDefaults,
} from '../src/utils/contestHelpers';
import {
  type FirebaseBackupStatusMeta,
  loadAdminPanelStateFromFirebase,
  loadCommunityContestFromFirebase,
  migrateFullCommunityContestToFirebase,
  pushCommunityContestDeltaToFirebase,
  saveBackupStatusToFirebase,
} from '../src/utils/firebaseDomainSync';
import {
  buildBoundedUniversalRowChunks,
  sanitizeDeltaForSheetsBackup,
} from '../src/utils/sheetsCellSanitizer';
import type { FirebaseServerEnv, FirestoreRequestOptions } from '../src/utils/firestoreRestClient';

export interface PagesEnvLike extends FirebaseServerEnv {
  APPS_SCRIPT_WEBAPP_URL?: string;
  APPS_SCRIPT_API_SECRET?: string;
}

export interface CfCommunitySession {
  tokenHash: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface CfContestViewBucket {
  entryId: string;
  visitorHash: string;
  lastEligibleAtMs: number;
  hitCount: number;
}

export interface CfSharedCommunityContestState {
  users: CommunityUserPrivate[];
  sessions: CfCommunitySession[];
  posts: CommunityPostRecord[];
  reports: CommunityReportRecord[];
  activeMonthKey: string;
  months: ContestMonthRecord[];
  entries: ContestEntryRecord[];
  viewBuckets: CfContestViewBucket[];
  alerts: ContestSuspiciousAlert[];
  auditLogs: ContestAuditLogRecord[];
  contentConfig: ContestEditableContent;
  diagnostics: ContestSystemDiagnosticRecord[];
}

export interface CfDeltaPayload {
  user?: CommunityUserPrivate;
  session?: CfCommunitySession;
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
  viewBuckets?: CfContestViewBucket[];
  contentConfig?: ContestEditableContent;
  diagnostic?: ContestSystemDiagnosticRecord;
  bumpContestVersion?: boolean;
  isNewSubmission?: boolean;
}

const CF_SHARED_CACHE_KEY = 'https://coffeenadu.internal/cf-shared-community-contest-v3';
const UNIVERSAL_STORE_NEWS_ID = 'cn_sys_community_contest_store_v1';
const DEFAULT_APPS_SCRIPT_OWNER_EMAIL = 'shwethashwethak85@gmail.com';
const MEMORY_FRESH_TTL_MS = 20_000;
const APPS_SCRIPT_TIMEOUT_MS = 18_000;
const CHUNK_CHAR_SIZE = 32_000;

let sharedMemState: CfSharedCommunityContestState | null = null;
let lastHydratedAtMs = 0;
let lastVersionCheckedAtMs = 0;
let cachedContestVersionKey = '';
let hasLoadedPrivateCollections = false;
let dedicatedActionsUnsupported = false;
let hasSeededFirebaseFromSheetsOnce = false;
let cachedCfAdminIdToken = '';
let cachedCfAdminIdTokenExpMs = 0;

function scheduleCfBackgroundTask(
  task: Promise<unknown>,
  waitUntil?: (promise: Promise<unknown>) => void
): void {
  const safe = task.catch(() => undefined);
  if (typeof waitUntil === 'function') {
    waitUntil(safe);
  }
}

let cfBackupMeta: FirebaseBackupStatusMeta = {
  lastFirebaseSyncAt: null,
  lastSheetsBackupAt: null,
  lastSheetsBackupStatus: 'never',
  lastSheetsBackupError: null,
  lastMigrationAt: null,
};

let pendingFirestoreSync = false;

export function setCfActiveAdminFirebaseIdToken(idToken: string | undefined): void {
  const trimmed = (idToken || '').trim();
  if (!trimmed || trimmed.startsWith('cn2.') || trimmed.startsWith('cn2cf.')) return;
  cachedCfAdminIdToken = trimmed;
  cachedCfAdminIdTokenExpMs = Date.now() + 50 * 60 * 1000;
  if (pendingFirestoreSync && sharedMemState && isStatePopulated(sharedMemState)) {
    pendingFirestoreSync = false;
    void migrateFullCommunityContestToFirebase(sharedMemState, {
      idToken: trimmed,
    }).catch(() => {
      pendingFirestoreSync = true;
    });
  }
}

export function getCfActiveAdminFirebaseIdToken(): string | undefined {
  if (cachedCfAdminIdToken && Date.now() < cachedCfAdminIdTokenExpMs) {
    return cachedCfAdminIdToken;
  }
  return undefined;
}

export function buildCfFirestoreEnv(
  env?: PagesEnvLike,
  explicitIdToken?: string,
  publicOnly = false
): FirestoreRequestOptions {
  const baseEnv: FirebaseServerEnv = {
    FIREBASE_PROJECT_ID: env?.FIREBASE_PROJECT_ID,
    FIREBASE_DATABASE_ID: env?.FIREBASE_DATABASE_ID,
    FIREBASE_API_KEY: env?.FIREBASE_API_KEY,
    FIREBASE_CLIENT_EMAIL: env?.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: env?.FIREBASE_PRIVATE_KEY,
    FIREBASE_SERVICE_ACCOUNT_JSON: env?.FIREBASE_SERVICE_ACCOUNT_JSON,
  };
  if (publicOnly) {
    return {
      env: baseEnv,
      idToken: null,
      publicOnly: true,
    };
  }
  const token = (explicitIdToken || '').trim() || getCfActiveAdminFirebaseIdToken() || null;
  return {
    env: baseEnv,
    idToken: token,
  };
}

export function getCfBackupMeta(): FirebaseBackupStatusMeta {
  return { ...cfBackupMeta };
}

function isStatePopulated(state: CfSharedCommunityContestState | null | undefined): boolean {
  if (!state) return false;
  return (
    state.users.length > 0 ||
    state.posts.length > 0 ||
    state.entries.length > 0 ||
    state.months.length > 0
  );
}

function isValidAppsScriptExecUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/i.test(url.trim());
}

export function getCfAppsScriptConfig(env?: PagesEnvLike): {
  webAppUrl: string;
  apiSecret: string;
  configured: boolean;
} {
  const webAppUrl = (env?.APPS_SCRIPT_WEBAPP_URL || '').trim();
  const apiSecret = (env?.APPS_SCRIPT_API_SECRET || '').trim();
  const configured = Boolean(
    webAppUrl && isValidAppsScriptExecUrl(webAppUrl) && apiSecret.length >= 12
  );
  return { webAppUrl, apiSecret, configured };
}

export async function callSharedAppsScriptGet<T>(
  env: PagesEnvLike | undefined,
  action: string,
  params?: Record<string, string>
): Promise<T> {
  const cfg = getCfAppsScriptConfig(env);
  if (!cfg.configured) {
    throw new Error('Apps Script is not configured.');
  }
  const url = new URL(cfg.webAppUrl);
  url.searchParams.set('action', action);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) {
        url.searchParams.set(k, v);
      }
    }
  }
  const fetchInit: RequestInit = { method: 'GET', redirect: 'follow' };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    fetchInit.signal = AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS);
  }
  const resp = await fetch(url.toString(), fetchInit);
  const text = await resp.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `Apps Script returned non-JSON response (${resp.status}) while running GET ${action}.`
    );
  }
}

export async function callSharedAppsScriptPost<T>(
  env: PagesEnvLike | undefined,
  action: string,
  body: Record<string, unknown>,
  adminEmail = ''
): Promise<T> {
  const cfg = getCfAppsScriptConfig(env);
  if (!cfg.configured) {
    throw new Error('Apps Script is not configured.');
  }
  const effectiveAdminEmail = (adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;
  const fetchInit: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...body,
      action,
      apiSecret: cfg.apiSecret,
      adminEmail: effectiveAdminEmail,
    }),
    redirect: 'follow',
  };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    fetchInit.signal = AbortSignal.timeout(APPS_SCRIPT_TIMEOUT_MS);
  }
  const resp = await fetch(cfg.webAppUrl, fetchInit);
  const text = await resp.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `Apps Script returned non-JSON response (${resp.status}) while running ${action}.`
    );
  }
}

export function createEmptySharedState(now = new Date()): CfSharedCommunityContestState {
  const initialMonth = createInitialContestMonthRecord(now);
  return {
    users: [],
    sessions: [],
    posts: [],
    reports: [],
    activeMonthKey: initialMonth.monthKey,
    months: [initialMonth],
    entries: [],
    viewBuckets: [],
    alerts: [],
    auditLogs: [],
    contentConfig: createDefaultContestEditableContent(now.toISOString()),
    diagnostics: [],
  };
}

function reconcileContributorNamesAcrossSharedState(
  users: CommunityUserPrivate[],
  posts: CommunityPostRecord[],
  entries: ContestEntryRecord[]
): void {
  const latestPostNameByUser = new Map<string, { name: string; tsMs: number }>();
  for (const p of posts) {
    if (!p?.authorUserId || p.status === 'removed') continue;
    const pName = String(p.authorName || '').trim();
    if (pName.length < 2) continue;
    const tsMs = Math.max(
      Date.parse(p.createdAt || '') || 0,
      Date.parse(p.updatedAt || '') || 0
    );
    const prev = latestPostNameByUser.get(p.authorUserId);
    if (!prev || tsMs >= prev.tsMs) {
      latestPostNameByUser.set(p.authorUserId, { name: pName, tsMs });
    }
  }

  for (const e of entries) {
    if (!e?.contributorUserId) continue;
    const eName = String(e.contributorName || '').trim();
    if (eName.length < 2) continue;
    const tsMs = Math.max(
      Date.parse(e.publishedAt || '') || 0,
      Date.parse(e.updatedAt || '') || 0
    );
    const prev = latestPostNameByUser.get(e.contributorUserId);
    if (!prev || tsMs > prev.tsMs) {
      latestPostNameByUser.set(e.contributorUserId, { name: eName, tsMs });
    }
  }

  const canonicalNameByUserId = new Map<string, string>();
  const latestByMobile = new Map<string, { name: string; tsMs: number }>();

  for (const u of users) {
    if (!u?.id) continue;
    const postInfo = latestPostNameByUser.get(u.id);
    const userActiveMs = Date.parse(u.lastActiveAt || u.registeredAt || '') || 0;
    if (postInfo && postInfo.name && postInfo.tsMs >= userActiveMs) {
      u.fullName = postInfo.name;
    }
    const cleanName = String(u.fullName || '').trim();
    if (cleanName.length >= 2) {
      canonicalNameByUserId.set(u.id, cleanName);
      const bestMs = Math.max(userActiveMs, postInfo?.tsMs || 0);
      if (u.mobileNumber) {
        const prevMob = latestByMobile.get(u.mobileNumber);
        if (!prevMob || bestMs >= prevMob.tsMs) {
          latestByMobile.set(u.mobileNumber, { name: cleanName, tsMs: bestMs });
        }
      }
    }
  }

  for (const u of users) {
    if (!u?.id || !u.mobileNumber) continue;
    const mobInfo = latestByMobile.get(u.mobileNumber);
    if (mobInfo && mobInfo.name) {
      u.fullName = mobInfo.name;
      canonicalNameByUserId.set(u.id, mobInfo.name);
    }
  }

  for (const [uid, info] of latestPostNameByUser.entries()) {
    if (!canonicalNameByUserId.has(uid) && info.name) {
      canonicalNameByUserId.set(uid, info.name);
    }
  }

  for (const p of posts) {
    if (!p?.authorUserId) continue;
    const canonical = canonicalNameByUserId.get(p.authorUserId);
    if (canonical && p.authorName !== canonical) {
      p.authorName = canonical;
    }
  }

  for (const e of entries) {
    if (!e?.contributorUserId) continue;
    const canonical = canonicalNameByUserId.get(e.contributorUserId);
    if (canonical && e.contributorName !== canonical) {
      e.contributorName = canonical;
    }
  }
}

function normalizeLoadedState(
  raw: Partial<CfSharedCommunityContestState> | null | undefined,
  now = new Date()
): CfSharedCommunityContestState {
  const months =
    Array.isArray(raw?.months) && raw.months.length > 0
      ? dedupeAndCanonicalizeMonths(raw.months)
      : [createInitialContestMonthRecord(now)];

  const rawPosts = Array.isArray(raw?.posts) ? raw.posts : [];
  const baseEntries = Array.isArray(raw?.entries)
    ? raw.entries.map((entry) => {
        const clone = { ...entry };
        normalizeEntryScoreFields(clone);
        return clone;
      })
    : [];
  if (
    months.length === 1 &&
    shouldAutoExtendUntouchedNov2026Month(months[0], baseEntries, rawPosts)
  ) {
    const extended = createInitialContestMonthRecord(now);
    months[0] = {
      ...months[0],
      monthKey: extended.monthKey,
      displayLabelEn: extended.displayLabelEn,
      displayLabelKn: extended.displayLabelKn,
      startsAtIso: extended.startsAtIso,
      endsAtIso: extended.endsAtIso,
      status: 'open',
      updatedAt: now.toISOString(),
    };
  }

  const nowMs = now.getTime();
  for (const m of months) {
    if (m.status === 'open' && nowMs > Date.parse(m.endsAtIso)) {
      m.status = 'closed';
      m.updatedAt = now.toISOString();
    }
    upgradeActiveMonthPrizesIfLegacy(m);
  }

  const provisionalActiveKey = resolveCanonicalActiveMonthKey(
    months,
    raw?.activeMonthKey,
    baseEntries
  );
  const { entries } = reconcileOrphanedContestPosts(
    rawPosts,
    baseEntries,
    provisionalActiveKey,
    months
  );
  const activeMonthKey = resolveCanonicalActiveMonthKey(months, provisionalActiveKey, entries);

  const contentConfig = upgradeLegacyContestContentDefaults(
    sanitizeContestEditableContent(
      raw?.contentConfig,
      createDefaultContestEditableContent(now.toISOString()),
      raw?.contentConfig?.updatedBy || 'system',
      false
    )
  );

  const normalizedUsers = Array.isArray(raw?.users) ? raw.users : [];
  reconcileContributorNamesAcrossSharedState(normalizedUsers, rawPosts, entries);

  return {
    users: normalizedUsers,
    sessions: Array.isArray(raw?.sessions) ? raw.sessions : [],
    posts: rawPosts,
    reports: Array.isArray(raw?.reports) ? raw.reports : [],
    activeMonthKey,
    months,
    entries,
    viewBuckets: Array.isArray(raw?.viewBuckets) ? raw.viewBuckets : [],
    alerts: Array.isArray(raw?.alerts) ? raw.alerts : [],
    auditLogs: Array.isArray(raw?.auditLogs) ? raw.auditLogs : [],
    contentConfig,
    diagnostics: Array.isArray(raw?.diagnostics) ? raw.diagnostics : [],
  };
}

function mergeTwoStates(
  remote: CfSharedCommunityContestState,
  local: CfSharedCommunityContestState | null
): CfSharedCommunityContestState {
  if (!local) return remote;

  const userMap = new Map<string, CommunityUserPrivate>();
  for (const u of [...local.users, ...remote.users]) {
    if (!u?.id) continue;
    const prev = userMap.get(u.id);
    if (!prev || (u.lastActiveAt || '') >= (prev.lastActiveAt || '')) {
      userMap.set(u.id, u);
    }
  }

  const nowMs = Date.now();
  const sessionMap = new Map<string, CfCommunitySession>();
  for (const s of [...local.sessions, ...remote.sessions]) {
    if (!s?.tokenHash || s.expiresAtMs <= nowMs) continue;
    sessionMap.set(s.tokenHash, s);
  }

  const postMap = new Map<string, CommunityPostRecord>();
  for (const p of local.posts) {
    if (p?.id) postMap.set(p.id, p);
  }
  for (const rp of remote.posts) {
    if (!rp?.id) continue;
    const lp = postMap.get(rp.id);
    if (!lp) {
      postMap.set(rp.id, rp);
    } else {
      const newer = (lp.updatedAt || '') > (rp.updatedAt || '') ? lp : rp;
      postMap.set(rp.id, {
        ...newer,
        viewsCount: Math.max(Number(rp.viewsCount) || 0, Number(lp.viewsCount) || 0),
        sharesCount: Math.max(Number(rp.sharesCount) || 0, Number(lp.sharesCount) || 0),
      });
    }
  }
  const mergedPosts = Array.from(postMap.values()).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );

  const entryMap = new Map<string, ContestEntryRecord>();
  for (const le of local.entries) {
    if (le?.id) {
      const clone = { ...le };
      normalizeEntryScoreFields(clone);
      entryMap.set(clone.id, clone);
    }
  }
  for (const re of remote.entries) {
    if (!re?.id) continue;
    const normalizedRemote = normalizeEntryScoreFields({ ...re });
    const le = entryMap.get(normalizedRemote.id);
    if (!le) {
      entryMap.set(normalizedRemote.id, normalizedRemote);
    } else {
      const newer = (le.updatedAt || '') > (normalizedRemote.updatedAt || '') ? le : normalizedRemote;
      const mergedGenuine = Math.max(
        getGenuineEligibleViews(normalizedRemote),
        getGenuineEligibleViews(le)
      );
      const latestEligibleViewAt =
        (le.lastEligibleViewAt || '') >= (normalizedRemote.lastEligibleViewAt || '')
          ? le.lastEligibleViewAt
          : normalizedRemote.lastEligibleViewAt;
      const latestViewedAt =
        (le.lastViewedAt || '') >= (normalizedRemote.lastViewedAt || '')
          ? le.lastViewedAt
          : normalizedRemote.lastViewedAt;
      const merged: ContestEntryRecord = {
        ...newer,
        eligibleViews: mergedGenuine,
        genuineEligibleViews: mergedGenuine,
        genuine_eligible_views: mergedGenuine,
        totalPageViews: Math.max(
          Number(normalizedRemote.totalPageViews) || 0,
          Number(le.totalPageViews) || 0
        ),
        suspiciousBlockedViews: Math.max(
          Number(normalizedRemote.suspiciousBlockedViews) || 0,
          Number(le.suspiciousBlockedViews) || 0
        ),
        suspiciousFlagged: Boolean(normalizedRemote.suspiciousFlagged || le.suspiciousFlagged),
        lastEligibleViewAt: latestEligibleViewAt || newer.lastEligibleViewAt,
        lastViewedAt: latestViewedAt || newer.lastViewedAt,
        clientSubmissionId: newer.clientSubmissionId || le.clientSubmissionId || normalizedRemote.clientSubmissionId,
      };
      normalizeEntryScoreFields(merged);
      entryMap.set(normalizedRemote.id, merged);
    }
  }
  const mergedEntriesBase = Array.from(entryMap.values()).sort(
    (a, b) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || '')
  );

  const reportMap = new Map<string, CommunityReportRecord>();
  for (const r of [...local.reports, ...remote.reports]) {
    if (!r?.id) continue;
    const prev = reportMap.get(r.id);
    if (!prev || r.status === 'resolved') {
      reportMap.set(r.id, r);
    }
  }

  const mergedMonths =
    remote.months.length > 0
      ? dedupeAndCanonicalizeMonths(remote.months)
      : dedupeAndCanonicalizeMonths(local.months);
  for (const m of mergedMonths) {
    upgradeActiveMonthPrizesIfLegacy(m);
  }

  const alertMap = new Map<string, ContestSuspiciousAlert>();
  for (const a of [...local.alerts, ...remote.alerts]) {
    if (!a?.id) continue;
    alertMap.set(a.id, {
      ...a,
      competitionMonth: canonicalizeMonthKey(a.competitionMonth, a.detectedAt),
    });
  }

  const auditMap = new Map<string, ContestAuditLogRecord>();
  for (const l of [...local.auditLogs, ...remote.auditLogs]) {
    if (!l?.id) continue;
    auditMap.set(l.id, {
      ...l,
      competitionMonth: canonicalizeMonthKey(l.competitionMonth, l.timestamp),
    });
  }

  const diagMap = new Map<string, ContestSystemDiagnosticRecord>();
  for (const d of [...(local.diagnostics || []), ...(remote.diagnostics || [])]) {
    if (!d?.id) continue;
    diagMap.set(d.id, d);
  }

  const bucketMap = new Map<string, CfContestViewBucket>();
  for (const b of [...(remote.viewBuckets || []), ...(local.viewBuckets || [])]) {
    if (!b?.entryId || !b?.visitorHash) continue;
    const key = `${b.entryId}:${b.visitorHash}`;
    const prev = bucketMap.get(key);
    if (!prev || b.lastEligibleAtMs > prev.lastEligibleAtMs) {
      bucketMap.set(key, b);
    }
  }

  const remoteIsEmpty = !isStatePopulated(remote);
  const cleanRemoteActive = remote.activeMonthKey
    ? canonicalizeMonthKey(remote.activeMonthKey)
    : '';
  const cleanLocalActive = local.activeMonthKey
    ? canonicalizeMonthKey(local.activeMonthKey)
    : '';
  const remoteMatchedMonth =
    cleanRemoteActive
      ? mergedMonths.find(
          (m) =>
            m.monthKey === cleanRemoteActive ||
            (cleanRemoteActive.length >= 18 && m.monthKey.startsWith(cleanRemoteActive))
        )
      : undefined;
  const preferredMonthKey =
    !remoteIsEmpty && remoteMatchedMonth
      ? remoteMatchedMonth.monthKey
      : cleanLocalActive || cleanRemoteActive;

  const { entries: mergedEntries } = reconcileOrphanedContestPosts(
    mergedPosts,
    mergedEntriesBase,
    resolveCanonicalActiveMonthKey(mergedMonths, preferredMonthKey, mergedEntriesBase),
    mergedMonths
  );
  const activeMonthKey = resolveCanonicalActiveMonthKey(
    mergedMonths,
    preferredMonthKey,
    mergedEntries
  );

  const contentConfig =
    remote.contentConfig &&
    ((remote.contentConfig.version || 1) > (local.contentConfig?.version || 1) ||
      ((remote.contentConfig.version || 1) === (local.contentConfig?.version || 1) &&
        (remote.contentConfig.updatedAt || '') >= (local.contentConfig?.updatedAt || '')))
      ? remote.contentConfig
      : local.contentConfig || remote.contentConfig;

  const mergedUsers = Array.from(userMap.values());
  reconcileContributorNamesAcrossSharedState(mergedUsers, mergedPosts, mergedEntries);

  return {
    users: mergedUsers,
    sessions: Array.from(sessionMap.values()),
    posts: mergedPosts,
    reports: Array.from(reportMap.values()),
    activeMonthKey,
    months: mergedMonths,
    entries: mergedEntries,
    viewBuckets: Array.from(bucketMap.values()),
    alerts: Array.from(alertMap.values()),
    auditLogs: Array.from(auditMap.values()).sort(
      (a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || '')
    ),
    contentConfig,
    diagnostics: Array.from(diagMap.values()).sort(
      (a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || '')
    ),
  };
}

function splitStringIntoChunks(str: string, chunkSize = CHUNK_CHAR_SIZE): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    chunks.push(str.slice(i, i + chunkSize));
  }
  return chunks.length > 0 ? chunks : ['{}'];
}

function buildCompactStateForUniversalRow(
  state: CfSharedCommunityContestState
): CfSharedCommunityContestState {
  const nowMs = Date.now();
  return {
    users: state.users.slice(0, 500),
    sessions: state.sessions.filter((s) => s.expiresAtMs > nowMs).slice(-300),
    posts: state.posts.slice(0, 300),
    reports: state.reports.slice(0, 200),
    activeMonthKey: state.activeMonthKey,
    months: state.months.slice(0, 24),
    entries: state.entries.slice(0, 300),
    viewBuckets: state.viewBuckets.slice(-800),
    alerts: state.alerts.slice(0, 100),
    auditLogs: state.auditLogs.slice(0, 150),
    contentConfig: state.contentConfig,
    diagnostics: (state.diagnostics || []).slice(0, 100),
  };
}

async function loadStateFromUniversalNewsRow(
  env: PagesEnvLike | undefined
): Promise<CfSharedCommunityContestState | null> {
  try {
    const res = await callSharedAppsScriptGet<{
      ok?: boolean;
      item?: {
        newsId?: string;
        fullContent?: string[] | string;
      };
    }>(env, 'getNewsById', { newsId: UNIVERSAL_STORE_NEWS_ID });
    if (!res?.ok || !res.item) return null;
    const rawContent = Array.isArray(res.item.fullContent)
      ? res.item.fullContent.join('')
      : String(res.item.fullContent || '');
    if (!rawContent.trim()) return null;
    const parsed = JSON.parse(rawContent) as Partial<CfSharedCommunityContestState>;
    return normalizeLoadedState(parsed);
  } catch {
    return null;
  }
}

async function saveStateToUniversalNewsRow(
  env: PagesEnvLike | undefined,
  state: CfSharedCommunityContestState,
  adminEmail?: string
): Promise<void> {
  const chunks = buildBoundedUniversalRowChunks(state, CHUNK_CHAR_SIZE);
  const effectiveEmail = (adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;
  const articleData = {
    newsId: UNIVERSAL_STORE_NEWS_ID,
    title: 'Coffeenadu Community & Contest State Store',
    description: 'Internal durable storage record for Coffeenadu Community & Monthly Contest.',
    fullContent: chunks,
    category: 'System',
    location: 'ಕೊಪ್ಪ',
    language: 'kn',
    status: 'archived',
    featured: false,
    isFeatured: false,
  };

  const updateRes = await callSharedAppsScriptPost<{ ok?: boolean; error?: string }>(
    env,
    'updateNews',
    {
      newsId: UNIVERSAL_STORE_NEWS_ID,
      data: articleData,
    },
    effectiveEmail
  );

  if (updateRes?.ok) return;

  await callSharedAppsScriptPost<{ ok?: boolean; error?: string }>(
    env,
    'createNews',
    {
      data: articleData,
    },
    effectiveEmail
  );
}

async function writeEdgeCache(state: CfSharedCommunityContestState): Promise<void> {
  if (!isStatePopulated(state)) return;
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      await cache.put(
        CF_SHARED_CACHE_KEY,
        new Response(JSON.stringify({ savedAtMs: Date.now(), state }), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=30',
          },
        })
      );
    }
  } catch {
    // ignore edge cache write error
  }
}

async function readEdgeCache(): Promise<{
  state: CfSharedCommunityContestState;
  savedAtMs: number;
} | null> {
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      const hit = await cache.match(CF_SHARED_CACHE_KEY);
      if (hit) {
        const parsed = (await hit.json()) as
          | { savedAtMs?: number; state?: Partial<CfSharedCommunityContestState> }
          | Partial<CfSharedCommunityContestState>;
        const rawState =
          parsed && typeof parsed === 'object' && 'state' in parsed && parsed.state
            ? parsed.state
            : (parsed as Partial<CfSharedCommunityContestState>);
        const savedAtMs =
          parsed && typeof parsed === 'object' && 'savedAtMs' in parsed && typeof parsed.savedAtMs === 'number'
            ? parsed.savedAtMs
            : 0;
        const normalized = normalizeLoadedState(rawState);
        if (isStatePopulated(normalized)) {
          return { state: normalized, savedAtMs };
        }
      }
    }
  } catch {
    // ignore edge cache read error
  }
  return null;
}

async function fetchDedicatedSnapshotWithRetry(
  env: PagesEnvLike | undefined
): Promise<CfSharedCommunityContestState | null> {
  const attempt = async () =>
    callSharedAppsScriptPost<{
      ok?: boolean;
      error?: string;
      community?: {
        users?: CommunityUserPrivate[];
        sessions?: CfCommunitySession[];
        posts?: CommunityPostRecord[];
        reports?: CommunityReportRecord[];
      };
      contest?: {
        activeMonthKey?: string;
        months?: ContestMonthRecord[];
        entries?: ContestEntryRecord[];
        alerts?: ContestSuspiciousAlert[];
        auditLogs?: ContestAuditLogRecord[];
        viewBuckets?: CfContestViewBucket[];
        contentConfig?: ContestEditableContent;
        diagnostics?: ContestSystemDiagnosticRecord[];
      };
    }>(env, 'getCommunityContestSnapshot', {});

  for (let i = 0; i < 2; i++) {
    try {
      const snap = await attempt();
      if (snap?.ok) {
        return normalizeLoadedState({
          users: snap.community?.users,
          sessions: snap.community?.sessions,
          posts: snap.community?.posts,
          reports: snap.community?.reports,
          activeMonthKey: snap.contest?.activeMonthKey,
          months: snap.contest?.months,
          entries: snap.contest?.entries,
          alerts: snap.contest?.alerts,
          auditLogs: snap.contest?.auditLogs,
          viewBuckets: snap.contest?.viewBuckets,
          contentConfig: snap.contest?.contentConfig,
          diagnostics: snap.contest?.diagnostics,
        });
      }
      if (snap?.error && /Unknown POST action/i.test(snap.error)) {
        dedicatedActionsUnsupported = true;
        return null;
      }
    } catch (err) {
      if (i === 1) {
        console.warn('[CF CommunityContest] Apps Script snapshot fetch failed after retry:', err);
      } else {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  return null;
}

export async function loadSharedCommunityContestState(
  env?: PagesEnvLike,
  forceRefreshOrOpts:
    | boolean
    | {
        forceRefresh?: boolean;
        publicOnly?: boolean;
        waitUntil?: (promise: Promise<unknown>) => void;
      } = false
): Promise<CfSharedCommunityContestState> {
  const cfg = getCfAppsScriptConfig(env);
  const nowMs = Date.now();
  const forceRefresh =
    typeof forceRefreshOrOpts === 'boolean'
      ? forceRefreshOrOpts
      : Boolean(forceRefreshOrOpts?.forceRefresh);
  const publicOnly =
    typeof forceRefreshOrOpts === 'object' ? Boolean(forceRefreshOrOpts?.publicOnly) : false;
  const waitUntil =
    typeof forceRefreshOrOpts === 'object' ? forceRefreshOrOpts?.waitUntil : undefined;

  if (!sharedMemState) {
    const edgeCached = await readEdgeCache();
    if (edgeCached) {
      sharedMemState = edgeCached.state;
      hasLoadedPrivateCollections =
        edgeCached.state.users.length > 0 || edgeCached.state.sessions.length > 0;
      if (
        edgeCached.savedAtMs > 0 &&
        nowMs - edgeCached.savedAtMs < MEMORY_FRESH_TTL_MS &&
        (publicOnly || hasLoadedPrivateCollections)
      ) {
        lastHydratedAtMs = edgeCached.savedAtMs;
      }
    }
  }

  // Only allow fast return when either caller is publicOnly OR we have already hydrated private collections
  // AND this isolate has a fresh hydration timestamp within MEMORY_FRESH_TTL_MS.
  const canServeFromCache =
    !forceRefresh &&
    lastHydratedAtMs > 0 &&
    Boolean(sharedMemState && isStatePopulated(sharedMemState)) &&
    (publicOnly || hasLoadedPrivateCollections);

  if (canServeFromCache && sharedMemState) {
    if (nowMs - lastHydratedAtMs < MEMORY_FRESH_TTL_MS) {
      return sharedMemState;
    }
  }

  // Strictly request-local hydration (never share a Promise across Cloudflare Worker requests)
  const fsEnv = buildCfFirestoreEnv(env, undefined, publicOnly);
  try {
    // 1. PRIMARY: Hydrate from Firebase Cloud Firestore
    const fbSnap = await loadCommunityContestFromFirebase({
      ...fsEnv,
      includePrivateCollections: !publicOnly,
    });

    if (fbSnap.ok && fbSnap.hasData) {
      const monthsConfirmed = fbSnap.monthsOk !== false;
      const resolvedMonths =
        fbSnap.snapshot.months && fbSnap.snapshot.months.length > 0
          ? fbSnap.snapshot.months
          : sharedMemState?.months;
      const fbNormalized = normalizeLoadedState({
        users: fbSnap.snapshot.users ?? (publicOnly ? sharedMemState?.users : undefined),
        sessions:
          fbSnap.snapshot.sessions ?? (publicOnly ? sharedMemState?.sessions : undefined),
        posts: fbSnap.snapshot.posts ?? sharedMemState?.posts,
        reports:
          fbSnap.snapshot.reports ?? (publicOnly ? sharedMemState?.reports : undefined),
        activeMonthKey:
          fbSnap.snapshot.activeMonthKey || sharedMemState?.activeMonthKey || undefined,
        months: resolvedMonths,
        entries: fbSnap.snapshot.entries ?? sharedMemState?.entries,
        viewBuckets:
          fbSnap.snapshot.viewBuckets ??
          (publicOnly ? sharedMemState?.viewBuckets : undefined),
        alerts: fbSnap.snapshot.alerts ?? (publicOnly ? sharedMemState?.alerts : undefined),
        auditLogs:
          fbSnap.snapshot.auditLogs ?? (publicOnly ? sharedMemState?.auditLogs : undefined),
        contentConfig:
          fbSnap.snapshot.contentConfig || sharedMemState?.contentConfig || undefined,
      });
      sharedMemState = mergeTwoStates(fbNormalized, sharedMemState);
      if (monthsConfirmed || (resolvedMonths && resolvedMonths.length > 0)) {
        lastHydratedAtMs = Date.now();
        lastVersionCheckedAtMs = lastHydratedAtMs;
        if (!publicOnly) {
          hasLoadedPrivateCollections = true;
        }
        const verUpdated =
          fbSnap.versionUpdatedAt || sharedMemState.contentConfig?.updatedAt || '';
        cachedContestVersionKey = `${sharedMemState.activeMonthKey || ''}::${verUpdated}`;
        cfBackupMeta.lastFirebaseSyncAt = new Date().toISOString();
        await writeEdgeCache(sharedMemState);
      }
      return sharedMemState;
    }

    // 2. ONE-TIME INITIAL SEED ONLY if Firebase is genuinely reachable & empty and Sheets has legacy records
    if (
      fbSnap.ok &&
      cfg.configured &&
      !hasSeededFirebaseFromSheetsOnce &&
      !fbSnap.hasData &&
      !publicOnly
    ) {
      hasSeededFirebaseFromSheetsOnce = true;
      let dedicated: CfSharedCommunityContestState | null = null;
      if (!dedicatedActionsUnsupported) {
        dedicated = await fetchDedicatedSnapshotWithRetry(env);
      }
      const universal = await loadStateFromUniversalNewsRow(env);
      const sheetsCombined =
        dedicated && universal ? mergeTwoStates(dedicated, universal) : dedicated || universal;

      if (sheetsCombined && isStatePopulated(sheetsCombined)) {
        sharedMemState = mergeTwoStates(sheetsCombined, sharedMemState);
        lastHydratedAtMs = Date.now();
        hasLoadedPrivateCollections = true;
        await writeEdgeCache(sharedMemState);
        const migrateTask = migrateFullCommunityContestToFirebase(sharedMemState, fsEnv);
        if (typeof waitUntil === 'function') {
          scheduleCfBackgroundTask(migrateTask, waitUntil);
        } else {
          await migrateTask.catch(() => undefined);
        }
        return sharedMemState;
      }
    }

    if (fbSnap.ok) {
      if (!sharedMemState) {
        sharedMemState = createEmptySharedState();
      }
      lastHydratedAtMs = Date.now();
      await writeEdgeCache(sharedMemState);
      return sharedMemState;
    }
  } catch (err) {
    console.warn('[CF CommunityContest] Firebase primary hydration warning:', err);
  }

  // Transient Firebase read failure: preserve last known state / edge cache without poisoning cache
  if (sharedMemState) return sharedMemState;
  const cached = await readEdgeCache();
  if (cached) {
    sharedMemState = cached.state;
    return sharedMemState;
  }
  return createEmptySharedState();
}

async function backupDeltaToSheetsOneWayCf(
  env: PagesEnvLike | undefined,
  state: CfSharedCommunityContestState,
  delta: CfDeltaPayload,
  adminEmail?: string
): Promise<{ ok: boolean; error?: string }> {
  const cfg = getCfAppsScriptConfig(env);
  if (!cfg.configured) {
    return { ok: false, error: 'Google Apps Script is not configured.' };
  }

  const safeDelta = sanitizeDeltaForSheetsBackup(delta);
  const { extraPosts, extraContestEntries, ...primaryDelta } = safeDelta;
  const effectiveEmail = (adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;

  if (!dedicatedActionsUnsupported) {
    try {
      const sendDelta = async (payload: Record<string, unknown>) => {
        const res = await callSharedAppsScriptPost<{ ok?: boolean; error?: string }>(
          env,
          'upsertCommunityContestDelta',
          payload,
          effectiveEmail
        );
        if (!res?.ok) {
          if (res?.error && /Unknown POST action/i.test(res.error)) {
            dedicatedActionsUnsupported = true;
          }
          throw new Error(res?.error || 'Failed to save one-way backup to Google Sheets.');
        }
      };

      await sendDelta(primaryDelta);
      if (Array.isArray(extraPosts) && extraPosts.length > 0) {
        for (const p of extraPosts) {
          await sendDelta({ post: p });
        }
      }
      if (Array.isArray(extraContestEntries) && extraContestEntries.length > 0) {
        for (const e of extraContestEntries) {
          await sendDelta({ contestEntry: e });
        }
      }

      const nowIso = new Date().toISOString();
      cfBackupMeta.lastSheetsBackupAt = nowIso;
      cfBackupMeta.lastSheetsBackupStatus = 'ok';
      cfBackupMeta.lastSheetsBackupError = null;
      return { ok: true };
    } catch (err) {
      console.warn('[CF CommunityContest] Dedicated one-way backup fallback to universal row:', err);
    }
  }

  try {
    await saveStateToUniversalNewsRow(env, state, effectiveEmail);
    const nowIso = new Date().toISOString();
    cfBackupMeta.lastSheetsBackupAt = nowIso;
    cfBackupMeta.lastSheetsBackupStatus = 'ok';
    cfBackupMeta.lastSheetsBackupError = null;
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Universal one-way backup failed';
    cfBackupMeta.lastSheetsBackupStatus = 'failed';
    cfBackupMeta.lastSheetsBackupError = msg;
    return { ok: false, error: msg };
  }
}

export async function backupFullCfStateToSheetsNow(
  env: PagesEnvLike | undefined,
  adminEmail?: string
): Promise<{
  ok: boolean;
  lastSheetsBackupAt: string | null;
  status: string;
  error?: string;
}> {
  const state = await loadSharedCommunityContestState(env, true);
  try {
    await saveStateToUniversalNewsRow(env, state, adminEmail);
    const nowIso = new Date().toISOString();
    cfBackupMeta.lastSheetsBackupAt = nowIso;
    cfBackupMeta.lastSheetsBackupStatus = 'ok';
    cfBackupMeta.lastSheetsBackupError = null;
    await saveBackupStatusToFirebase(cfBackupMeta, adminEmail, buildCfFirestoreEnv(env)).catch(
      () => undefined
    );
    return {
      ok: true,
      lastSheetsBackupAt: nowIso,
      status: 'ok',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'One-way backup to Google Sheets failed';
    cfBackupMeta.lastSheetsBackupStatus = 'failed';
    cfBackupMeta.lastSheetsBackupError = msg;
    return {
      ok: false,
      lastSheetsBackupAt: cfBackupMeta.lastSheetsBackupAt,
      status: 'failed',
      error: msg,
    };
  }
}

export async function persistSharedCommunityContestDelta(
  env: PagesEnvLike | undefined,
  state: CfSharedCommunityContestState,
  delta: CfDeltaPayload,
  options?: {
    bestEffort?: boolean;
    adminEmail?: string;
    waitUntil?: (promise: Promise<unknown>) => void;
  }
): Promise<{ firestoreSynced: boolean; error?: string }> {
  const fsEnv = buildCfFirestoreEnv(env);
  const cfg = getCfAppsScriptConfig(env);

  // Immediately update in-memory state and Cloudflare Edge Cache so the newly
  // published news/post is visible across requests right away and never lost.
  sharedMemState = state;
  lastHydratedAtMs = Date.now();
  lastVersionCheckedAtMs = lastHydratedAtMs;
  if (delta.bumpContestVersion || delta.contestMonth || delta.activeMonthKey || delta.contentConfig) {
    cachedContestVersionKey = '';
  }
  await writeEdgeCache(state);

  // 1. PRIMARY WRITE: Persist to Firebase Cloud Firestore
  const fbRes = await pushCommunityContestDeltaToFirebase(delta, state, fsEnv).catch((err) => ({
    ok: false,
    committed: 0,
    deferredRequiresAuth: false,
    error: err instanceof Error ? err.message : 'Firestore write error',
  }));

  if (!fbRes.ok || fbRes.committed === 0) {
    if (!fbRes.ok) {
      if (!fbRes.deferredRequiresAuth) {
        console.warn('[CF CommunityContest] Firebase primary delta write fallback to Sheets/Edge:', fbRes.error);
      }
      pendingFirestoreSync = true;
    }
    if (cfg.configured) {
      const safetyBackup = backupDeltaToSheetsOneWayCf(env, state, delta, options?.adminEmail).catch(
        () => undefined
      );
      if (typeof options?.waitUntil === 'function') {
        scheduleCfBackgroundTask(safetyBackup, options.waitUntil);
      } else {
        void safetyBackup;
      }
    }
    return { firestoreSynced: false, error: fbRes.error };
  }

  cfBackupMeta.lastFirebaseSyncAt = new Date().toISOString();

  // 2. ONE-WAY BACKUP: Non-blocking push to Google Sheets / Apps Script (tracked via waitUntil)
  if (!cfg.configured) {
    return { firestoreSynced: true };
  }

  const backupTask = backupDeltaToSheetsOneWayCf(env, state, delta, options?.adminEmail)
    .then(() => saveBackupStatusToFirebase(cfBackupMeta, options?.adminEmail, fsEnv))
    .catch(() => undefined);

  if (typeof options?.waitUntil === 'function') {
    scheduleCfBackgroundTask(backupTask, options.waitUntil);
  } else {
    void backupTask;
  }
  return { firestoreSynced: true };
}

export async function persistPublicPhotosOnCf(
  env: PagesEnvLike | undefined,
  rawPhotos: unknown
): Promise<{ ok: boolean; photos: string[]; error?: string; storageFailure?: boolean }> {
  if (!Array.isArray(rawPhotos) || rawPhotos.length === 0) {
    return { ok: true, photos: [] };
  }
  if (rawPhotos.length > MAX_COMMUNITY_PHOTOS) {
    return {
      ok: false,
      photos: [],
      error: `ಗರಿಷ್ಠ ${MAX_COMMUNITY_PHOTOS} ಫೋಟೋಗಳು ಮಾತ್ರ.`,
    };
  }

  const cfg = getCfAppsScriptConfig(env);
  const validated: Array<{
    index: number;
    kind: 'existing-media' | 'data-url';
    raw: string;
    ext: string;
    mime: string;
  }> = [];

  for (let i = 0; i < rawPhotos.length; i++) {
    const item = rawPhotos[i];
    const check = validateCommunityPhotoInput(item);
    if (!check.ok) {
      return { ok: false, photos: [], error: check.error || 'ಅಮಾನ್ಯ ಫೋಟೋ ಫೈಲ್.' };
    }
    validated.push({
      index: i,
      kind: check.kind || 'existing-media',
      raw: String(item).trim(),
      ext: check.ext || 'jpg',
      mime: check.mime || 'image/jpeg',
    });
  }

  const outPhotos = await Promise.all(
    validated.map(async (entry) => {
      if (entry.kind === 'existing-media' || !cfg.configured) {
        return entry.raw;
      }
      try {
        const cleanBase64 = entry.raw.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const uploaded = await Promise.race([
          callSharedAppsScriptPost<{
            ok?: boolean;
            fileId?: string;
            error?: string;
          }>(
            env,
            'uploadImage',
            {
              mimeType: entry.mime,
              base64Data: cleanBase64,
              fileName: `community_${Date.now().toString(36)}_${entry.index + 1}.${entry.ext}`,
            },
            DEFAULT_APPS_SCRIPT_OWNER_EMAIL
          ),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
        ]);
        if (uploaded?.ok && uploaded.fileId) {
          return `/api/media/drive/${encodeURIComponent(uploaded.fileId)}`;
        }
      } catch (err) {
        console.warn('[CF CommunityContest] Drive upload fallback to inline data URL:', err);
      }
      return entry.raw;
    })
  );

  return { ok: true, photos: outPhotos };
}

export function syncContestEntriesWithPost(
  state: CfSharedCommunityContestState,
  post: CommunityPostRecord
): ContestEntryRecord[] {
  const touched: ContestEntryRecord[] = [];
  for (const entry of state.entries) {
    if (entry.postId !== post.id) continue;
    let dirty = false;
    if (post.title !== entry.title) {
      entry.title = post.title;
      dirty = true;
    }
    if (post.authorName !== entry.contributorName) {
      entry.contributorName = post.authorName;
      dirty = true;
    }
    if (post.location !== entry.location) {
      entry.location = post.location;
      dirty = true;
    }
    const nextSummary = post.description.slice(0, 220);
    if (nextSummary !== entry.summary) {
      entry.summary = nextSummary;
      dirty = true;
    }
    const nextThumb = post.photos?.[0] || undefined;
    if (nextThumb !== entry.thumbnailUrl) {
      entry.thumbnailUrl = nextThumb;
      dirty = true;
    }
    if (post.status !== 'published' && entry.eligibility === 'eligible') {
      entry.eligibility = 'disqualified';
      entry.disqualificationReason =
        entry.disqualificationReason || 'Removed or hidden by moderator';
      dirty = true;
    }
    if (dirty) {
      entry.updatedAt = new Date().toISOString();
      touched.push(entry);
    }
  }
  return touched;
}

export function handlePostDeletedInSharedState(
  state: CfSharedCommunityContestState,
  postId: string
): { deletedByPostId?: string; updatedEntries: ContestEntryRecord[] } {
  const updatedEntries: ContestEntryRecord[] = [];
  let removedAny = false;

  state.entries = state.entries.filter((entry) => {
    if (entry.postId !== postId) return true;
    const month = state.months.find((m) => m.monthKey === entry.competitionMonth);
    if (month?.status === 'finalized') {
      entry.eligibility = 'disqualified';
      entry.disqualificationReason = entry.disqualificationReason || 'Source post deleted';
      entry.updatedAt = new Date().toISOString();
      updatedEntries.push(entry);
      return true;
    }
    removedAny = true;
    return false;
  });

  return {
    deletedByPostId: removedAny ? postId : undefined,
    updatedEntries,
  };
}

/**
 * Propagates a contributor's updated display name across any matching user records,
 * community posts, and contest entries so feed, public leaderboard, and admin views
 * never show a stale earlier name.
 */
export function syncContributorDisplayNameInSharedState(
  state: CfSharedCommunityContestState,
  user: CommunityUserPrivate,
  nextName: string,
  nowIso = new Date().toISOString()
): { updatedPosts: CommunityPostRecord[]; updatedEntries: ContestEntryRecord[] } {
  const cleanName = String(nextName || '').trim();
  if (cleanName.length < 2) {
    return { updatedPosts: [], updatedEntries: [] };
  }

  const targetUserIds = new Set<string>([user.id]);
  user.fullName = cleanName;
  user.lastActiveAt = nowIso;

  if (user.mobileNumber) {
    for (const u of state.users) {
      if (u?.id && u.mobileNumber === user.mobileNumber) {
        targetUserIds.add(u.id);
        if (u.fullName !== cleanName) {
          u.fullName = cleanName;
          u.lastActiveAt = nowIso;
        }
      }
    }
  }

  const updatedPosts: CommunityPostRecord[] = [];
  const updatedEntryMap = new Map<string, ContestEntryRecord>();

  for (const post of state.posts) {
    if (!targetUserIds.has(post.authorUserId)) continue;
    if (post.authorName !== cleanName) {
      post.authorName = cleanName;
      post.updatedAt = nowIso;
      updatedPosts.push(post);
    }
    for (const syncedEntry of syncContestEntriesWithPost(state, post)) {
      updatedEntryMap.set(syncedEntry.id, syncedEntry);
    }
  }

  for (const entry of state.entries) {
    if (!targetUserIds.has(entry.contributorUserId)) continue;
    if (entry.contributorName !== cleanName) {
      entry.contributorName = cleanName;
      entry.updatedAt = nowIso;
      updatedEntryMap.set(entry.id, entry);
    }
  }

  return {
    updatedPosts,
    updatedEntries: Array.from(updatedEntryMap.values()),
  };
}

