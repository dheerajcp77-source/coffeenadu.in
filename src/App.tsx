Warning: truncated output (original token count: 24710)
Total output lines: 2546

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AdvancedSearchModal } from './components/AdvancedSearchModal';
import { ArticleDetailView } from './components/ArticleDetailView';
import { BottomMobileNav, type MobileNavTab } from './components/BottomMobileNav';
import { BreakingNewsStrip } from './components/BreakingNewsStrip';
import { BusTimingsSection } from './components/BusTimingsSection';
import { CategoryBar } from './components/CategoryBar';
import { CoffeeCupLogo } from './components/CoffeeCupLogo';
import { FeaturedLeadCarousel } from './components/FeaturedLeadCarousel';
import { FloatingScrollAd } from './components/FloatingScrollAd';
import { Header } from './components/Header';
import { HomepageAdSlot } from './components/HomepageAdSlot';
import { HomepagePopupAd } from './components/HomepagePopupAd';
import { LocalAdsSection } from './components/LocalAdsSection';
import { NotificationCenterDrawer } from './components/NotificationCenterDrawer';
import { PrivacyScreenGuard } from './components/PrivacyScreenGuard';
import { ProgramsEventsSection } from './components/ProgramsEventsSection';
import { RightRail } from './components/RightRail';
import { SavedAndHistoryDrawer } from './components/SavedAndHistoryDrawer';
import { SiteInfoModal, type SiteInfoPageKey } from './components/SiteInfoModal';
import { SupportChatSection } from './components/SupportChatSection';
import { TrendingNewsSection } from './components/TrendingNewsSection';
import { WebsiteEntryAd } from './components/WebsiteEntryAd';
import { WhatsAppGroupBanner } from './components/WhatsAppGroupBanner';
import { matchesSelectedLocation } from './constants/newsData';
import {
  fetchActiveAdById,
  loadActiveAds,
  subscribeToActiveAds,
} from './services/adsClient';
import {
  getArticleByIdFromFirestore,
  loadInitialArticles,
  loadMoreArticles,
  subscribeToArticlesState,
} from './services/articlesStore';
import {
  checkReaderThreadSummaryOnce,
  getOrCreateReaderThreadId,
} from './services/chatStore';
import {
  getEventByIdFromFirestore,
  loadInitialEvents,
  loadMoreEvents,
  subscribeToEventsState,
} from './services/eventsStore';
import {
  clearFirestoreQuotaExceeded,
  subscribeToQuotaStatus,
  type QuotaStatus,
} from './services/firestoreOptimizer';
import type { AdPlatformSettings, Advertisement } from './types/ads';
import type { FilterCategory, NewsArticle, ProgramEvent, SupportThread } from './types/news';
import { createDefaultAdPlatformSettings } from './utils/adHelpers';
import { isArticleActivelyFeatured } from './utils/featuredLead';
import {
  getBreakingNewsArticles,
  getTrendingArticles,
  searchArticlesAdvanced,
  type TimeframeFilter,
} from './utils/newsHelpers';
import {
  clearReadingHistory,
  markArticleIdsNotified,
  persistNotificationFeed,
  persistNotificationSettings,
  persistPublicTheme,
  persistReadingPreferences,
  readBookmarks,
  readNotificationFeed,
  readNotificationSettings,
  readNotifiedArticleIds,
  readInitialPublicTheme,
  readReadingHistory,
  readReadingPreferences,
  recordReadingHistoryEntry,
  removeBookmarkById,
  toggleArticleBookmark,
  type HistoryArticleSnapshot,
  type InAppNotificationItem,
  type PublicThemeMode,
  type ReaderNotificationSettings,
  type ReadingPreferences,
  type SavedArticleSnapshot,
} from './utils/readerPreferences';
import { stripRichTextToPlainText } from './utils/richText';
import { buildArticlePublicUrl } from './utils/slug';
import { auth } from './firebase';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_FEED_CATEGORIES,
  DEFAULT_HOMEPAGE_ANNOUNCEMENT,
  DEFAULT_MALNAD_LOCALITIES,
  DEFAULT_WEATHER_CONFIG,
  PLATFORM_MODULES,
  PLATFORM_MODULE_MAP,
  STARTER_VERIFIED_PUBLIC_LISTINGS,
} from './constants/platformCatalog';
import {
  fetchPlatformBootstrap,
  getCachedPlatformBootstrap,
  loadSavedBundle,
  submitListingReport,
  toggleSavedListingInBundle,
  trackPlatformEvent,
} from './services/platformClient';
import {
  fetchCommunityPosts,
  fetchCommunitySession,
  getCachedCommunityPosts,
  mergeCommunityPosts,
  setCachedCommunityPosts,
} from './services/communityClient';
import {
  subscribeToLiveCommunityPosts,
  subscribeToLivePlatformState,
} from './services/firebaseLiveSync';
import type {
  CommunityCategoryId,
  CommunitySelfProfile,
  PublicCommunityPost,
} from './types/community';
import type {
  AnnouncementButtonConfig,
  DirectoryModuleId,
  FeedCategoryConfig,
  FeedCategoryId,
  HomepageAnnouncementConfig,
  LocalityOption,
  PlatformDisplaySettings,
  PlatformLanguage,
  PlatformListing,
  PlatformModuleId,
  UserSavedBundle,
  WeatherConfig,
  WeatherRainfallRecord,
} from './types/platform';
import {
  buildUnifiedCommunityFeed,
  filterUnifiedCommunityFeed,
  type UnifiedFeedItem,
} from './utils/unifiedFeedHelpers';
import {
  parseAppLocationTarget,
  parseContestHashSection,
  type ContestSectionId,
} from './utils/navigationHelpers';
import { CoffeenaduCommunityPage } from './components/community/CoffeenaduCommunityPage';
import {
  CommunityComposerModal,
  CommunityRegisterModal,
  CommunityReportModal,
  type CommunityReportTarget,
} from './components/community/CommunityModals';
import { ContestPage } from './components/contest/ContestPage';
import { HomepageContestBanner } from './components/contest/HomepageContestBanner';
import { HomepageAnnouncementBanner } from './components/community/HomepageAnnouncementBanner';
import { UnifiedCommunityFeed } from './components/community/UnifiedCommunityFeed';
import { PlatformAccountPage } from './components/platform/PlatformAccountPage';
import { PlatformDirectoryPage } from './components/platform/PlatformDirectoryPage';
import { PlatformExplorePage } from './components/platform/PlatformExplorePage';
import { PlatformGamesPage } from './components/platform/PlatformGamesPage';
import { PlatformWeatherPage } from './components/platform/PlatformWeatherPage';
import { SearchEverythingPage } from './components/platform/SearchEverythingPage';

const CinematicHomeHero = lazy(() =>
  import('./components/CinematicHomeHero').then((module) => ({
    default: module.CinematicHomeHero,
  }))
);

const PLATFORM_DIRECTORY_ROUTE_MAP: Record<string, DirectoryModuleId> = {
  '/businesses': 'businesses',
  '/jobs': 'jobs',
  '/marketplace': 'marketplace',
  '/agriculture': 'agriculture',
  '/education': 'education',
  '/health': 'health',
  '/schemes': 'schemes',
  '/tourism': 'tourism',
  '/property': 'property',
  '/lost-found': 'lost-found',
  '/grievances': 'grievances',
  '/services': 'services',
  '/offers': 'offers',
  '/contacts': 'contacts',
  '/documents': 'documents',
};

function normalizeRoutePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

function readPlatformItemIdFromUrl(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get('item');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function readSearchQFromUrl(): string {
  try {
    return new URLSearchParams(window.location.search).get('q') || '';
  } catch {
    return '';
  }
}

function isAdminPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/admin' || normalized.startsWith('/admin/');
}

function isBusTimingsPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/bus-timings' || normalized.startsWith('/bus-timings/');
}

function isEventsPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/events' || normalized.startsWith('/events/');
}

function isChatPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/chat' || normalized.startsWith('/chat/');
}

function isAdsPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/ads' || normalized.startsWith('/ads/');
}

function readArticleIdFromUrl(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get('article');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function readEventIdFromUrl(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get('event');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function readAdIdFromUrl(): string | null {
  try {
    const id = new URLSearchParams(window.location.search).get('ad');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function readAdPreviewTokenFromUrl(): string | null {
  try {
    const token = new URLSearchParams(window.location.search).get('preview');
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

function ArticleLoadingSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <main
      aria-busy="true"
      aria-label="Loading selected article"
      className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10"
    >
      <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={onBack}
          className="text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#60A5FA] cursor-pointer px-2 -ml-2 min-h-[40px]"
        >
          ← Back to Feed
        </button>
        <div className="h-8 w-36 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
      <div className="py-8 max-w-3xl mx-auto space-y-5">
        <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-9 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-9 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-5 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
        <div className="aspect-[16/9] w-full rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="space-y-3 pt-2">
          <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
          <div className="h-4 w-11/12 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
          <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [articlesLoaded, setArticlesLoaded] = useState<boolean>(false);
  const [hasMoreArticles, setHasMoreArticles] = useState<boolean>(false);
  const [loadingMoreArticles, setLoadingMoreArticles] = useState<boolean>(false);
  const [events, setEvents] = useState<ProgramEvent[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState<boolean>(false);
  const [hasMoreEvents, setHasMoreEvents] = useState<boolean>(false);
  const [loadingMoreEvents, setLoadingMoreEvents] = useState<boolean>(false);
  const [directEvent, setDirectEvent] = useState<ProgramEvent | null>(null);
  const [directEventLoading, setDirectEventLoading] = useState<boolean>(() =>
    Boolean(readEventIdFromUrl())
  );
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus>({
    quotaExceeded: false,
    lastErrorAt: 0,
    cooldownUntil: 0,
    message: '',
  });
  const [readerThread, setReaderThread] = useState<SupportThread | null>(null);
  const readerThreadId = useMemo(() => getOrCreateReaderThreadId(), []);
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('All');
  const [selectedLocation, setSelectedLocation] = useState<string>('All');
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(() =>
    readArticleIdFromUrl()
  );
  const [directArticle, setDirectArticle] = useState<NewsArticle | null>(null);
  const [directArticleLoading, setDirectArticleLoading] = useState<boolean>(() =>
    Boolean(readArticleIdFromUrl())
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(() =>
    readEventIdFromUrl()
  );
  const [activeAds, setActiveAds] = useState<Advertisement[]>([]);
  const [adSettings, setAdSettings] = useState<AdPlatformSettings>(() =>
    createDefaultAdPlatformSettings()
  );
  const [adsLoaded, setAdsLoaded] = useState<boolean>(false);
  const [selectedAdId, setSelectedAdId] = useState<string | null>(() =>
    readAdIdFromUrl()
  );
  const [selectedAdPreviewToken, setSelectedAdPreviewToken] = useState<string | null>(() =>
    readAdPreviewTokenFromUrl()
  );
  const [directAd, setDirectAd] = useState<Advertisement | null>(null);
  const [isDirectAdPreview, setIsDirectAdPreview] = useState<boolean>(false);
  const [directAdLoading, setDirectAdLoading] = useState<boolean>(() =>
    Boolean(readAdIdFromUrl())
  );
  const [entryOverlayActive, setEntryOverlayActive] = useState<boolean>(false);
  const [leadNowMs, setLeadNowMs] = useState<number>(() => Date.now());

  // Frontend 2.0 + Reader Addons state
  const [publicTheme, setPublicTheme] = useState<PublicThemeMode>(() => readInitialPublicTheme());
  const [readingPrefs, setReadingPrefs] = useState<ReadingPreferences>(() =>
    readReadingPreferences()
  );
  const [bookmarks, setBookmarks] = useState<SavedArticleSnapshot[]>(() => readBookmarks());
  const [readingHistory, setReadingHistory] = useState<HistoryArticleSnapshot[]>(() =>
    readReadingHistory()
  );
  const [notifSettings, setNotifSettings] = useState<ReaderNotificationSettings>(() =>
    readNotificationSettings()
  );
  const [notificationFeed, setNotificationFeed] = useState<InAppNotificationItem[]>(() =>
    readNotificationFeed()
  );
  const [browserNotifPermission, setBrowserNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? window.Notification.permission
      : 'unsupported'
  );
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [libraryDrawerTab, setLibraryDrawerTab] = useState<'saved' | 'history' | null>(null);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [siteInfoPage, setSiteInfoPage] = useState<SiteInfoPageKey | null>(null);
  const [activeMobileTab, setActiveMobileTab] = useState<MobileNavTab>('home');

  // Coffeenadu Malnad Platform (22-module ecosystem) state
  const [platformLang, setPlatformLang] = useState<PlatformLanguage>(() => {
    try {
      const saved = window.localStorage.getItem('coffeenadu_lang');
      return saved === 'en' ? 'en' : 'kn';
    } catch {
      return 'kn';
    }
  });
  const initialPlatformCache = useMemo(() => getCachedPlatformBootstrap(), []);
  const initialCommunityCache = useMemo(() => getCachedCommunityPosts(), []);

  const [platformLocalities, setPlatformLocalities] = useState<LocalityOption[]>(
    () => initialPlatformCache?.localities?.length ? initialPlatformCache.localities : DEFAULT_MALNAD_LOCALITIES
  );
  const [platformModuleCounts, setPlatformModuleCounts] = useState<Record<string, number>>(
    () => initialPlatformCache?.moduleCounts || {}
  );
  const [platformListings, setPlatformListings] = useState<PlatformListing[]>(
    () =>
      Array.isArray(initialPlatformCache?.featuredListings)
        ? initialPlatformCache.featuredListings
        : STARTER_VERIFIED_PUBLIC_LISTINGS
  );
  const [popularSearches, setPopularSearches] = useState<Array<{ term: string; count: number }>>(
    () =>
      Array.isArray(initialPlatformCache?.popularSearches)
        ? initialPlatformCache.popularSearches
        : []
  );
  const [weatherConfig, setWeatherConfig] = useState<WeatherConfig>(
    () => initialPlatformCache?.weatherConfig || DEFAULT_WEATHER_CONFIG
  );
  const [weatherLogs, setWeatherLogs] = useState<WeatherRainfallRecord[]>(
    () =>
      Array.isArray(initialPlatformCache?.latestWeatherLogs)
        ? initialPlatformCache.latestWeatherLogs
        : []
  );
  const [savedBundle, setSavedBundle] = useState<UserSavedBundle>(() => loadSavedBundle());
  const [platformItemId, setPlatformItemId] = useState<string | null>(() =>
    readPlatformItemIdFromUrl()
  );
  const [platformSearchInitialQ, setPlatformSearchInitialQ] = useState<string>(() =>
    readSearchQFromUrl()
  );

  // Unified Homepage Feed, Admin Announcement Banner, Display Settings & 31 Categories state
  const [homepageAnnouncement, setHomepageAnnouncement] = useState<HomepageAnnouncementConfig>(
    () => initialPlatformCache?.homepageAnnouncement || DEFAULT_HOMEPAGE_ANNOUNCEMENT
  );
  const [feedCategories, setFeedCategories] = useState<FeedCategoryConfig[]>(
    () =>
      Array.isArray(initialPlatformCache?.feedCategories) &&
      initialPlatformCache.feedCategories.length > 0
        ? initialPlatformCache.feedCategories
        : DEFAULT_FEED_CATEGORIES
  );
  const [displaySettings, setDisplaySettings] = useState<PlatformDisplaySettings>(() =>
    initialPlatformCache?.displaySettings
      ? {
          ...DEFAULT_DISPLAY_SETTINGS,
          ...initialPlatformCache.displaySettings,
          showViewCounts: Boolean(initialPlatformCache.displaySettings.showViewCounts),
        }
      : DEFAULT_DISPLAY_SETTINGS
  );
  const [activeFeedCategory, setActiveFeedCategory] = useState<FeedCategoryId>('all');
  const [feedSort, setFeedSort] = useState<'latest' | 'popular'>('latest');
  const [feedError, setFeedError] = useState<string | null>(null);
  const [reportingCommunityPost, setReportingCommunityPost] = useState<
    CommunityReportTarget | PublicCommunityPost | null
  >(null);
  const [reportingPlatformListing, setReportingPlatformListing] = useState<PlatformListing | null>(
    null
  );
  const [platformReportReason, setPlatformReportReason] = useState('ತಪ್ಪು ಅಥವಾ ಹಳೆಯ ಮಾಹಿತಿ');
  const [platformReportDetails, setPlatformReportDetails] = useState('');
  const [platformReportSaving, setPlatformReportSaving] = useState(false);
  const [platformReportDone, setPlatformReportDone] = useState(false);
  const [platformReportError, setPlatformReportError] = useState('');

  // Coffeenadu Community (simple name + mobile registration, instant publish) state
  const [communityUser, setCommunityUser] = useState<CommunitySelfProfile | null>(null);
  const [communityPosts, setCommunityPosts] = useState<PublicCommunityPost[]>(
    () => initialCommunityCache
  );
  const [communityFeedLoaded, setCommunityFeedLoaded] = useState<boolean>(
    () => initialCommunityCache.length > 0
  );
  const [communityInitialCategory, setCommunityInitialCategory] = useState<
    CommunityCategoryId | 'all'
  >('all');
  const [homepageCommunityRegisterOpen, setHomepageCommunityRegisterOpen] = useState(false);
  const [homepageCommunityComposerOpen, setHomepageCommunityComposerOpen] = useState(false);
  const [pendingOpenComposerAfterRegister, setPendingOpenComposerAfterRegister] = useState(false);

  const recordedHistoryArticleIdRef = useRef<string | null>(null);

  const adminRouteActive = isAdminPath(pathname);

  const refreshPlatformBootstrap = useCallback(() => {
    fetchPlatformBootstrap()
      .then((data) => {
        setFeedError(null);
        if (data.localities?.length) setPlatformLocalities(data.localities);
        if (data.moduleCounts) setPlatformModuleCounts(data.moduleCounts);
        if (Array.isArray(data.featuredListings)) setPlatformListings(data.featuredListings);
        if (Array.isArray(data.popularSearches)) setPopularSearches(data.popularSearches);
        if (data.weatherConfig) setWeatherConfig(data.weatherConfig);
        if (Array.isArray(data.latestWeatherLogs)) setWeatherLogs(data.latestWeatherLogs);
        if (data.homepageAnnouncement) setHomepageAnnouncement(data.homepageAnnouncement);
        if (Array.isArray(data.feedCategories) && data.feedCategories.length > 0) {
          setFeedCategories(data.feedCategories);
        }
        if (data.displaySettings) {
          setDisplaySettings({
            ...DEFAULT_DISPLAY_SETTINGS,
            ...data.displaySettings,
            showViewCounts: Boolean(data.displaySettings.showViewCounts),
          });
        }
      })
      .catch(() => {
        // Keep starter defaults gracefully if offline
      });
  }, []);

  const refreshCommunityPublicFeed = useCallback(() => {
    fetchCommunityPosts({ limit: 100 })
      .then((res) => {
        if (Array.isArray(res.posts)) {
          setCommunityPosts((prev) => {
            const merged = mergeCommunityPosts(res.posts, prev);
            setCachedCommunityPosts(merged);
            return merged;
          });
        }
        setCommunityFeedLoaded(true);
      })
      .catch(() => {
        setCommunityFeedLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (adminRouteActive) return;
    refreshPlatformBootstrap();
    refreshCommunityPublicFeed();
    fetchCommunitySession()
      .then((res) => setCommunityUser(res.authenticated ? res.profile : null))
      .catch(() => setCommunityUser(null));

    const unsubCommunity = subscribeToLiveCommunityPosts((livePosts) => {
      setCommunityPosts((prev) => {
        const merged = mergeCommunityPosts(livePosts, prev);
        setCachedCommunityPosts(merged);
        return merged;
      });
      setCommunityFeedLoaded(true);
    });

    const unsubPlatform = subscribeToLivePlatformState(({ config, listings }) => {
      if (config?.localities?.length) setPlatformLocalities(config.localities);
      if (config?.homepageAnnouncement) setHomepageAnnouncement(config.homepageAnnouncement);
      if (Array.isArray(config?.feedCategories) && config.feedCategories.length > 0) {
        setFeedCategories(config.feedCategories);
      }
      if (config?.displaySettings) {
        setDisplaySettings({
          ...DEFAULT_DISPLAY_SETTINGS,
          ...config.displaySettings,
          showViewCounts: Boolean(config.displaySettings.showViewCounts),
        });
      }
      if (config?.weatherConfig) setWeatherConfig(config.weatherConfig);
      if (Array.isArray(config?.weatherLogs)) setWeatherLogs(config.weatherLogs.slice(0, 12));
      if (listings.length > 0) setPlatformListings(listings);
    });

    return () => {
      unsubCommunity();
      unsubPlatform();
    };
  }, [adminRouteActive, refreshPlatformBootstrap, refreshCommunityPublicFeed]);

  useEffect(() => {
    const handleDataMutated = () => {
      refreshCommunityPublicFeed();
      refreshPlatformBootstrap();
    };
    const handlePostPublished = (e: Event) => {
      const post = (e as CustomEvent<{ post?: PublicCommunityPost }>).detail?.post;
      if (post && post.id) {
        setCommunityPosts((prev) => {
          const merged = mergeCommunityPosts([post], prev);
          setCachedCommunityPosts(merged);
          return merged;
        });
        setCommunityFeedLoaded(true);
      }
    };
    window.addEventListener('coffeenadu:data-mutated', handleDataMutated);
    window.addEventListener('coffeenadu:community-post-published', handlePostPublished);
    return () => {
      window.removeEventListener('coffeenadu:data-mutated', handleDataMutated);
      window.removeEventListener('coffeenadu:community-post-published', handlePostPublished);
    };
  }, [refreshCommunityPublicFeed, refreshPlatformBootstrap]);

  const handleTogglePlatformLang = useCallback((next: PlatformLanguage) => {
    setPlatformLang(next);
    try {
      window.localStorage.setIt…12710 tokens truncated…LeadCarousel
                    leadArticles={leadArticles}
                    onOpenArticle={handleOpenArticle}
                  />
                )}

                {/* Main Unified Social Feed: COFFEENADU COMMUNITY | ಕಾಫಿನಾಡು ಸಮುದಾಯ */}
                {displaySettings.showCommunityFeed && (
                  <UnifiedCommunityFeed
                    items={filteredUnifiedFeedItems}
                    totalUnfilteredCount={allUnifiedFeedItems.length}
                    loading={!articlesLoaded && !communityFeedLoaded && allUnifiedFeedItems.length === 0}
                    error={feedError}
                    onRetry={() => {
                      refreshPlatformBootstrap();
                      refreshCommunityPublicFeed();
                      void loadInitialArticles();
                    }}
                    language={platformLang}
                    activeCategoryId={activeFeedCategory}
                    feedCategories={feedCategories}
                    selectedLocation={selectedLocation}
                    searchQuery={searchQuery}
                    sort="latest"
                    onSortChange={setFeedSort}
                    showViewCounts={false}
                    onResetFilters={handleResetHome}
                    onAddInfoClick={handleHomepageAddInformation}
                    onOpenArticle={handleOpenArticle}
                    onOpenCommunityPost={(post) => handleOpenCommunityPost(post.slug)}
                    onOpenPlatformListing={(listing) =>
                      handleNavigatePlatformModule(listing.module, listing.id)
                    }
                    onOpenEvent={handleOpenEvent}
                    onReportItem={handleReportUnifiedItem}
                    isItemSaved={isUnifiedItemSaved}
                    onToggleSaveItem={handleToggleSaveUnifiedItem}
                    onShareTracked={(item) => {
                      trackPlatformEvent({
                        type: 'whatsapp_share',
                        module: item.source === 'news' ? 'news' : 'community',
                        location: item.location,
                      });
                    }}
                    renderInlineAd={(slotIdx) =>
                      activeAds.length > 0 ? (
                        <HomepageAdSlot
                          ads={activeAds}
                          settings={adSettings}
                          position={slotIdx === 0 ? 'below_headline' : 'between_news'}
                          onOpenAd={handleOpenAd}
                          onViewAllAds={handleJumpToAds}
                        />
                      ) : null
                    }
                  />
                )}

                {/* Load Older News Stories from Firestore Archive if available */}
                {hasMoreArticles &&
                  (activeFeedCategory === 'all' ||
                    activeFeedCategory === 'news' ||
                    activeFeedCategory === 'local' ||
                    activeFeedCategory === 'malnad') && (
                    <div className="pt-1 flex justify-center">
                      <button
                        type="button"
                        onClick={handleLoadMoreArticles}
                        disabled={loadingMoreArticles}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-[#162032] hover:bg-[#EFF6FF] dark:hover:bg-[#1E293B] hover:border-[#3B82F6] border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xs transition-colors cursor-pointer disabled:opacity-60 min-h-[42px]"
                      >
                        {loadingMoreArticles ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                            <span>Loading older news archive...</span>
                          </>
                        ) : (
                          <span>
                            {platformLang === 'kn'
                              ? 'ಹಳೆಯ ಸುದ್ದಿ ಸಂಗ್ರಹ ನೋಡಿ'
                              : 'Load Older News Archive'}
                          </span>
                        )}
                      </button>
                    </div>
                  )}
              </div>

              {/* Right Rail (4 cols on desktop, stacks below on mobile) */}
              <div id="koppa-right-rail" className="lg:col-span-4">
                <RightRail
                  selectedLocation={selectedLocation}
                  onSelectLocation={(loc) => {
                    setSelectedLocation(loc);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  trendingArticles={displaySettings.showTrendingSection ? trendingResult.items : []}
                  trendingIsViewRanked={false}
                  onSelectArticle={handleOpenArticle}
                  activeAds={activeAds}
                  adSettings={adSettings}
                  onOpenAd={handleOpenAd}
                  onViewAllAds={handleJumpToAds}
                />
              </div>
            </div>

            {activeAds.length > 0 && (
              <HomepageAdSlot
                ads={activeAds}
                settings={adSettings}
                position="above_footer"
                onOpenAd={handleOpenAd}
                onViewAllAds={handleJumpToAds}
              />
            )}
          </main>
        )}

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] mt-10 transition-colors">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24 md:py-8 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
              <div>
                <div className="inline-flex items-center gap-2 font-masthead text-lg font-bold text-[#0F172A] dark:text-white">
                  <CoffeeCupLogo className="w-7 h-7 shrink-0" />
                  <span>Coffeenadu News</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md leading-relaxed">
                  Koppa Taluk, Chikkamagaluru District · Malnad Kannada News, Local Bus Timings, Community Programs &amp; Business Directory
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                  <button
                    type="button"
                    onClick={() => setSiteInfoPage('about')}
                    className="hover:underline cursor-pointer"
                  >
                    About Us
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteInfoPage('contact')}
                    className="hover:underline cursor-pointer"
                  >
                    Contact
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteInfoPage('privacy')}
                    className="hover:underline cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteInfoPage('terms')}
                    className="hover:underline cursor-pointer"
                  >
                    Terms
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteInfoPage('advertise')}
                    className="hover:underline cursor-pointer"
                  >
                    Advertise With Us
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-xs font-medium text-slate-600 dark:text-slate-300 max-w-2xl">
                {PLATFORM_MODULES.map((mod) => (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => handleNavigatePlatformModule(mod.id)}
                    className="hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {platformLang === 'kn' ? mod.titleKn : mod.titleEn}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleJumpToAds}
                  className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Local Ads
                </button>
                <button
                  type="button"
                  onClick={handleJumpToChat}
                  className="font-semibold text-[#0F172A] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Message Admin
                </button>
              </div>
            </div>

            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="text-center py-2">
                <p className="text-base sm:text-lg md:text-xl font-bold tracking-tight text-[#0F172A] dark:text-white">
                  © 2026 CoffeeNadu News. All rights reserved.
                </p>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-center sm:text-left text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">
                <p className="font-bold text-[#0F172A] dark:text-slate-200">
                  Developed by Dheeraj
                </p>
                <p className="leading-relaxed">
                  Unauthorized copying, screenshotting, downloading, or redistribution of news content and photos is prohibited.
                </p>
              </div>
            </div>
          </div>
        </footer>

        {/* Modals & Drawers */}
        <AdvancedSearchModal
          isOpen={searchModalOpen}
          onClose={() => setSearchModalOpen(false)}
          articles={articles}
          initialQuery={searchQuery}
          initialCategory={activeCategory}
          initialLocation={selectedLocation}
          onSelectArticle={handleOpenArticle}
        />

        <SavedAndHistoryDrawer
          isOpen={libraryDrawerTab !== null}
          initialTab={libraryDrawerTab || 'saved'}
          onClose={() => setLibraryDrawerTab(null)}
          bookmarks={bookmarks}
          history={readingHistory}
          articles={articles}
          onRemoveBookmark={(id) => setBookmarks(removeBookmarkById(id))}
          onClearHistory={() => {
            clearReadingHistory();
            setReadingHistory([]);
          }}
          onSelectArticle={handleOpenArticle}
        />

        <NotificationCenterDrawer
          isOpen={notifDrawerOpen}
          onClose={() => setNotifDrawerOpen(false)}
          settings={notifSettings}
          onUpdateSettings={(next) => {
            setNotifSettings(next);
            persistNotificationSettings(next);
          }}
          onRequestBrowserPermission={handleRequestBrowserPermission}
          browserPermission={browserNotifPermission}
          notifications={notificationFeed}
          articles={articles}
          onMarkAllRead={() => {
            const nextFeed = notificationFeed.map((n) => ({ ...n, read: true }));
            setNotificationFeed(nextFeed);
            persistNotificationFeed(nextFeed);
          }}
          onSelectArticle={handleOpenArticle}
        />

        <SiteInfoModal
          page={siteInfoPage}
          onClose={() => setSiteInfoPage(null)}
          onOpenMessageAdmin={handleJumpToChat}
          onOpenLocalAds={handleJumpToAds}
        />

        {/* Homepage Community Registration & Instant-Publish Submission Modals */}
        {!communityActive && (
          <>
            <CommunityRegisterModal
              open={homepageCommunityRegisterOpen}
              onClose={() => {
                setHomepageCommunityRegisterOpen(false);
                setPendingOpenComposerAfterRegister(false);
              }}
              onRegistered={(profile) => {
                setCommunityUser(profile);
                setHomepageCommunityRegisterOpen(false);
                if (pendingOpenComposerAfterRegister) {
                  setPendingOpenComposerAfterRegister(false);
                  setHomepageCommunityComposerOpen(true);
                }
              }}
            />

            <CommunityComposerModal
              open={homepageCommunityComposerOpen}
              authorName={communityUser?.fullName || ''}
              defaultLocation={selectedLocation === 'All' ? 'ಕೊಪ್ಪ' : selectedLocation}
              onClose={() => setHomepageCommunityComposerOpen(false)}
              onSaved={(savedPost) => {
                setCommunityPosts((prev) => [
                  savedPost,
                  ...prev.filter((p) => p.id !== savedPost.id),
                ]);
              }}
              onOpenPost={(post) => {
                setHomepageCommunityComposerOpen(false);
                handleOpenCommunityPost(post.slug);
              }}
            />

            <CommunityReportModal
              post={reportingCommunityPost}
              onClose={() => setReportingCommunityPost(null)}
            />
          </>
        )}

        {/* Platform Listing Report Modal from Unified Homepage Feed */}
        {reportingPlatformListing && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Report listing"
          >
            <div className="w-full max-w-md bg-white dark:bg-[#0F172A] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
              <h2 className="font-kannada text-base font-extrabold text-[#0F172A] dark:text-white">
                {platformLang === 'kn' ? 'ಮಾಹಿತಿ ವರದಿ ಮಾಡಿ' : 'Report Listing'}
              </h2>
              {platformReportDone ? (
                <div className="space-y-3 text-sm text-[#0F172A] dark:text-slate-100">
                  <p className="font-kannada">
                    {platformLang === 'kn'
                      ? 'ನಿಮ್ಮ ವರದಿಯನ್ನು ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಆಡ್ಮಿನ್ ತಂಡ ಶೀಘ್ರದಲ್ಲೇ ಪರಿಶೀಲಿಸುತ್ತದೆ.'
                      : 'Your report has been received. Our admin team will review it shortly.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setReportingPlatformListing(null)}
                    className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                  >
                    {platformLang === 'kn' ? 'ಮುಚ್ಚಿ' : 'Close'}
                  </button>
                </div>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPlatformReportSaving(true);
                    setPlatformReportError('');
                    try {
                      await submitListingReport({
                        listingId: reportingPlatformListing.id,
                        reason: platformReportReason,
                        details: platformReportDetails.trim(),
                      });
                      setPlatformReportDone(true);
                    } catch (err) {
                      setPlatformReportError(
                        err instanceof Error
                          ? err.message
                          : 'ವರದಿ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
                      );
                    } finally {
                      setPlatformReportSaving(false);
                    }
                  }}
                >
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-kannada">
                    {reportingPlatformListing.title}
                  </p>
                  <select
                    value={platformReportReason}
                    onChange={(e) => setPlatformReportReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162032] text-xs text-[#0F172A] dark:text-white [&>option]:bg-white [&>option]:text-[#0F172A] dark:[&>option]:bg-[#162032] dark:[&>option]:text-white"
                  >
                    <option value="ತಪ್ಪು ಅಥವಾ ಹಳೆಯ ಮಾಹಿತಿ">ತಪ್ಪು ಅಥವಾ ಹಳೆಯ ಮಾಹಿತಿ (Incorrect / Outdated)</option>
                    <option value="ವಂಚನೆ / ಸ್ಪ್ಯಾಮ್">ವಂಚನೆ / ಸ್ಪ್ಯಾಮ್ (Spam / Fraud)</option>
                    <option value="ಅನುಚಿತ ವಿಷಯ">ಅನುಚಿತ ವಿಷಯ (Inappropriate)</option>
                  </select>
                  <textarea
                    rows={2}
                    value={platformReportDetails}
                    onChange={(e) => setPlatformReportDetails(e.target.value)}
                    placeholder={platformLang === 'kn' ? 'ಹೆಚ್ಚುವರಿ ವಿವರ (ಐಚ್ಛಿಕ)' : 'Additional details (optional)'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#162032] text-xs text-[#0F172A] dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400"
                  />
                  {platformReportError && (
                    <p className="font-kannada text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 rounded-xl">
                      {platformReportError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReportingPlatformListing(null)}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {platformLang === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={platformReportSaving}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {platformReportSaving
                        ? '...'
                        : platformLang === 'kn'
                          ? 'ವರದಿ ಸಲ್ಲಿಸಿ'
                          : 'Submit Report'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Optional Website Entry Advertisement Overlay (STRICTLY Disabled on /contest) */}
        <WebsiteEntryAd
          ads={activeAds}
          settings={adSettings}
          onOpenAd={handleOpenAd}
          disabled={
            contestActive ||
            adsActive ||
            Boolean(selectedAdId) ||
            Boolean(selectedAdPreviewToken) ||
            chatActive
          }
          onActiveChange={setEntryOverlayActive}
        />

        {/* Optional Main Homepage Popup Advertisement (STRICTLY Disabled on /contest) */}
        <HomepagePopupAd
          ads={activeAds}
          settings={adSettings}
          onOpenAd={handleOpenAd}
          entryOverlayActive={entryOverlayActive}
          disabled={
            contestActive ||
            isSpecialRoute ||
            Boolean(selectedArticleId) ||
            Boolean(selectedAdId) ||
            Boolean(selectedEventId)
          }
        />

        {/* Article Reading / Scroll Popup Advertisement (STRICTLY Disabled on /contest) */}
        <FloatingScrollAd
          ads={activeAds}
          settings={adSettings}
          onOpenAd={handleOpenAd}
          articleId={selectedArticle ? selectedArticle.id : null}
          disabled={
            contestActive ||
            adsActive ||
            Boolean(selectedAdId) ||
            chatActive ||
            entryOverlayActive
          }
        />

        {/* Fixed Bottom Mobile Navigation Bar: Home · Explore · Services · Marketplace · Menu */}
        <BottomMobileNav
          activeTab={activeMobileTab}
          theme={publicTheme}
          lang={platformLang}
          bookmarkCount={bookmarks.length}
          unreadNotificationsCount={unreadNotificationsCount}
          onGoHome={() => {
            setActiveMobileTab('home');
            handleResetHome();
          }}
          onGoExplore={() => {
            setActiveMobileTab('explore');
            handleExploreAllServices();
          }}
          onGoServices={() => {
            setActiveMobileTab('services');
            handleNavigatePlatformModule('businesses');
          }}
          onGoMarketplace={() => {
            setActiveMobileTab('marketplace');
            handleNavigatePlatformModule('marketplace');
          }}
          onOpenSearch={() => handleOpenSearchEverything('')}
          onOpenSaved={() => setLibraryDrawerTab('saved')}
          onOpenHistory={() => setLibraryDrawerTab('history')}
          onOpenNotifications={() => setNotifDrawerOpen(true)}
          onToggleTheme={() =>
            setPublicTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
          }
          onToggleLang={handleTogglePlatformLang}
          onNavigateModule={(modId) => handleNavigatePlatformModule(modId)}
          onNavigateSection={(section) => {
            if (section === 'bus-timings') handleJumpToBusTimings();
            else if (section === 'events') handleJumpToEvents();
            else if (section === 'local-ads') handleJumpToAds();
            else handleJumpToChat();
          }}
        />

        {/* Floating Message Admin Button — elevated on mobile above BottomMobileNav */}
        {!chatActive && (
          <button
            type="button"
            onClick={handleJumpToChat}
            aria-label="Message Coffeenadu Admin"
            className="fixed bottom-20 md:bottom-4 right-3 sm:right-4 z-30 inline-flex items-center justify-center gap-2 w-11 h-11 sm:w-auto sm:h-auto sm:px-4 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-[#0F172A] hover:bg-[#1E293B] border border-[#3B82F6]/60 rounded-full sm:rounded-xl shadow-lg transition-transform hover:-translate-y-0.5 cursor-pointer min-h-[44px]"
          >
            <MessageSquare className="w-4 h-4 text-[#60A5FA] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline font-kannada whitespace-nowrap">Message · ಸಂದೇಶ</span>
            {readerThread?.unreadByReader && (
              <span className="hidden sm:inline ml-1 px-1.5 py-0.5 text-[10px] font-extrabold bg-[#2563EB] text-white rounded">
                Reply
              </span>
            )}
          </button>
        )}
      </div>
    </PrivacyScreenGuard>
  );
}
