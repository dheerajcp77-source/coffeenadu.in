export const MALNAD_HERO_IMAGE_PATH =
  '/assets/aistudio/ChatGPT_Image_Dec_6__2026__03_38_17_PM_89f8eb22.png';

export interface SeamlessRainLayerSpec {
  id: 'far' | 'near';
  tileWidthPx: number;
  tileHeightPx: number;
  shiftXPx: number;
  shiftYPx: number;
  durationSeconds: number;
}

export const MALNAD_RAIN_LAYERS: readonly SeamlessRainLayerSpec[] = [
  {
    id: 'far',
    tileWidthPx: 64,
    tileHeightPx: 192,
    shiftXPx: -64,
    shiftYPx: 192,
    durationSeconds: 1.75,
  },
  {
    id: 'near',
    tileWidthPx: 88,
    tileHeightPx: 264,
    shiftXPx: -88,
    shiftYPx: 264,
    durationSeconds: 1.15,
  },
] as const;

export function isSeamlessRainLoop(spec: SeamlessRainLayerSpec): boolean {
  if (spec.tileWidthPx <= 0 || spec.tileHeightPx <= 0 || spec.durationSeconds <= 0) {
    return false;
  }
  const exactHorizontalTileMultiple = Math.abs(spec.shiftXPx) % spec.tileWidthPx === 0;
  const exactVerticalTileMultiple = Math.abs(spec.shiftYPx) % spec.tileHeightPx === 0;
  return exactHorizontalTileMultiple && exactVerticalTileMultiple;
}

export function getRainSlantDegrees(spec: SeamlessRainLayerSpec): number {
  if (spec.shiftYPx === 0) return 0;
  return Number(((Math.atan2(Math.abs(spec.shiftXPx), Math.abs(spec.shiftYPx)) * 180) / Math.PI).toFixed(2));
}
