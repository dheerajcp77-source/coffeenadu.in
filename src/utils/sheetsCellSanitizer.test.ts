import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBoundedUniversalRowChunks,
  clampJsonArrayToCellLimit,
  clampSheetsString,
  sanitizeDeltaForSheetsBackup,
  sanitizeSheetsImageRef,
  sanitizeSheetsPhotosArray,
  SHEETS_MAX_CELL_CHARS,
} from './sheetsCellSanitizer';

test('sanitizeSheetsImageRef preserves drive/http URLs and drops oversized inline base64 data URLs', () => {
  assert.equal(sanitizeSheetsImageRef('/api/media/drive/abc123'), '/api/media/drive/abc123');
  assert.equal(sanitizeSheetsImageRef('https://cdn.example.com/photo.jpg'), 'https://cdn.example.com/photo.jpg');

  const hugeBase64 = 'data:image/jpeg;base64,' + 'A'.repeat(120_000);
  assert.equal(sanitizeSheetsImageRef(hugeBase64), '');
});

test('sanitizeDeltaForSheetsBackup eliminates >50k cell overflow without mutating primary input', () => {
  const hugeBase64 = 'data:image/jpeg;base64,' + 'B'.repeat(150_000);
  const longText = 'ಕನ್ನಡ '.repeat(10_000); // > 60,000 chars

  const originalDelta = {
    post: {
      id: 'post-1',
      title: 'Test Post',
      description: longText,
      location: 'ಕೊಪ್ಪ',
      authorName: 'Reporter',
      photos: ['/api/media/drive/file1', hugeBase64],
    },
    contestEntry: {
      id: 'entry-1',
      postId: 'post-1',
      title: 'Test Post',
      summary: longText,
      thumbnailUrl: hugeBase64,
    },
    contestMonth: {
      monthKey: '2026-12',
      competitionName: 'Monthly Challenge',
      displayLabelEn: 'December 2026',
      displayLabelKn: 'ಡಿಸೆಂಬರ್ 2026',
      frozenUserLeaderboard: Array.from({ length: 1200 }, (_, i) => ({
        userId: `u-${i}`,
        fullName: `Contributor Name ${i} `.repeat(3),
        score: 1000 - i,
      })),
    },
  };

  const sanitized = sanitizeDeltaForSheetsBackup(originalDelta);

  // Original input must stay untouched (Firebase keeps full primary data)
  assert.equal(originalDelta.post.photos.length, 2);
  assert.equal(originalDelta.post.description.length, longText.length);
  assert.equal(originalDelta.contestEntry.thumbnailUrl, hugeBase64);

  // Sanitized Sheets payload fits well below Google Sheets 50,000 char cell limit
  assert.deepEqual(sanitized.post.photos, ['/api/media/drive/file1']);
  assert.ok(JSON.stringify(sanitized.post.photos).length < SHEETS_MAX_CELL_CHARS);
  assert.ok(sanitized.post.description.length < SHEETS_MAX_CELL_CHARS);
  assert.equal(sanitized.contestEntry.thumbnailUrl, undefined);
  assert.ok(JSON.stringify(sanitized.contestMonth.frozenUserLeaderboard).length < SHEETS_MAX_CELL_CHARS);
});

test('buildBoundedUniversalRowChunks guarantees serialized fullContent cell stays below 50,000 chars', () => {
  const hugeBase64 = 'data:image/png;base64,' + 'C'.repeat(90_000);
  const state = {
    users: Array.from({ length: 400 }, (_, i) => ({
      id: `u-${i}`,
      fullName: `User ${i}`,
      mobileNumber: `984500${String(i).padStart(4, '0')}`,
      status: 'active',
    })),
    sessions: [],
    posts: Array.from({ length: 250 }, (_, i) => ({
      id: `p-${i}`,
      slug: `post-${i}`,
      title: `Post Title ${i}`,
      description: 'Long Malnad story '.repeat(60),
      photos: [hugeBase64, `/api/media/drive/d-${i}`],
      status: 'published',
    })),
    reports: [],
    activeMonthKey: '2026-12',
    months: [{ monthKey: '2026-12', competitionName: 'Challenge', status: 'open', prizes: [] }],
    entries: Array.from({ length: 250 }, (_, i) => ({
      id: `e-${i}`,
      postId: `p-${i}`,
      title: `Entry Title ${i}`,
      summary: 'Summary '.repeat(40),
      thumbnailUrl: hugeBase64,
      competitionMonth: '2026-12',
    })),
    viewBuckets: Array.from({ length: 800 }, (_, i) => ({
      entryId: `e-${i % 50}`,
      visitorHash: `hash-${i}`,
      lastEligibleAtMs: Date.now(),
      hitCount: 1,
    })),
    alerts: [],
    auditLogs: [],
    contentConfig: { heroTitle: 'Challenge 2026' },
    diagnostics: [],
  };

  const chunks = buildBoundedUniversalRowChunks(state);
  const fullContentCell = JSON.stringify(chunks);

  assert.ok(fullContentCell.length <= 44_000, `Expected <= 44000, got ${fullContentCell.length}`);
  assert.ok(fullContentCell.length < SHEETS_MAX_CELL_CHARS);

  // Must reconstruct back into valid JSON
  const parsed = JSON.parse(chunks.join(''));
  assert.equal(parsed.activeMonthKey, '2026-12');
  assert.ok(Array.isArray(parsed.months));
});

test('clampSheetsString and clampJsonArrayToCellLimit respect limits cleanly', () => {
  const highSurrogateTail = 'a'.repeat(9) + '😀';
  const clamped = clampSheetsString(highSurrogateTail, 10);
  // Must not leave a dangling high surrogate at index 9
  assert.equal(clamped, 'a'.repeat(9));

  const arr = clampJsonArrayToCellLimit(['alpha', 'beta', 'gamma'], 18);
  assert.deepEqual(arr, ['alpha', 'beta']);

  const photos = sanitizeSheetsPhotosArray(['/api/a', '/api/b', '/api/c'], 19);
  assert.deepEqual(photos, ['/api/a', '/api/b']);
});
