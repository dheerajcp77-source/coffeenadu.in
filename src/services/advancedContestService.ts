import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  checkIsAuthorizedAdmin,
  db,
  handleFirestoreError,
} from '../firebase';
import type {
  AdvancedContestRecord,
  CreateOrUpdateAdvancedContestInput,
  EndCurrentContestInput,
  PublicManagedContestDetailResponse,
  SaveAdvancedWinnersInput,
} from '../types/advancedContest';
import {
  decodeManagedContestFromFirestoreDoc,
  groupContestsByStatus,
  sanitizeManagedContestForFirestore,
  selectPublicDisplayContests,
  type GroupedManagedContests,
} from '../utils/advancedContestHelpers';
import { getAdmin2AuthHeaders } from './admin2Client';

const PUBLIC_CACHE_KEY = 'cn_managed_contests_public_v1';

export interface PublicManagedContestsSnapshot {
  contests: AdvancedContestRecord[];
  activeContests: AdvancedContestRecord[];
  upcomingContests: AdvancedContestRecord[];
  endedContests: AdvancedContestRecord[];
  primaryActiveContest: AdvancedContestRecord | null;
  primaryEndedWithAnnouncement: AdvancedContestRecord | null;
  isLegacyMonthlyEnded: boolean;
  source: 'cache' | 'api' | 'firestore';
}

export interface AdminManagedContestsResponse {
  ok: boolean;
  contests: AdvancedContestRecord[];
  grouped: GroupedManagedContests;
  defaultEndAnnouncementKn?: string;
  updatedAt?: string;
}

export interface AdminManagedContestMutationResponse {
  ok: boolean;
  contest?: AdvancedContestRecord;
  firestoreSynced?: boolean;
  firestoreError?: string;
  alreadyEnded?: boolean;
  error?: string;
}

export interface AdminManagedContestDeleteResponse {
  ok: boolean;
  deletedId?: string;
  deletedName?: string;
  firestoreSynced?: boolean;
  firestoreError?: string;
  error?: string;
}

function readPublicCache(): AdvancedContestRecord[] {
  try {
    const raw = window.localStorage.getItem(PUBLIC_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => decodeManagedContestFromFirestoreDoc(item as Record<string, unknown>))
      .filter((c): c is AdvancedContestRecord => Boolean(c));
  } catch {
    return [];
  }
}

function writePublicCache(contests: AdvancedContestRecord[]): void {
  try {
    window.localStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify(contests.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function removeIdFromPublicCache(contestId: string): void {
  try {
    const cached = readPublicCache();
    if (cached.length === 0) return;
    writePublicCache(cached.filter((c) => c.id !== contestId));
  } catch {
    // Ignore storage errors
  }
}

function toPublicSnapshot(
  contests: AdvancedContestRecord[],
  source: 'cache' | 'api' | 'firestore'
): PublicManagedContestsSnapshot {
  const sel = selectPublicDisplayContests(contests);
  return {
    contests: [...sel.activeContests, ...sel.upcomingContests, ...sel.endedContests],
    ...sel,
    source,
  };
}

/**
 * Fetch public managed contests once via the backend API (Express / Cloudflare Pages).
 */
export async function fetchPublicManagedContests(): Promise<PublicManagedContestsSnapshot> {
  try {
    const resp = await fetch('/api/public/managed-contests', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      contests?: Record<string, unknown>[];
    };
    if (resp.ok && data.ok && Array.isArray(data.contests)) {
      const decoded = data.contests
        .map((c) => decodeManagedContestFromFirestoreDoc(c))
        .filter((c): c is AdvancedContestRecord => Boolean(c));
      writePublicCache(decoded);
      return toPublicSnapshot(decoded, 'api');
    }
  } catch {
    // Fall back to local cache
  }
  return toPublicSnapshot(readPublicCache(), 'cache');
}

/**
 * Fetch individual contest details, rules, live participant rankings (for active),
 * or permanently frozen winners & views snapshot (for ended).
 */
export async function fetchPublicManagedContestDetail(
  contestId: string
): Promise<PublicManagedContestDetailResponse> {
  const resp = await fetch(`/api/public/managed-contests/${encodeURIComponent(contestId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as PublicManagedContestDetailResponse;
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || `Unable to load contest details (HTTP ${resp.status})`);
  }
  return data;
}

/**
 * Real-time subscriber for ALL website visitors.
 * - Immediately emits cached state (zero flicker).
 * - Fetches fresh `/api/public/managed-contests` and replaces state authoritatively
 *   so deleted/archived/draft contests are removed immediately.
 * - Attaches live Firestore `onSnapshot` on `/contests` filtered strictly to
 *   `status in ['active', 'upcoming', 'ended']`.
 */
export function subscribeToPublicManagedContests(
  onUpdate: (snapshot: PublicManagedContestsSnapshot) => void
): () => void {
  let disposed = false;
  let currentList: AdvancedContestRecord[] = readPublicCache();
  let unsubscribeFirestore: Unsubscribe | null = null;

  if (currentList.length > 0) {
    onUpdate(toPublicSnapshot(currentList, 'cache'));
  }

  // Parallel authoritative API fetch
  void fetchPublicManagedContests().then((apiSnap) => {
    if (disposed) return;
    currentList = apiSnap.contests;
    writePublicCache(currentList);
    onUpdate(toPublicSnapshot(currentList, 'api'));
  });

  // Live Firestore real-time subscription
  try {
    const q = query(
      collection(db, 'contests'),
      where('status', 'in', ['active', 'upcoming', 'ended']),
      limit(50)
    );
    unsubscribeFirestore = onSnapshot(
      q,
      (snap) => {
        if (disposed) return;
        const remote: AdvancedContestRecord[] = [];
        snap.forEach((docSnap) => {
          const decoded = decodeManagedContestFromFirestoreDoc({
            id: docSnap.id,
            ...(docSnap.data() as Record<string, unknown>),
          });
          if (decoded) remote.push(decoded);
        });
        if (remote.length > 0 || currentList.length > 0) {
          currentList = remote;
          writePublicCache(currentList);
          onUpdate(toPublicSnapshot(currentList, 'firestore'));
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'contests');
        } catch {
          // Structured error already logged; never break public visitors on offline/network hiccup
        }
      }
    );
  } catch {
    // Graceful fallback to API-only mode
  }

  // Listen for same-tab admin updates via custom window event for instant feedback
  const onLocalEvent = () => {
    void fetchPublicManagedContests().then((snap) => {
      if (disposed) return;
      currentList = snap.contests;
      writePublicCache(currentList);
      onUpdate(toPublicSnapshot(currentList, 'api'));
    });
  };
  window.addEventListener('coffeenadu:managed-contests-updated', onLocalEvent);

  return () => {
    disposed = true;
    if (unsubscribeFirestore) unsubscribeFirestore();
    window.removeEventListener('coffeenadu:managed-contests-updated', onLocalEvent);
  };
}

function notifyLocalManagedContestsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent('coffeenadu:managed-contests-updated'));
  } catch {
    // ignore
  }
}

/**
 * If an admin is signed into Firebase Auth with a verified owner/allowlisted email and the
 * server didn't have service-account credentials to mirror to Firestore, perform a direct
 * client-SDK write to `/contests/{id}` so all public `onSnapshot` clients update in real time.
 */
async function mirrorToFirestoreClientIfNeeded(
  contest: AdvancedContestRecord | undefined,
  alreadySynced?: boolean
): Promise<boolean> {
  if (!contest || alreadySynced) return Boolean(alreadySynced);
  try {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) return false;
    const isAdmin = await checkIsAuthorizedAdmin(user);
    if (!isAdmin) return false;
    const payload = sanitizeManagedContestForFirestore(contest);
    await setDoc(doc(db, 'contests', contest.id), payload);
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, `contests/${contest.id}`);
    } catch {
      // Logged cleanly; backend state is already persisted
    }
    return false;
  }
}

async function mirrorDeleteToFirestoreClientIfNeeded(
  contestId: string,
  alreadySynced?: boolean
): Promise<boolean> {
  if (!contestId || alreadySynced) return Boolean(alreadySynced);
  try {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) return false;
    const isAdmin = await checkIsAuthorizedAdmin(user);
    if (!isAdmin) return false;
    await deleteDoc(doc(db, 'contests', contestId));
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.DELETE, `contests/${contestId}`);
    } catch {
      // Logged cleanly
    }
    return false;
  }
}

async function parseJsonResp<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed with HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchAdminManagedContests(): Promise<AdminManagedContestsResponse> {
  const headers = await getAdmin2AuthHeaders();
  const resp = await fetch('/api/admin2/managed-contests', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = await parseJsonResp<AdminManagedContestsResponse>(resp);
  const contests = Array.isArray(data.contests) ? data.contests : [];
  return {
    ...data,
    contests,
    grouped: data.grouped || groupContestsByStatus(contests),
  };
}

export async function createAdminManagedContest(
  input: CreateOrUpdateAdvancedContestInput
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch('/api/admin2/managed-contests', {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function updateAdminManagedContest(
  contestId: string,
  patch: Partial<CreateOrUpdateAdvancedContestInput> & {
    endAnnouncementPublished?: boolean;
    winnersPublished?: boolean;
  }
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch(`/api/admin2/managed-contests/${encodeURIComponent(contestId)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function startAdminManagedContest(
  contestId: string
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch(`/api/admin2/managed-contests/${encodeURIComponent(contestId)}/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function endAdminManagedContest(
  contestId: string,
  input: EndCurrentContestInput
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch(`/api/admin2/managed-contests/${encodeURIComponent(contestId)}/end`, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function deleteAdminManagedContest(
  contestId: string
): Promise<AdminManagedContestDeleteResponse> {
  const headers = await getAdmin2AuthHeaders();
  const resp = await fetch(`/api/admin2/managed-contests/${encodeURIComponent(contestId)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await parseJsonResp<AdminManagedContestDeleteResponse>(resp);
  removeIdFromPublicCache(contestId);
  const synced = await mirrorDeleteToFirestoreClientIfNeeded(contestId, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function saveAdminManagedContestWinners(
  contestId: string,
  input: SaveAdvancedWinnersInput
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch(`/api/admin2/managed-contests/${encodeURIComponent(contestId)}/winners`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}

export async function updateAdminManagedContestAnnouncement(
  contestId: string,
  input: {
    customAnnouncement?: string;
    endAnnouncementKn?: string;
    endAnnouncementPublished?: boolean;
  }
): Promise<AdminManagedContestMutationResponse> {
  const headers = await getAdmin2AuthHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch(
    `/api/admin2/managed-contests/${encodeURIComponent(contestId)}/announcement`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(input),
    }
  );
  const data = await parseJsonResp<AdminManagedContestMutationResponse>(resp);
  const synced = await mirrorToFirestoreClientIfNeeded(data.contest, data.firestoreSynced);
  notifyLocalManagedContestsChanged();
  return { ...data, firestoreSynced: synced };
}
