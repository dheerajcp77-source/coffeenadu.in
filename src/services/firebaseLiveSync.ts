import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Advertisement } from '../types/ads';
import type { CommunityPostRecord, PublicCommunityPost } from '../types/community';
import type {
  ContestEditableContent,
  ContestEntryRecord,
  ContestMonthRecord,
  ContestPublicOverview,
} from '../types/contest';
import type { PlatformListing } from '../types/platform';
import { buildContestPublicOverviewFromState } from '../utils/contestHelpers';
import {
  decodeAdFromFirestoreDoc,
  decodeContestEntryFromFirestoreDoc,
  decodeContestMonthFromFirestoreDoc,
  decodePlatformListingFromFirestoreDoc,
  type PlatformConfigPayload,
} from '../utils/firebaseDomainSync';
import { mergeCommunityPostsWithRecent } from './communityClient';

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
        collection(db, 'contestMonths'),
        (snap) => {
          gotMonths = true;
          months = snap.docs.map((d) =>
            decodeContestMonthFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitIfReady();
        },
        () => {
          gotMonths = true;
        }
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'contestEntries'),
        (snap) => {
          gotEntries = true;
          entries = snap.docs.map((d) =>
            decodeContestEntryFromFirestoreDoc(d.data() as Record<string, unknown>)
          );
          emitIfReady();
        },
        () => {
          gotEntries = true;
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'communityPosts'), where('status', '==', 'published')),
        (snap) => {
          gotPosts = true;
          posts = snap.docs.map((d) => d.data() as CommunityPostRecord);
          emitIfReady();
        },
        () => {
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
 * Subscribes to published community posts directly from Firestore.
 */
export function subscribeToLiveCommunityPosts(
  onPosts: (posts: PublicCommunityPost[], meta?: { fromCache: boolean }) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  let sawServerSnapshot = false;
  let sawNonEmpty = false;
  try {
    return onSnapshot(
      query(collection(db, 'communityPosts'), where('status', '==', 'published')),
      (snap) => {
        const fromCache = Boolean(snap.metadata?.fromCache);
        // Never allow an older local cache emission after a live server snapshot arrived
        if (fromCache && sawServerSnapshot) return;
        const list = mergeCommunityPostsWithRecent(
          snap.docs
            .map((d) => toPublicCommunityPost(d.data() as CommunityPostRecord))
            .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
        );
        if (!fromCache) {
          sawServerSnapshot = true;
          if (list.length > 0) sawNonEmpty = true;
          onPosts(list, { fromCache: false });
          return;
        }
        if (list.length > 0 || sawNonEmpty) {
          if (list.length > 0) sawNonEmpty = true;
          onPosts(list, { fromCache: true });
        }
      },
      () => {
        // Ignore transient offline errors; REST API handles fallback
      }
    );
  } catch {
    return () => {};
  }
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
        where('approvalStatus', '==', 'approved')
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
      () => {
        // Ignore transient index/network fallback; /api/ads remains active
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
        query(collection(db, 'platformListings'), where('status', '==', 'approved')),
        (snap) => {
          gotListings = true;
          listings = snap.docs
            .map((d) => decodePlatformListingFromFirestoreDoc(d.data() as Record<string, unknown>))
            .filter((l): l is PlatformListing => l !== null);
          emitIfReady();
        },
        () => {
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
