import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  clearFirestoreQuotaExceeded,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from './firestoreOptimizer';
import type { Advertisement } from '../types/ads';
import type { CommunityPostRecord, PublicCommunityPost } from '../types/community';
import type {
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestPublicOverview,
  PublicContestEntry,
} from '../types/contest';
import type { PlatformListing } from '../types/platform';
import {
  buildContestPublicOverviewFromState,
  reconcileOrphanedContestPosts,
} from '../utils/contestHelpers';
import {
  decodeAdFromFirestoreDoc,
  decodeContestEntryFromFirestoreDoc,
  decodeContestMonthFromFirestoreDoc,
  decodePlatformListingFromFirestoreDoc,
  sanitizeCommunityPendingUserForFirestore,
  sanitizeCommunityPostForFirestore,
  sanitizeContestEntryForFirestore,
  toFirestoreSafeId,
  type PlatformConfigPayload,
} from '../utils/firebaseDomainSync';

export interface LiveContestUpdatePayload {
  overview: ContestPublicOverview;
  versionUpdatedAt: string;
}

const LISTENER_TEARDOWN_GRACE_MS = 15_000;

function toPublicCommunityPost(post: CommunityPostRecord): PublicCommunityPost {
  return {
    id: post.id,
    slug: post.slug,
    authorName: post.authorName,
    title: post.title,
    category: post.category,
    description: post.description,
    location: post.location,
    price: post.price,
    optionalPublicContact: post.optionalPublicContact,
    photos: Array.isArray(post.photos) ? post.photos : [],
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    viewsCount: Number(post.viewsCount) || 0,
    sharesCount: Number(post.sharesCount) || 0,
  };
}

// =============================================================================
// SHARED MULTIPLEXED FIRESTORE LIVE HUB (Eliminates duplicate collection reads)
// =============================================================================

interface OverviewSubEntry {
  onUpdate: (payload: LiveContestUpdatePayload) => void;
  requestedPeriod?: string;
}

const overviewSubs = new Set<OverviewSubEntry>();
const communityPostsSubs = new Set<(posts: PublicCommunityPost[]) => void>();

let coreFeedGraceTimer: ReturnType<typeof setTimeout> | null = null;
let coreFeedUnsubs: Unsubscribe[] = [];
let monthsGraceTimer: ReturnType<typeof setTimeout> | null = null;
let monthsUnsub: Unsubscribe | null = null;

let sharedGotConfig = false;
let sharedGotMonths = false;
let sharedGotEntries = false;
let sharedGotPosts = false;
let sharedActiveMonthKey: string | undefined;
let sharedContentConfig: ContestEditableContent | null = null;
let sharedVersionUpdatedAt = '';
let sharedMonths: ContestMonthRecord[] = [];
let sharedEntries: ContestEntryRecord[] = [];
let sharedPosts: CommunityPostRecord[] = [];
let sharedOverviewSawData = false;
let sharedPostsSawNonEmpty = false;

function buildAndEmitCommunityPosts(targetSub?: (posts: PublicCommunityPost[]) => void): void {
  if (!sharedGotPosts && !sharedGotEntries) return;
  if (communityPostsSubs.size === 0 && !targetSub) return;

  const combinedPosts = sharedPosts.map((p) => ({ ...p }));
  const clonedEntries = sharedEntries.map((e) => ({ ...e }));
  reconcileOrphanedContestPosts(combinedPosts, clonedEntries, sharedActiveMonthKey || '');
  const list = combinedPosts
    .filter((p) => p.status === 'published')
    .map((p) => toPublicCommunityPost(p))
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

  if (list.length === 0 && !sharedPostsSawNonEmpty) return;
  if (list.length > 0) sharedPostsSawNonEmpty = true;

  if (targetSub) {
    try {
      targetSub(list);
    } catch {
      // Ignore subscriber error
    }
    return;
  }

  for (const sub of communityPostsSubs) {
    try {
      sub(list);
    } catch {
      // Ignore subscriber error
    }
  }
}

function buildAndEmitContestOverview(targetSub?: OverviewSubEntry): void {
  if (!sharedGotConfig || !sharedGotMonths || !sharedGotEntries || !sharedGotPosts) return;
  if (sharedMonths.length === 0) return;
  if (overviewSubs.size === 0 && !targetSub) return;

  const hasData =
    sharedMonths.length > 0 ||
    sharedEntries.length > 0 ||
    sharedPosts.length > 0 ||
    Boolean(sharedActiveMonthKey) ||
    Boolean(sharedContentConfig);
  if (!hasData && !sharedOverviewSawData) return;
  sharedOverviewSawData = true;

  const targets = targetSub ? [targetSub] : Array.from(overviewSubs);
  const byPeriod = new Map<string, LiveContestUpdatePayload>();

  for (const sub of targets) {
    const pKey = sub.requestedPeriod || '__active__';
    let payload = byPeriod.get(pKey);
    if (!payload) {
      const overview = buildContestPublicOverviewFromState({
        months: sharedMonths,
        entries: sharedEntries,
        posts: sharedPosts,
        contentConfig: sharedContentConfig,
        activeMonthKey: sharedActiveMonthKey,
        requestedPeriod: sub.requestedPeriod,
      });
      payload = { overview, versionUpdatedAt: sharedVersionUpdatedAt };
      byPeriod.set(pKey, payload);
    }
    try {
      sub.onUpdate(payload);
    } catch {
      // Ignore subscriber error
    }
  }
}

function emitSharedCommunityAndContest(): void {
  buildAndEmitCommunityPosts();
  buildAndEmitContestOverview();
}

function ensureSharedCoreFeedStarted(): void {
  if (typeof window === 'undefined') return;
  if (coreFeedGraceTimer !== null) {
    clearTimeout(coreFeedGraceTimer);
    coreFeedGraceTimer = null;
  }
  if (coreFeedUnsubs.length > 0) return;

  try {
    coreFeedUnsubs.push(
      onSnapshot(
        doc(db, 'contestConfig', 'current'),
        (snap) => {
          sharedGotConfig = true;
          clearFirestoreQuotaExceeded();
          if (snap.exists()) {
            const data = snap.data() as {
              activeMonthKey?: string;
              contentConfig?: ContestEditableContent;
              updatedAt?: string;
            };
            sharedActiveMonthKey = data.activeMonthKey || sharedActiveMonthKey;
            sharedContentConfig = data.contentConfig || sharedContentConfig;
            sharedVersionUpdatedAt = String(data.updatedAt || sharedContentConfig?.updatedAt || '');
          }
          emitSharedCommunityAndContest();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          sharedGotConfig = true;
          emitSharedCommunityAndContest();
        }
      )
    );

    coreFeedUnsubs.push(
      onSnapshot(
        query(collection(db, 'contestEntries'), limit(400)),
        (snap) => {
          sharedGotEntries = true;
          clearFirestoreQuotaExceeded();
          sharedEntries = snap.docs.map((d) =>
            decodeContestEntryFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitSharedCommunityAndContest();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          sharedGotEntries = true;
          emitSharedCommunityAndContest();
        }
      )
    );

    coreFeedUnsubs.push(
      onSnapshot(
        query(collection(db, 'communityPosts'), where('status', '==', 'published'), limit(300)),
        (snap) => {
          sharedGotPosts = true;
          clearFirestoreQuotaExceeded();
          sharedPosts = snap.docs.map((d) => d.data() as CommunityPostRecord);
          emitSharedCommunityAndContest();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          sharedGotPosts = true;
          emitSharedCommunityAndContest();
        }
      )
    );
  } catch {
    // Non-fatal init error
  }
}

function ensureSharedContestMonthsStarted(): void {
  if (typeof window === 'undefined') return;
  if (monthsGraceTimer !== null) {
    clearTimeout(monthsGraceTimer);
    monthsGraceTimer = null;
  }
  if (monthsUnsub) return;

  try {
    monthsUnsub = onSnapshot(
      query(collection(db, 'contestMonths'), limit(50)),
      (snap) => {
        sharedGotMonths = true;
        clearFirestoreQuotaExceeded();
        sharedMonths = snap.docs.map((d) =>
          decodeContestMonthFromFirestoreDoc(d.data() as Record<string, unknown>)
        );
        buildAndEmitContestOverview();
      },
      (err) => {
        if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
        sharedGotMonths = true;
        buildAndEmitContestOverview();
      }
    );
  } catch {
    // Non-fatal init error
  }
}

function scheduleCoreFeedTeardownIfIdle(): void {
  if (communityPostsSubs.size > 0 || overviewSubs.size > 0) return;
  if (coreFeedGraceTimer !== null) clearTimeout(coreFeedGraceTimer);
  coreFeedGraceTimer = setTimeout(() => {
    coreFeedGraceTimer = null;
    if (communityPostsSubs.size === 0 && overviewSubs.size === 0 && coreFeedUnsubs.length > 0) {
      for (const unsub of coreFeedUnsubs) {
        try {
          unsub();
        } catch {
          // Ignore cleanup errors
        }
      }
      coreFeedUnsubs = [];
    }
  }, LISTENER_TEARDOWN_GRACE_MS);
}

function scheduleMonthsTeardownIfIdle(): void {
  if (overviewSubs.size > 0) return;
  if (monthsGraceTimer !== null) clearTimeout(monthsGraceTimer);
  monthsGraceTimer = setTimeout(() => {
    monthsGraceTimer = null;
    if (overviewSubs.size === 0 && monthsUnsub) {
      try {
        monthsUnsub();
      } catch {
        // Ignore cleanup errors
      }
      monthsUnsub = null;
    }
  }, LISTENER_TEARDOWN_GRACE_MS);
}

/**
 * Subscribes directly to Firebase Cloud Firestore (`contestConfig/current`, `contestMonths`,
 * `contestEntries`, and published `communityPosts`) via the shared listener hub so any admin timer update,
 * prize change, score update, or new contest submission reflects across all mounted views without
 * duplicating Firestore reads.
 */
export function subscribeToLiveContestOverview(
  onUpdate: (payload: LiveContestUpdatePayload) => void,
  requestedPeriod?: string
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const entry: OverviewSubEntry = { onUpdate, requestedPeriod };
  overviewSubs.add(entry);
  ensureSharedCoreFeedStarted();
  ensureSharedContestMonthsStarted();
  buildAndEmitContestOverview(entry);

  return () => {
    overviewSubs.delete(entry);
    scheduleMonthsTeardownIfIdle();
    scheduleCoreFeedTeardownIfIdle();
  };
}

/**
 * Subscribes to published community posts and contest entries via the shared listener hub
 * so contest news submissions always appear in the live feed for all users without duplicate reads.
 */
export function subscribeToLiveCommunityPosts(
  onPosts: (posts: PublicCommunityPost[]) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  communityPostsSubs.add(onPosts);
  ensureSharedCoreFeedStarted();
  buildAndEmitCommunityPosts(onPosts);

  return () => {
    communityPostsSubs.delete(onPosts);
    scheduleCoreFeedTeardownIfIdle();
  };
}

// Shared live ads hub
const liveAdsSubs = new Set<(ads: Advertisement[]) => void>();
let liveAdsUnsub: Unsubscribe | null = null;
let liveAdsGraceTimer: ReturnType<typeof setTimeout> | null = null;
let sharedLiveAds: Advertisement[] = [];
let liveAdsSawNonEmpty = false;

/**
 * Subscribes to active & approved advertisements directly from Firestore via shared listener.
 */
export function subscribeToLiveActiveAds(
  onAds: (ads: Advertisement[]) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  liveAdsSubs.add(onAds);
  if (liveAdsGraceTimer !== null) {
    clearTimeout(liveAdsGraceTimer);
    liveAdsGraceTimer = null;
  }
  if (sharedLiveAds.length > 0 || liveAdsSawNonEmpty) {
    try {
      onAds(sharedLiveAds);
    } catch {
      // Ignore callback error
    }
  }

  if (!liveAdsUnsub) {
    try {
      liveAdsUnsub = onSnapshot(
        query(
          collection(db, 'ads'),
          where('status', '==', 'active'),
          where('approvalStatus', '==', 'approved'),
          limit(60)
        ),
        (snap) => {
          clearFirestoreQuotaExceeded();
          const list = snap.docs
            .map((d) => decodeAdFromFirestoreDoc(d.data() as Record<string, unknown>))
            .filter((a): a is Advertisement => a !== null);
          if (list.length > 0 || liveAdsSawNonEmpty) {
            if (list.length > 0) liveAdsSawNonEmpty = true;
            sharedLiveAds = list;
            for (const sub of liveAdsSubs) {
              try {
                sub(list);
              } catch {
                // Ignore callback error
              }
            }
          }
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
        }
      );
    } catch {
      // Ignore init error
    }
  }

  return () => {
    liveAdsSubs.delete(onAds);
    if (liveAdsSubs.size === 0 && liveAdsUnsub) {
      if (liveAdsGraceTimer !== null) clearTimeout(liveAdsGraceTimer);
      liveAdsGraceTimer = setTimeout(() => {
        liveAdsGraceTimer = null;
        if (liveAdsSubs.size === 0 && liveAdsUnsub) {
          try {
            liveAdsUnsub();
          } catch {
            // Ignore cleanup error
          }
          liveAdsUnsub = null;
        }
      }, LISTENER_TEARDOWN_GRACE_MS);
    }
  };
}

// Shared platform state hub
const livePlatformSubs = new Set<
  (data: { config: PlatformConfigPayload | null; listings: PlatformListing[] }) => void
>();
let livePlatformUnsubs: Unsubscribe[] = [];
let livePlatformGraceTimer: ReturnType<typeof setTimeout> | null = null;
let gotPlatformConfig = false;
let gotPlatformListings = false;
let sharedPlatformConfig: PlatformConfigPayload | null = null;
let sharedPlatformListings: PlatformListing[] = [];
let sharedPlatformSawData = false;

function emitPlatformState(
  targetSub?: (data: { config: PlatformConfigPayload | null; listings: PlatformListing[] }) => void
): void {
  if (!gotPlatformConfig || !gotPlatformListings) return;
  if (!sharedPlatformConfig && sharedPlatformListings.length === 0 && !sharedPlatformSawData) return;
  sharedPlatformSawData = true;
  const payload = { config: sharedPlatformConfig, listings: sharedPlatformListings };
  if (targetSub) {
    try {
      targetSub(payload);
    } catch {
      // Ignore callback error
    }
    return;
  }
  for (const sub of livePlatformSubs) {
    try {
      sub(payload);
    } catch {
      // Ignore callback error
    }
  }
}

/**
 * Subscribes to platform config and approved directory listings directly from Firestore via shared listener.
 */
export function subscribeToLivePlatformState(
  onUpdate: (data: { config: PlatformConfigPayload | null; listings: PlatformListing[] }) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  livePlatformSubs.add(onUpdate);
  if (livePlatformGraceTimer !== null) {
    clearTimeout(livePlatformGraceTimer);
    livePlatformGraceTimer = null;
  }
  emitPlatformState(onUpdate);

  if (livePlatformUnsubs.length === 0) {
    try {
      livePlatformUnsubs.push(
        onSnapshot(
          doc(db, 'platformConfig', 'main'),
          (snap) => {
            gotPlatformConfig = true;
            clearFirestoreQuotaExceeded();
            if (snap.exists()) {
              const raw = snap.data() as { payload?: PlatformConfigPayload };
              sharedPlatformConfig = raw.payload || null;
            }
            emitPlatformState();
          },
          (err) => {
            if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
            gotPlatformConfig = true;
          }
        )
      );
      livePlatformUnsubs.push(
        onSnapshot(
          query(collection(db, 'platformListings'), where('status', '==', 'approved'), limit(200)),
          (snap) => {
            gotPlatformListings = true;
            clearFirestoreQuotaExceeded();
            sharedPlatformListings = snap.docs
              .map((d) => decodePlatformListingFromFirestoreDoc(d.data() as Record<string, unknown>))
              .filter((l): l is PlatformListing => l !== null);
            emitPlatformState();
          },
          (err) => {
            if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
            gotPlatformListings = true;
          }
        )
      );
    } catch {
      // Ignore init error
    }
  }

  return () => {
    livePlatformSubs.delete(onUpdate);
    if (livePlatformSubs.size === 0 && livePlatformUnsubs.length > 0) {
      if (livePlatformGraceTimer !== null) clearTimeout(livePlatformGraceTimer);
      livePlatformGraceTimer = setTimeout(() => {
        livePlatformGraceTimer = null;
        if (livePlatformSubs.size === 0 && livePlatformUnsubs.length > 0) {
          for (const unsub of livePlatformUnsubs) {
            try {
              unsub();
            } catch {
              // Ignore cleanup errors
            }
          }
          livePlatformUnsubs = [];
        }
      }, LISTENER_TEARDOWN_GRACE_MS);
    }
  };
}

/**
 * Belt-and-suspenders client Firestore writeBatch fallback when an edge/backend worker
 * reports `firestoreSynced !== true` during initial citizen submission.
 * Strictly obeys zero-score public `allow create` constraints in `firestore.rules`.
 */
export async function ensureContestSubmissionInFirestoreClient(
  post: PublicCommunityPost,
  entry: PublicContestEntry,
  options?: { authorUserId?: string; contributorName?: string; mobileNumber?: string }
): Promise<boolean> {
  if (typeof window === 'undefined' || !post?.id || !entry?.id) return false;
  try {
    const safePostId = toFirestoreSafeId(post.id, 'cpost');
    const safeEntryId = toFirestoreSafeId(entry.id, 'centry');
    const safeUserId = toFirestoreSafeId(
      options?.authorUserId || `cuser_${safePostId}`,
      'cuser'
    );
    const nowIso = new Date().toISOString();

    const postDoc = sanitizeCommunityPostForFirestore({
      id: safePostId,
      slug: post.slug || safePostId,
      authorUserId: safeUserId,
      authorName: post.authorName || options?.contributorName || 'Citizen Reporter',
      title: post.title,
      category: post.category || 'monthly-news-contest',
      description: post.description || post.title,
      location: post.location || 'ಕೊಪ್ಪ',
      price: post.price,
      optionalPublicContact: post.optionalPublicContact,
      photos: Array.isArray(post.photos) ? post.photos : [],
      status: 'published',
      createdAt: post.createdAt || nowIso,
      updatedAt: post.updatedAt || post.createdAt || nowIso,
      viewsCount: 0,
      sharesCount: 0,
    });

    const entryDoc = sanitizeContestEntryForFirestore({
      id: safeEntryId,
      postId: safePostId,
      slug: entry.slug || post.slug || safePostId,
      competitionMonth: entry.competitionMonth,
      contributorUserId: safeUserId,
      contributorName: entry.contributorName || post.authorName || 'Citizen Reporter',
      title: entry.title || post.title,
      summary: entry.summary || post.description?.slice(0, 220) || '',
      location: entry.location || post.location || 'ಕೊಪ್ಪ',
      thumbnailUrl: entry.thumbnailUrl,
      publishedAt: entry.publishedAt || post.createdAt || nowIso,
      eligibility: 'eligible',
      totalPageViews: 0,
      eligibleViews: 0,
      genuineEligibleViews: 0,
      manualScoreAdjustment: 0,
      competitionDisplayScore: 0,
      suspiciousBlockedViews: 0,
      suspiciousFlagged: false,
      createdAt: entry.publishedAt || nowIso,
      updatedAt: entry.publishedAt || nowIso,
    });

    const batch = writeBatch(db);
    batch.set(doc(db, 'communityPosts', safePostId), postDoc);
    batch.set(doc(db, 'contestEntries', safeEntryId), entryDoc);

    const digits = (options?.mobileNumber || '').replace(/\D/g, '');
    if (digits.length >= 10) {
      const contactDocId = toFirestoreSafeId(`cpuser_${safeEntryId}`, 'cpuser');
      batch.set(
        doc(db, 'communityPendingUsers', contactDocId),
        sanitizeCommunityPendingUserForFirestore(
          {
            id: safeUserId,
            fullName: entry.contributorName || options?.contributorName || 'Citizen Reporter',
            mobileNumber: digits.slice(-10),
            registeredAt: nowIso,
            lastActiveAt: nowIso,
            status: 'active',
          },
          contactDocId
        )
      );
    }

    await batch.commit();
    return true;
  } catch (err) {
    if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
    return false;
  }
}

export async function ensureCommunityPostInFirestoreClient(
  post: PublicCommunityPost,
  options?: { authorUserId?: string }
): Promise<boolean> {
  if (typeof window === 'undefined' || !post?.id) return false;
  try {
    const safePostId = toFirestoreSafeId(post.id, 'cpost');
    const safeUserId = toFirestoreSafeId(
      options?.authorUserId || `cuser_${safePostId}`,
      'cuser'
    );
    const nowIso = new Date().toISOString();
    const postDoc = sanitizeCommunityPostForFirestore({
      id: safePostId,
      slug: post.slug || safePostId,
      authorUserId: safeUserId,
      authorName: post.authorName || 'Citizen Reporter',
      title: post.title || post.description?.slice(0, 60) || 'Community Update',
      category: post.category || 'local-updates',
      description: post.description || post.title || 'Community Update',
      location: post.location || 'ಕೊಪ್ಪ',
      price: post.price,
      optionalPublicContact: post.optionalPublicContact,
      photos: Array.isArray(post.photos) ? post.photos : [],
      status: 'published',
      createdAt: post.createdAt || nowIso,
      updatedAt: post.updatedAt || post.createdAt || nowIso,
      viewsCount: 0,
      sharesCount: 0,
    });
    const batch = writeBatch(db);
    batch.set(doc(db, 'communityPosts', safePostId), postDoc);
    await batch.commit();
    return true;
  } catch (err) {
    if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
    return false;
  }
}
