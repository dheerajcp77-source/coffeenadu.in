import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  checkIsAuthorizedAdmin,
  db,
  ensureFreshVerifiedToken,
  formatReadableFirestoreError,
  handleFirestoreError,
  isAdminOwnerEmail,
} from '../firebase';
import type { ContestMonthRecord } from '../types/contest';
import {
  DEFAULT_KANNADA_END_ANNOUNCEMENT,
  DEFAULT_LEGACY_MONTHLY_CONTEST_ID,
  type ManagedContestAnnouncement,
  type ManagedContestCreateInput,
  type ManagedContestEntry,
  type ManagedContestParticipantContact,
  type ManagedContestRecord,
  type ManagedContestWinner,
} from '../types/managedContest';
import { parseApiJsonResponse } from '../utils/httpResponse';
import {
  buildLegacyMonthlyContestSeed,
  buildManagedContestFromCreateInput,
  decodeManagedContestEntry,
  decodeManagedContestRecord,
  sanitizeManagedAnnouncements,
  sanitizeManagedContestEntryForFirestore,
  sanitizeManagedContestForFirestore,
  sanitizeManagedWinners,
  toSafeContestId,
} from '../utils/managedContestSanitizer';
import { getAdmin2AuthHeaders } from './admin2Client';
import {
  openNextAdminContestMonth,
  toggleAdminContestParticipation,
  updateAdminContestContent,
} from './contestClient';
import {
  clearFirestoreQuotaExceeded,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from './firestoreOptimizer';

const PUBLIC_CACHE_KEY = 'coffeenadu_managed_contests_public_v1';
const ADMIN_CACHE_KEY = 'coffeenadu_managed_contests_admin_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

let memoryPublicContests: ManagedContestRecord[] | null = null;
let memoryAdminContests: ManagedContestRecord[] | null = null;

function readCachedContests(key: string): ManagedContestRecord[] | null {
  if (key === PUBLIC_CACHE_KEY && memoryPublicContests) return memoryPublicContests;
  if (key === ADMIN_CACHE_KEY && memoryAdminContests) return memoryAdminContests;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; items?: Record<string, unknown>[] };
    if (
      parsed &&
      Array.isArray(parsed.items) &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt < CACHE_TTL_MS
    ) {
      const decoded = parsed.items.map(decodeManagedContestRecord);
      if (key === PUBLIC_CACHE_KEY) memoryPublicContests = decoded;
      if (key === ADMIN_CACHE_KEY) memoryAdminContests = decoded;
      return decoded;
    }
  } catch {
    // Ignore localStorage parse errors
  }
  return null;
}

function writeCachedContests(key: string, items: ManagedContestRecord[]): void {
  if (key === PUBLIC_CACHE_KEY) memoryPublicContests = items;
  if (key === ADMIN_CACHE_KEY) memoryAdminContests = items;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ savedAt: Date.now(), items })
    );
  } catch {
    // Ignore quota errors
  }
}

export function getCachedPublicManagedContests(): ManagedContestRecord[] {
  return readCachedContests(PUBLIC_CACHE_KEY) || [];
}

export function getCachedAdminManagedContests(): ManagedContestRecord[] {
  return readCachedContests(ADMIN_CACHE_KEY) || [];
}

function sortManagedContests(items: ManagedContestRecord[]): ManagedContestRecord[] {
  const rankOrder: Record<string, number> = {
    active: 0,
    upcoming: 1,
    ended: 2,
    draft: 3,
    archived: 4,
  };
  return [...items].sort((a, b) => {
    const rA = rankOrder[a.status] ?? 9;
    const rB = rankOrder[b.status] ?? 9;
    if (rA !== rB) return rA - rB;
    return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
  });
}

function canWriteDirectlyWithFirebaseAuth(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

function currentActorEmail(explicit?: string): string {
  return (
    explicit?.trim() ||
    auth.currentUser?.email?.trim() ||
    'admin@coffeenadu.in'
  ).slice(0, 180);
}

async function syncViaAdminApi<T extends object>(
  path: string,
  method: 'GET' | 'POST' | 'PUT',
  body?: unknown
): Promise<T & { ok?: boolean; error?: string }> {
  const headers = await getAdmin2AuthHeaders(
    body !== undefined ? { 'Content-Type': 'application/json' } : {}
  );
  const resp = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    cache: 'no-store',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const rawText = await resp.text().catch(() => '');
  const parsed = parseApiJsonResponse<T>(resp.status, resp.headers.get('content-type'), rawText);
  if (!resp.ok || !parsed.ok) {
    throw new Error(parsed.error || `Managed contest request failed (${resp.status}).`);
  }
  return parsed;
}

async function writeContestAuditLog(opts: {
  action: string;
  targetId: string;
  targetTitle: string;
  details: string;
  competitionMonth?: string;
  actorEmail: string;
}): Promise<void> {
  if (!canWriteDirectlyWithFirebaseAuth()) return;
  try {
    const verified = await ensureFreshVerifiedToken(auth.currentUser);
    if (!verified) return;
    const id = toSafeContestId(`mcalog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, 'mcalog');
    await setDoc(doc(db, 'contestAuditLogs', id), {
      id,
      competitionMonth: (opts.competitionMonth || 'managed').slice(0, 64),
      action: opts.action.slice(0, 100),
      actorEmail: opts.actorEmail.slice(0, 180),
      targetId: opts.targetId.slice(0, 160),
      targetTitle: opts.targetTitle.slice(0, 260),
      details: opts.details.slice(0, 1200),
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-fatal audit write
  }
}

function dispatchContestUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('coffeenadu:managed-contests-updated'));
    window.dispatchEvent(new CustomEvent('coffeenadu:data-mutated'));
  }
}

async function syncActiveManagedContestToPrimaryPeriod(contest: ManagedContestRecord): Promise<void> {
  if (contest.status !== 'active') return;
  const startMs = Date.parse(contest.startDateIso);
  const endMs = Date.parse(contest.endDateIso);
  const diffDays =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, Math.min(365, Math.round((endMs - startMs) / 86_400_000)))
      : 7;
  try {
    await openNextAdminContestMonth({
      monthKey: contest.linkedMonthKey || contest.id,
      startDateIso: contest.startDateIso,
      durationDays: diffDays,
    });
  } catch {
    // Non-fatal if primary period endpoint is unreachable
  }
}

export async function fetchPublicManagedContests(): Promise<ManagedContestRecord[]> {
  try {
    const q = query(
      collection(db, 'contests'),
      where('status', 'in', ['active', 'upcoming', 'ended']),
      limit(50)
    );
    const snap = await getDocs(q);
    const list = sortManagedContests(
      snap.docs.map((d) => decodeManagedContestRecord(d.data() as Record<string, unknown>))
    );
    writeCachedContests(PUBLIC_CACHE_KEY, list);
    return list;
  } catch {
    const resp = await fetch('/api/public/managed-contests', { cache: 'no-store' });
    const raw = await resp.text().catch(() => '');
    const parsed = parseApiJsonResponse<{ contests?: Record<string, unknown>[] }>(
      resp.status,
      resp.headers.get('content-type'),
      raw
    );
    if (resp.ok && parsed.ok && Array.isArray(parsed.contests)) {
      const list = sortManagedContests(parsed.contests.map(decodeManagedContestRecord));
      writeCachedContests(PUBLIC_CACHE_KEY, list);
      return list;
    }
    return getCachedPublicManagedContests();
  }
}

type PublicManagedContestsListener = (state: {
  contests: ManagedContestRecord[];
  loading: boolean;
  error: string;
}) => void;

const PUBLIC_MANAGED_TEARDOWN_GRACE_MS = 15_000;
const publicManagedSubscribers = new Set<PublicManagedContestsListener>();
let publicManagedUnsub: Unsubscribe | null = null;
let publicManagedGraceTimer: ReturnType<typeof setTimeout> | null = null;
let publicManagedLatestState: {
  contests: ManagedContestRecord[];
  loading: boolean;
  error: string;
} | null = null;

function emitPublicManagedState(next: {
  contests: ManagedContestRecord[];
  loading: boolean;
  error: string;
}): void {
  publicManagedLatestState = next;
  for (const sub of publicManagedSubscribers) {
    try {
      sub(next);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeToPublicManagedContests(
  listener: PublicManagedContestsListener
): () => void {
  const cached = getCachedPublicManagedContests();
  const initialState =
    publicManagedLatestState && publicManagedLatestState.contests.length >= cached.length
      ? publicManagedLatestState
      : {
          contests: cached,
          loading: cached.length === 0,
          error: '',
        };
  listener(initialState);

  if (typeof window === 'undefined') {
    return () => {};
  }

  publicManagedSubscribers.add(listener);
  if (publicManagedGraceTimer !== null) {
    clearTimeout(publicManagedGraceTimer);
    publicManagedGraceTimer = null;
  }

  if (!publicManagedUnsub) {
    const q = query(
      collection(db, 'contests'),
      where('status', 'in', ['active', 'upcoming', 'ended']),
      limit(50)
    );

    publicManagedUnsub = onSnapshot(
      q,
      (snap) => {
        clearFirestoreQuotaExceeded();
        const list = sortManagedContests(
          snap.docs.map((d) => decodeManagedContestRecord(d.data() as Record<string, unknown>))
        );
        writeCachedContests(PUBLIC_CACHE_KEY, list);
        emitPublicManagedState({ contests: list, loading: false, error: '' });
      },
      async (err) => {
        if (isFirestoreQuotaError(err)) {
          markFirestoreQuotaExceeded(err);
        }
        try {
          const list = await fetchPublicManagedContests();
          emitPublicManagedState({ contests: list, loading: false, error: '' });
        } catch (fallbackErr) {
          emitPublicManagedState({
            contests: getCachedPublicManagedContests(),
            loading: false,
            error: formatReadableFirestoreError(fallbackErr),
          });
        }
      }
    );
  }

  return () => {
    publicManagedSubscribers.delete(listener);
    if (publicManagedSubscribers.size === 0 && publicManagedUnsub) {
      if (publicManagedGraceTimer !== null) {
        clearTimeout(publicManagedGraceTimer);
      }
      publicManagedGraceTimer = setTimeout(() => {
        publicManagedGraceTimer = null;
        if (publicManagedSubscribers.size === 0 && publicManagedUnsub) {
          publicManagedUnsub();
          publicManagedUnsub = null;
        }
      }, PUBLIC_MANAGED_TEARDOWN_GRACE_MS);
    }
  };
}

export function subscribeToAdminManagedContests(
  listener: (state: {
    contests: ManagedContestRecord[];
    loading: boolean;
    error: string;
  }) => void
): () => void {
  const cached = getCachedAdminManagedContests();
  listener({
    contests: cached,
    loading: cached.length === 0,
    error: '',
  });

  if (typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let unsub: Unsubscribe | null = null;

  const isBootstrapped = Boolean(
    auth.currentUser?.emailVerified && isAdminOwnerEmail(auth.currentUser.email)
  );

  const loadFromApiFallback = async () => {
    try {
      const res = await syncViaAdminApi<{ contests: Record<string, unknown>[] }>(
        '/api/admin2/managed-contests',
        'GET'
      );
      if (disposed) return;
      const list = sortManagedContests((res.contests || []).map(decodeManagedContestRecord));
      writeCachedContests(ADMIN_CACHE_KEY, list);
      listener({ contests: list, loading: false, error: '' });
    } catch (err) {
      if (disposed) return;
      listener({
        contests: getCachedAdminManagedContests(),
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to load contests.',
      });
    }
  };

  if (isBootstrapped) {
    unsub = onSnapshot(
      collection(db, 'contests'),
      (snap) => {
        if (disposed) return;
        const list = sortManagedContests(
          snap.docs.map((d) => decodeManagedContestRecord(d.data() as Record<string, unknown>))
        );
        writeCachedContests(ADMIN_CACHE_KEY, list);
        listener({ contests: list, loading: false, error: '' });
      },
      () => {
        void loadFromApiFallback();
      }
    );
  } else {
    void loadFromApiFallback();
  }

  const onLocalMutated = () => {
    if (!isBootstrapped) {
      void loadFromApiFallback();
    }
  };
  window.addEventListener('coffeenadu:managed-contests-updated', onLocalMutated);

  return () => {
    disposed = true;
    if (unsub) unsub();
    window.removeEventListener('coffeenadu:managed-contests-updated', onLocalMutated);
  };
}

export function subscribeToManagedContestEntries(
  contestId: string,
  isAdminMode: boolean,
  listener: (entries: ManagedContestEntry[]) => void
): () => void {
  if (!contestId || typeof window === 'undefined') {
    listener([]);
    return () => {};
  }
  const colRef = collection(db, 'contests', contestId, 'entries');
  const q = isAdminMode ? colRef : query(colRef, where('status', '==', 'approved'));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => decodeManagedContestEntry(d.data() as Record<string, unknown>))
        .sort((a, b) => {
          if (b.points !== a.points) return b.points - a.points;
          if (b.viewsCount !== a.viewsCount) return b.viewsCount - a.viewsCount;
          return (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0);
        });
      listener(items);
    },
    () => {
      listener([]);
    }
  );
}

export async function fetchAdminContestContacts(
  contestId: string
): Promise<ManagedContestParticipantContact[]> {
  if (!(await checkIsAuthorizedAdmin(auth.currentUser))) {
    return [];
  }
  try {
    const q = query(collection(db, 'contestContacts'), where('contestId', '==', contestId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ManagedContestParticipantContact);
  } catch {
    return [];
  }
}

async function saveContestDocument(record: ManagedContestRecord): Promise<ManagedContestRecord> {
  const sanitized = sanitizeManagedContestForFirestore(record);
  const decoded = decodeManagedContestRecord(sanitized);
  if (canWriteDirectlyWithFirebaseAuth() && (await checkIsAuthorizedAdmin(auth.currentUser))) {
    try {
      await setDoc(doc(db, 'contests', decoded.id), sanitized);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `contests/${decoded.id}`);
    }
  } else {
    await syncViaAdminApi<{ contest: Record<string, unknown> }>(
      `/api/admin2/managed-contests/${encodeURIComponent(decoded.id)}`,
      'PUT',
      { contest: decoded }
    );
  }
  const existingCache = getCachedAdminManagedContests();
  const nextCache = sortManagedContests([
    decoded,
    ...existingCache.filter((c) => c.id !== decoded.id),
  ]);
  writeCachedContests(ADMIN_CACHE_KEY, nextCache);
  dispatchContestUpdated();
  return decoded;
}

/**
 * Ensures the existing ₹1,500 contest has a corresponding managed contest record
 * so the admin can immediately manage & end it safely without creating duplicate records.
 */
export async function ensureLegacyMonthlyContestSeeded(opts: {
  selectedMonth?: ContestMonthRecord | null;
  submissionCount?: number;
  participantCount?: number;
  actorEmail?: string;
}): Promise<ManagedContestRecord | null> {
  const actor = currentActorEmail(opts.actorEmail);
  try {
    const primarySnap = await getDoc(doc(db, 'contests', 'contest_monthly_1500_primary'));
    if (primarySnap.exists()) {
      return decodeManagedContestRecord(primarySnap.data() as Record<string, unknown>);
    }

    const existingSnap = await getDoc(doc(db, 'contests', DEFAULT_LEGACY_MONTHLY_CONTEST_ID));
    if (existingSnap.exists()) {
      const existing = decodeManagedContestRecord(
        existingSnap.data() as Record<string, unknown>
      );
      const nextSubs = Math.max(existing.submissionCount, opts.submissionCount ?? 0);
      const nextParts = Math.max(existing.participantCount, opts.participantCount ?? 0);
      if (
        (nextSubs !== existing.submissionCount || nextParts !== existing.participantCount) &&
        canWriteDirectlyWithFirebaseAuth()
      ) {
        const synced = await saveContestDocument({
          ...existing,
          submissionCount: nextSubs,
          participantCount: nextParts,
          linkedMonthKey: opts.selectedMonth?.monthKey || existing.linkedMonthKey,
          updatedAt: new Date().toISOString(),
          updatedBy: actor,
        });
        return synced;
      }
      return existing;
    }

    const cachedContests = getCachedAdminManagedContests();
    if (cachedContests.length > 0) {
      return cachedContests[0];
    }

    const seed = buildLegacyMonthlyContestSeed({
      ...opts,
      actorEmail: actor,
    });
    if (canWriteDirectlyWithFirebaseAuth()) {
      return await saveContestDocument(seed);
    }
    try {
      return await saveContestDocument(seed);
    } catch {
      return seed;
    }
  } catch {
    return buildLegacyMonthlyContestSeed({ ...opts, actorEmail: actor });
  }
}

export async function createNewManagedContest(
  input: ManagedContestCreateInput,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(actorEmail);
  if (canWriteDirectlyWithFirebaseAuth()) {
    const created = buildManagedContestFromCreateInput(input, actor);
    const saved = await saveContestDocument(created);
    await writeContestAuditLog({
      action: 'managed_contest_created',
      targetId: saved.id,
      targetTitle: saved.name,
      details: `Created contest (${saved.category}, ₹${saved.totalPrizeAmount}, status=${saved.status})`,
      competitionMonth: saved.linkedMonthKey || saved.id,
      actorEmail: actor,
    });
    await syncActiveManagedContestToPrimaryPeriod(saved);
    return saved;
  }
  const res = await syncViaAdminApi<{ contest: Record<string, unknown> }>(
    '/api/admin2/managed-contests',
    'POST',
    input
  );
  const decoded = decodeManagedContestRecord(res.contest);
  await syncActiveManagedContestToPrimaryPeriod(decoded);
  dispatchContestUpdated();
  return decoded;
}

export async function updateManagedContestFields(
  contest: ManagedContestRecord,
  patch: Partial<ManagedContestRecord>,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(actorEmail);
  const nowIso = new Date().toISOString();
  const next: ManagedContestRecord = {
    ...contest,
    ...patch,
    id: contest.id,
    createdAt: contest.createdAt,
    createdBy: contest.createdBy,
    updatedAt: nowIso,
    updatedBy: actor,
  };
  const saved = await saveContestDocument(next);
  await writeContestAuditLog({
    action: 'managed_contest_updated',
    targetId: saved.id,
    targetTitle: saved.name,
    details: `Updated contest details (status=${saved.status}, budget=₹${saved.totalPrizeAmount})`,
    competitionMonth: saved.linkedMonthKey || 'managed',
    actorEmail: actor,
  });
  return saved;
}

/**
 * Atomically ends a contest, publishes its Kannada announcement (default or custom),
 * prevents duplicate ending, preserves all submissions & stats, and safely pauses legacy
 * ₹1,500 participation without modifying historical records.
 */
export async function endManagedContestAtomic(opts: {
  contest: ManagedContestRecord;
  announcement: string;
  winners?: ManagedContestWinner[];
  publishWinnersNow?: boolean;
  actorEmail?: string;
}): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(opts.actorEmail);
  const finalAnnouncement =
    opts.announcement.trim() || DEFAULT_KANNADA_END_ANNOUNCEMENT;
  const nowIso = new Date().toISOString();

  let endedContest: ManagedContestRecord;

  if (canWriteDirectlyWithFirebaseAuth() && (await checkIsAuthorizedAdmin(auth.currentUser))) {
    const contestRef = doc(db, 'contests', opts.contest.id);
    try {
      endedContest = await runTransaction(db, async (tx) => {
        const snap = await tx.get(contestRef);
        const base = snap.exists()
          ? decodeManagedContestRecord(snap.data() as Record<string, unknown>)
          : opts.contest;

        if (base.status === 'ended' || base.status === 'archived') {
          throw new Error(
            'ಈ ಸ್ಪರ್ಧೆ ಈಗಾಗಲೇ ಮುಕ್ತಾಯಗೊಂಡಿದೆ (This contest has already ended — duplicate end prevented).'
          );
        }

        const nextWinners =
          opts.winners && opts.winners.length > 0
            ? sanitizeManagedWinners(opts.winners)
            : base.winners;
        const shouldPublishWinners =
          Boolean(opts.publishWinnersNow) && nextWinners.length > 0;

        const nextAnnouncements: ManagedContestAnnouncement[] = sanitizeManagedAnnouncements([
          {
            id: `end-ann-${Date.now().toString(36)}`,
            title: 'ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯ ಪ್ರಕಟಣೆ',
            message: finalAnnouncement,
            kind: 'end',
            publishedAt: nowIso,
            publishedBy: actor,
            active: true,
          },
          ...base.announcements,
        ]);

        const updated: ManagedContestRecord = {
          ...base,
          status: 'ended',
          endAnnouncement: finalAnnouncement,
          showEndAnnouncement: true,
          announcements: nextAnnouncements,
          winners: nextWinners,
          winnersPublished: shouldPublishWinners ? true : base.winnersPublished,
          winnersPublishedAt: shouldPublishWinners
            ? base.winnersPublishedAt || nowIso
            : base.winnersPublishedAt,
          endedAt: nowIso,
          endedBy: actor,
          updatedAt: nowIso,
          updatedBy: actor,
        };

        tx.set(contestRef, sanitizeManagedContestForFirestore(updated));
        return updated;
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('already ended') || err.message.includes('ಈ ಸ್ಪರ್ಧೆ ಈಗಾಗಲೇ'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, `contests/${opts.contest.id}`);
    }
  } else {
    const res = await syncViaAdminApi<{ contest: Record<string, unknown> }>(
      `/api/admin2/managed-contests/${encodeURIComponent(opts.contest.id)}/end`,
      'POST',
      {
        announcement: finalAnnouncement,
        winners: opts.winners,
        publishWinners: opts.publishWinnersNow,
      }
    );
    endedContest = decodeManagedContestRecord(res.contest);
  }

  // Safely pause legacy ₹1,500 monthly contest participation without erasing any entries/leaderboard
  if (endedContest.isLegacyMonthlyContest && endedContest.linkedMonthKey) {
    try {
      await toggleAdminContestParticipation(endedContest.linkedMonthKey, false);
    } catch {
      // Non-fatal if legacy endpoint is offline
    }
    try {
      await updateAdminContestContent({
        showAnnouncementBanner: true,
        announcementBannerKn: finalAnnouncement,
      });
    } catch {
      // Non-fatal
    }
  }

  await writeContestAuditLog({
    action: 'managed_contest_ended',
    targetId: endedContest.id,
    targetTitle: endedContest.name,
    details: `Contest marked ENDED. Announcement published (${finalAnnouncement.slice(0, 120)}...). Preserved ${endedContest.submissionCount} submissions.`,
    competitionMonth: endedContest.linkedMonthKey || 'managed',
    actorEmail: actor,
  });

  const existingCache = getCachedAdminManagedContests();
  writeCachedContests(
    ADMIN_CACHE_KEY,
    sortManagedContests([
      endedContest,
      ...existingCache.filter((c) => c.id !== endedContest.id),
    ])
  );
  dispatchContestUpdated();
  return endedContest;
}

export async function activateManagedContest(
  contest: ManagedContestRecord,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const saved = await updateManagedContestFields(
    contest,
    { status: 'active', showEndAnnouncement: false },
    actorEmail
  );
  if (contest.isLegacyMonthlyContest && contest.linkedMonthKey) {
    try {
      await toggleAdminContestParticipation(contest.linkedMonthKey, true);
    } catch {
      // Non-fatal
    }
  } else {
    await syncActiveManagedContestToPrimaryPeriod(saved);
  }
  return saved;
}

export async function deactivateManagedContest(
  contest: ManagedContestRecord,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const saved = await updateManagedContestFields(contest, { status: 'draft' }, actorEmail);
  if (contest.isLegacyMonthlyContest && contest.linkedMonthKey) {
    try {
      await toggleAdminContestParticipation(contest.linkedMonthKey, false);
    } catch {
      // Non-fatal
    }
  }
  return saved;
}

export async function archiveManagedContest(
  contest: ManagedContestRecord,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(actorEmail);
  const nowIso = new Date().toISOString();
  return updateManagedContestFields(
    contest,
    {
      status: 'archived',
      archivedAt: nowIso,
      archivedBy: actor,
    },
    actor
  );
}

export async function saveAndPublishManagedWinners(opts: {
  contest: ManagedContestRecord;
  winners: ManagedContestWinner[];
  publishNow: boolean;
  actorEmail?: string;
}): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(opts.actorEmail);
  const nowIso = new Date().toISOString();
  const sanitizedWinners = sanitizeManagedWinners(opts.winners).map((w) => ({
    ...w,
    publishedAt: opts.publishNow ? w.publishedAt || nowIso : w.publishedAt,
  }));

  const saved = await updateManagedContestFields(
    opts.contest,
    {
      winners: sanitizedWinners,
      winnersPublished: opts.publishNow,
      winnersPublishedAt: opts.publishNow ? nowIso : opts.contest.winnersPublishedAt,
    },
    actor
  );

  await writeContestAuditLog({
    action: opts.publishNow ? 'managed_winners_published' : 'managed_winners_saved',
    targetId: saved.id,
    targetTitle: saved.name,
    details: `${opts.publishNow ? 'Published' : 'Saved draft'} ${sanitizedWinners.length} winners manually selected by admin.`,
    competitionMonth: saved.linkedMonthKey || 'managed',
    actorEmail: actor,
  });

  return saved;
}

export async function publishManagedAnnouncement(opts: {
  contest: ManagedContestRecord;
  title?: string;
  message: string;
  kind?: ManagedContestAnnouncement['kind'];
  actorEmail?: string;
}): Promise<ManagedContestRecord> {
  const actor = currentActorEmail(opts.actorEmail);
  const nowIso = new Date().toISOString();
  const newAnn: ManagedContestAnnouncement = {
    id: `ann-${Date.now().toString(36)}`,
    title: opts.title?.trim() || undefined,
    message: opts.message.trim(),
    kind: opts.kind || 'general',
    publishedAt: nowIso,
    publishedBy: actor,
    active: true,
  };
  const nextAnnouncements = sanitizeManagedAnnouncements([newAnn, ...opts.contest.announcements]);
  return updateManagedContestFields(
    opts.contest,
    {
      customAnnouncement: opts.kind === 'end' ? opts.contest.customAnnouncement : opts.message.trim(),
      endAnnouncement: opts.kind === 'end' ? opts.message.trim() : opts.contest.endAnnouncement,
      showEndAnnouncement: opts.kind === 'end' ? true : opts.contest.showEndAnnouncement,
      announcements: nextAnnouncements,
    },
    actor
  );
}

export async function toggleManagedAnnouncementActive(
  contest: ManagedContestRecord,
  announcementId: string,
  actorEmail?: string
): Promise<ManagedContestRecord> {
  const updated = contest.announcements.map((a) =>
    a.id === announcementId ? { ...a, active: !a.active } : a
  );
  return updateManagedContestFields(contest, { announcements: updated }, actorEmail);
}

export async function updateManagedContestEntryStatus(opts: {
  contestId: string;
  entry: ManagedContestEntry;
  patch: Partial<Pick<ManagedContestEntry, 'status' | 'disqualificationReason' | 'viewsCount' | 'points'>>;
}): Promise<void> {
  if (!canWriteDirectlyWithFirebaseAuth() || !(await checkIsAuthorizedAdmin(auth.currentUser))) {
    throw new Error('Firebase Admin sign-in is required to moderate custom contest entries.');
  }
  const updated: ManagedContestEntry = {
    ...opts.entry,
    ...opts.patch,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(
      doc(db, 'contests', opts.contestId, 'entries', opts.entry.id),
      sanitizeManagedContestEntryForFirestore(updated)
    );
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `contests/${opts.contestId}/entries/${opts.entry.id}`
    );
  }
}

export async function submitCustomManagedContestEntry(
  contestId: string,
  payload: {
    contributorName: string;
    title: string;
    summary: string;
    location: string;
    articleUrl?: string;
    imageUrl?: string;
    contactPhone?: string;
    contactEmail?: string;
    contributorUserId?: string;
  }
): Promise<ManagedContestEntry> {
  const resp = await fetch(`/api/public/managed-contests/${encodeURIComponent(contestId)}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const raw = await resp.text().catch(() => '');
  const parsed = parseApiJsonResponse<{ entry?: Record<string, unknown> }>(
    resp.status,
    resp.headers.get('content-type'),
    raw
  );
  if (!resp.ok || !parsed.ok || !parsed.entry) {
    throw new Error(parsed.error || 'ಸ್ಪರ್ಧಾ ಪ್ರವೇಶವನ್ನು ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.');
  }
  dispatchContestUpdated();
  return decodeManagedContestEntry(parsed.entry);
}
