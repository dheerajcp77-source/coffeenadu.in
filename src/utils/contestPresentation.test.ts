import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrizeTiersFromManagedContest,
  computeContestDurationDays,
  deriveContestDurationMeta,
  formatIstDateRangeLabel,
  formatIstMonthYearLabel,
  mapSnapshotRowsToUserLeaderboard,
  parseMultilineTextItems,
} from './contestPresentation.ts';

test('computeContestDurationDays and deriveContestDurationMeta adapt dynamically to Weekly, Monthly, and Custom contests', () => {
  assert.equal(
    computeContestDurationDays('2026-12-01T00:00:00+05:30', '2026-12-07T23:59:59+05:30'),
    7
  );
  assert.equal(
    computeContestDurationDays('2026-11-01T00:00:00+05:30', '2026-11-30T23:59:59+05:30'),
    30
  );

  const weekly = deriveContestDurationMeta({
    category: 'ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Weekly Contest)',
    contestName: 'ಮಲೆನಾಡು ವಾರದ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ',
    startsAtIso: '2026-12-01T00:00:00+05:30',
    endsAtIso: '2026-12-07T23:59:59+05:30',
  });
  assert.equal(weekly.kind, 'weekly');
  assert.equal(weekly.durationDays, 7);
  assert.equal(weekly.cadenceLabelEn, 'Weekly Contest');
  assert.ok(weekly.leaderboardKickerEn.includes('7-Day Weekly'));
  assert.ok(weekly.prizesKickerEn.includes('Weekly'));
  assert.ok(weekly.rulesHeadingEn.includes('Weekly'));
  assert.ok(weekly.resultsHeadingEn.includes('Weekly'));

  const monthly = deriveContestDurationMeta({
    category: 'ತಿಂಗಳ ಸುದ್ದಿ ಸ್ಪರ್ಧೆ (Monthly Contest)',
    contestName: 'Monthly News Challenge',
    startsAtIso: '2026-11-01T00:00:00+05:30',
    endsAtIso: '2026-11-30T23:59:59+05:30',
  });
  assert.equal(monthly.kind, 'monthly');
  assert.equal(monthly.durationDays, 30);
  assert.equal(monthly.cadenceLabelEn, 'Monthly Contest');

  const custom = deriveContestDurationMeta({
    category: 'Special 14-Day Drive',
    contestName: 'ಹಬ್ಬದ ವಿಶೇಷ ವರದಿ ಸ್ಪರ್ಧೆ',
    startsAtIso: '2026-12-10T00:00:00+05:30',
    endsAtIso: '2026-12-24T23:59:59+05:30',
  });
  assert.equal(custom.kind, 'custom');
  assert.equal(custom.durationDays, 15);
  assert.equal(custom.cadenceLabelEn, '15-Day Contest');
});

test('buildPrizeTiersFromManagedContest includes 1st, 2nd, 3rd, and 4th special prizes dynamically', () => {
  const tiers = buildPrizeTiersFromManagedContest({
    firstPrizeAmountInr: 1000,
    secondPrizeAmountInr: 600,
    thirdPrizeAmountInr: 300,
    additionalPrizes: [
      {
        id: 'sp_4',
        title: 'ವಿಶೇಷ ಗುಣಮಟ್ಟದ ಬಹುಮಾನ',
        amountInr: 200,
        description: 'Best Field Journalism',
      },
    ],
  });

  assert.equal(tiers.length, 4);
  assert.deepEqual(
    tiers.map((t) => [t.rank, t.type, t.amountInr]),
    [
      [1, 'views', 1000],
      [2, 'views', 600],
      [3, 'views', 300],
      [4, 'quality', 200],
    ]
  );
  assert.equal(tiers[3].labelKn, 'ವಿಶೇಷ ಗುಣಮಟ್ಟದ ಬಹುಮಾನ');
});

test('parseMultilineTextItems strips numbering and blank lines cleanly', () => {
  const items = parseMultilineTextItems('1. First rule\n\n2) Second rule\nThird rule');
  assert.deepEqual(items, ['First rule', 'Second rule', 'Third rule']);
});

test('mapSnapshotRowsToUserLeaderboard converts frozen snapshot rows cleanly', () => {
  const mapped = mapSnapshotRowsToUserLeaderboard(
    [
      {
        rank: 1,
        userId: 'u_1',
        displayName: 'Ananya Koppa',
        totalViews: 420,
        eligibleArticleCount: 3,
        topArticleTitle: 'Koppa Report',
        topArticleSlug: 'koppa-report-1',
      },
    ],
    {
      linkedMonthKey: '2026-12-w1',
      contestName: 'ವಾರದ ಸ್ಪರ್ಧೆ',
      contestNameEn: 'Weekly Contest',
    }
  );
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].totalVerifiedViews, 420);
  assert.equal(mapped[0].eligibleArticleCount, 3);
  assert.equal(mapped[0].competitionPeriodId, '2026-12-w1');
  assert.equal(mapped[0].topArticles?.[0]?.slug, 'koppa-report-1');
});

test('formatIstDateRangeLabel and formatIstMonthYearLabel format Asia/Kolkata dates accurately', () => {
  const range = formatIstDateRangeLabel(
    '2026-12-01T00:05:00+05:30',
    '2026-12-07T23:55:00+05:30'
  );
  assert.ok(range.includes('01 Dec 2026'));
  assert.ok(range.includes('07 Dec 2026'));
  assert.equal(formatIstMonthYearLabel('2026-12-01T00:05:00+05:30'), 'December 2026');
});
