import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveNewsPhotoOverlayFlags,
  toggleNewsPhotoOverlayOption,
  type NewsPhotoOverlayMode,
} from './watermarkOptions';

test('resolveNewsPhotoOverlayFlags maps all 4 explicit overlayMode values accurately', () => {
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ overlayMode: 'none' }), {
    includeLogo: false,
    includeMiddleBrand: false,
    largerLogo: false,
  });
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ overlayMode: 'text_only' }), {
    includeLogo: false,
    includeMiddleBrand: true,
    largerLogo: false,
  });
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ overlayMode: 'logo_only' }), {
    includeLogo: true,
    includeMiddleBrand: false,
    largerLogo: true,
  });
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ overlayMode: 'both' }), {
    includeLogo: true,
    includeMiddleBrand: true,
    largerLogo: true,
  });
});

test('resolveNewsPhotoOverlayFlags preserves backwards compatibility for existing callers', () => {
  // AdminEventModal calls { includeMiddleBrand: false } -> logo only (standard size)
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ includeMiddleBrand: false }), {
    includeLogo: true,
    includeMiddleBrand: false,
    largerLogo: false,
  });
  // Admin2MediaSection calls { includeMiddleBrand: true } -> both logo + text
  assert.deepEqual(resolveNewsPhotoOverlayFlags({ includeMiddleBrand: true }), {
    includeLogo: true,
    includeMiddleBrand: true,
    largerLogo: true,
  });
  // Default with no options -> both
  assert.deepEqual(resolveNewsPhotoOverlayFlags(), {
    includeLogo: true,
    includeMiddleBrand: true,
    largerLogo: true,
  });
});

test('toggleNewsPhotoOverlayOption handles checking, switching, and unchecking back to none', () => {
  let mode: NewsPhotoOverlayMode = 'none';

  mode = toggleNewsPhotoOverlayOption(mode, 'text_only', true);
  assert.equal(mode, 'text_only');

  mode = toggleNewsPhotoOverlayOption(mode, 'logo_only', true);
  assert.equal(mode, 'logo_only');

  mode = toggleNewsPhotoOverlayOption(mode, 'both', true);
  assert.equal(mode, 'both');

  // Unticking active option returns to 'none'
  mode = toggleNewsPhotoOverlayOption(mode, 'both', false);
  assert.equal(mode, 'none');

  // Unticking an inactive option does not disturb current selection
  mode = toggleNewsPhotoOverlayOption('logo_only', 'text_only', false);
  assert.equal(mode, 'logo_only');
});
