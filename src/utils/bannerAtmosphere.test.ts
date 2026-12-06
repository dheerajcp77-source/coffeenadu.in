import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MALNAD_HERO_IMAGE_PATH,
  MALNAD_RAIN_LAYERS,
  getRainSlantDegrees,
  isSeamlessRainLoop,
} from './bannerAtmosphere';

test('banner references the approved local Malnad landscape asset in public/', () => {
  assert.equal(
    MALNAD_HERO_IMAGE_PATH,
    '/assets/aistudio/ChatGPT_Image_Dec_6__2026__03_38_17_PM_89f8eb22.png'
  );
  const resolved = path.join(process.cwd(), 'public', MALNAD_HERO_IMAGE_PATH.replace(/^\//, ''));
  assert.equal(fs.existsSync(resolved), true, `Expected asset file to exist at ${resolved}`);
});

test('all fine rain parallax layers loop seamlessly across integer tile boundaries at matching slant angle', () => {
  assert.equal(MALNAD_RAIN_LAYERS.length, 2);
  const angles = MALNAD_RAIN_LAYERS.map((layer) => {
    assert.equal(isSeamlessRainLoop(layer), true, `Layer ${layer.id} must wrap cleanly`);
    return getRainSlantDegrees(layer);
  });
  assert.equal(angles[0], angles[1]);
  assert.ok(angles[0] > 15 && angles[0] < 22, `Expected subtle monsoon slant, got ${angles[0]}deg`);
});
