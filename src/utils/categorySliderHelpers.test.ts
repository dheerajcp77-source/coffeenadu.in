import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceSliderPosition, computeManualStepTarget } from './categorySliderHelpers';

test('advanceSliderPosition advances smoothly and wraps seamlessly at loopPeriodPx', () => {
  const step1 = advanceSliderPosition({
    currentPosPx: 100,
    loopPeriodPx: 1200,
    speedPxPerSec: 80,
    deltaSeconds: 0.02,
  });
  assert.equal(Number(step1.toFixed(2)), 101.6);

  const wrapped = advanceSliderPosition({
    currentPosPx: 1199,
    loopPeriodPx: 1200,
    speedPxPerSec: 80,
    deltaSeconds: 0.025,
  });
  assert.equal(Number(wrapped.toFixed(2)), 1);
});

test('advanceSliderPosition clamps large frame gaps to avoid tab-switch jumps', () => {
  const step = advanceSliderPosition({
    currentPosPx: 0,
    loopPeriodPx: 1500,
    speedPxPerSec: 80,
    deltaSeconds: 4.5,
  });
  assert.equal(Number(step.toFixed(2)), 6.4); // 80 * 0.08s clamp
});

test('computeManualStepTarget wraps cleanly when stepping left near start or right past period', () => {
  const leftNearStart = computeManualStepTarget(40, 'left', 280, 1200);
  assert.equal(leftNearStart.resetBeforeScrollTo, 1240);
  assert.equal(leftNearStart.targetScrollLeft, 960);

  const rightNormal = computeManualStepTarget(120, 'right', 280, 1200);
  assert.equal(rightNormal.resetBeforeScrollTo, undefined);
  assert.equal(rightNormal.targetScrollLeft, 400);
});
