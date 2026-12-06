import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearFirestoreQuotaExceeded,
  getQuotaStatus,
  isFirestoreQuotaError,
  isQuotaCooldownActive,
  markFirestoreQuotaExceeded,
  subscribeToQuotaStatus,
} from './firestoreOptimizer';

test('isFirestoreQuotaError matches genuine quota and HTTP 429 errors without false positives on IDs', () => {
  assert.equal(isFirestoreQuotaError({ code: 'resource-exhausted' }), true);
  assert.equal(
    isFirestoreQuotaError(new Error('RESOURCE_EXHAUSTED: Free daily read units exhausted')),
    true
  );
  assert.equal(isFirestoreQuotaError({ status: 429, message: 'Too Many Requests' }), true);
  assert.equal(isFirestoreQuotaError('HTTP 429 from Firestore backend'), true);
  assert.equal(isFirestoreQuotaError('Firestore quota exceeded for project'), true);

  // Must NOT trigger on timestamps, post IDs, or non-quota errors containing 429
  assert.equal(
    isFirestoreQuotaError(new Error('Document post-1742912345 not found')),
    false
  );
  assert.equal(isFirestoreQuotaError({ code: 'unavailable', message: 'Network timeout 4290ms' }), false);
  assert.equal(isFirestoreQuotaError(null), false);
});

test('markFirestoreQuotaExceeded and clearFirestoreQuotaExceeded update status and notify listeners cleanly', () => {
  clearFirestoreQuotaExceeded();

  const observed: boolean[] = [];
  const unsub = subscribeToQuotaStatus((status) => {
    observed.push(status.quotaExceeded);
  });

  try {
    assert.equal(getQuotaStatus().quotaExceeded, false);
    assert.equal(isQuotaCooldownActive(), false);

    markFirestoreQuotaExceeded(new Error('Free daily read units exhausted'));
    assert.equal(getQuotaStatus().quotaExceeded, true);
    assert.equal(isQuotaCooldownActive(), true);
    assert.match(getQuotaStatus().message, /Daily free Firebase Firestore read quota/i);

    clearFirestoreQuotaExceeded();
    assert.equal(getQuotaStatus().quotaExceeded, false);
    assert.equal(isQuotaCooldownActive(), false);
    assert.deepEqual(observed, [false, true, false]);
  } finally {
    unsub();
    clearFirestoreQuotaExceeded();
  }
});
