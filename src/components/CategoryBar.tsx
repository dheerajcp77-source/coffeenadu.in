import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Car,
  ChevronDown,
  CloudSun,
  Compass,
  Film,
  Flag,
  Globe,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  LayoutGrid,
  MapPin,
  Megaphone,
  Mountain,
  Newspaper,
  PhoneCall,
  Route,
  SearchCheck,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Sprout,
  Store,
  Tag,
  Theater,
  Trophy,
  Users,
  Vote,
  Wrench,
} from 'lucide-react';
import { KOPPA_PLACE_OPTIONS } from '../constants/newsData';
import { DEFAULT_FEED_CATEGORIES } from '../constants/platformCatalog';
import type { FilterCategory, NewsCategory } from '../types/news';
import type {
  FeedCategoryConfig,
  FeedCategoryId,
  PlatformLanguage,
  WeatherRainfallRecord,
} from '../types/platform';
import { MALNAD_HERO_IMAGE_PATH } from '../utils/bannerAtmosphere';
import { advanceSliderPosition, computeManualStepTarget } from '../utils/categorySliderHelpers';
import { getOrderedEnabledFeedCategories } from '../utils/unifiedFeedHelpers';

interface CategoryBarProps {
  /** Legacy News FilterCategory support (preserved for any callers) */
  activeCategory?: FilterCategory;
  onSelectCategory?: (category: FilterCategory) => void;
  /** Unified 31-Category Community Feed Filter */
  feedCategories?: FeedCategoryConfig[];
  activeFeedCategory: FeedCategoryId;
  onSelectFeedCategory: (categoryId: FeedCategoryId) => void;
  showCategoryGrid?: boolean;
  language?: PlatformLanguage;
  isAdsView?: boolean;
  onJumpToAds?: () => void;
  selectedLocation: string;
  onSelectLocation: (location: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onOpenAdvancedSearch?: () => void;
  latestWeather?: WeatherRainfallRecord | null;
  /** Optional slot rendered between Hero/Search and the 31-Category Grid (e.g. Community Invitation Banner) */
  bannerSlot?: React.ReactNode;
  /** Suppresses legacy collapsible banner when full CinematicHeroSection is rendered above */
  hideHeroBanner?: boolean;
}

function renderNewsCategoryIcon(category: FilterCategory) {
  switch (category) {
    case 'All':
      return <Newspaper className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Local':
      return <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Malnad':
      return <Mountain className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Agriculture':
      return <Sprout className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Health':
      return <HeartPulse className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Entertainment':
      return <Film className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Crime':
      return <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'General':
      return <Newspaper className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Politics':
      return <Vote className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Sports':
      return <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Special':
      return <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'State':
      return <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Nation':
      return <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Civic & Roads':
      return <Route className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Education':
      return <GraduationCap className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'Culture':
      return <Theater className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export const FEED_CATEGORY_ICON_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'layout-grid', label: 'Grid (All)' },
  { key: 'newspaper', label: 'Newspaper' },
  { key: 'map-pin', label: 'Location Pin' },
  { key: 'mountain', label: 'Malnad / Hills' },
  { key: 'sprout', label: 'Agriculture' },
  { key: 'shopping-bag', label: 'Buy & Sell' },
  { key: 'store', label: 'Shops & Business' },
  { key: 'briefcase', label: 'Jobs' },
  { key: 'home', label: 'Property' },
  { key: 'car', label: 'Vehicles' },
  { key: 'search-check', label: 'Lost & Found' },
  { key: 'wrench', label: 'Local Services' },
  { key: 'graduation-cap', label: 'Education' },
  { key: 'heart-pulse', label: 'Health' },
  { key: 'calendar', label: 'Events' },
  { key: 'compass', label: 'Tourism' },
  { key: 'users', label: 'Community' },
  { key: 'megaphone', label: 'Public Info' },
  { key: 'tag', label: 'Offers & Deals' },
  { key: 'landmark', label: 'Govt Schemes' },
  { key: 'phone-call', label: 'Contacts / Helpline' },
  { key: 'film', label: 'Entertainment' },
  { key: 'shield-alert', label: 'Crime / Safety' },
  { key: 'vote', label: 'Politics' },
  { key: 'trophy', label: 'Sports' },
  { key: 'theater', label: 'Culture' },
  { key: 'route', label: 'Civic & Roads' },
  { key: 'sparkles', label: 'Special Stories' },
  { key: 'building-2', label: 'State' },
  { key: 'flag', label: 'Nation' },
  { key: 'globe', label: 'General / World' },
];

export function renderFeedCategoryIcon(iconKey: string) {
  const cls = 'w-4 h-4 shrink-0';
  switch (iconKey) {
    case 'layout-grid':
      return <LayoutGrid className={cls} aria-hidden="true" />;
    case 'newspaper':
      return <Newspaper className={cls} aria-hidden="true" />;
    case 'map-pin':
      return <MapPin className={cls} aria-hidden="true" />;
    case 'mountain':
      return <Mountain className={cls} aria-hidden="true" />;
    case 'sprout':
      return <Sprout className={cls} aria-hidden="true" />;
    case 'heart-pulse':
      return <HeartPulse className={cls} aria-hidden="true" />;
    case 'film':
      return <Film className={cls} aria-hidden="true" />;
    case 'shield-alert':
      return <ShieldAlert className={cls} aria-hidden="true" />;
    case 'globe':
      return <Globe className={cls} aria-hidden="true" />;
    case 'users':
      return <Users className={cls} aria-hidden="true" />;
    case 'shopping-bag':
      return <ShoppingBag className={cls} aria-hidden="true" />;
    case 'briefcase':
      return <Briefcase className={cls} aria-hidden="true" />;
    case 'store':
      return <Store className={cls} aria-hidden="true" />;
    case 'calendar':
      return <Calendar className={cls} aria-hidden="true" />;
    case 'graduation-cap':
      return <GraduationCap className={cls} aria-hidden="true" />;
    case 'compass':
      return <Compass className={cls} aria-hidden="true" />;
    case 'home':
      return <Home className={cls} aria-hidden="true" />;
    case 'car':
      return <Car className={cls} aria-hidden="true" />;
    case 'search-check':
      return <SearchCheck className={cls} aria-hidden="true" />;
    case 'megaphone':
      return <Megaphone className={cls} aria-hidden="true" />;
    case 'wrench':
      return <Wrench className={cls} aria-hidden="true" />;
    case 'landmark':
      return <Landmark className={cls} aria-hidden="true" />;
    case 'tag':
      return <Tag className={cls} aria-hidden="true" />;
    case 'phone-call':
      return <PhoneCall className={cls} aria-hidden="true" />;
    case 'vote':
      return <Vote className={cls} aria-hidden="true" />;
    case 'trophy':
      return <Trophy className={cls} aria-hidden="true" />;
    case 'theater':
      return <Theater className={cls} aria-hidden="true" />;
    case 'route':
      return <Route className={cls} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={cls} aria-hidden="true" />;
    case 'building-2':
      return <Building2 className={cls} aria-hidden="true" />;
    case 'flag':
      return <Flag className={cls} aria-hidden="true" />;
    default:
      return <LayoutGrid className={cls} aria-hidden="true" />;
  }
}

export function getCategoryLabel(category: FilterCategory): string {
  if (category === 'All') return 'All News';
  return category;
}

export function getCategoryShortIcon(category: NewsCategory) {
  return renderNewsCategoryIcon(category);
}

export const PUBLISHED_NEWS_CATEGORY_IDS: ReadonlySet<FeedCategoryId> = new Set<FeedCategoryId>([
  'news',
  'local',
  'malnad',
  'politics',
  'health',
  'education',
  'agriculture',
  'sports',
  'crime',
  'entertainment',
  'culture',
  'civic-roads',
  'special',
  'state',
  'nation',
  'general',
]);

export function CategoryBar({
  feedCategories,
  activeFeedCategory,
  onSelectFeedCategory,
  showCategoryGrid = true,
  language = 'kn',
  isAdsView = false,
  selectedLocation,
  onSelectLocation,
  latestWeather,
  bannerSlot,
  hideHeroBanner = false,
}: CategoryBarProps) {
  const [heroCollapsed, setHeroCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const lastToggleAtRef = useRef(0);

  const newsScrollRef = useRef<HTMLDivElement | null>(null);
  const newsPrimaryGroupRef = useRef<HTMLDivElement | null>(null);
  const newsLoopGroupRef = useRef<HTMLDivElement | null>(null);

  const communityScrollRef = useRef<HTMLDivElement | null>(null);
  const communityPrimaryGroupRef = useRef<HTMLDivElement | null>(null);
  const communityLoopGroupRef = useRef<HTMLDivElement | null>(null);

  const newsPausedUntilRef = useRef(0);
  const newsHoverRef = useRef(false);
  const newsPosRef = useRef(0);
  const newsLastWrittenRef = useRef(0);

  const communityPausedUntilRef = useRef(0);
  const communityHoverRef = useRef(false);
  const communityPosRef = useRef(0);
  const communityLastWrittenRef = useRef(0);

  // Smooth scroll-collapse for the scenic Malnad hero banner with hysteresis so there is zero flicker.
  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        const now = Date.now();
        if (now - lastToggleAtRef.current < 280) return;

        if (!collapsedRef.current && y > 130) {
          collapsedRef.current = true;
          lastToggleAtRef.current = now;
          setHeroCollapsed(true);
        } else if (collapsedRef.current && y < 48) {
          collapsedRef.current = false;
          lastToggleAtRef.current = now;
          setHeroCollapsed(false);
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const visibleCategories = getOrderedEnabledFeedCategories(
    feedCategories && feedCategories.length > 0 ? feedCategories : DEFAULT_FEED_CATEGORIES
  );

  // Separate Published News categories (horizontal bar ABOVE) from Community categories (horizontal slider BELOW)
  const newsCategories = visibleCategories.filter((cat) => PUBLISHED_NEWS_CATEGORY_IDS.has(cat.id));
  const communityCategories = visibleCategories.filter(
    (cat) => !PUBLISHED_NEWS_CATEGORY_IDS.has(cat.id)
  );

  // Fast, smooth auto-scroll rightward on both News Categories & Community Categories while preserving full user scrolling.
  useEffect(() => {
    if (!showCategoryGrid) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) return;

    let newsPeriod = 0;
    let newsScrollable = false;
    let commPeriod = 0;
    let commScrollable = false;

    const measure = () => {
      const newsEl = newsScrollRef.current;
      const newsG1 = newsPrimaryGroupRef.current;
      const newsG2 = newsLoopGroupRef.current;
      if (newsEl && newsG1 && newsG2) {
        newsPeriod = Math.max(0, newsG2.offsetLeft - newsG1.offsetLeft);
        newsScrollable = newsPeriod > 0 && newsEl.scrollWidth > newsEl.clientWidth + 4;
      }

      const commEl = communityScrollRef.current;
      const commG1 = communityPrimaryGroupRef.current;
      const commG2 = communityLoopGroupRef.current;
      if (commEl && commG1 && commG2) {
        commPeriod = Math.max(0, commG2.offsetLeft - commG1.offsetLeft);
        commScrollable = commPeriod > 0 && commEl.scrollWidth > commEl.clientWidth + 4;
      }
    };

    measure();
    window.addEventListener('resize', measure);

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      const pausedByPref = document.documentElement.classList.contains('cn-reduced-motion');
      if (!document.hidden && !pausedByPref && dt > 0 && dt < 0.25) {
        const newsEl = newsScrollRef.current;
        if (newsEl && newsScrollable && !newsHoverRef.current && now >= newsPausedUntilRef.current) {
          newsPosRef.current = advanceSliderPosition({
            currentPosPx: newsPosRef.current,
            loopPeriodPx: newsPeriod,
            speedPxPerSec: 115,
            deltaSeconds: dt,
          });
          newsEl.scrollLeft = newsPosRef.current;
          newsLastWrittenRef.current = newsEl.scrollLeft;
        }

        const commEl = communityScrollRef.current;
        if (
          commEl &&
          commScrollable &&
          !communityHoverRef.current &&
          now >= communityPausedUntilRef.current
        ) {
          communityPosRef.current = advanceSliderPosition({
            currentPosPx: communityPosRef.current,
            loopPeriodPx: commPeriod,
            speedPxPerSec: 120,
            deltaSeconds: dt,
          });
          commEl.scrollLeft = communityPosRef.current;
          communityLastWrittenRef.current = commEl.scrollLeft;
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.removeEventListener('resize', measure);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [showCategoryGrid, newsCategories.length, communityCategories.length]);

  const scrollStrip = (
    el: HTMLDivElement | null,
    g1: HTMLDivElement | null,
    g2: HTMLDivElement | null,
    pausedUntilRef: React.MutableRefObject<number>,
    posRef: React.MutableRefObject<number>,
    lastWrittenRef: React.MutableRefObject<number>,
    direction: 'left' | 'right'
  ) => {
    if (!el) return;
    pausedUntilRef.current = performance.now() + 2600;
    const period = g1 && g2 ? g2.offsetLeft - g1.offsetLeft : 0;
    const plan = computeManualStepTarget(el.scrollLeft, direction, 280, period);
    if (plan.resetBeforeScrollTo !== undefined) {
      el.scrollLeft = plan.resetBeforeScrollTo;
      posRef.current = el.scrollLeft;
      lastWrittenRef.current = el.scrollLeft;
    }
    el.scrollTo({ left: plan.targetScrollLeft, behavior: 'smooth' });
    posRef.current = plan.targetScrollLeft;
    lastWrittenRef.current = plan.targetScrollLeft;
  };

  const scrollNewsStrip = (direction: 'left' | 'right') =>
    scrollStrip(
      newsScrollRef.current,
      newsPrimaryGroupRef.current,
      newsLoopGroupRef.current,
      newsPausedUntilRef,
      newsPosRef,
      newsLastWrittenRef,
      direction
    );

  const scrollCommunityStrip = (direction: 'left' | 'right') =>
    scrollStrip(
      communityScrollRef.current,
      communityPrimaryGroupRef.current,
      communityLoopGroupRef.current,
      communityPausedUntilRef,
      communityPosRef,
      communityLastWrittenRef,
      direction
    );

  const handleTrackUserScroll = (
    el: HTMLDivElement,
    pausedUntilRef: React.MutableRefObject<number>,
    posRef: React.MutableRefObject<number>,
    lastWrittenRef: React.MutableRefObject<number>
  ) => {
    if (Math.abs(el.scrollLeft - lastWrittenRef.current) > 3) {
      posRef.current = el.scrollLeft;
      lastWrittenRef.current = el.scrollLeft;
      pausedUntilRef.current = performance.now() + 2200;
    }
  };

  const formattedToday = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const weatherTemp =
    latestWeather?.tempMaxC !== undefined && latestWeather?.tempMaxC !== null
      ? `${latestWeather.tempMaxC}°C`
      : '26°C';
  const weatherDesc =
    language === 'kn'
      ? latestWeather?.conditionKn || 'ಮಂಜು ಮತ್ತು ಭಾಗಶಃ ಮೋಡ'
      : latestWeather?.conditionEn || 'Misty & Partly Cloudy';

  return (
    <div className="bg-[#F8FAFC] dark:bg-[#0B1120] transition-colors">
      {/* Collapsible Scenic Malnad Hero Banner (suppressed when full CinematicHeroSection is active) */}
      {!hideHeroBanner && (
      <>
      <div
        data-testid="malnad-hero-wrapper"
        data-collapsed={heroCollapsed ? 'true' : 'false'}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
          heroCollapsed ? 'grid-rows-[0fr] opacity-0 pointer-events-none' : 'grid-rows-[1fr] opacity-100'
        }`}
      >
        <section
          aria-label="Koppa and Malnad overview"
          aria-hidden={heroCollapsed}
          className="overflow-hidden min-h-0"
        >
          <div className="relative max-w-7xl mx-auto px-0 sm:px-6 lg:px-8 sm:pt-3">
            <div className="relative min-h-[168px] sm:min-h-[192px] sm:rounded-2xl overflow-hidden border-b sm:border border-[#2563EB]/30 dark:border-slate-800 bg-[#0B1120] shadow-xs">
              {/* Right-weighted Malnad Scenic Stage keeping left dark & uncluttered behind text */}
              <div
                aria-hidden="true"
                className="cn-malnad-stage-mask absolute inset-y-0 right-0 w-[92%] sm:w-[76%] lg:w-[62%] xl:w-[58%] pointer-events-none select-none overflow-hidden"
              >
                {/* Layer 1: Misty Forest Hills, Winding Road & Monsoon Valley Base */}
                <img
                  src={MALNAD_HERO_IMAGE_PATH}
                  alt="Cinematic Malnad misty green hills, winding road, monsoon rain, and rain-covered coffee branch with ripe red cherries"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onDragStart={(e) => e.preventDefault()}
                  onContextMenu={(e) => e.preventDefault()}
                  className="absolute inset-0 w-full h-full object-cover object-[58%_48%] sm:object-[50%_46%] lg:object-[50%_45%] opacity-95 dark:opacity-82 dark:brightness-90 dark:contrast-105"
                />

                {/* Soft shadow cushion behind foreground branch for seamless sway separation */}
                <div className="cn-malnad-branch-shadow absolute inset-0 pointer-events-none z-[2]" />

                {/* Layer 2: Drifting Monsoon Clouds, Valley Mist & Far Fine Rain (behind foreground branch) */}
                <div
                  data-testid="banner-malnad-atmosphere"
                  className="absolute inset-0 overflow-hidden pointer-events-none z-[3]"
                >
                  <div className="cn-malnad-clouds" />
                  <div className="cn-malnad-mist-back" />
                  <div className="cn-malnad-mist-front" />
                  <div className="cn-malnad-rain-mask absolute inset-0 overflow-hidden">
                    <div className="cn-malnad-rain-far" />
                  </div>
                </div>

                {/* Layer 3: Gentle Swaying Foreground Rain-Covered Coffee Branch & Red Cherries */}
                <img
                  src={MALNAD_HERO_IMAGE_PATH}
                  alt=""
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onDragStart={(e) => e.preventDefault()}
                  onContextMenu={(e) => e.preventDefault()}
                  className="cn-malnad-branch-layer absolute inset-0 w-full h-full object-cover object-[58%_48%] sm:object-[50%_46%] lg:object-[50%_45%] opacity-98 dark:opacity-86 dark:brightness-95 z-[4]"
                />
              </div>

              {/* Layer 4: Near Fine Falling Rain & Warm Shifting Sunlight Through Mist */}
              <div
                aria-hidden="true"
                className="absolute inset-0 overflow-hidden pointer-events-none select-none z-[5]"
              >
                <div className="cn-malnad-rain-mask absolute inset-0 overflow-hidden">
                  <div className="cn-malnad-rain-near" />
                </div>
                <div className="cn-malnad-sunlight" />
              </div>

              {/* Adaptive Deep Navy Translucent Gradient Behind Left Controls for Light & Dark Readability */}
              <div
                className="absolute inset-0 z-[6] pointer-events-none bg-gradient-to-r from-[#0F172A]/96 via-[#0F172A]/84 via-58% sm:via-[#0F172A]/54 sm:via-44% to-transparent dark:from-[#0B1120]/98 dark:via-[#0F172A]/88 dark:via-58% sm:dark:via-[#0F172A]/62 sm:dark:via-46% dark:to-[#0B1120]/12"
                aria-hidden="true"
              />
              <div
                className="absolute inset-0 z-[6] pointer-events-none bg-gradient-to-b from-[#0F172A]/45 via-transparent to-[#0F172A]/50 sm:from-transparent"
                aria-hidden="true"
              />

              <div className="relative z-10 px-4 sm:px-7 lg:px-9 py-5 sm:py-6 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs font-semibold text-slate-200 drop-shadow-2xs">
                    <span className="text-[#60A5FA] font-extrabold uppercase tracking-wider">
                      {language === 'kn' ? 'ಮಲೆನಾಡು ಡಿಜಿಟಲ್ ವೇದಿಕೆ' : 'Malnad Digital Community'}
                    </span>
                    <span aria-hidden="true" className="text-[#60A5FA]/60">
                      ·
                    </span>
                    <span>
                      {language === 'kn'
                        ? 'ಕೊಪ್ಪ, ಜಯಪುರ, ಹರಿಹರಪುರ, ಶೃಂಗೇರಿ, ಬಾಳೆಹೊನ್ನೂರು & ಎನ್.ಆರ್. ಪುರ'
                        : 'Koppa, Jayapura, Hariharapura, Sringeri, Balehonnur & N.R. Pura'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <MapPin className="w-5 h-5 text-[#60A5FA] shrink-0" aria-hidden="true" />
                    <label htmlFor="hero-location-select" className="sr-only">
                      Select place in Malnad
                    </label>
                    <select
                      id="hero-location-select"
                      value={selectedLocation}
                      onChange={(e) => onSelectLocation(e.target.value)}
                      className="font-kannada bg-[#0F172A]/88 hover:bg-[#0F172A] border border-[#3B82F6]/45 rounded-xl px-3 py-1.5 text-base sm:text-lg font-extrabold text-white tracking-tight focus:outline-none focus:ring-2 focus:ring-[#3B82F6] cursor-pointer max-w-full [&>option]:bg-white [&>option]:text-[#0F172A] dark:[&>option]:bg-[#162032] dark:[&>option]:text-slate-100"
                    >
                      <option value="All">ಎಲ್ಲಾ ಸ್ಥಳಗಳು (All Places)</option>
                      {KOPPA_PLACE_OPTIONS.map((place) => (
                        <option key={place.id} value={place.labelKn}>
                          {place.labelKn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="inline-flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-slate-100 bg-[#0F172A]/80 backdrop-blur-xs border border-[#3B82F6]/35 px-3 py-1.5 rounded-lg">
                    <CloudSun className="w-4 h-4 text-[#60A5FA] shrink-0" aria-hidden="true" />
                    <span className="tabular-nums font-bold">{weatherTemp}</span>
                    <span aria-hidden="true">·</span>
                    <span className={language === 'kn' ? 'font-kannada' : ''}>{weatherDesc}</span>
                    <span aria-hidden="true" className="hidden sm:inline">
                      ·
                    </span>
                    <span className="hidden sm:inline text-slate-300">{formattedToday}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Compact inline toolbar shown ONLY when hero is collapsed */}
      {heroCollapsed && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] px-3 py-2 text-xs shadow-2xs">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
              <select
                aria-label="Quick place filter"
                value={selectedLocation}
                onChange={(e) => onSelectLocation(e.target.value)}
                className="font-kannada font-semibold text-xs bg-transparent text-[#0F172A] dark:text-slate-100 focus:outline-none cursor-pointer [&>option]:bg-white [&>option]:text-[#0F172A] dark:[&>option]:bg-[#162032] dark:[&>option]:text-slate-100"
              >
                <option value="All">ಎಲ್ಲಾ ಸ್ಥಳಗಳು (All)</option>
                {KOPPA_PLACE_OPTIONS.map((place) => (
                  <option key={place.id} value={place.labelKn}>
                    {place.labelKn}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                collapsedRef.current = false;
                setHeroCollapsed(false);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5 rotate-180" />
              <span>{language === 'kn' ? 'ಮೇಲ್ಭಾಗಕ್ಕೆ' : 'Top Banner'}</span>
            </button>
          </div>
        </div>
      )}
      </>
      )}

      {/* Community Invitation Banner Slot */}
      {bannerSlot}

      {/* SECTION 1 (ABOVE Community Categories): Separate Horizontal Published News Filter Bar */}
      {showCategoryGrid && newsCategories.length > 0 && (
        <section
          aria-label="Published news categories filter"
          data-testid="news-categories-horizontal-bar"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-1"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA] flex items-center gap-2">
              <span className={language === 'kn' ? 'font-kannada normal-case tracking-normal text-sm' : ''}>
                {language === 'kn' ? 'ಸುದ್ದಿ ವಿಭಾಗಗಳು' : 'News Categories'}
              </span>
              <span className="text-slate-300 dark:text-slate-600 font-normal" aria-hidden="true">
                ·
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 normal-case tracking-normal">
                {language === 'kn' ? 'ಪ್ರಕಟಿತ ಸುದ್ದಿ ಫಿಲ್ಟರ್' : 'Published news filter'}
              </span>
            </h2>

            <div className="hidden sm:flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => scrollNewsStrip('left')}
                aria-label="Scroll news categories left"
                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162032] text-slate-600 dark:text-slate-300 hover:border-[#3B82F6] hover:text-[#2563EB] dark:hover:text-[#60A5FA] inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5 rotate-90" />
              </button>
              <button
                type="button"
                onClick={() => scrollNewsStrip('right')}
                aria-label="Scroll news categories right"
                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162032] text-slate-600 dark:text-slate-300 hover:border-[#3B82F6] hover:text-[#2563EB] dark:hover:text-[#60A5FA] inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
              </button>
            </div>
          </div>

          <div
            ref={newsScrollRef}
            role="tablist"
            aria-label="Filter published news articles by category"
            onMouseEnter={() => {
              newsHoverRef.current = true;
            }}
            onMouseLeave={() => {
              newsHoverRef.current = false;
            }}
            onTouchStart={() => {
              newsPausedUntilRef.current = performance.now() + 2400;
            }}
            onWheel={() => {
              newsPausedUntilRef.current = performance.now() + 2400;
            }}
            onScroll={(e) =>
              handleTrackUserScroll(
                e.currentTarget,
                newsPausedUntilRef,
                newsPosRef,
                newsLastWrittenRef
              )
            }
            className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1"
          >
            <div ref={newsPrimaryGroupRef} className="flex items-center gap-2 shrink-0">
              {newsCategories.map((cat) => {
                const isActive = !isAdsView && activeFeedCategory === cat.id;
                const label =
                  cat.id === 'news'
                    ? language === 'kn'
                      ? 'ಎಲ್ಲಾ ಸುದ್ದಿ'
                      : 'All News'
                    : language === 'kn'
                      ? cat.labelKn
                      : cat.labelEn;

                return (
                  <button
                    key={cat.id}
                    role="tab"
                    type="button"
                    aria-selected={isActive}
                    data-category-id={cat.id}
                    data-category-group="news"
                    onClick={() => onSelectFeedCategory(cat.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs sm:text-[13px] font-bold whitespace-nowrap shrink-0 min-h-[42px] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                      isActive
                        ? 'bg-[#2563EB] text-white border-[#1D4ED8] shadow-xs'
                        : 'bg-white dark:bg-[#162032] text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#3B82F6] dark:hover:border-[#60A5FA] hover:bg-[#EFF6FF] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={
                        isActive
                          ? 'text-white'
                          : 'text-[#3B82F6] dark:text-[#60A5FA]'
                      }
                    >
                      {renderFeedCategoryIcon(cat.icon)}
                    </span>
                    <span className={language === 'kn' ? 'font-kannada' : ''}>{label}</span>
                  </button>
                );
              })}
            </div>

            <div
              ref={newsLoopGroupRef}
              aria-hidden="true"
              className="flex items-center gap-2 shrink-0"
            >
              {newsCategories.map((cat) => {
                const isActive = !isAdsView && activeFeedCategory === cat.id;
                const label =
                  cat.id === 'news'
                    ? language === 'kn'
                      ? 'ಎಲ್ಲಾ ಸುದ್ದಿ'
                      : 'All News'
                    : language === 'kn'
                      ? cat.labelKn
                      : cat.labelEn;

                return (
                  <button
                    key={`loop-${cat.id}`}
                    type="button"
                    tabIndex={-1}
                    data-category-id={cat.id}
                    data-category-group="news-loop"
                    onClick={() => onSelectFeedCategory(cat.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs sm:text-[13px] font-bold whitespace-nowrap shrink-0 min-h-[42px] transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#2563EB] text-white border-[#1D4ED8] shadow-xs'
                        : 'bg-white dark:bg-[#162032] text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#3B82F6] dark:hover:border-[#60A5FA] hover:bg-[#EFF6FF] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={
                        isActive
                          ? 'text-white'
                          : 'text-[#3B82F6] dark:text-[#60A5FA]'
                      }
                    >
                      {renderFeedCategoryIcon(cat.icon)}
                    </span>
                    <span className={language === 'kn' ? 'font-kannada' : ''}>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 2 (BELOW News Categories): Community Categories Auto-Sliding Bar (Offers, Govt Info, Helplines, Buy & Sell, etc.) */}
      {showCategoryGrid && communityCategories.length > 0 && (
        <section
          aria-label="Community categories"
          data-testid="all-categories-grid-section"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-2"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-xs sm:text-[13px] font-extrabold uppercase tracking-wider text-[#0F172A] dark:text-white flex items-center gap-2">
              <span className={language === 'kn' ? 'font-kannada normal-case tracking-normal text-sm' : ''}>
                {language === 'kn' ? 'ಸಮುದಾಯ ವಿಭಾಗಗಳು' : 'Community Categories'}
              </span>
              <span className="text-slate-300 dark:text-slate-600 font-normal" aria-hidden="true">
                ·
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 normal-case tracking-normal">
                {language === 'kn' ? 'ಒಂದೇ ಸಮುದಾಯ ಫೀಡ್' : 'Local community & services'}
              </span>
            </h2>

            <div className="flex items-center gap-2 shrink-0">
              {!isAdsView && activeFeedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectFeedCategory('all')}
                  className="text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer shrink-0"
                >
                  {language === 'kn' ? 'ಎಲ್ಲಾ ತೋರಿಸಿ' : 'Reset to All'}
                </button>
              )}

              <div className="hidden sm:flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => scrollCommunityStrip('left')}
                  aria-label="Scroll community categories left"
                  className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162032] text-slate-600 dark:text-slate-300 hover:border-[#3B82F6] hover:text-[#2563EB] dark:hover:text-[#60A5FA] inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5 rotate-90" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollCommunityStrip('right')}
                  aria-label="Scroll community categories right"
                  className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162032] text-slate-600 dark:text-slate-300 hover:border-[#3B82F6] hover:text-[#2563EB] dark:hover:text-[#60A5FA] inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                </button>
              </div>
            </div>
          </div>

          <div
            ref={communityScrollRef}
            role="tablist"
            aria-label="Filter Coffeenadu community feed by community category"
            onMouseEnter={() => {
              communityHoverRef.current = true;
            }}
            onMouseLeave={() => {
              communityHoverRef.current = false;
            }}
            onTouchStart={() => {
              communityPausedUntilRef.current = performance.now() + 2400;
            }}
            onWheel={() => {
              communityPausedUntilRef.current = performance.now() + 2400;
            }}
            onScroll={(e) =>
              handleTrackUserScroll(
                e.currentTarget,
                communityPausedUntilRef,
                communityPosRef,
                communityLastWrittenRef
              )
            }
            className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1"
          >
            <div ref={communityPrimaryGroupRef} className="flex items-center gap-2 shrink-0">
              {communityCategories.map((cat) => {
                const isActive = !isAdsView && activeFeedCategory === cat.id;
                const isAllTile = cat.id === 'all';
                const label = language === 'kn' ? cat.labelKn : cat.labelEn;

                return (
                  <button
                    key={cat.id}
                    role="tab"
                    type="button"
                    aria-selected={isActive}
                    data-category-id={cat.id}
                    data-category-group="community"
                    onClick={() => onSelectFeedCategory(cat.id)}
                    className={`group inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-left whitespace-nowrap shrink-0 transition-all cursor-pointer min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                      isActive
                        ? 'bg-[#2563EB] text-white border-[#1D4ED8] shadow-xs'
                        : isAllTile
                          ? 'bg-[#EFF6FF] dark:bg-[#1E293B] text-[#0F172A] dark:text-white border-[#BFDBFE] dark:border-slate-700 hover:border-[#3B82F6]'
                          : 'bg-white dark:bg-[#162032] text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#3B82F6] dark:hover:border-[#60A5FA]/70 hover:bg-[#EFF6FF] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : isAllTile
                            ? 'bg-[#0F172A] text-white dark:bg-[#2563EB] dark:text-white'
                            : 'bg-[#EFF6FF] dark:bg-[#1E293B] text-[#3B82F6] dark:text-[#60A5FA] group-hover:bg-[#DBEAFE] dark:group-hover:bg-slate-700'
                      }`}
                    >
                      {renderFeedCategoryIcon(cat.icon)}
                    </span>
                    <span
                      className={`text-xs sm:text-[13px] font-bold whitespace-nowrap ${
                        language === 'kn' ? 'font-kannada' : ''
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              ref={communityLoopGroupRef}
              aria-hidden="true"
              className="flex items-center gap-2 shrink-0"
            >
              {communityCategories.map((cat) => {
                const isActive = !isAdsView && activeFeedCategory === cat.id;
                const isAllTile = cat.id === 'all';
                const label = language === 'kn' ? cat.labelKn : cat.labelEn;

                return (
                  <button
                    key={`loop-${cat.id}`}
                    type="button"
                    tabIndex={-1}
                    data-category-id={cat.id}
                    data-category-group="community-loop"
                    onClick={() => onSelectFeedCategory(cat.id)}
                    className={`group inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-left whitespace-nowrap shrink-0 transition-all cursor-pointer min-h-[44px] ${
                      isActive
                        ? 'bg-[#2563EB] text-white border-[#1D4ED8] shadow-xs'
                        : isAllTile
                          ? 'bg-[#EFF6FF] dark:bg-[#1E293B] text-[#0F172A] dark:text-white border-[#BFDBFE] dark:border-slate-700 hover:border-[#3B82F6]'
                          : 'bg-white dark:bg-[#162032] text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#3B82F6] dark:hover:border-[#60A5FA]/70 hover:bg-[#EFF6FF] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : isAllTile
                            ? 'bg-[#0F172A] text-white dark:bg-[#2563EB] dark:text-white'
                            : 'bg-[#EFF6FF] dark:bg-[#1E293B] text-[#3B82F6] dark:text-[#60A5FA] group-hover:bg-[#DBEAFE] dark:group-hover:bg-slate-700'
                      }`}
                    >
                      {renderFeedCategoryIcon(cat.icon)}
                    </span>
                    <span
                      className={`text-xs sm:text-[13px] font-bold whitespace-nowrap ${
                        language === 'kn' ? 'font-kannada' : ''
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
