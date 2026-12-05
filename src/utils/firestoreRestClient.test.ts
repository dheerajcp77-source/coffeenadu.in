import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommitWritesPayload,
  buildStructuredQueryPayload,
  decodeFirestoreDoc,
  encodeFirestoreFields,
  extractDocIdFromName,
  firestoreBatchCommit,
  fromFirestoreValue,
  parseServiceAccountCredentials,
  toFirestoreValue,
} from './firestoreRestClient.ts';
import { pushCommunityContestDeltaToFirebase } from './firebaseDomainSync.ts';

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

test('buildCommitWritesPayload adds currentDocument.exists=false when createOnly is true', () => {
  const prefix = 'projects/p1/databases/db1/documents';
  const writes = buildCommitWritesPayload(
    [
      {
        type: 'upsert',
        collection: 'communityPosts',
        docId: 'cpost-1',
        data: { id: 'cpost-1' },
        createOnly: true,
      },
      {
        type: 'upsert',
        collection: 'contestEntries',
        docId: 'centry-1',
        data: { id: 'centry-1' },
        createOnly: false,
      },
    ],
    prefix
  );
  assert.deepEqual(writes[0].currentDocument, { exists: false });
  assert.equal('currentDocument' in writes[1], false);
});

test('firestoreBatchCommit in public_api_key mode commits only createOnly allowlisted collections', async () => {
  const prevFetch = globalThis.fetch;
  const captured: {
    body: { writes?: Array<Record<string, unknown>> } | null;
    authHeader: string | null;
  } = { body: null, authHeader: null };
  globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const hdrs = new Headers(init?.headers);
    captured.authHeader = hdrs.get('authorization');
    captured.body = JSON.parse(String(init?.body || '{}')) as {
      writes?: Array<Record<string, unknown>>;
    };
    return new Response(JSON.stringify({ writeResults: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const res = await firestoreBatchCommit(
      [
        {
          type: 'upsert',
          collection: 'communityUsers',
          docId: 'cuser-1',
          data: { id: 'cuser-1' },
        },
        {
          type: 'upsert',
          collection: 'communityPosts',
          docId: 'cpost-1',
          data: { id: 'cpost-1' },
          createOnly: true,
        },
        {
          type: 'upsert',
          collection: 'contestEntries',
          docId: 'centry-1',
          data: { id: 'centry-1' },
          createOnly: true,
        },
        {
          type: 'upsert',
          collection: 'communityPendingUsers',
          docId: 'cpuser_centry-1',
          data: { id: 'cpuser_centry-1' },
          createOnly: true,
        },
        {
          type: 'upsert',
          collection: 'contestConfig',
          docId: 'current',
          data: { id: 'current' },
        },
      ],
      { publicOnly: true }
    );
    assert.equal(res.ok, true);
    assert.equal(res.committed, 3);
    assert.equal(captured.authHeader, null);
    assert.equal(captured.body?.writes?.length, 3);
    assert.ok(
      captured.body?.writes?.every(
        (w: Record<string, unknown>) =>
          (w.currentDocument as { exists?: boolean } | undefined)?.exists === false &&
          !/communityUsers\/|contestConfig\//.test(String((w.update as { name?: string })?.name || ''))
      )
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('pushCommunityContestDeltaToFirebase flags non-creatable public updates as deferredRequiresAuth', async () => {
  const res = await pushCommunityContestDeltaToFirebase(
    {
      contestEntry: {
        id: 'centry-test-1',
        postId: 'cpost-test-1',
        slug: 'test-news',
        competitionMonth: '2026-12',
        contributorUserId: 'cuser-test-1',
        contributorName: 'Harish',
        title: 'Test News',
        summary: 'Summary',
        location: 'ಕೊಪ್ಪ',
        publishedAt: '2026-12-05T10:00:00.000Z',
        eligibility: 'eligible',
        totalPageViews: 5,
        eligibleViews: 3,
        suspiciousBlockedViews: 0,
        suspiciousFlagged: false,
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:05:00.000Z',
      },
      bumpContestVersion: true,
    },
    undefined,
    { publicOnly: true }
  );
  assert.equal(res.ok, false);
  assert.equal(res.committed, 0);
  assert.equal(res.deferredRequiresAuth, true);
});
