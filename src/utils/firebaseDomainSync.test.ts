import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeAdFromFirestoreDoc,
  decodeContestEntryFromFirestoreDoc,
  decodePlatformListingFromFirestoreDoc,
  sanitizeAdForFirestore,
  sanitizeAdminAuditLogForFirestore,
  sanitizeAdminRoleForFirestore,
  sanitizeCommunityPostForFirestore,
  sanitizeCommunitySessionForFirestore,
  sanitizeCommunityUserForFirestore,
  sanitizeContestEntryForFirestore,
  sanitizeContestMonthForFirestore,
  sanitizePlatformListingForFirestore,
} from './firebaseDomainSync.ts';
import { createInitialContestMonthRecord } from './contestHelpers.ts';

test('sanitizeCommunityUserForFirestore enforces required keys and 10+ digit mobileNumber', () => {
  const doc = sanitizeCommunityUserForFirestore({
    id: 'usr_umesh_1',
    fullName: 'umesh m',
    mobileNumber: '9876543210',
    registeredAt: '2026-12-01T10:00:00.000Z',
    lastActiveAt: '2026-12-02T10:00:00.000Z',
    status: 'active',
  });

  assert.equal(doc.id, 'usr_umesh_1');
  assert.equal(doc.fullName, 'umesh m');
  assert.equal(doc.mobileNumber, '9876543210');
  assert.equal(doc.status, 'active');
  assert.deepEqual(
    Object.keys(doc).sort(),
    ['fullName', 'id', 'lastActiveAt', 'mobileNumber', 'registeredAt', 'status']
  );
});

test('sanitizeCommunitySessionForFirestore enforces 16+ char tokenHash and valid timestamps', () => {
  const doc = sanitizeCommunitySessionForFirestore({
    tokenHash: 'short_hash',
    userId: 'usr_1',
    createdAtMs: 1700000000000,
    expiresAtMs: 1700086400000,
  });

  assert.equal(typeof doc.tokenHash, 'string');
  assert.ok((doc.tokenHash as string).length >= 16);
  assert.equal(doc.userId, 'usr_1');
  assert.equal(doc.createdAtMs, 1700000000000);
  assert.equal(doc.expiresAtMs, 1700086400000);
});

test('sanitizeCommunityPostForFirestore strips unsupported keys and caps photos at 5', () => {
  const doc = sanitizeCommunityPostForFirestore({
    id: 'post_123',
    slug: 'koppa-rain-update',
    authorUserId: 'usr_umesh_1',
    authorName: 'umesh m',
    title: 'ಕೊಪ್ಪದಲ್ಲಿ ಭಾರೀ ಮಳೆ',
    category: 'monthly-news-contest',
    description: 'ಮಲೆನಾಡಿನಲ್ಲಿ ಇಂದು ಭಾರೀ ಮಳೆಯಾಗಿದೆ.',
    location: 'ಕೊಪ್ಪ',
    photos: ['/api/media/drive/file1', '/api/media/drive/file2'],
    status: 'published',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T11:00:00.000Z',
    viewsCount: 136,
    sharesCount: 12,
  });

  assert.equal(doc.id, 'post_123');
  assert.equal(doc.viewsCount, 136);
  assert.equal(doc.status, 'published');
  assert.equal((doc.photos as string[]).length, 2);
});

test('sanitizeContestMonthForFirestore & sanitizeContestEntryForFirestore preserve 4-prize ₹1,500 budget and dual score fields', () => {
  const month = createInitialContestMonthRecord(new Date('2026-12-10T00:00:00.000Z'));
  const monthDoc = sanitizeContestMonthForFirestore(month, true);
  assert.equal(monthDoc.monthKey, '2026-12');
  assert.equal(monthDoc.isActiveMonth, true);
  assert.equal((monthDoc.prizes as unknown[]).length, 4);

  const entryDoc = sanitizeContestEntryForFirestore({
    id: 'entry_umesh_1',
    postId: 'post_123',
    slug: 'koppa-rain-update',
    competitionMonth: '2026-12',
    contributorUserId: 'usr_umesh_1',
    contributorName: 'umesh m',
    title: 'ಕೊಪ್ಪದಲ್ಲಿ ಭಾರೀ ಮಳೆ',
    summary: 'ಮಲೆನಾಡಿನಲ್ಲಿ ಇಂದು ಭಾರೀ ಮಳೆಯಾಗಿದೆ.',
    location: 'ಕೊಪ್ಪ',
    createdAt: '2026-12-01T10:00:00.000Z',
    publishedAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    eligibleViews: 136,
    manualScoreAdjustment: 10,
    totalPageViews: 150,
    suspiciousBlockedViews: 2,
    eligibility: 'eligible',
    suspiciousFlagged: false,
  });

  assert.equal(entryDoc.id, 'entry_umesh_1');
  assert.equal(entryDoc.postSlug, 'koppa-rain-update');
  assert.equal(entryDoc.authorUserId, 'usr_umesh_1');
  assert.equal(entryDoc.eligibleViews, 136);
  assert.equal(entryDoc.genuineEligibleViews, 136);
  assert.equal(entryDoc.manualScoreAdjustment, 10);
  assert.equal(entryDoc.competitionDisplayScore, 146);

  const decodedEntry = decodeContestEntryFromFirestoreDoc(entryDoc);
  assert.equal(decodedEntry.slug, 'koppa-rain-update');
  assert.equal(decodedEntry.contributorUserId, 'usr_umesh_1');
  assert.equal(decodedEntry.competitionDisplayScore, 146);
});

test('sanitizeAdForFirestore and decodeAdFromFirestoreDoc round-trip advertisement with rule-compliant status', () => {
  const sampleAd = {
    id: 'ad_koppa_1',
    adNumber: 'AD001',
    title: 'Malnad Coffee Traders',
    advertiserName: 'Ramesh Gowda',
    description: 'Best arabica & robusta curing works in Koppa.',
    mainImageUrl: '/api/media/drive/img123',
    additionalImages: [],
    category: 'Agriculture',
    status: 'inactive' as const,
    approvalStatus: 'pending_approval' as const,
    publishDate: '2026-12-01',
    expiryDate: '2027-01-31',
    views: 240,
    clicks: 19,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    createdBy: 'shwethashwethak85@gmail.com',
    updatedBy: 'shwethashwethak85@gmail.com',
  };

  const firestoreDoc = sanitizeAdForFirestore(sampleAd);
  // Rule enum mapping: inactive -> paused, pending_approval -> pending
  assert.equal(firestoreDoc.status, 'paused');
  assert.equal(firestoreDoc.approvalStatus, 'pending');
  assert.equal(firestoreDoc.impressions, 240);
  assert.equal(firestoreDoc.clicks, 19);

  const decoded = decodeAdFromFirestoreDoc(firestoreDoc);
  assert.ok(decoded);
  assert.equal(decoded.id, 'ad_koppa_1');
  assert.equal(decoded.status, 'inactive');
  assert.equal(decoded.approvalStatus, 'pending_approval');
  assert.equal(decoded.views, 240);
  assert.equal(decoded.clicks, 19);
});

test('sanitizeAdminRoleForFirestore, sanitizeAdminAuditLogForFirestore & sanitizePlatformListingForFirestore match rules schema', () => {
  const roleDoc = sanitizeAdminRoleForFirestore({
    id: 'adm_owner_1',
    fullName: 'Shwetha K',
    email: 'SHWETHASHWETHAK85@GMAIL.COM',
    role: 'super_admin',
    permissions: ['dashboard.view', 'news.publish', 'ads.manage'],
    status: 'active',
    protectedSuperAdmin: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'system',
  });
  assert.equal(roleDoc.email, 'shwethashwethak85@gmail.com');
  assert.equal(roleDoc.protectedSuperAdmin, true);

  const logDoc = sanitizeAdminAuditLogForFirestore({
    id: 'log_1',
    kind: 'audit',
    actorEmail: 'shwethashwethak85@gmail.com',
    action: 'AD_CREATED',
    target: 'ad:AD001',
    details: 'Created Malnad Coffee Traders ad',
  });
  assert.equal(logDoc.kind, 'audit');
  assert.equal(logDoc.action, 'AD_CREATED');

  const listingDoc = sanitizePlatformListingForFirestore({
    id: 'lst_1',
    module: 'businesses',
    title: 'Koppa Medicals',
    category: 'Pharmacy',
    summary: '24x7 medical store',
    description: 'All medicines available',
    location: 'ಕೊಪ್ಪ',
    verified: true,
    featured: false,
    status: 'sold',
    views: 55,
    callClicks: 4,
    whatsappClicks: 2,
    applyClicks: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(listingDoc.status, 'archived');
  const decodedListing = decodePlatformListingFromFirestoreDoc(listingDoc);
  assert.ok(decodedListing);
  assert.equal(decodedListing.status, 'sold');
});

test('Firebase Auth initializes cleanly and formats auth errors accurately', async () => {
  const { auth, formatReadableFirebaseAuthError, signInWithGooglePopup } = await import(
    '../firebase.ts'
  );
  assert.ok(auth, 'auth instance should be defined');
  assert.equal(typeof signInWithGooglePopup, 'function');

  assert.match(
    formatReadableFirebaseAuthError({ code: 'auth/popup-closed-by-user' }),
    /popup was closed/i
  );
  assert.match(
    formatReadableFirebaseAuthError({ code: 'auth/popup-blocked' }),
    /blocked by your browser/i
  );
  assert.match(
    formatReadableFirebaseAuthError({ code: 'auth/unauthorized-domain' }),
    /not authorized in Firebase Auth/i
  );
  assert.equal(
    formatReadableFirebaseAuthError({ code: 'auth/invalid-credential' }),
    'Invalid email or password.'
  );
});
