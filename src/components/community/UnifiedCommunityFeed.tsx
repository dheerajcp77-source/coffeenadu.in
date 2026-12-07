import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  Flag,
  Link2,
  MapPin,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { DEFAULT_FEED_CATEGORIES } from '../../constants/platformCatalog';
import type { NewsArticle, ProgramEvent } from '../../types/news';
import type {
  FeedCategoryConfig,
  FeedCategoryId,
  PlatformLanguage,
  PlatformListing,
} from '../../types/platform';
import type { PublicCommunityPost } from '../../types/community';
import { buildKannadaArticleShareText } from '../../utils/newsHelpers';
import type { UnifiedFeedItem } from '../../utils/unifiedFeedHelpers';
import { CoffeeCupLogo } from '../CoffeeCupLogo';

interface UnifiedCommunityFeedProps {
  items: UnifiedFeedItem[];
  totalUnfilteredCount: number;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  language: PlatformLanguage;
  activeCategoryId: FeedCategoryId;
  feedCategories?: FeedCategoryConfig[];
  selectedLocation: string;
  searchQuery: string;
  sort: 'latest' | 'popular';
  onSortChange: (sort: 'latest' | 'popular') => void;
  showViewCounts?: boolean;
  onResetFilters: () => void;
  onAddInfoClick: () => void;
  onOpenArticle: (article: NewsArticle) => void;
  onOpenCommunityPost: (post: PublicCommunityPost) => void;
  onOpenPlatformListing: (listing: PlatformListing) => void;
  onOpenEvent: (ev: ProgramEvent) => void;
  onReportItem: (item: UnifiedFeedItem) => void;
  isItemSaved: (item: UnifiedFeedItem) => boolean;
  onToggleSaveItem: (item: UnifiedFeedItem) => void;
  onShareTracked?: (item: UnifiedFeedItem) => void;
  /** Optional clearly-labelled admin ad slot rendered cleanly between feed items */
  renderInlineAd?: (slotIndex: number) => React.ReactNode;
}

const PAGE_SIZE = 12;

function getAuthorInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'C';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function buildAbsoluteShareUrl(canonicalPath: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://www.coffeenadu.in';
  if (canonicalPath.startsWith('http://') || canonicalPath.startsWith('https://')) {
    return canonicalPath;
  }
  return `${origin}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`;
}

export const UnifiedCommunityFeed: React.FC<UnifiedCommunityFeedProps> = ({
  items,
  totalUnfilteredCount,
  loading,
  error,
  onRetry,
  language,
  activeCategoryId,
  feedCategories,
  selectedLocation,
  searchQuery,
  sort,
  onSortChange,
  showViewCounts = false,
  onResetFilters,
  onAddInfoClick,
  onOpenArticle,
  onOpenCommunityPost,
  onOpenPlatformListing,
  onOpenEvent,
  onReportItem,
  isItemSaved,
  onToggleSaveItem,
  onShareTracked,
  renderInlineAd,
}) => {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Reset pagination smoothly when filter/sort changes
  const filterSignature = `${activeCategoryId}|${selectedLocation}|${searchQuery}|${sort}`;
  const [lastSig, setLastSig] = useState(filterSignature);
  if (filterSignature !== lastSig) {
    setLastSig(filterSignature);
    setVisibleCount(PAGE_SIZE);
  }

  const activeCategoryMeta = useMemo(() => {
    const list =
      feedCategories && feedCategories.length > 0 ? feedCategories : DEFAULT_FEED_CATEGORIES;
    return list.find((c) => c.id === activeCategoryId) || list[0];
  }, [feedCategories, activeCategoryId]);

  const hasActiveFilter =
    activeCategoryId !== 'all' ||
    (selectedLocation !== '' && selectedLocation !== 'All') ||
    searchQuery.trim() !== '';

  // Deduplicated slice for pagination
  const visibleItems = useMemo(() => {
    const seen = new Set<string>();
    const out: UnifiedFeedItem[] = [];
    for (const item of items) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      out.push(item);
      if (out.length >= visibleCount) break;
    }
    return out;
  }, [items, visibleCount]);

  const remainingCount = Math.max(0, items.length - visibleItems.length);

  const handleOpenItem = (item: UnifiedFeedItem) => {
    if (item.source === 'news' && item.newsArticle) {
      onOpenArticle(item.newsArticle);
    } else if (item.source === 'community' && item.communityPost) {
      onOpenCommunityPost(item.communityPost);
    } else if (item.source === 'platform' && item.platformListing) {
      onOpenPlatformListing(item.platformListing);
    } else if (item.source === 'event' && item.programEvent) {
      onOpenEvent(item.programEvent);
    }
  };

  const handleCopyLink = async (item: UnifiedFeedItem) => {
    const url = buildAbsoluteShareUrl(item.canonicalPath);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
    }
    setCopiedKey(item.key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === item.key ? null : prev));
    }, 2000);
  };

  const handleShareWhatsApp = (item: UnifiedFeedItem) => {
    const url = buildAbsoluteShareUrl(item.canonicalPath);
    let text: string;
    if (item.source === 'news' && item.newsArticle) {
      // STRICT PRESERVATION: Bold headline + NO description + promo footer for ALL news articles!
      text = buildKannadaArticleShareText(item.newsArticle, url, item.location);
    } else {
      const priceLine = item.priceLabel ? `\n💰 ${item.priceLabel}` : '';
      text = `*${item.title}*\n📍 ${item.location} · ${item.categoryLabelKn}${priceLine}\n${url}\n\nCOFFEENADU COMMUNITY | ಕಾಫಿನಾಡು ಸಮುದಾಯ`;
    }

    onShareTracked?.(item);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleNativeShare = async (item: UnifiedFeedItem) => {
    const url = buildAbsoluteShareUrl(item.canonicalPath);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: item.title,
          text: item.source === 'news' ? item.title : `${item.title} — ${item.location}`,
          url,
        });
        onShareTracked?.(item);
        return;
      } catch {
        // User cancelled or unsupported; fallback to WhatsApp
      }
    }
    handleShareWhatsApp(item);
  };

  return (
    <section
      aria-label="Coffeenadu Community Feed"
      data-testid="unified-community-feed"
      className="space-y-4"
    >
      {/* Main Feed Masthead Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-[#0F172A] dark:text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>COFFEENADU COMMUNITY</span>
            <span className="text-[#3B82F6] dark:text-[#60A5FA] font-normal" aria-hidden="true">
              |
            </span>
            <span className="font-kannada text-[#2563EB] dark:text-[#60A5FA]">
              ಕಾಫಿನಾಡು ಸಮುದಾಯ
            </span>
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {hasActiveFilter ? (
              <span>
                {language === 'kn' ? activeCategoryMeta?.labelKn : activeCategoryMeta?.labelEn}
                {selectedLocation !== 'All' ? ` · ${selectedLocation}` : ''}
                {searchQuery.trim() ? ` · “${searchQuery.trim()}”` : ''} ·{' '}
                <strong className="text-[#0F172A] dark:text-white tabular-nums">
                  {items.length}
                </strong>{' '}
                {language === 'kn' ? 'ಪೋಸ್ಟ್‌ಗಳು' : 'posts'}
              </span>
            ) : (
              <span>
                {language === 'kn'
                  ? `ಮಲೆನಾಡಿನ ಸುದ್ದಿ, ಅಂಗಡಿಗಳು, ಖರೀದಿ–ಮಾರಾಟ, ಉದ್ಯೋಗ, ಕೃಷಿ ಮತ್ತು ಸಮುದಾಯ ಮಾಹಿತಿ (${totalUnfilteredCount})`
                  : `Unified Malnad feed: Local news, shops, buy & sell, jobs, farming & community updates (${totalUnfilteredCount})`}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Show Most Viewed sort ONLY if Admin explicitly enabled showViewCounts */}
          {showViewCounts && (
            <div
              role="group"
              aria-label="Sort feed"
              className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0F172A] p-0.5 text-xs font-bold"
            >
              <button
                type="button"
                onClick={() => onSortChange('latest')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer min-h-[36px] ${
                  sort === 'latest'
                    ? 'bg-[#2563EB] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {language === 'kn' ? 'ಇತ್ತೀಚಿನ' : 'Latest'}
              </button>
              <button
                type="button"
                onClick={() => onSortChange('popular')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer min-h-[36px] ${
                  sort === 'popular'
                    ? 'bg-[#2563EB] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {language === 'kn' ? 'ಜನಪ್ರಿಯ' : 'Popular'}
              </button>
            </div>
          )}

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#BFDBFE] dark:border-slate-700 bg-[#EFF6FF] dark:bg-[#0F172A] text-xs font-bold text-[#0F172A] dark:text-white hover:bg-[#DBEAFE] dark:hover:bg-slate-800 cursor-pointer min-h-[40px]"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>{language === 'kn' ? 'ಎಲ್ಲಾ ತೋರಿಸಿ' : 'Show All'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAddInfoClick}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white text-xs font-extrabold transition-all cursor-pointer min-h-[40px] font-kannada shadow-2xs"
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span>{language === 'kn' ? 'ನಿಮ್ಮ ಮಾಹಿತಿ ಸೇರಿಸಿ' : 'Add Info'}</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-sm font-semibold text-rose-800 dark:text-rose-200">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer min-h-[40px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{language === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}</span>
            </button>
          )}
        </div>
      )}

      {/* Initial Loading Skeleton */}
      {loading && items.length === 0 && (
        <div className="space-y-4" aria-busy="true" aria-label="Loading community feed">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] p-5 space-y-3 animate-pulse"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3 w-52 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
              <div className="h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-56 w-full rounded-xl bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] p-8 sm:p-10 text-center space-y-4">
          <h2 className="font-kannada text-lg font-extrabold text-[#0F172A] dark:text-white">
            {language === 'kn'
              ? 'ಈ ವಿಭಾಗದಲ್ಲಿ ಸದ್ಯ ಯಾವುದೇ ಪೋಸ್ಟ್ ಲಭ್ಯವಿಲ್ಲ'
              : 'No posts match this filter yet'}
          </h2>
          <p className="font-kannada text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {language === 'kn'
              ? 'ಎಲ್ಲಾ ಮಾಹಿತಿಯನ್ನು ನೋಡಲು ಫಿಲ್ಟರ್ ತೆರವುಗೊಳಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಊರಿನ ಮಾಹಿತಿಯನ್ನು ಮೊದಲ ಬಾರಿಗೆ ಸೇರಿಸಿ.'
              : 'Reset filters to view the full Malnad feed, or be the first to share local information in this category.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] dark:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700 text-xs sm:text-sm font-bold cursor-pointer min-h-[44px]"
              >
                <RotateCcw className="w-4 h-4 text-[#60A5FA]" />
                <span>{language === 'kn' ? 'ಎಲ್ಲಾ ಪೋಸ್ಟ್ ನೋಡಿ' : 'Reset Filters'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onAddInfoClick}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px] font-kannada"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{language === 'kn' ? 'ನಿಮ್ಮ ಮಾಹಿತಿ ಸೇರಿಸಿ' : 'Add Your Information'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Unified Social Feed Cards — Uncropped Full Images, Clear Editorial vs Community Distinction, Zero Visible View Counts */}
      {visibleItems.length > 0 && (
        <div className="space-y-5">
          {visibleItems.map((item, idx) => {
            const saved = isItemSaved(item);
            const copied = copiedKey === item.key;
            const validImages = item.images.filter((src) => !brokenImages[`${item.key}:${src}`]);
            const categoryLabel =
              language === 'kn' ? item.categoryLabelKn : item.categoryLabelEn;
            const isEditorialNews = item.source === 'news';

            return (
              <React.Fragment key={item.key}>
                <article
                  data-testid="community-feed-card"
                  data-source={item.source}
                  className={`rounded-2xl border bg-white dark:bg-[#162032] shadow-2xs transition-colors overflow-hidden ${
                    isEditorialNews
                      ? 'border-slate-200 dark:border-slate-800 hover:border-[#3B82F6]/70 dark:hover:border-[#60A5FA]/60'
                      : 'border-slate-200 dark:border-slate-800 hover:border-[#3B82F6]/60 dark:hover:border-[#60A5FA]/50'
                  }`}
                >
                  {/* Threads-Style Post Layout: Avatar + Thread Line + Author/Content/Optional Media */}
                  <div className="px-4 pt-4 pb-4 sm:px-5 sm:pt-5 flex items-stretch gap-3">
                    {/* Left Thread Column */}
                    <div className="flex flex-col items-center shrink-0">
                      {item.isOfficialBrand ? (
                        <CoffeeCupLogo className="w-10 h-10 shrink-0" />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-10 h-10 rounded-full bg-[#0F172A] dark:bg-[#1E3A8A]/60 text-[#60A5FA] font-bold text-xs flex items-center justify-center shrink-0 ring-1 ring-[#BFDBFE] dark:ring-[#3B82F6]/40"
                        >
                          {getAuthorInitials(item.authorName)}
                        </div>
                      )}
                      <div
                        aria-hidden="true"
                        className="mt-2 w-[2px] flex-1 rounded-full bg-slate-200 dark:bg-slate-800"
                      />
                    </div>

                    {/* Right Thread Content Column */}
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-extrabold text-[#0F172A] dark:text-white truncate">
                              {item.authorName}
                            </span>
                            {item.verified && (
                              <ShieldCheck
                                className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0"
                                aria-label="Verified editorial desk"
                              />
                            )}
                            <span className="text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA]">
                              ·{' '}
                              {item.isContestEntry
                                ? language === 'kn'
                                  ? 'ಸ್ಪರ್ಧಾ ಸುದ್ದಿ · Contest Entry'
                                  : 'Contest Entry'
                                : isEditorialNews
                                  ? language === 'kn'
                                    ? 'ಸುದ್ದಿ'
                                    : 'Editorial'
                                  : language === 'kn'
                                    ? 'ಸಮುದಾಯ'
                                    : 'Community'}
                            </span>
                          </div>

                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-bold text-[#2563EB] dark:text-[#60A5FA] font-kannada">
                              {categoryLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 font-kannada">
                              <MapPin
                                className="w-3 h-3 shrink-0 text-slate-400 dark:text-slate-400"
                                aria-hidden="true"
                              />
                              {item.location}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-slate-500 dark:text-slate-400">
                              {item.publishedDateLabel}
                            </span>
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => onToggleSaveItem(item)}
                          aria-label={saved ? 'Remove bookmark' : 'Save post'}
                          title={saved ? 'Saved' : 'Save post'}
                          className={`p-2 rounded-xl border transition-colors cursor-pointer min-h-[40px] min-w-[40px] inline-flex items-center justify-center shrink-0 ${
                            saved
                              ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 border-[#BFDBFE] dark:border-[#3B82F6]/40 text-[#2563EB] dark:text-[#60A5FA]'
                              : 'bg-transparent border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {saved ? (
                            <BookmarkCheck className="w-4 h-4" />
                          ) : (
                            <Bookmark className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {/* Threads Text Body (omitted completely for pure image-only posts — zero empty placeholders) */}
                      {(item.title.trim() || item.description.trim() || item.priceLabel) && (
                        <div className="space-y-1.5">
                          {item.title.trim() && (
                            <h2 className="font-kannada text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white leading-snug">
                              <button
                                type="button"
                                onClick={() => handleOpenItem(item)}
                                className="text-left hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer focus-visible:outline-none focus-visible:underline"
                              >
                                {item.title}
                              </button>
                            </h2>
                          )}

                          {item.description.trim() && (
                            <p
                              className={`font-kannada text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line ${
                                validImages.length === 0 ? 'line-clamp-6' : 'line-clamp-3'
                              }`}
                            >
                              {item.description}
                            </p>
                          )}

                          {item.priceLabel && (
                            <div className="pt-0.5 text-xs sm:text-sm">
                              <span className="font-extrabold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                                {language === 'kn' ? 'ಬೆಲೆ:' : 'Price:'} {item.priceLabel}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Card Media: ONLY rendered when user uploaded a real, valid image */}
                      {validImages.length > 0 && (
                        <div className="pt-1">
                          {validImages.length === 1 ? (
                            <button
                              type="button"
                              onClick={() => handleOpenItem(item)}
                              className="block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0F172A] cursor-pointer"
                            >
                              <img
                                src={validImages[0]}
                                alt={item.title.trim() || `${item.authorName} — ${categoryLabel}`}
                                loading="lazy"
                                decoding="async"
                                data-testid="feed-card-image"
                                onError={() =>
                                  setBrokenImages((prev) => ({
                                    ...prev,
                                    [`${item.key}:${validImages[0]}`]: true,
                                  }))
                                }
                                className="w-full h-auto max-h-[640px] object-contain mx-auto block"
                              />
                            </button>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {validImages.slice(0, 3).map((imgSrc, imgIdx) => (
                                <button
                                  key={imgSrc}
                                  type="button"
                                  onClick={() => handleOpenItem(item)}
                                  className="relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center cursor-pointer"
                                >
                                  <img
                                    src={imgSrc}
                                    alt={`${item.title.trim() || item.authorName} (${imgIdx + 1})`}
                                    loading="lazy"
                                    decoding="async"
                                    data-testid="feed-card-image"
                                    onError={() =>
                                      setBrokenImages((prev) => ({
                                        ...prev,
                                        [`${item.key}:${imgSrc}`]: true,
                                      }))
                                    }
                                    className="w-full h-full object-contain"
                                  />
                                  {imgIdx === 2 && validImages.length > 3 && (
                                    <span className="absolute inset-0 bg-[#0F172A]/75 text-[#60A5FA] font-extrabold text-sm flex items-center justify-center">
                                      +{validImages.length - 3}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Action Bar (NO view counts shown unless admin explicitly turns showViewCounts ON) */}
                  <div className="px-3.5 sm:px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC]/80 dark:bg-[#0F172A]/80 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenItem(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold transition-colors cursor-pointer min-h-[40px] shadow-xs"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-white" />
                        <span className={language === 'kn' ? 'font-kannada' : ''}>
                          {item.source === 'news'
                            ? language === 'kn'
                              ? 'ಸಂಪೂರ್ಣ ಸುದ್ದಿ'
                              : 'Read Article'
                            : language === 'kn'
                              ? 'ವಿವರ ನೋಡಿ'
                              : 'Open Post'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleShareWhatsApp(item)}
                        aria-label={`Share ${item.title.trim() || item.authorName} on WhatsApp`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#BFDBFE] dark:border-[#1E3A8A] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#DBEAFE] dark:hover:bg-[#1E3A8A]/50 text-xs font-bold transition-colors cursor-pointer min-h-[40px]"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyLink(item)}
                        aria-label={`Copy permanent link for ${item.title.trim() || item.authorName}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162032] text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer min-h-[40px]"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                            <span>{language === 'kn' ? 'ಕಾಪಿ ಆಯಿತು' : 'Copied'}</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5" />
                            <span>{language === 'kn' ? 'ಲಿಂಕ್' : 'Copy Link'}</span>
                          </>
                        )}
                      </button>

                      {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                        <button
                          type="button"
                          onClick={() => void handleNativeShare(item)}
                          aria-label="Share"
                          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer min-h-[40px]"
                        >
                          <span>{language === 'kn' ? 'ಹಂಚಿ' : 'Share'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {showViewCounts && item.viewCount > 0 && (
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.viewCount.toLocaleString('en-IN')}{' '}
                          {language === 'kn' ? 'ವೀಕ್ಷಣೆ' : 'views'}
                        </span>
                      )}

                      {(item.source === 'news' ||
                        item.source === 'community' ||
                        item.source === 'platform') && (
                        <button
                          type="button"
                          onClick={() => onReportItem(item)}
                          aria-label={`Report ${item.title}`}
                          data-testid={`feed-report-btn-${item.id}`}
                          title={language === 'kn' ? 'ದೂರು ಸಲ್ಲಿಸಿ' : 'Report post'}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold transition-colors cursor-pointer min-h-[40px]"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">
                            {language === 'kn' ? 'ದೂರು' : 'Report'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>

                {/* Clearly Labelled Admin Advertisement Slot interleaved cleanly */}
                {renderInlineAd && (idx === 3 || idx === 9) && renderInlineAd(idx === 3 ? 0 : 1)}
              </React.Fragment>
            );
          })}

          {/* Reliable Load More Pagination */}
          {remainingCount > 0 && (
            <div className="pt-2 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-white dark:bg-[#162032] border border-[#BFDBFE] dark:border-[#1E3A8A] hover:border-[#2563EB] dark:hover:border-[#60A5FA] text-sm font-extrabold text-[#0F172A] dark:text-white shadow-2xs transition-colors cursor-pointer min-h-[46px]"
              >
                <span className={language === 'kn' ? 'font-kannada' : ''}>
                  {language === 'kn'
                    ? `ಇನ್ನಷ್ಟು ಪೋಸ್ಟ್‌ಗಳನ್ನು ನೋಡಿ (${remainingCount} ಬಾಕಿ)`
                    : `Load More Posts (${remainingCount} more)`}
                </span>
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {language === 'kn'
                  ? `${items.length} ರಲ್ಲಿ ${visibleItems.length} ತೋರಿಸಲಾಗುತ್ತಿದೆ`
                  : `Showing ${visibleItems.length} of ${items.length}`}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
