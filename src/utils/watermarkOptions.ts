export type NewsPhotoOverlayMode = 'none' | 'text_only' | 'logo_only' | 'both';

export interface NewsPhotoOverlayOptions {
  overlayMode?: NewsPhotoOverlayMode;
  includeLogo?: boolean;
  includeMiddleBrand?: boolean;
  largerLogo?: boolean;
}

/**
 * Resolves whether to draw the circular top-left logo and/or middle brand text.
 * Supports explicit `overlayMode` ('none' | 'text_only' | 'logo_only' | 'both')
 * while remaining 100% backwards-compatible with legacy callers using `includeMiddleBrand`.
 */
export function resolveNewsPhotoOverlayFlags(options?: NewsPhotoOverlayOptions): {
  includeLogo: boolean;
  includeMiddleBrand: boolean;
  largerLogo: boolean;
} {
  if (options?.overlayMode) {
    switch (options.overlayMode) {
      case 'none':
        return { includeLogo: false, includeMiddleBrand: false, largerLogo: false };
      case 'text_only':
        return { includeLogo: false, includeMiddleBrand: true, largerLogo: false };
      case 'logo_only':
        return {
          includeLogo: true,
          includeMiddleBrand: false,
          largerLogo: options.largerLogo !== false,
        };
      case 'both':
        return {
          includeLogo: true,
          includeMiddleBrand: true,
          largerLogo: options.largerLogo !== false,
        };
    }
  }

  const includeMiddleBrand = options?.includeMiddleBrand !== false;
  const includeLogo = options?.includeLogo !== false;
  return {
    includeLogo,
    includeMiddleBrand,
    largerLogo: options?.largerLogo ?? includeMiddleBrand,
  };
}

/**
 * Handles mutually exclusive checkbox toggles for the 3 overlay tick boxes:
 * 'text_only', 'logo_only', and 'both'. Unticking the active option returns 'none'.
 */
export function toggleNewsPhotoOverlayOption(
  current: NewsPhotoOverlayMode,
  option: Exclude<NewsPhotoOverlayMode, 'none'>,
  checked: boolean
): NewsPhotoOverlayMode {
  if (checked) {
    return option;
  }
  return current === option ? 'none' : current;
}

export interface WatermarkOverlayOptions {
  applyLogo?: boolean;
  applyTextOverlay?: boolean;
  includeMiddleBrand?: boolean;
}

export function resolveWatermarkOverlayOptions(
  options?: WatermarkOverlayOptions,
  defaultTextOverlay = false
): { applyLogo: boolean; applyTextOverlay: boolean } {
  const applyLogo = options?.applyLogo !== false;
  const applyTextOverlay =
    options?.applyTextOverlay !== undefined
      ? Boolean(options.applyTextOverlay)
      : options?.includeMiddleBrand !== undefined
      ? Boolean(options.includeMiddleBrand)
      : defaultTextOverlay;
  return { applyLogo, applyTextOverlay };
}

export function shouldApplyLargerCircularLogo(
  options?: WatermarkOverlayOptions,
  resolvedTextOverlay = false
): boolean {
  return resolvedTextOverlay || options?.applyLogo !== undefined;
}

