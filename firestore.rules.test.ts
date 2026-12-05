import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

const ADMIN_UID = 'admin-owner-uid';
const ADMIN_EMAIL = 'shwethashwethak85@gmail.com';
const ATTACKER_UID = 'attacker-uid';

function validCommunityUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cuser-test-01',
    fullName: 'Koppa Contributor',
    mobileNumber: '9876543210',
    registeredAt: '2026-11-28T10:00:00.000Z',
    lastActiveAt: '2026-11-28T10:00:00.000Z',
    status: 'active',
    ...overrides,
  };
}

function validContestEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'centry-test-01',
    postId: 'cpost-test-01',
    postSlug: 'koppa-news-test',
    competitionMonth: '2026-12',
    authorUserId: 'cuser-test-01',
    contributorName: 'Koppa Contributor',
    title: 'Koppa Local News Test',
    location: 'ಕೊಪ್ಪ',
    publishedAt: '2026-11-28T10:00:00.000Z',
    updatedAt: '2026-11-28T10:00:00.000Z',
    eligibleViews: 10,
    genuineEligibleViews: 10,
    manualScoreAdjustment: 0,
    competitionDisplayScore: 10,
    totalPageViews: 12,
    suspiciousBlockedViews: 0,
    eligibility: 'eligible',
    suspiciousFlagged: false,
    isBestQualityWinner: false,
    ...overrides,
  };
}

export async function runDirtyDozenSecurityTests() {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'astral-vehicle-xzbz0',
    firestore: { rules },
  });

  try {
    const adminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
    }).firestore();

    const unverifiedAdminDb = testEnv.authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: false,
    }).firestore();

    const attackerDb = testEnv.authenticatedContext(ATTACKER_UID, {
      email: 'attacker@gmail.com',
      email_verified: true,
    }).firestore();

    const anonDb = testEnv.unauthenticatedContext().firestore();

    // Baseline verified admin writes succeed
    await assertSucceeds(setDoc(doc(adminDb, 'communityUsers', 'cuser-test-01'), validCommunityUser()));
    await assertSucceeds(setDoc(doc(adminDb, 'contestEntries', 'centry-test-01'), validContestEntry()));
    await assertSucceeds(getDoc(doc(anonDb, 'contestEntries', 'centry-test-01')));

    // 1. Unauthenticated & non-admin PII scraping on /communityUsers
    await assertFails(getDoc(doc(anonDb, 'communityUsers', 'cuser-test-01')));
    await assertFails(getDocs(collection(attackerDb, 'communityUsers')));

    // 2. Session hijacking read/write on /communitySessions
    await assertFails(
      setDoc(doc(attackerDb, 'communitySessions', 'abcdef1234567890abcdef'), {
        tokenHash: 'abcdef1234567890abcdef',
        userId: 'cuser-test-01',
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + 60000,
      })
    );
    await assertFails(getDocs(collection(anonDb, 'communitySessions')));

    // 3. Contest score manipulation by non-admin
    await assertFails(
      updateDoc(doc(attackerDb, 'contestEntries', 'centry-test-01'), {
        manualScoreAdjustment: 9999,
        competitionDisplayScore: 10009,
        updatedAt: '2026-11-28T11:00:00.000Z',
      })
    );

    // 4. Hidden community post leak & unfiltered public list query
    await assertSucceeds(
      setDoc(doc(adminDb, 'communityPosts', 'cpost-hidden-01'), {
        id: 'cpost-hidden-01',
        slug: 'hidden-post',
        authorUserId: 'cuser-test-01',
        authorName: 'Koppa Contributor',
        title: 'Hidden Post',
        category: 'public-info',
        description: 'Hidden moderation test description text.',
        location: 'ಕೊಪ್ಪ',
        photos: [],
        status: 'hidden',
        createdAt: '2026-11-28T10:00:00.000Z',
        updatedAt: '2026-11-28T10:00:00.000Z',
        viewsCount: 0,
        sharesCount: 0,
      })
    );
    await assertFails(getDoc(doc(anonDb, 'communityPosts', 'cpost-hidden-01')));
    await assertFails(getDocs(collection(anonDb, 'communityPosts')));
    await assertSucceeds(
      getDocs(query(collection(anonDb, 'communityPosts'), where('status', '==', 'published')))
    );

    // 5. Draft/pending ad leak on /ads
    await assertSucceeds(
      setDoc(doc(adminDb, 'ads', 'ad-draft-01'), {
        id: 'ad-draft-01',
        adNumber: 'AD-0001',
        title: 'Draft Ad',
        status: 'draft',
        approvalStatus: 'pending',
        payload: {},
        createdAt: '2026-11-28T10:00:00.000Z',
        updatedAt: '2026-11-28T10:00:00.000Z',
      })
    );
    await assertFails(getDoc(doc(anonDb, 'ads', 'ad-draft-01')));

    // 6. Unverified admin email spoof
    await assertFails(
      setDoc(doc(unverifiedAdminDb, 'contestEntries', 'centry-spoof'), validContestEntry({ id: 'centry-spoof' }))
    );

    // 7. Self-assigned admin escalation on /admins & /adminRoles
    await assertFails(
      setDoc(doc(attackerDb, 'admins', ATTACKER_UID), {
        uid: ATTACKER_UID,
        label: 'Fake Admin',
        addedBy: ATTACKER_UID,
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(attackerDb, 'adminRoles', ATTACKER_UID), {
        id: ATTACKER_UID,
        fullName: 'Fake Super Admin',
        email: 'attacker@gmail.com',
        role: 'super_admin',
        permissions: ['admins.manage'],
        status: 'active',
        protectedSuperAdmin: false,
        createdAt: '2026-11-28T10:00:00.000Z',
        createdBy: 'attacker@gmail.com',
      })
    );

    // 8. Shadow / ghost field injection on /contestEntries
    await assertFails(
      setDoc(
        doc(adminDb, 'contestEntries', 'centry-ghost'),
        validContestEntry({ id: 'centry-ghost', injectedBackdoor: true })
      )
    );

    // 9. ID poisoning
    await assertFails(
      setDoc(doc(adminDb, 'contestEntries', 'bad..id'), validContestEntry({ id: 'bad..id' }))
    );

    // 10. Audit log tampering (even by admin)
    await assertSucceeds(
      setDoc(doc(adminDb, 'contestAuditLogs', 'calog-1'), {
        id: 'calog-1',
        competitionMonth: '2026-12',
        action: 'score_update',
        actorEmail: ADMIN_EMAIL,
        details: 'Adjusted display score',
        timestamp: '2026-11-28T10:00:00.000Z',
      })
    );
    await assertFails(updateDoc(doc(adminDb, 'contestAuditLogs', 'calog-1'), { details: 'Tampered' }));
    await assertFails(deleteDoc(doc(adminDb, 'contestAuditLogs', 'calog-1')));

    // 11. Oversized community post description
    await assertFails(
      setDoc(doc(adminDb, 'communityPosts', 'cpost-big-01'), {
        id: 'cpost-big-01',
        slug: 'big-post',
        authorUserId: 'cuser-test-01',
        authorName: 'Koppa Contributor',
        title: 'Big Post',
        category: 'public-info',
        description: 'x'.repeat(6001),
        location: 'ಕೊಪ್ಪ',
        photos: [],
        status: 'published',
        createdAt: '2026-11-28T10:00:00.000Z',
        updatedAt: '2026-11-28T10:00:00.000Z',
        viewsCount: 0,
        sharesCount: 0,
      })
    );

    // 12. Immutable Field Mutation on updates
    await assertFails(
      updateDoc(doc(adminDb, 'contestEntries', 'centry-test-01'), {
        authorUserId: 'hijacked-user',
        updatedAt: '2026-11-28T12:00:00.000Z',
      })
    );

    // 13. Advanced Contest Management: Draft leak, unauthorized end, delete prevention, and PII isolation
    await assertSucceeds(
      setDoc(doc(adminDb, 'contests', 'contest-draft-01'), {
        id: 'contest-draft-01',
        name: 'Draft Weekly Challenge',
        description: 'Internal draft contest.',
        category: 'Weekly Special',
        startDateIso: '2026-12-10T00:00:00.000Z',
        endDateIso: '2026-12-17T23:59:59.000Z',
        totalPrizeAmount: 5000,
        firstPrizeAmount: 2500,
        secondPrizeAmount: 1500,
        thirdPrizeAmount: 1000,
        additionalPrizes: [],
        winnerCount: 3,
        rulesAndConditions: 'Original local news only.',
        eligibilityRequirements: 'Open to registered readers.',
        submissionGuidelines: 'Submit via official form.',
        maxSubmissionsPerUser: 5,
        contactInfo: 'editor@coffeenadu.in',
        customAnnouncement: '',
        announcements: [],
        status: 'draft',
        isLegacyMonthlyContest: false,
        winners: [],
        winnersPublished: false,
        submissionCount: 0,
        participantCount: 0,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        createdBy: ADMIN_EMAIL,
        updatedBy: ADMIN_EMAIL,
      })
    );
    await assertFails(getDoc(doc(anonDb, 'contests', 'contest-draft-01')));
    await assertFails(getDocs(collection(anonDb, 'contests')));
    await assertSucceeds(
      getDocs(query(collection(anonDb, 'contests'), where('status', 'in', ['active', 'upcoming', 'ended'])))
    );
    await assertFails(deleteDoc(doc(adminDb, 'contests', 'contest-draft-01')));
    await assertFails(
      updateDoc(doc(attackerDb, 'contests', 'contest-draft-01'), {
        status: 'ended',
        updatedAt: '2026-12-02T10:00:00.000Z',
      })
    );
    await assertSucceeds(
      setDoc(doc(adminDb, 'contestContacts', 'ccontact-01'), {
        id: 'ccontact-01',
        contestId: 'contest-draft-01',
        entryId: 'cent-01',
        contributorName: 'Reporter',
        contactPhone: '9988776655',
        submittedAt: '2026-12-01T10:00:00.000Z',
      })
    );
    await assertFails(getDoc(doc(anonDb, 'contestContacts', 'ccontact-01')));
    await assertFails(getDocs(collection(attackerDb, 'contestContacts')));

    // 14. Public zero-score contest submission allowed ONLY with open month & atomic post, and PII stays Admin-only
    await assertSucceeds(
      setDoc(doc(adminDb, 'contestMonths', 'contest_open_01'), {
        monthKey: 'contest_open_01',
        displayLabelEn: 'Open Contest',
        displayLabelKn: 'ಮುಕ್ತ ಸ್ಪರ್ಧೆ',
        startsAtIso: '2026-12-01T00:00:00.000Z',
        endsAtIso: '2026-12-31T23:59:59.000Z',
        status: 'open',
        prizes: [],
        winnersPublished: false,
        winners: [],
        updatedAt: '2026-12-01T00:00:00.000Z',
      })
    );
    const pubBatch = writeBatch(anonDb);
    pubBatch.set(doc(anonDb, 'communityPosts', 'cpost-pub-01'), {
      id: 'cpost-pub-01',
      slug: 'pub-contest-news-01',
      authorUserId: 'cuser-pub-01',
      authorName: 'Citizen Reporter',
      title: 'Public Contest Local News',
      category: 'monthly-news-contest',
      description: 'Valid local contest report submitted without admin credentials.',
      location: 'ಕೊಪ್ಪ',
      photos: [],
      status: 'published',
      createdAt: '2026-12-02T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
      viewsCount: 0,
      sharesCount: 0,
    });
    pubBatch.set(
      doc(anonDb, 'contestEntries', 'centry-pub-01'),
      validContestEntry({
        id: 'centry-pub-01',
        postId: 'cpost-pub-01',
        competitionMonth: 'contest_open_01',
        authorUserId: 'cuser-pub-01',
        eligibleViews: 0,
        genuineEligibleViews: 0,
        manualScoreAdjustment: 0,
        competitionDisplayScore: 0,
        totalPageViews: 0,
      })
    );
    pubBatch.set(doc(anonDb, 'communityPendingUsers', 'cpuser-centry-pub-01'), {
      id: 'cpuser-centry-pub-01',
      userId: 'cuser-pub-01',
      fullName: 'Citizen Reporter',
      mobileNumber: '9876543210',
      registeredAt: '2026-12-02T10:00:00.000Z',
      lastActiveAt: '2026-12-02T10:00:00.000Z',
      status: 'active',
    });
    await assertSucceeds(pubBatch.commit());
    await assertFails(getDoc(doc(anonDb, 'communityPendingUsers', 'cpuser-centry-pub-01')));
    await assertFails(getDocs(collection(attackerDb, 'communityPendingUsers')));
    await assertFails(
      updateDoc(doc(anonDb, 'contestEntries', 'centry-pub-01'), {
        eligibleViews: 500,
        updatedAt: '2026-12-02T10:05:00.000Z',
      })
    );
  } finally {
    await testEnv.cleanup();
  }
}
