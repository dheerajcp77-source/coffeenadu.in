export interface AutoSliderStepInput {
  currentPosPx: number;
  loopPeriodPx: number;
  speedPxPerSec: number;
  deltaSeconds: number;
}

/**
 * Computes the next seamless floating-point scrollLeft offset for an
 * infinite-loop horizontal category strip moving continuously rightward.
 */
export function advanceSliderPosition({
  currentPosPx,
  loopPeriodPx,
  speedPxPerSec,
  deltaSeconds,
}: AutoSliderStepInput): number {
  if (loopPeriodPx <= 0 || speedPxPerSec <= 0 || deltaSeconds <= 0) {
    return currentPosPx;
  }
  const clampedDelta = Math.min(0.08, deltaSeconds);
  const next = currentPosPx + speedPxPerSec * clampedDelta;
  return next >= loopPeriodPx ? next % loopPeriodPx : next;
}

/**
 * Computes a wrapped target scroll position when a user clicks left/right
 * manual controls on a looped horizontal strip.
 */
export function computeManualStepTarget(
  currentScrollLeft: number,
  direction: 'left' | 'right',
  stepPx: number,
  loopPeriodPx: number
): { resetBeforeScrollTo?: number; targetScrollLeft: number } {
  const safeStep = Math.max(80, stepPx);
  if (direction === 'right') {
    if (loopPeriodPx > 0 && currentScrollLeft >= loopPeriodPx) {
      const wrapped = currentScrollLeft % loopPeriodPx;
      return { resetBeforeScrollTo: wrapped, targetScrollLeft: wrapped + safeStep };
    }
    return { targetScrollLeft: currentScrollLeft + safeStep };
  }

  if (loopPeriodPx > 0 && currentScrollLeft < safeStep) {
    const shifted = currentScrollLeft + loopPeriodPx;
    return { resetBeforeScrollTo: shifted, targetScrollLeft: Math.max(0, shifted - safeStep) };
  }
  return { targetScrollLeft: Math.max(0, currentScrollLeft - safeStep) };
}
