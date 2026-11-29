import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommitWritesPayload,
  buildStructuredQueryPayload,
  decodeFirestoreDoc,
  encodeFirestoreFields,
  extractDocIdFromName,
  fromFirestoreValue,
  parseServiceAccountCredentials,
  toFirestoreValue,
} from './firestoreRestClient.ts';

test('Firestore codec round-trips primitives, nested maps, arrays, and skips undefined', () => {
  const input = {
    id: 'centry-1',
    title: 'ಕೊಪ್ಪ ಸ್ಥಳೀಯ ಸುದ್ದಿ',
    eligibleViews: 136,
    ratio: 12.5,
    isBestQualityWinner: false,
    note: null,
    skipped: undefined,
    tags: ['koppa', 'contest'],
    meta: {
      nestedCount: 4,
      active: true,
    },
  };

  const encoded = encodeFirestoreFields(input);
  assert.equal('skipped' in encoded, false);
  assert.deepEqual(encoded.eligibleViews, { integerValue: '136' });
  assert.deepEqual(encoded.ratio, { doubleValue: 12.5 });
  assert.deepEqual(encoded.isBestQualityWinner, { booleanValue: false });
  assert.deepEqual(encoded.note, { nullValue: null });

  const decoded = decodeFirestoreDoc<Record<string, unknown>>({ fields: encoded });
  assert.deepEqual(decoded, {
    id: 'centry-1',
    title: 'ಕೊಪ್ಪ ಸ್ಥಳೀಯ ಸುದ್ದಿ',
    eligibleViews: 136,
    ratio: 12.5,
    isBestQualityWinner: false,
    note: null,
    tags: ['koppa', 'contest'],
    meta: {
      nestedCount: 4,
      active: true,
    },
  });
});

test('fromFirestoreValue handles timestampValue and empty maps/arrays safely', () => {
  assert.equal(
    fromFirestoreValue({ timestampValue: '2026-11-28T10:00:00Z' }),
    '2026-11-28T10:00:00Z'
  );
  assert.deepEqual(fromFirestoreValue({ arrayValue: {} }), []);
  assert.deepEqual(fromFirestoreValue({ mapValue: {} }), {});
  assert.deepEqual(toFirestoreValue(Number.NaN), { integerValue: '0' });
});

test('buildStructuredQueryPayload constructs single and composite AND filters correctly', () => {
  const single = buildStructuredQueryPayload('communityPosts', {
    filters: [{ field: 'status', op: 'EQUAL', value: 'published' }],
    limit: 50,
  });
  assert.deepEqual(single, {
    structuredQuery: {
      from: [{ collectionId: 'communityPosts' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'published' },
        },
      },
      limit: 50,
    },
  });

  const multi = buildStructuredQueryPayload('ads', {
    filters: [
      { field: 'status', op: 'EQUAL', value: 'active' },
      { field: 'approvalStatus', op: 'EQUAL', value: 'approved' },
    ],
  });
  const sq = multi.structuredQuery as Record<string, unknown>;
  const where = sq.where as { compositeFilter: { op: string; filters: unknown[] } };
  assert.equal(where.compositeFilter.op, 'AND');
  assert.equal(where.compositeFilter.filters.length, 2);
});

test('buildCommitWritesPayload generates upsert and delete entries with full document paths', () => {
  const prefix = 'projects/p1/databases/db1/documents';
  const writes = buildCommitWritesPayload(
    [
      { type: 'upsert', collection: 'contestEntries', docId: 'e1', data: { id: 'e1', views: 5 } },
      { type: 'delete', collection: 'communitySessions', docId: 'tok1' },
    ],
    prefix
  );
  assert.equal(writes.length, 2);
  assert.equal((writes[0].update as { name: string }).name, `${prefix}/contestEntries/e1`);
  assert.equal(writes[1].delete, `${prefix}/communitySessions/tok1`);
  assert.equal(extractDocIdFromName(`${prefix}/contestEntries/e1`), 'e1');
});

test('parseServiceAccountCredentials reads JSON or individual env vars and normalizes escaped newlines', () => {
  const parsed = parseServiceAccountCredentials({
    FIREBASE_CLIENT_EMAIL: 'svc@test.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
  });
  assert.ok(parsed);
  assert.equal(parsed?.clientEmail, 'svc@test.iam.gserviceaccount.com');
  assert.ok(parsed?.privateKey.includes('\nabc\n'));

  assert.equal(parseServiceAccountCredentials({}), null);
});
