import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTEST_NOT_STARTED_MESSAGE_KN,
  DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
  LEGACY_MONTHLY_CONTEST_ID,
  PREVIOUS_CONTESTS_HEADING_EN,
  PREVIOUS_CONTESTS_HEADING_KN,
  PUBLIC_CONTEST_ACTIVE_HEADING_KN,
  PUBLIC_CONTEST_ENDED_HEADING_KN,
  PUBLIC_CONTEST_UPCOMING_HEADING_KN,
  PUBLIC_WINNERS_HEADING_KN,
  PUBLIC_WINNERS_THANKYOU_KN,
  applyAutoFinalizeContestTransition,
  applyEndContestTransition,
  applyStartContestTransition,
  buildManagedContestRecord,
  createSeedCurrentContestFromMonth,
  decodeManagedContestFromFirestoreDoc,
  formatWinnerLineEnglish,
  formatWinnerLineKannada,
  groupContestsByStatus,
  sanitizeAdvancedWinnersList,
  sanitizeManagedContestForFirestore,
  selectPublicDisplayContests,
  shouldAutoFinalizeContest,
  validateAdvancedContestInput,
} from './advancedContestHelpers';
import { createInitialContestMonthRecord } from './contestHelpers';

test('Default Kannada contest end announcement contains ಮುಂದಿನ ಸ್ಪರ್ಧೆ and NOT ಮುಂದಿನ ತಿಂಗಳ ಸ್ಪರ್ಧೆ', () => {
  assert.ok(DEFAULT_CONTEST_END_ANNOUNCEMENT_KN.includes('ಪ್ರಸ್ತುತ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ'));
  assert.ok(DEFAULT_CONTEST_END_ANNOUNCEMENT_KN.includes('ಮುಂದಿನ ಸ್ಪರ್ಧೆಯ ವಿವರಗಳಿಗಾಗಿ'));
  assert.equal(DEFAULT_CONTEST_END_ANNOUNCEMENT_KN.includes('ಮುಂದಿನ ತಿಂಗಳ ಸ್ಪರ್ಧೆ'), false);
  assert.equal(PUBLIC_CONTEST_ACTIVE_HEADING_KN, '🏆 ಸುದ್ದಿ ಸ್ಪರ್ಧೆ ನಡೆಯುತ್ತಿದೆ!');
  assert.equal(PUBLIC_CONTEST_UPCOMING_HEADING_KN, '🎉 ಹೊಸ ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ ಆರಂಭವಾಗಲಿದೆ!');
  assert.equal(PUBLIC_CONTEST_ENDED_HEADING_KN, '🏁 ಸ್ಪರ್ಧೆ ಮುಕ್ತಾಯಗೊಂಡಿದೆ!');
  assert.equal(PUBLIC_WINNERS_HEADING_KN, '🏆 ಸ್ಪರ್ಧೆಯ ವಿಜೇತರು');
  assert.ok(PUBLIC_WINNERS_THANKYOU_KN.includes('ಕಾಫಿನಾಡು ನ್ಯೂಸ್'));
});

test('createSeedCurrentContestFromMonth wraps existing ₹1,500 monthly contest without mutating it', () => {
  const month = createInitialContestMonthRecord(new Date('2026-11-15T10:00:00+05:30'));
  const seeded = createSeedCurrentContestFromMonth(month, null);

  assert.equal(seeded.id, LEGACY_MONTHLY_CONTEST_ID);
  assert.equal(seeded.linkedMonthKey, month.monthKey);
  assert.equal(seeded.totalPrizeAmountInr, 1500);
  assert.equal(seeded.firstPrizeAmountInr, 800);
  assert.equal(seeded.secondPrizeAmountInr, 400);
  assert.equal(seeded.thirdPrizeAmountInr, 200);
  assert.equal(seeded.status, 'active');
  assert.equal(seeded.endAnnouncementKn, DEFAULT_CONTEST_END_ANNOUNCEMENT_KN);
});

test('applyEndContestTransition ends contest, publishes announcement & winners, and prevents duplicate ending', () => {
  const month = createInitialContestMonthRecord();
  const seeded = createSeedCurrentContestFromMonth(month, null);

  const winners = sanitizeAdvancedWinnersList([
    { place: 'first', winnerName: 'Sandeep', prizeAmountInr: 800, views: 139, description: 'ಕೊಪ್ಪ ರಸ್ತೆ ವರದಿ' },
    { place: 'second', winnerName: 'Ramesh', prizeAmountInr: 400, views: 52 },
    { place: 'third', winnerName: 'Lakshmi', prizeAmountInr: 200 },
    { place: 'special', winnerName: 'Kiran', labelKn: 'ವಿಶೇಷ ಗುಣಮಟ್ಟದ ಬಹುಮಾನ', prizeAmountInr: 100, views: 41 },
  ]);

  const firstEnd = applyEndContestTransition(
    seeded,
    {
      announcementKn: DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
      winners,
      publishWinners: true,
    },
    'shwethashwethak85@gmail.com'
  );

  assert.equal(firstEnd.ok, true);
  if (!firstEnd.ok) return;
  assert.equal(firstEnd.updated.status, 'ended');
  assert.equal(firstEnd.updated.endAnnouncementPublished, true);
  assert.equal(firstEnd.updated.winnersPublished, true);
  assert.equal(firstEnd.updated.winners.length, 4);
  assert.equal(firstEnd.updated.winners[0].views, 139);
  assert.equal(firstEnd.updated.winners[1].views, 52);
  assert.equal(firstEnd.updated.winners[2].views, undefined);
  assert.equal(firstEnd.updated.winners[3].views, 41);
  assert.equal(
    formatWinnerLineKannada(firstEnd.updated.winners[0]),
    '🥇 ಪ್ರಥಮ ಬಹುಮಾನ – Sandeep – ₹800 – 139 ವೀಕ್ಷಣೆಗಳು'
  );
  assert.equal(
    formatWinnerLineKannada(firstEnd.updated.winners[2]),
    '🥉 ತೃತೀಯ ಬಹುಮಾನ – Lakshmi – ₹200'
  );
  assert.equal(
    formatWinnerLineEnglish(firstEnd.updated.winners[0]),
    '🥇 1st Place – Sandeep – ₹800 – 139 views'
  );

  // Duplicate end attempt must be blocked
  const duplicateEnd = applyEndContestTransition(
    firstEnd.updated,
    {
      announcementKn: 'Duplicate attempt',
    },
    'shwethashwethak85@gmail.com'
  );
  assert.equal(duplicateEnd.ok, false);
  if (!duplicateEnd.ok) {
    assert.equal(duplicateEnd.alreadyEnded, true);
  }
});

test('validateAdvancedContestInput and buildManagedContestRecord support arbitrary non-monthly contests', () => {
  const invalid = validateAdvancedContestInput({
    contestName: 'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
    startsAtIso: '2026-12-10T00:00:00+05:30',
    endsAtIso: '2026-12-05T23:59:59+05:30',
    totalPrizeAmountInr: 5000,
  });
  assert.equal(invalid.ok, false);

  const validInput = {
    contestName: '₹5,000 ವಿಶೇಷ ಬಹುಮಾನ ಸ್ಪರ್ಧೆ',
    description: 'ಮಲೆನಾಡಿನ ಗ್ರಾಮೀಣ ವರದಿಗಳಿಗೆ ವಿಶೇಷ ಸ್ಪರ್ಧೆ',
    category: 'ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Special Contest)',
    startsAtIso: '2026-12-01T00:00:00+05:30',
    endsAtIso: '2026-12-07T23:59:59+05:30',
    totalPrizeAmountInr: 5000,
    firstPrizeAmountInr: 2500,
    secondPrizeAmountInr: 1500,
    thirdPrizeAmountInr: 750,
    additionalPrizes: [{ id: 'sp1', title: 'ಗ್ರಾಮೀಣ ವಿಶೇಷ ಬಹುಮಾನ', amountInr: 250 }],
    numberOfWinners: 4,
    rulesAndConditions: 'ಮೂಲ ಸುದ್ದಿ ಮಾತ್ರ',
    eligibilityRequirements: 'ಕೊಪ್ಪ ಮತ್ತು ಮಲೆನಾಡು ವ್ಯಾಪ್ತಿ',
    submissionGuidelines: 'ಫೋಟೋ ಮತ್ತು ಸ್ಥಳ ಸೇರಿಸಿ',
    maxSubmissionsPerUser: 5,
    contactInfo: 'coffeenadu@gmail.com',
    customAnnouncement: 'ಹೊಸ ₹5,000 ಸ್ಪರ್ಧೆ ಶೀಘ್ರದಲ್ಲೇ!',
    status: 'upcoming' as const,
  };

  assert.equal(validateAdvancedContestInput(validInput).ok, true);
  const record = buildManagedContestRecord(validInput, null, 'shwethashwethak85@gmail.com');
  assert.equal(record.contestName, '₹5,000 ವಿಶೇಷ ಬಹುಮಾನ ಸ್ಪರ್ಧೆ');
  assert.equal(record.totalPrizeAmountInr, 5000);
  assert.equal(record.maxSubmissionsPerUser, 5);
  assert.equal(record.status, 'upcoming');

  // Round-trip Firestore sanitizer and decoder
  const sanitized = sanitizeManagedContestForFirestore(record);
  const decoded = decodeManagedContestFromFirestoreDoc(sanitized);
  assert.ok(decoded);
  assert.equal(decoded?.id, record.id);
  assert.equal(decoded?.totalPrizeAmountInr, 5000);
  assert.equal(decoded?.additionalPrizes.length, 1);
});

test('Multiple contests coexist across Draft, Upcoming, Active, and Ended statuses while enforcing Start Contest lifecycle & auto-finalization', () => {
  // Creating a brand-new contest MUST NOT auto-activate even if status='active' is supplied
  const cCreated = buildManagedContestRecord(
    {
      id: 'c_active',
      contestName: 'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      startsAtIso: '2026-12-01T00:00:00+05:30',
      endsAtIso: '2099-12-07T23:59:59+05:30',
      totalPrizeAmountInr: 1000,
      firstPrizeAmountInr: 500,
      secondPrizeAmountInr: 300,
      thirdPrizeAmountInr: 200,
      status: 'active',
    },
    null,
    'admin@coffeenadu.in'
  );
  assert.equal(cCreated.status, 'upcoming');
  assert.ok(CONTEST_NOT_STARTED_MESSAGE_KN.includes('ಈ ಸ್ಪರ್ಧೆ ಇನ್ನೂ ಪ್ರಾರಂಭವಾಗಿಲ್ಲ'));
  assert.equal(PREVIOUS_CONTESTS_HEADING_KN, 'ಹಿಂದಿನ ಸ್ಪರ್ಧೆಗಳು');
  assert.equal(PREVIOUS_CONTESTS_HEADING_EN, 'Previous Contests');

  const startRes = applyStartContestTransition(cCreated, 'admin@coffeenadu.in');
  assert.equal(startRes.ok, true);
  if (!startRes.ok) return;
  const cActive = startRes.updated;
  assert.equal(cActive.status, 'active');
  assert.ok(cActive.startedAt);

  const cUpcoming = buildManagedContestRecord(
    {
      id: 'c_upcoming',
      contestName: 'ಗ್ರಾಮೀಣ ವರದಿ ಸ್ಪರ್ಧೆ',
      startsAtIso: '2026-12-15T00:00:00+05:30',
      endsAtIso: '2099-12-25T23:59:59+05:30',
      totalPrizeAmountInr: 3000,
      firstPrizeAmountInr: 1500,
      secondPrizeAmountInr: 1000,
      thirdPrizeAmountInr: 500,
      status: 'upcoming',
    },
    null,
    'admin@coffeenadu.in'
  );
  const cDraft = buildManagedContestRecord(
    {
      id: 'c_draft',
      contestName: 'ವರ್ಷದ ವಿಶೇಷ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      startsAtIso: '2027-01-01T00:00:00+05:30',
      endsAtIso: '2027-01-31T23:59:59+05:30',
      totalPrizeAmountInr: 10000,
      firstPrizeAmountInr: 5000,
      secondPrizeAmountInr: 3000,
      thirdPrizeAmountInr: 2000,
      status: 'draft',
    },
    null,
    'admin@coffeenadu.in'
  );
  const cEndedBase = createSeedCurrentContestFromMonth(createInitialContestMonthRecord(), null);
  const endedRes = applyEndContestTransition(
    cEndedBase,
    {
      announcementKn: DEFAULT_CONTEST_END_ANNOUNCEMENT_KN,
      winners: sanitizeAdvancedWinnersList([{ place: 'first', winnerName: 'Sandeep', prizeAmountInr: 800, views: 5200 }]),
      publishWinners: true,
    },
    'admin@coffeenadu.in'
  );
  assert.equal(endedRes.ok, true);
  if (!endedRes.ok) return;

  const grouped = groupContestsByStatus([cActive, cUpcoming, cDraft, endedRes.updated]);
  assert.equal(grouped.active.length, 1);
  assert.equal(grouped.upcoming.length, 1);
  assert.equal(grouped.draft.length, 1);
  assert.equal(grouped.ended.length, 1);

  const pub = selectPublicDisplayContests([cActive, cUpcoming, cDraft, endedRes.updated]);
  assert.equal(pub.activeContests.length, 1);
  assert.equal(pub.upcomingContests.length, 1);
  assert.equal(pub.endedContests.length, 1);
  assert.equal(pub.primaryActiveContest?.id, 'c_active');
  assert.equal(pub.isLegacyMonthlyEnded, true);
  assert.equal(pub.primaryEndedWithAnnouncement?.id, LEGACY_MONTHLY_CONTEST_ID);

  // Auto-finalization freezes winners + final leaderboard snapshot once end timestamp passes
  const expiredActive: typeof cActive = {
    ...cActive,
    endsAtIso: '2020-01-01T00:00:00+05:30',
  };
  assert.equal(shouldAutoFinalizeContest(expiredActive, Date.now()), true);
  const autoFinalized = applyAutoFinalizeContestTransition(expiredActive, [
    {
      rank: 1,
      participantKey: 'u1',
      displayName: 'Sandeep Koppa',
      competitionPeriodId: 'c_active',
      competitionPeriodLabelEn: 'Special Contest',
      competitionPeriodLabelKn: 'ವಿಶೇಷ ಸ್ಪರ್ಧೆ',
      eligibleArticleCount: 3,
      totalVerifiedViews: 5200,
      topArticles: [
        {
          id: 'a1',
          slug: 'slug-1',
          title: 'Report 1',
          eligibleViews: 3000,
          publishedAt: '2026-12-01T10:00:00Z',
        },
      ],
    },
  ]);
  assert.equal(autoFinalized.status, 'ended');
  assert.equal(autoFinalized.autoFinalized, true);
  assert.equal(autoFinalized.winnersPublished, true);
  assert.equal(autoFinalized.winners[0].winnerName, 'Sandeep Koppa');
  assert.equal(autoFinalized.winners[0].views, 5200);
  assert.equal(autoFinalized.finalLeaderboardSnapshot?.[0]?.totalViews, 5200);
});

test('sanitizeManagedContestForFirestore emits exact Schema 2 keys & maxSubmissionsPerUser=0 accepted by firestore.rules', () => {
  const rec = buildManagedContestRecord(
    {
      id: 'contest_mx4qab5g_vnbxz5',
      contestName: 'ಕೊಪ್ಪ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
      startsAtIso: '2026-12-01T00:00:00Z',
      endsAtIso: '2026-12-31T23:59:59Z',
      totalPrizeAmountInr: 1500,
      firstPrizeAmountInr: 800,
      secondPrizeAmountInr: 400,
      thirdPrizeAmountInr: 200,
      maxSubmissionsPerUser: 0,
      status: 'upcoming',
    },
    null,
    'dheerajcp77@gmail.com'
  );
  const sanitized = sanitizeManagedContestForFirestore(rec);
  const requiredKeys = [
    'id',
    'linkedMonthKey',
    'contestName',
    'description',
    'category',
    'startsAtIso',
    'endsAtIso',
    'totalPrizeAmountInr',
    'firstPrizeAmountInr',
    'secondPrizeAmountInr',
    'thirdPrizeAmountInr',
    'additionalPrizes',
    'numberOfWinners',
    'rulesAndConditions',
    'eligibilityRequirements',
    'submissionGuidelines',
    'maxSubmissionsPerUser',
    'contactInfo',
    'customAnnouncement',
    'endAnnouncementKn',
    'endAnnouncementPublished',
    'status',
    'archived',
    'winners',
    'winnersPublished',
    'createdAt',
    'updatedAt',
    'createdBy',
    'updatedBy',
  ];
  const allowedKeys = new Set([
    ...requiredKeys,
    'contestNameEn',
    'bannerImageUrl',
    'endAnnouncementPublishedAt',
    'winnersPublishedAt',
    'endedAt',
    'endedBy',
    'startedAt',
    'startedBy',
    'autoFinalized',
    'finalLeaderboardSnapshot',
  ]);
  for (const key of requiredKeys) {
    assert.ok(key in sanitized, `Missing required Firestore key: ${key}`);
  }
  for (const key of Object.keys(sanitized)) {
    assert.ok(allowedKeys.has(key), `Disallowed Firestore key emitted: ${key}`);
  }
  assert.equal(sanitized.id, 'contest_mx4qab5g_vnbxz5');
  assert.equal(sanitized.maxSubmissionsPerUser, 0);
});

