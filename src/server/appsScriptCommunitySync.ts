/**
 * Hybrid Firebase Primary + Google Apps Script One-Way Backup Coordinator
 * for Express (`server.ts`) Community, User Registration & Monthly Contest backends.
 *
 * ARCHITECTURE:
 * 1. PRIMARY DATABASE: Firebase Firestore (`astral-vehicle-xzbz0`, database
 *    `ai-studio-coffeenadunews-b0503475-de26-44f7-8fda-2ecede19587a`) via
 *    `firebaseDomainSync.ts` (`loadCommunityContestFromFirebase`,
 *    `pushCommunityContestDeltaToFirebase`, `migrateFullCommunityContestToFirebase`).
 * 2. ONE-WAY BACKUP ONLY: Google Apps Script / Google Sheets (`upsertCommunityContestDelta`
 *    & `cn_sys_community_contest_store_v1`).
 *    - When Firebase already has primary records, Google Sheets is NEVER read to overwrite
 *      Firebase (preventing stale Sheets rows from rolling back newer Firebase views/scores).
 *    - When Firebase is empty on initial bootstrap, existing records from local disk and
 *      Google Sheets are merged once so zero historical production records are ever lost.
 * 3. EDITORIAL NEWS & DRIVE IMAGES: Remain 100% on Google Apps Script / Sheets / Drive.
 */

import type {
  CommunityPostRecord,
  CommunityReportRecord,
  CommunityUserPrivate,
} from '../types/community.ts';
import type {
  ContestAuditLogRecord,
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestSuspiciousAlert,
  ContestSystemDiagnosticRecord,
} from '../types/contest.ts';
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
} from '../utils/contestHelpers.ts';
import {
  type FirebaseBackupStatusMeta,
  loadCommunityContestFromFirebase,
  migrateFullCommunityContestToFirebase,
  pushCommunityContestDeltaToFirebase,
  saveBackupStatusToFirebase,
} from '../utils/firebaseDomainSync.ts';
import {
  type FirestoreBackendHealth,
  probeFirebaseBackendHealth,
} from '../utils/firestoreRestClient.ts';
import {
  buildBoundedUniversalRowChunks,
  sanitizeDeltaForSheetsBackup,
} from '../utils/sheetsCellSanitizer.ts';
import type { AppsScriptConfig } from './sheetsStorageProxy.ts';

export interface SyncCommunitySession {
  tokenHash: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface SyncContestViewBucket {
  entryId: string;
  visitorHash: string;
  lastEligibleAtMs: number;
  hitCount: number;
}

export interface CombinedCommunityContestState {
  users: CommunityUserPrivate[];
  sessions: SyncCommunitySession[];
  posts: CommunityPostRecord[];
  reports: CommunityReportRecord[];
  activeMonthKey: string;
  months: ContestMonthRecord[];
  entries: ContestEntryRecord[];
  viewBuckets: SyncContestViewBucket[];
  alerts: ContestSuspiciousAlert[];
  auditLogs: ContestAuditLogRecord[];
  contentConfig: ContestEditableContent;
  diagnostics: ContestSystemDiagnosticRecord[];
}

export interface CloudDeltaPayload {
  user?: CommunityUserPrivate;
  session?: SyncCommunitySession;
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
  viewBuckets?: SyncContestViewBucket[];
  contentConfig?: ContestEditableContent;
  diagnostic?: ContestSystemDiagnosticRecord;
  bumpContestVersion?: boolean;
  isNewSubmission?: boolean;
}

export interface CommunityStateAdapter {
  getStoreState: () => {
    users: CommunityUserPrivate[];
    sessions: SyncCommunitySession[];
    posts: CommunityPostRecord[];
    reports: CommunityReportRecord[];
  };
  applyMergedStoreState: (next: {
    users: CommunityUserPrivate[];
    sessions: SyncCommunitySession[];
    posts: CommunityPostRecord[];
    reports: CommunityReportRecord[];
  }) => void;
}

export interface ContestStateAdapter {
  getStoreState: () => {
    activeMonthKey: string;
    months: ContestMonthRecord[];
    entries: ContestEntryRecord[];
    viewBuckets: SyncContestViewBucket[];
    alerts: ContestSuspiciousAlert[];
    auditLogs: ContestAuditLogRecord[];
    contentConfig: ContestEditableContent;
    diagnostics: ContestSystemDiagnosticRecord[];
  };
  applyMergedStoreState: (next: {
    activeMonthKey: string;
    months: ContestMonthRecord[];
    entries: ContestEntryRecord[];
    viewBuckets: SyncContestViewBucket[];
    alerts: ContestSuspiciousAlert[];
    auditLogs: ContestAuditLogRecord[];
    contentConfig: ContestEditableContent;
    diagnostics: ContestSystemDiagnosticRecord[];
  }) => void;
}

const UNIVERSAL_STORE_NEWS_ID = 'cn_sys_community_contest_store_v1';
const DEFAULT_APPS_SCRIPT_OWNER_EMAIL = 'shwethashwethak85@gmail.com';
const SNAPSHOT_TTL_MS = 15_000;
const FETCH_TIMEOUT_MS = 15_000;
const CHUNK_CHAR_SIZE = 32_000;

export function normalizeCloudSnapshotState(
  raw: Partial<CombinedCommunityContestState> | null | undefined,
  now = new Date()
): CombinedCommunityContestState {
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
  reconcileContributorNamesAcrossSyncState(normalizedUsers, rawPosts, entries);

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

function reconcileContributorNamesAcrossSyncState(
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

/**
 * Pure, deterministic state merger that unions local Express records with
 * remote Firebase / Apps Script records without losing user posts, views,
 * manual score adjustments, disqualifications, or historical winners.
 */
export function mergeCommunityAndContestStates(
  local: CombinedCommunityContestState,
  remote: CombinedCommunityContestState
): CombinedCommunityContestState {
  // Merge users by id
  const userMap = new Map<string, CommunityUserPrivate>();
  for (const u of [...local.users, ...remote.users]) {
    if (!u?.id) continue;
    const prev = userMap.get(u.id);
    if (!prev || (u.lastActiveAt || '') >= (prev.lastActiveAt || '')) {
      userMap.set(u.id, u);
    }
  }

  // Merge non-expired sessions by tokenHash
  const nowMs = Date.now();
  const sessionMap = new Map<string, SyncCommunitySession>();
  for (const s of [...local.sessions, ...remote.sessions]) {
    if (!s?.tokenHash || s.expiresAtMs <= nowMs) continue;
    sessionMap.set(s.tokenHash, s);
  }

  // Merge posts by id
  const postMap = new Map<string, CommunityPostRecord>();
  for (const lp of local.posts) {
    if (lp?.id) postMap.set(lp.id, lp);
  }
  for (const rp of remote.posts) {
    if (!rp?.id) continue;
    const lp = postMap.get(rp.id);
    if (!lp) {
      postMap.set(rp.id, rp);
    } else {
      const newer = (lp.updatedAt || '') > (rp.updatedAt || '') ? lp : rp;
      const older = newer === lp ? rp : lp;
      postMap.set(rp.id, {
        ...newer,
        photos:
          Array.isArray(newer.photos) && newer.photos.length > 0
            ? newer.photos
            : Array.isArray(older.photos)
            ? older.photos
            : [],
        viewsCount: Math.max(Number(rp.viewsCount) || 0, Number(lp.viewsCount) || 0),
        sharesCount: Math.max(Number(rp.sharesCount) || 0, Number(lp.sharesCount) || 0),
      });
    }
  }
  const mergedPosts = Array.from(postMap.values()).sort(
    (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
  );

  // Merge contest entries by id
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
        clientSubmissionId:
          newer.clientSubmissionId || le.clientSubmissionId || normalizedRemote.clientSubmissionId,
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
    if (!prev || (r.status !== 'open' && prev.status === 'open')) {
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
    const cleanAlert = {
      ...a,
      competitionMonth: canonicalizeMonthKey(a.competitionMonth, a.detectedAt),
    };
    const prev = alertMap.get(cleanAlert.id);
    if (!prev || (cleanAlert.status !== 'open' && prev.status === 'open')) {
      alertMap.set(cleanAlert.id, cleanAlert);
    }
  }

  // Merge audit logs by id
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

  // Merge view buckets by entryId:visitorHash
  const bucketMap = new Map<string, SyncContestViewBucket>();
  for (const b of [...(remote.viewBuckets || []), ...(local.viewBuckets || [])]) {
    if (!b?.entryId || !b?.visitorHash) continue;
    const key = `${b.entryId}:${b.visitorHash}`;
    const prev = bucketMap.get(key);
    if (!prev || b.lastEligibleAtMs > prev.lastEligibleAtMs) {
      bucketMap.set(key, b);
    }
  }

  const remoteHasData =
    remote.users.length > 0 ||
    remote.posts.length > 0 ||
    remote.entries.length > 0 ||
    remote.months.length > 1 ||
    remote.months.some(
      (m) =>
        m.manuallyConfigured === true ||
        Boolean(m.winnersPublished) ||
        (m.winners?.length || 0) > 0 ||
        (Boolean(m.createdAt) && Boolean(m.updatedAt) && m.createdAt !== m.updatedAt)
    );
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
    remoteHasData && remoteMatchedMonth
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
    (local.contentConfig?.version || 1) > (remote.contentConfig?.version || 1) ||
    ((local.contentConfig?.version || 1) === (remote.contentConfig?.version || 1) &&
      (local.contentConfig?.updatedAt || '') > (remote.contentConfig?.updatedAt || ''))
      ? local.contentConfig
      : remote.contentConfig || local.contentConfig;

  const mergedUsers = Array.from(userMap.values());
  reconcileContributorNamesAcrossSyncState(mergedUsers, mergedPosts, mergedEntries);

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
  state: CombinedCommunityContestState
): CombinedCommunityContestState {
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

export class AppsScriptCommunityContestCoordinator {
  private communityAdapter: CommunityStateAdapter | null = null;
  private contestAdapter: ContestStateAdapter | null = null;
  private lastSyncedAtMs = 0;
  private inFlightSync: Promise<void> | null = null;
  private dedicatedActionsUnsupported = false;
  private hasMergedUniversalOnce = false;
  private firebaseHasPrimaryData = false;
  private hasBootstrappedFromSheetsOnce = false;
  private hasPendingAdminSync = false;
  private latestFirebaseIdToken: string | null = null;

  private backupMeta: FirebaseBackupStatusMeta = {
    lastFirebaseSyncAt: null,
    lastSheetsBackupAt: null,
    lastSheetsBackupStatus: 'never',
    lastSheetsBackupError: null,
    lastMigrationAt: null,
  };

  constructor(private readonly getConfig: () => AppsScriptConfig) {}

  public bindBackends(
    communityAdapter: CommunityStateAdapter,
    contestAdapter: ContestStateAdapter
  ): void {
    this.communityAdapter = communityAdapter;
    this.contestAdapter = contestAdapter;
    void this.syncIfNeeded(false).catch(() => {});
  }

  public isConfigured(): boolean {
    return this.getConfig().configured;
  }

  public setAdminFirebaseIdToken(idToken: string | null | undefined): void {
    const cleaned = (idToken || '').trim();
    if (cleaned && !cleaned.startsWith('cn2.') && !cleaned.startsWith('cn2cf.')) {
      const changed = cleaned !== this.latestFirebaseIdToken;
      this.latestFirebaseIdToken = cleaned;
      if (changed && this.hasPendingAdminSync && !this.inFlightSync) {
        const local = this.getLocalCombinedState();
        if (local) {
          this.hasPendingAdminSync = false;
          void migrateFullCommunityContestToFirebase(local, { idToken: cleaned })
            .then((res) => {
              if (!res.ok) {
                this.hasPendingAdminSync = true;
              } else if (res.committed > 0) {
                this.firebaseHasPrimaryData = true;
                this.backupMeta.lastFirebaseSyncAt = new Date().toISOString();
              }
            })
            .catch(() => {
              this.hasPendingAdminSync = true;
            });
        }
      }
    }
  }

  public getBackupStatusMeta(): FirebaseBackupStatusMeta & {
    firebaseHasPrimaryData: boolean;
    appsScriptBackupConfigured: boolean;
  } {
    return {
      ...this.backupMeta,
      firebaseHasPrimaryData: this.firebaseHasPrimaryData,
      appsScriptBackupConfigured: this.isConfigured(),
    };
  }

  public getLocalCombinedState(): CombinedCommunityContestState | null {
    if (!this.communityAdapter || !this.contestAdapter) return null;
    const comm = this.communityAdapter.getStoreState();
    const cont = this.contestAdapter.getStoreState();
    return {
      users: comm.users,
      sessions: comm.sessions,
      posts: comm.posts,
      reports: comm.reports,
      activeMonthKey: cont.activeMonthKey,
      months: cont.months,
      entries: cont.entries,
      viewBuckets: cont.viewBuckets,
      alerts: cont.alerts,
      auditLogs: cont.auditLogs,
      contentConfig: cont.contentConfig,
      diagnostics: cont.diagnostics,
    };
  }

  private applyCombinedState(merged: CombinedCommunityContestState): void {
    this.communityAdapter?.applyMergedStoreState({
      users: merged.users,
      sessions: merged.sessions,
      posts: merged.posts,
      reports: merged.reports,
    });
    this.contestAdapter?.applyMergedStoreState({
      activeMonthKey: merged.activeMonthKey,
      months: merged.months,
      entries: merged.entries,
      viewBuckets: merged.viewBuckets,
      alerts: merged.alerts,
      auditLogs: merged.auditLogs,
      contentConfig: merged.contentConfig,
      diagnostics: merged.diagnostics,
    });
  }

  private async callGet<T>(action: string, params?: Record<string, string>): Promise<T> {
    const cfg = this.getConfig();
    if (!cfg.configured) throw new Error('Apps Script is not configured.');
    const url = new URL(cfg.webAppUrl);
    url.searchParams.set('action', action);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, v);
      }
    }
    const resp = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await resp.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Apps Script returned non-JSON response (${resp.status}) on GET ${action}.`);
    }
  }

  private async callPost<T>(
    action: string,
    body: Record<string, unknown>,
    adminEmail = ''
  ): Promise<T> {
    const cfg = this.getConfig();
    if (!cfg.configured) throw new Error('Apps Script is not configured.');
    const effectiveAdminEmail = (adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;
    const resp = await fetch(cfg.webAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        action,
        apiSecret: cfg.apiSecret,
        adminEmail: effectiveAdminEmail,
      }),
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await resp.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Apps Script returned non-JSON response (${resp.status}) on POST ${action}.`);
    }
  }

  /**
   * Used ONLY for initial bootstrap when Firebase has 0 records yet, so zero
   * existing Google Sheets records are ever lost during migration.
   */
  private async fetchSheetsBackupSnapshotForBootstrap(): Promise<CombinedCommunityContestState | null> {
    if (!this.isConfigured()) return null;
    let dedicated: CombinedCommunityContestState | null = null;
    if (!this.dedicatedActionsUnsupported) {
      try {
        const snap = await this.callPost<{
          ok?: boolean;
          error?: string;
          community?: {
            users?: CommunityUserPrivate[];
            sessions?: SyncCommunitySession[];
            posts?: CommunityPostRecord[];
            reports?: CommunityReportRecord[];
          };
          contest?: {
            activeMonthKey?: string;
            months?: ContestMonthRecord[];
            entries?: ContestEntryRecord[];
            alerts?: ContestSuspiciousAlert[];
            auditLogs?: ContestAuditLogRecord[];
            viewBuckets?: SyncContestViewBucket[];
            contentConfig?: ContestEditableContent;
            diagnostics?: ContestSystemDiagnosticRecord[];
          };
        }>('getCommunityContestSnapshot', {});

        if (snap?.ok) {
          dedicated = normalizeCloudSnapshotState({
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
        } else if (snap?.error && /Unknown POST action/i.test(snap.error)) {
          this.dedicatedActionsUnsupported = true;
        }
      } catch (err) {
        console.warn('[FirebaseCoordinator] Sheets bootstrap snapshot warning:', err);
      }
    }

    const shouldCheckUniversal =
      !dedicated ||
      !this.hasMergedUniversalOnce ||
      dedicated.posts.length === 0 ||
      dedicated.entries.length === 0;

    let universal: CombinedCommunityContestState | null = null;
    if (shouldCheckUniversal) {
      try {
        const res = await this.callGet<{
          ok?: boolean;
          item?: { fullContent?: string[] | string };
        }>('getNewsById', { newsId: UNIVERSAL_STORE_NEWS_ID });
        if (res?.ok && res.item) {
          const rawContent = Array.isArray(res.item.fullContent)
            ? res.item.fullContent.join('')
            : String(res.item.fullContent || '');
          if (rawContent.trim()) {
            const parsed = JSON.parse(rawContent) as Partial<CombinedCommunityContestState>;
            universal = normalizeCloudSnapshotState(parsed);
          }
        }
      } catch {
        // ignore universal lookup error
      }
      if (dedicated || universal) {
        this.hasMergedUniversalOnce = true;
      }
    }

    if (dedicated && universal) {
      return mergeCommunityAndContestStates(universal, dedicated);
    }
    return dedicated || universal;
  }

  /**
   * Primary Sync: Reads from Firebase Firestore first.
   * Only falls back to initial Google Sheets bootstrap if Firebase does not have
   * primary data yet. Once Firebase has data, Sheets is strictly ONE-WAY BACKUP ONLY.
   */
  public async syncIfNeeded(force = false, firebaseIdToken?: string | null): Promise<void> {
    if (!this.communityAdapter || !this.contestAdapter) return;
    if (firebaseIdToken) {
      this.setAdminFirebaseIdToken(firebaseIdToken);
    }
    const nowMs = Date.now();
    if (!force && this.lastSyncedAtMs > 0 && nowMs - this.lastSyncedAtMs < SNAPSHOT_TTL_MS) {
      return;
    }

    const startSyncTask = (): Promise<void> => {
      if (this.inFlightSync) return this.inFlightSync;

      this.inFlightSync = (async () => {
        try {
          const local = this.getLocalCombinedState();
          if (!local) return;

          // 1. Primary read from Firebase Firestore
          const fbRes = await loadCommunityContestFromFirebase({
            idToken: this.latestFirebaseIdToken,
            timeoutMs: 8_000,
          });

          if (fbRes.ok && fbRes.hasData) {
            this.firebaseHasPrimaryData = true;
            this.backupMeta.lastFirebaseSyncAt = new Date().toISOString();
            const normalizedFb = normalizeCloudSnapshotState({
              users: fbRes.snapshot.users ?? local.users,
              sessions: fbRes.snapshot.sessions ?? local.sessions,
              posts: fbRes.snapshot.posts ?? local.posts,
              reports: fbRes.snapshot.reports ?? local.reports,
              activeMonthKey: fbRes.snapshot.activeMonthKey ?? local.activeMonthKey,
              months: fbRes.snapshot.months ?? local.months,
              entries: fbRes.snapshot.entries ?? local.entries,
              viewBuckets: fbRes.snapshot.viewBuckets ?? local.viewBuckets,
              alerts: fbRes.snapshot.alerts ?? local.alerts,
              auditLogs: fbRes.snapshot.auditLogs ?? local.auditLogs,
              contentConfig: fbRes.snapshot.contentConfig ?? local.contentConfig,
              diagnostics: local.diagnostics,
            });
            const merged = mergeCommunityAndContestStates(local, normalizedFb);
            this.applyCombinedState(merged);

            // If an admin token just became available and local has pending changes or records not yet in Firebase,
            // opportunistically seed/sync them into Firebase in the background.
            if (
              this.latestFirebaseIdToken &&
              (this.hasPendingAdminSync ||
                (local.users.length > 0 && (fbRes.snapshot.users?.length || 0) === 0) ||
                local.entries.length > (fbRes.snapshot.entries?.length || 0) ||
                local.posts.length > (fbRes.snapshot.posts?.length || 0))
            ) {
              this.hasPendingAdminSync = false;
              void migrateFullCommunityContestToFirebase(merged, {
                idToken: this.latestFirebaseIdToken,
              })
                .then((res) => {
                  if (!res.ok) this.hasPendingAdminSync = true;
                })
                .catch(() => {
                  this.hasPendingAdminSync = true;
                });
            }

            this.lastSyncedAtMs = Date.now();
            return;
          }

          // 2. Bootstrap-only fallback: If Firebase has 0 records yet, hydrate once from Sheets
          // so existing live records are preserved and ready to push to Firebase.
          if (!this.firebaseHasPrimaryData && !this.hasBootstrappedFromSheetsOnce && this.isConfigured()) {
            this.hasBootstrappedFromSheetsOnce = true;
            const sheetsSnap = await this.fetchSheetsBackupSnapshotForBootstrap();
            if (sheetsSnap) {
              const merged = mergeCommunityAndContestStates(local, sheetsSnap);
              this.applyCombinedState(merged);
              // If we have an admin token or server write credentials, immediately populate Firebase!
              const migRes = await migrateFullCommunityContestToFirebase(merged, {
                idToken: this.latestFirebaseIdToken,
              });
              if (migRes.ok && migRes.committed > 0) {
                this.firebaseHasPrimaryData = true;
                this.backupMeta.lastFirebaseSyncAt = new Date().toISOString();
                this.backupMeta.lastMigrationAt = this.backupMeta.lastFirebaseSyncAt;
              }
            }
          } else if (this.latestFirebaseIdToken && (local.entries.length > 0 || local.users.length > 0)) {
            // Firebase had 0 records, local disk has records, and admin is signed in -> auto-seed Firebase!
            const migRes = await migrateFullCommunityContestToFirebase(local, {
              idToken: this.latestFirebaseIdToken,
            });
            if (migRes.ok && migRes.committed > 0) {
              this.firebaseHasPrimaryData = true;
              this.backupMeta.lastFirebaseSyncAt = new Date().toISOString();
              this.backupMeta.lastMigrationAt = this.backupMeta.lastFirebaseSyncAt;
            }
          }

          this.lastSyncedAtMs = Date.now();
        } catch (err) {
          console.warn('[FirebaseCoordinator] Sync warning (continuing with local state):', err);
        } finally {
          this.inFlightSync = null;
        }
      })();

      return this.inFlightSync;
    };

    // Stale-While-Revalidate: after initial hydration (lastSyncedAtMs > 0), non-forced public
    // reads return local state immediately in <1ms while revalidating from Firebase in background.
    if (!force && this.lastSyncedAtMs > 0) {
      void startSyncTask().catch(() => {});
      return;
    }

    await startSyncTask();
  }

  private async saveToUniversalRow(
    state: CombinedCommunityContestState,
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

    const updateRes = await this.callPost<{ ok?: boolean; error?: string }>(
      'updateNews',
      { newsId: UNIVERSAL_STORE_NEWS_ID, data: articleData },
      effectiveEmail
    );
    if (updateRes?.ok) return;

    await this.callPost<{ ok?: boolean; error?: string }>(
      'createNews',
      { data: articleData },
      effectiveEmail
    );
  }

  /**
   * One-Way Backup (`Firebase / Local -> Google Sheets`).
   * Never reads from Google Sheets or overwrites Firebase records.
   */
  public async backupDeltaToGoogleSheetsOneWay(
    delta: CloudDeltaPayload,
    adminEmail?: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.isConfigured()) {
      return { ok: false, error: 'Google Apps Script backup URL is not configured.' };
    }

    const safeDelta = sanitizeDeltaForSheetsBackup(delta);
    const { extraPosts, extraContestEntries, ...primaryDelta } = safeDelta;
    const effectiveEmail = (adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;

    if (!this.dedicatedActionsUnsupported) {
      try {
        const send = async (payload: Record<string, unknown>) => {
          const res = await this.callPost<{ ok?: boolean; error?: string }>(
            'upsertCommunityContestDelta',
            payload,
            effectiveEmail
          );
          if (!res?.ok) {
            if (res?.error && /Unknown POST action/i.test(res.error)) {
              this.dedicatedActionsUnsupported = true;
            }
            throw new Error(res?.error || 'Apps Script delta backup failed.');
          }
        };

        await send(primaryDelta);
        if (Array.isArray(extraPosts)) {
          for (const p of extraPosts) {
            await send({ post: p });
          }
        }
        if (Array.isArray(extraContestEntries)) {
          for (const e of extraContestEntries) {
            await send({ contestEntry: e });
          }
        }
        this.backupMeta.lastSheetsBackupAt = new Date().toISOString();
        this.backupMeta.lastSheetsBackupStatus = 'ok';
        this.backupMeta.lastSheetsBackupError = null;
        return { ok: true };
      } catch (err) {
        console.warn(
          '[FirebaseCoordinator] Dedicated Sheets backup failed, falling back to universal row:',
          err
        );
      }
    }

    const combined = this.getLocalCombinedState();
    if (!combined) {
      return { ok: false, error: 'Local state unavailable for backup.' };
    }
    try {
      await this.saveToUniversalRow(combined, effectiveEmail);
      this.backupMeta.lastSheetsBackupAt = new Date().toISOString();
      this.backupMeta.lastSheetsBackupStatus = 'ok';
      this.backupMeta.lastSheetsBackupError = null;
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sheets universal backup failed.';
      this.backupMeta.lastSheetsBackupStatus = 'failed';
      this.backupMeta.lastSheetsBackupError = msg;
      console.warn('[FirebaseCoordinator] Universal row backup warning:', err);
      return { ok: false, error: msg };
    }
  }

  /**
   * Manual full one-way backup from Firebase/Primary state to Google Sheets.
   */
  public async backupFullStateToGoogleSheetsNow(options?: {
    adminEmail?: string;
    firebaseIdToken?: string | null;
  }): Promise<{ ok: boolean; backedUpAt: string | null; error?: string }> {
    if (options?.firebaseIdToken) {
      this.setAdminFirebaseIdToken(options.firebaseIdToken);
    }
    await this.syncIfNeeded(true, options?.firebaseIdToken);
    const combined = this.getLocalCombinedState();
    if (!combined) {
      return { ok: false, backedUpAt: null, error: 'Contest & Community state not initialized.' };
    }
    if (!this.isConfigured()) {
      return {
        ok: false,
        backedUpAt: null,
        error: 'Google Apps Script backup endpoint is not configured.',
      };
    }

    const effectiveEmail = (options?.adminEmail || '').trim() || DEFAULT_APPS_SCRIPT_OWNER_EMAIL;
    try {
      await this.saveToUniversalRow(combined, effectiveEmail);
      // Also push active month & entries via delta if supported
      if (!this.dedicatedActionsUnsupported) {
        const activeMonth = combined.months.find((m) => m.monthKey === combined.activeMonthKey);
        await this.backupDeltaToGoogleSheetsOneWay(
          {
            activeMonthKey: combined.activeMonthKey,
            contestMonth: activeMonth,
            contentConfig: combined.contentConfig,
            extraPosts: combined.posts.slice(0, 25),
            extraContestEntries: combined.entries.slice(0, 25),
          },
          effectiveEmail
        );
      } else {
        this.backupMeta.lastSheetsBackupAt = new Date().toISOString();
        this.backupMeta.lastSheetsBackupStatus = 'ok';
        this.backupMeta.lastSheetsBackupError = null;
      }

      void saveBackupStatusToFirebase(this.backupMeta, effectiveEmail, {
        idToken: this.latestFirebaseIdToken,
      });

      return {
        ok: true,
        backedUpAt: this.backupMeta.lastSheetsBackupAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'One-way Google Sheets backup failed.';
      this.backupMeta.lastSheetsBackupStatus = 'failed';
      this.backupMeta.lastSheetsBackupError = msg;
      void saveBackupStatusToFirebase(this.backupMeta, effectiveEmail, {
        idToken: this.latestFirebaseIdToken,
      });
      return { ok: false, backedUpAt: null, error: msg };
    }
  }

  /**
   * Primary Write Path:
   * 1. Writes delta to Firebase Firestore FIRST (`pushCommunityContestDeltaToFirebase`).
   * 2. Triggers non-blocking one-way backup to Google Sheets (`backupDeltaToGoogleSheetsOneWay`)
   *    in the background so user/admin mutations never stall or fail with 502 if Apps Script is slow.
   */
  public async pushDelta(
    delta: CloudDeltaPayload,
    options?: {
      adminEmail?: string;
      awaitRemote?: boolean;
      firebaseIdToken?: string | null;
    }
  ): Promise<{ firestoreSynced: boolean; error?: string }> {
    if (options?.firebaseIdToken) {
      this.setAdminFirebaseIdToken(options.firebaseIdToken);
    }
    const combined = this.getLocalCombinedState() || undefined;
    let firestoreSynced = false;
    let firestoreError: string | undefined;

    const runFirebaseWrite = async () => {
      try {
        const fbRes = await pushCommunityContestDeltaToFirebase(delta, combined, {
          idToken: options?.firebaseIdToken || this.latestFirebaseIdToken,
        });
        if (fbRes.ok && fbRes.committed > 0) {
          firestoreSynced = true;
          this.firebaseHasPrimaryData = true;
          this.backupMeta.lastFirebaseSyncAt = new Date().toISOString();
          this.lastSyncedAtMs = Date.now();
        } else if (fbRes.deferredRequiresAuth) {
          this.hasPendingAdminSync = true;
        } else if (
          !fbRes.ok &&
          !options?.firebaseIdToken &&
          fbRes.error &&
          /UNAUTHENTICATED|invalid authentication credentials/i.test(fbRes.error)
        ) {
          this.latestFirebaseIdToken = null;
          this.hasPendingAdminSync = true;
        } else if (!fbRes.ok) {
          firestoreError = fbRes.error;
          console.warn('[FirebaseCoordinator] Primary Firebase delta write failed:', fbRes.error);
        }
      } catch (err) {
        firestoreError = err instanceof Error ? err.message : 'Firebase delta write warning';
        console.warn('[FirebaseCoordinator] Primary Firebase delta write warning:', err);
      }
    };

    const runSheetsOneWayBackup = async () => {
      if (!this.isConfigured()) return;
      await this.backupDeltaToGoogleSheetsOneWay(delta, options?.adminEmail);
    };

    if (options?.awaitRemote) {
      await runFirebaseWrite();
      // Keep Sheets backup non-blocking even when awaitRemote is true so Firebase is fast
      // and Apps Script latency never blocks admin/citizen responses!
      void runSheetsOneWayBackup();
    } else {
      void runFirebaseWrite();
      void runSheetsOneWayBackup();
    }
    return { firestoreSynced, error: firestoreError };
  }

  /**
   * Explicit idempotent migration of all Contest, Registration & Community records
   * to Firebase Firestore (leaving Editorial News & Google Drive images untouched).
   */
  public async migrateAllToFirebaseNow(options?: {
    adminEmail?: string;
    firebaseIdToken?: string | null;
  }): Promise<{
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
    if (options?.firebaseIdToken) {
      this.setAdminFirebaseIdToken(options.firebaseIdToken);
    }

    // Merge any unmigrated Sheets records with local disk before pushing to Firebase
    if (!this.hasBootstrappedFromSheetsOnce && this.isConfigured()) {
      this.hasBootstrappedFromSheetsOnce = true;
      const sheetsSnap = await this.fetchSheetsBackupSnapshotForBootstrap();
      const currentLocal = this.getLocalCombinedState();
      if (sheetsSnap && currentLocal) {
        this.applyCombinedState(mergeCommunityAndContestStates(currentLocal, sheetsSnap));
      }
    }

    const combined = this.getLocalCombinedState();
    if (!combined) {
      return {
        ok: false,
        committed: 0,
        counts: {
          users: 0,
          sessions: 0,
          posts: 0,
          reports: 0,
          months: 0,
          entries: 0,
          viewBuckets: 0,
          alerts: 0,
          auditLogs: 0,
        },
        error: 'Local Community & Contest state not initialized.',
      };
    }

    const res = await migrateFullCommunityContestToFirebase(combined, {
      idToken: options?.firebaseIdToken || this.latestFirebaseIdToken,
    });
    if (res.ok) {
      this.firebaseHasPrimaryData = true;
      const nowIso = new Date().toISOString();
      this.backupMeta.lastFirebaseSyncAt = nowIso;
      this.backupMeta.lastMigrationAt = nowIso;
      this.backupMeta.migratedCounts = {
        users: res.counts.users,
        posts: res.counts.posts,
        contestMonths: res.counts.months,
        contestEntries: res.counts.entries,
        ads: this.backupMeta.migratedCounts?.ads || 0,
        platformListings: this.backupMeta.migratedCounts?.platformListings || 0,
      };
      void saveBackupStatusToFirebase(
        this.backupMeta,
        options?.adminEmail || DEFAULT_APPS_SCRIPT_OWNER_EMAIL,
        { idToken: options?.firebaseIdToken || this.latestFirebaseIdToken }
      );
    }
    return res;
  }

  public async probeFirebaseHealth(
    firebaseIdToken?: string | null
  ): Promise<FirestoreBackendHealth> {
    if (firebaseIdToken) {
      this.setAdminFirebaseIdToken(firebaseIdToken);
    }
    return probeFirebaseBackendHealth({
      idToken: firebaseIdToken || this.latestFirebaseIdToken,
    });
  }

  /**
   * Google Drive image upload remains on Apps Script / Drive per user requirement.
   */
  public async uploadPhotoToDrive(
    base64Data: string,
    mime: string,
    ext: string
  ): Promise<string | null> {
    if (!this.isConfigured()) return null;
    const fileName = `community_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    try {
      const uploaded = await this.callPost<{
        ok?: boolean;
        fileId?: string;
        error?: string;
      }>(
        'uploadImage',
        {
          mimeType: mime,
          base64Data,
          fileName,
        },
        DEFAULT_APPS_SCRIPT_OWNER_EMAIL
      );
      if (uploaded?.ok && uploaded.fileId) {
        return `/api/media/drive/${encodeURIComponent(uploaded.fileId)}`;
      }
    } catch (err) {
      console.warn('[FirebaseCoordinator] Google Drive photo upload fallback to local disk:', err);
    }
    return null;
  }
}
