/**
 * Shared Cloudflare Pages Store for Coffeenadu Community & Monthly News Contest.
 *
 * Root Fix:
 * - Unifies Community posts and Contest entries into ONE shared state across
 *   `_cfCommunity.ts` and `_cfContest.ts` so every contest article automatically
 *   appears in the Unified Community Feed, `/contest` leaderboard, and Admin Panel.
 * - Persists mutations and hydrates reads directly from Google Apps Script
 *   (`APPS_SCRIPT_WEBAPP_URL` + `APPS_SCRIPT_API_SECRET`) whenever configured,
 *   eliminating Cloudflare Worker per-isolate/per-POP data divergence.
 * - Uploads public Base64 photos to Google Drive (`/api/media/drive/<fileId>`)
 *   when Apps Script is configured instead of dropping photos.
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
  upgradeActiveMonthPrizesIfLegacy,
  upgradeLegacyContestContentDefaults,
} from '../src/utils/contestHelpers';

export interface PagesEnvLike {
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
}

const CF_SHARED_CACHE_KEY = 'https://coffeenadu.internal/cf-shared-community-contest-v2';
const UNIVERSAL_STORE_NEWS_ID = 'cn_sys_community_contest_store_v1';
const DEFAULT_APPS_SCRIPT_OWNER_EMAIL = 'shwethashwethak85@gmail.com';
const SNAPSHOT_TTL_MS = 1_500;
const APPS_SCRIPT_TIMEOUT_MS = 18_000;
const CHUNK_CHAR_SIZE = 32_000;

let sharedMemState: CfSharedCommunityContestState | null = null;
let lastHydratedAtMs = 0;
let dedicatedActionsUnsupported = false;
let hasMergedUniversalOnce = false;
let inFlightHydrate: Promise<CfSharedCommunityContestState> | null = null;

function isStatePopulated(state: CfSharedCommunityContestState | null | undefined): boolean {
  if (!state) return false;
  return state.users.length > 0 || state.posts.length > 0 || state.entries.length > 0;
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
    months[0].monthKey === '2026-11' &&
    months[0].endsAtIso === '2026-11-30T23:59:59+05:30' &&
    !months[0].winnersPublished &&
    (!Array.isArray(months[0].winners) || months[0].winners.length === 0) &&
    baseEntries.length === 0 &&
    !rawPosts.some((p) => p?.category === 'monthly-news-contest')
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

  return {
    users: Array.isArray(raw?.users) ? raw.users : [],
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

  // Merge users by id
  const userMap = new Map<string, CommunityUserPrivate>();
  for (const u of [...local.users, ...remote.users]) {
    if (!u?.id) continue;
    const prev = userMap.get(u.id);
    if (!prev || (u.lastActiveAt || '') >= (prev.lastActiveAt || '')) {
      userMap.set(u.id, u);
    }
  }

  // Merge sessions by tokenHash
  const nowMs = Date.now();
  const sessionMap = new Map<string, CfCommunitySession>();
  for (const s of [...local.sessions, ...remote.sessions]) {
    if (!s?.tokenHash || s.expiresAtMs <= nowMs) continue;
    sessionMap.set(s.tokenHash, s);
  }

  // Merge posts by id (union of remote & local)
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

  // Merge entries by id (union of remote & local)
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

  // Merge reports by id
  const reportMap = new Map<string, CommunityReportRecord>();
  for (const r of [...local.reports, ...remote.reports]) {
    if (!r?.id) continue;
    const prev = reportMap.get(r.id);
    if (!prev || r.status === 'resolved') {
      reportMap.set(r.id, r);
    }
  }

  // Merge & canonicalize months by canonical monthKey (heals Google Sheets Date-coerced duplicates)
  const mergedMonths = dedupeAndCanonicalizeMonths([...local.months, ...remote.months]);
  for (const m of mergedMonths) {
    upgradeActiveMonthPrizesIfLegacy(m);
  }

  // Merge alerts by id
  const alertMap = new Map<string, ContestSuspiciousAlert>();
  for (const a of [...local.alerts, ...remote.alerts]) {
    if (!a?.id) continue;
    alertMap.set(a.id, {
      ...a,
      competitionMonth: canonicalizeMonthKey(a.competitionMonth, a.detectedAt),
    });
  }

  // Merge auditLogs by id
  const auditMap = new Map<string, ContestAuditLogRecord>();
  for (const l of [...local.auditLogs, ...remote.auditLogs]) {
    if (!l?.id) continue;
    auditMap.set(l.id, {
      ...l,
      competitionMonth: canonicalizeMonthKey(l.competitionMonth, l.timestamp),
    });
  }

  // Merge diagnostics by id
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
  const preferredMonthKey =
    !remoteIsEmpty &&
    cleanRemoteActive &&
    mergedMonths.some((m) => m.monthKey === cleanRemoteActive)
      ? cleanRemoteActive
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
    (local.contentConfig?.version || 1) > (remote.contentConfig?.version || 1) ||
    ((local.contentConfig?.version || 1) === (remote.contentConfig?.version || 1) &&
      (local.contentConfig?.updatedAt || '') > (remote.contentConfig?.updatedAt || ''))
      ? local.contentConfig
      : remote.contentConfig || local.contentConfig;

  return {
    users: Array.from(userMap.values()),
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
  const compact = buildCompactStateForUniversalRow(state);
  const serialized = JSON.stringify(compact);
  const chunks = splitStringIntoChunks(serialized, CHUNK_CHAR_SIZE);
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
  // Never poison Cloudflare Edge Cache with an empty unhydrated state
  if (!isStatePopulated(state)) return;
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      await cache.put(
        CF_SHARED_CACHE_KEY,
        new Response(JSON.stringify(state), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=3600',
          },
        })
      );
    }
  } catch {
    // ignore edge cache write error
  }
}

async function readEdgeCache(): Promise<CfSharedCommunityContestState | null> {
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      const hit = await cache.match(CF_SHARED_CACHE_KEY);
      if (hit) {
        const parsed = (await hit.json()) as Partial<CfSharedCommunityContestState>;
        const normalized = normalizeLoadedState(parsed);
        if (isStatePopulated(normalized)) return normalized;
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
  forceRefresh = false
): Promise<CfSharedCommunityContestState> {
  const cfg = getCfAppsScriptConfig(env);
  const nowMs = Date.now();

  if (!sharedMemState) {
    const edgeCached = await readEdgeCache();
    if (edgeCached) {
      sharedMemState = edgeCached;
    }
  }

  if (cfg.configured) {
    if (
      !forceRefresh &&
      sharedMemState &&
      isStatePopulated(sharedMemState) &&
      nowMs - lastHydratedAtMs < SNAPSHOT_TTL_MS
    ) {
      return sharedMemState;
    }

    if (inFlightHydrate) {
      return inFlightHydrate;
    }

    inFlightHydrate = (async (): Promise<CfSharedCommunityContestState> => {
      try {
        let dedicated: CfSharedCommunityContestState | null = null;
        if (!dedicatedActionsUnsupported) {
          dedicated = await fetchDedicatedSnapshotWithRetry(env);
        }

        // Heal split-brain between dedicated sheets and universal fallback row:
        // Always check universal row on first cold hydration OR if dedicated is missing posts/entries.
        const shouldCheckUniversal =
          !dedicated ||
          !hasMergedUniversalOnce ||
          dedicated.posts.length === 0 ||
          dedicated.entries.length === 0;

        let universal: CfSharedCommunityContestState | null = null;
        if (shouldCheckUniversal) {
          universal = await loadStateFromUniversalNewsRow(env);
          if (universal || dedicated) {
            hasMergedUniversalOnce = true;
          }
        }

        let remoteCombined: CfSharedCommunityContestState | null = null;
        if (dedicated && universal) {
          remoteCombined = mergeTwoStates(dedicated, universal);
        } else {
          remoteCombined = dedicated || universal;
        }

        if (remoteCombined) {
          sharedMemState = mergeTwoStates(remoteCombined, sharedMemState);
          lastHydratedAtMs = Date.now();
          await writeEdgeCache(sharedMemState);
          return sharedMemState;
        }
      } catch (err) {
        console.warn('[CF CommunityContest] Hydration warning:', err);
      } finally {
        inFlightHydrate = null;
      }

      if (sharedMemState) return sharedMemState;
      const cached = await readEdgeCache();
      if (cached) {
        sharedMemState = cached;
        return sharedMemState;
      }
      // Do NOT cache an empty fallback in sharedMemState when Apps Script is configured
      // so the next request retries cloud hydration cleanly instead of sticking on empty state.
      return createEmptySharedState();
    })();

    return inFlightHydrate;
  }

  if (sharedMemState) return sharedMemState;
  const cached = await readEdgeCache();
  if (cached) {
    sharedMemState = cached;
    return sharedMemState;
  }
  sharedMemState = createEmptySharedState();
  return sharedMemState;
}

export async function persistSharedCommunityContestDelta(
  env: PagesEnvLike | undefined,
  state: CfSharedCommunityContestState,
  delta: CfDeltaPayload,
  options?: { bestEffort?: boolean; adminEmail?: string }
): Promise<void> {
  sharedMemState = state;
  lastHydratedAtMs = Date.now();
  await writeEdgeCache(state);

  const cfg = getCfAppsScriptConfig(env);
  if (!cfg.configured) return;

  const { extraPosts, extraContestEntries, ...primaryDelta } = delta;
  const effectiveEmail = (options?.adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;
  let lastError: unknown = null;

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
          throw new Error(res?.error || 'Failed to save community/contest record to Google Sheets.');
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
      return;
    } catch (err) {
      lastError = err;
      console.warn(
        '[CF CommunityContest] Dedicated delta persistence failed, falling back to universal row:',
        err
      );
    }
  }

  // Universal fallback: persist full state into the existing News sheet via updateNews/createNews
  try {
    await saveStateToUniversalNewsRow(env, state, effectiveEmail);
  } catch (err) {
    console.warn('[CF CommunityContest] Universal row persistence error:', err);
    if (!options?.bestEffort) {
      throw err instanceof Error
        ? err
        : lastError instanceof Error
        ? lastError
        : new Error('Unable to persist record to cloud storage.');
    }
  }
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
        const uploaded = await callSharedAppsScriptPost<{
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
        );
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
