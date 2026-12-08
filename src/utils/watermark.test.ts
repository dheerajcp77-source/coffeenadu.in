import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveNewsPhotoOverlayFlags,
  resolveWatermarkOverlayOptions,
  shouldApplyLargerCircularLogo,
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

test('resolveWatermarkOverlayOptions handles independent logo & text overlay tickboxes', () => {
  assert.deepEqual(
    resolveWatermarkOverlayOptions({ applyLogo: false, applyTextOverlay: false }, true),
    { applyLogo: false, applyTextOverlay: false }
  );
  assert.deepEqual(
    resolveWatermarkOverlayOptions({ applyLogo: true, applyTextOverlay: false }, true),
    { applyLogo: true, applyTextOverlay: false }
  );
  assert.deepEqual(
    resolveWatermarkOverlayOptions({ applyLogo: false, applyTextOverlay: true }, true),
    { applyLogo: false, applyTextOverlay: true }
  );
  assert.deepEqual(
    resolveWatermarkOverlayOptions({ applyLogo: true, applyTextOverlay: true }, false),
    { applyLogo: true, applyTextOverlay: true }
  );
});

test('resolveWatermarkOverlayOptions and shouldApplyLargerCircularLogo preserve legacy callers', () => {
  // AdminEventModal: { includeMiddleBrand: false } -> logo only, standard size
  const eventOpts = { includeMiddleBrand: false };
  const resolvedEvent = resolveWatermarkOverlayOptions(eventOpts, true);
  assert.deepEqual(resolvedEvent, { applyLogo: true, applyTextOverlay: false });
  assert.equal(shouldApplyLargerCircularLogo(eventOpts, resolvedEvent.applyTextOverlay), false);

  // Admin2MediaSection: { includeMiddleBrand: true } -> logo + text, larger logo
  const mediaOpts = { includeMiddleBrand: true };
  const resolvedMedia = resolveWatermarkOverlayOptions(mediaOpts, true);
  assert.deepEqual(resolvedMedia, { applyLogo: true, applyTextOverlay: true });
  assert.equal(shouldApplyLargerCircularLogo(mediaOpts, resolvedMedia.applyTextOverlay), true);

  // AdminArticleModal with logo only checked -> larger logo preserved
  const articleLogoOnly = { applyLogo: true, applyTextOverlay: false };
  const resolvedArticleLogoOnly = resolveWatermarkOverlayOptions(articleLogoOnly, true);
  assert.equal(
    shouldApplyLargerCircularLogo(articleLogoOnly, resolvedArticleLogoOnly.applyTextOverlay),
    true
  );
});

