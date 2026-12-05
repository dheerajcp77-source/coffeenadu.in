import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isFirestoreQuotaError, markFirestoreQuotaExceeded } from './firestoreOptimizer';
import type { Advertisement } from '../types/ads';
import type { CommunityPostRecord, PublicCommunityPost } from '../types/community';
import type {
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestPublicOverview,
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
  type PlatformConfigPayload,
} from '../utils/firebaseDomainSync';

export interface LiveContestUpdatePayload {
  overview: ContestPublicOverview;
  versionUpdatedAt: string;
}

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

/**
 * Subscribes directly to Firebase Cloud Firestore (`contestConfig/current`, `contestMonths`,
 * `contestEntries`, and published `communityPosts`) so any admin timer update, prize change,
 * score update, or new contest submission reflects in the browser in milliseconds.
 */
export function subscribeToLiveContestOverview(
  onUpdate: (payload: LiveContestUpdatePayload) => void,
  requestedPeriod?: string
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let gotConfig = false;
  let gotMonths = false;
  let gotEntries = false;
  let gotPosts = false;

  let activeMonthKey: string | undefined;
  let contentConfig: ContestEditableContent | null = null;
  let versionUpdatedAt = '';
  let months: ContestMonthRecord[] = [];
  let entries: ContestEntryRecord[] = [];
  let posts: CommunityPostRecord[] = [];
  let sawAnyData = false;

  const emitIfReady = () => {
    if (disposed || !gotConfig || !gotMonths || !gotEntries || !gotPosts) return;
    if (months.length === 0) return;
    const hasData =
      months.length > 0 ||
      entries.length > 0 ||
      posts.length > 0 ||
      Boolean(activeMonthKey) ||
      Boolean(contentConfig);
    if (!hasData && !sawAnyData) return;
    sawAnyData = true;
    const overview = buildContestPublicOverviewFromState({
      months,
      entries,
      posts,
      contentConfig,
      activeMonthKey,
      requestedPeriod,
    });
    onUpdate({ overview, versionUpdatedAt });
  };

  const unsubs: Unsubscribe[] = [];

  try {
    unsubs.push(
      onSnapshot(
        doc(db, 'contestConfig', 'current'),
        (snap) => {
          gotConfig = true;
          if (snap.exists()) {
            const data = snap.data() as {
              activeMonthKey?: string;
              contentConfig?: ContestEditableContent;
              updatedAt?: string;
            };
            activeMonthKey = data.activeMonthKey || activeMonthKey;
            contentConfig = data.contentConfig || contentConfig;
            versionUpdatedAt = String(data.updatedAt || contentConfig?.updatedAt || '');
          }
          emitIfReady();
        },
        () => {
          gotConfig = true;
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'contestMonths'), limit(50)),
        (snap) => {
          gotMonths = true;
          months = snap.docs.map((d) =>
            decodeContestMonthFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotMonths = true;
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'contestEntries'), limit(250)),
        (snap) => {
          gotEntries = true;
          entries = snap.docs.map((d) =>
            decodeContestEntryFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotEntries = true;
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'communityPosts'), where('status', '==', 'published'), limit(150)),
        (snap) => {
          gotPosts = true;
          posts = snap.docs.map((d) => d.data() as CommunityPostRecord);
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotPosts = true;
        }
      )
    );
  } catch {
    return () => {};
  }

  return () => {
    disposed = true;
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

/**
 * Subscribes to published community posts and contest entries directly from Firestore
 * so contest news submissions always appear in the live feed for all users.
 */
export function subscribeToLiveCommunityPosts(
  onPosts: (posts: PublicCommunityPost[]) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let disposed = false;
  let gotPosts = false;
  let gotEntries = false;
  let rawPosts: CommunityPostRecord[] = [];
  let rawEntries: ContestEntryRecord[] = [];
  let activeMonthKey = '';
  let sawNonEmpty = false;

  const emitIfReady = () => {
    if (disposed || (!gotPosts && !gotEntries)) return;
    const combinedPosts = rawPosts.map((p) => ({ ...p }));
    const clonedEntries = rawEntries.map((e) => ({ ...e }));
    reconcileOrphanedContestPosts(combinedPosts, clonedEntries, activeMonthKey);
    const list = combinedPosts
      .filter((p) => p.status === 'published')
      .map((p) => toPublicCommunityPost(p))
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    if (list.length > 0 || sawNonEmpty) {
      if (list.length > 0) sawNonEmpty = true;
      onPosts(list);
    }
  };

  const unsubs: Unsubscribe[] = [];
  try {
    unsubs.push(
      onSnapshot(
        doc(db, 'contestConfig', 'current'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as { activeMonthKey?: string };
            if (data?.activeMonthKey) activeMonthKey = data.activeMonthKey;
          }
          emitIfReady();
        },
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'communityPosts'), where('status', '==', 'published'), limit(150)),
        (snap) => {
          gotPosts = true;
          rawPosts = snap.docs.map((d) => d.data() as CommunityPostRecord);
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotPosts = true;
        }
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'contestEntries'), limit(250)),
        (snap) => {
          gotEntries = true;
          rawEntries = snap.docs.map((d) =>
            decodeContestEntryFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotEntries = true;
        }
      )
    );
  } catch {
    return () => {};
  }

  return () => {
    disposed = true;
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

/**
 * Subscribes to active & approved advertisements directly from Firestore.
 */
export function subscribeToLiveActiveAds(
  onAds: (ads: Advertisement[]) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let sawNonEmpty = false;
  try {
    return onSnapshot(
      query(
        collection(db, 'ads'),
        where('status', '==', 'active'),
        where('approvalStatus', '==', 'approved'),
        limit(60)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => decodeAdFromFirestoreDoc(d.data() as Record<string, unknown>))
          .filter((a): a is Advertisement => a !== null);
        if (list.length > 0 || sawNonEmpty) {
          if (list.length > 0) sawNonEmpty = true;
          onAds(list);
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Subscribes to platform config and approved directory listings directly from Firestore.
 */
export function subscribeToLivePlatformState(
  onUpdate: (data: { config: PlatformConfigPayload | null; listings: PlatformListing[] }) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let disposed = false;
  let gotConfig = false;
  let gotListings = false;
  let config: PlatformConfigPayload | null = null;
  let listings: PlatformListing[] = [];
  let sawData = false;

  const emitIfReady = () => {
    if (disposed || !gotConfig || !gotListings) return;
    if (!config && listings.length === 0 && !sawData) return;
    sawData = true;
    onUpdate({ config, listings });
  };

  const unsubs: Unsubscribe[] = [];
  try {
    unsubs.push(
      onSnapshot(
        doc(db, 'platformConfig', 'main'),
        (snap) => {
          gotConfig = true;
          if (snap.exists()) {
            const raw = snap.data() as { payload?: PlatformConfigPayload };
            config = raw.payload || null;
          }
          emitIfReady();
        },
        () => {
          gotConfig = true;
        }
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'platformListings'), where('status', '==', 'approved'), limit(200)),
        (snap) => {
          gotListings = true;
          listings = snap.docs
            .map((d) => decodePlatformListingFromFirestoreDoc(d.data() as Record<string, unknown>))
            .filter((l): l is PlatformListing => l !== null);
          emitIfReady();
        },
        (err) => {
          if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded(err);
          gotListings = true;
        }
      )
    );
  } catch {
    return () => {};
  }

  return () => {
    disposed = true;
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}
