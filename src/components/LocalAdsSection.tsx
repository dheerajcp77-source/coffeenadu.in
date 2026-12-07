import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Eye,
  Globe,
  MapPin,
  Megaphone,
  MessageCircle,
  Phone,
  Search,
  X,
} from 'lucide-react';
import { trackAdInteraction } from '../services/adsClient';
import { AD_CATEGORIES, type AdPlatformSettings, type Advertisement } from '../types/ads';
import {
  buildTelHref,
  buildWhatsAppAdHref,
  formatReadableAdDate,
  isAdCurrentlyActive,
  sanitizeExternalWebsiteUrl,
} from '../utils/adHelpers';
import { sanitizeRichTextHtml, stripRichTextToPlainText } from '../utils/richText';
import { AdActionButtons } from './AdActionButtons';
import { AdImage } from './AdImage';
import { AdShareBar } from './AdShareBar';
import { AdSlider } from './AdSlider';

interface LocalAdsSectionProps {
  ads: Advertisement[];
  settings?: AdPlatformSettings | null;
  directAd: Advertisement | null;
  isDirectPreview?: boolean;
  isLoading: boolean;
  selectedAdId: string | null;
  onSelectAd: (ad: Advertisement) => void;
  onCloseAd: () => void;
  onBackToNews: () => void;
}

export function LocalAdsSection({
  ads,
  settings,
  directAd,
  isDirectPreview = false,
  isLoading,
  selectedAdId,
  onSelectAd,
  onCloseAd,
  onBackToNews,
}: LocalAdsSectionProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(null);

  const activeAds = useMemo(
    () => ads.filter((ad) => isAdCurrentlyActive(ad)),
    [ads]
  );

  const selectedAd = useMemo(() => {
    if (!selectedAdId) return null;
    const fromList = activeAds.find(
      (a) =>
        a.id === selectedAdId ||
        a.adNumber.toUpperCase() === selectedAdId.toUpperCase() ||
        (a.sharing?.customSlug && a.sharing.customSlug.toLowerCase() === selectedAdId.toLowerCase())
    );
    if (fromList) return fromList;
    if (
      directAd &&
      (directAd.id === selectedAdId ||
        directAd.adNumber.toUpperCase() === selectedAdId.toUpperCase() ||
        (directAd.sharing?.customSlug && directAd.sharing.customSlug.toLowerCase() === selectedAdId.toLowerCase()))
    ) {
      return directAd;
    }
    return null;
  }, [activeAds, directAd, selectedAdId]);

  useEffect(() => {
    if (!selectedAd?.id) return;
    void trackAdInteraction(selectedAd.id, 'impression', {
      placement: 'direct',
      isPreview: isDirectPreview,
    });
  }, [selectedAd?.id, isDirectPreview]);

  const availableCategories = useMemo(() => {
    const present = new Set(activeAds.map((a) => a.category));
    const ordered = AD_CATEGORIES.filter((cat) => present.has(cat));
    const customConfigured = (settings?.customCategories || []).filter((cat) => present.has(cat));
    const extras = Array.from(present).filter(
      (cat) => !(AD_CATEGORIES as readonly string[]).includes(cat) && !customConfigured.includes(cat)
    );
    return ['All', ...ordered, ...customConfigured, ...extras];
  }, [activeAds, settings?.customCategories]);

  const filteredAds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeAds.filter((ad) => {
      if (selectedCategory !== 'All' && ad.category !== selectedCategory) {
        return false;
      }
      if (q) {
        const haystack = [
          ad.adNumber,
          ad.title,
          ad.advertiserName || '',
          ad.category,
          stripRichTextToPlainText(ad.description),
          ad.businessAddress || '',
          ad.contactNumber || '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      }
      return true;
    });
  }, [activeAds, selectedCategory, searchQuery]);

  // --- Full Advertisement Details Page ---
  if (selectedAdId) {
    if (isLoading && !selectedAd) {
      return (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
          <div className="h-9 w-40 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-8 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-80 w-full rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      );
    }

    if (!selectedAd) {
      return (
        <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-3">
          <Megaphone className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <h1 className="text-lg font-bold text-[#0F172A] dark:text-white">
            Advertisement not available
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This local advertisement may have expired or been paused by the advertiser.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={onCloseAd}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg cursor-pointer"
            >
              Browse Active Local Ads
            </button>
            <button
              type="button"
              onClick={onBackToNews}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#162032] border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Back to News
            </button>
          </div>
        </div>
      );
    }

    const telHref = selectedAd.contactNumber ? buildTelHref(selectedAd.contactNumber) : '';
    const waHref = selectedAd.whatsappNumber
      ? buildWhatsAppAdHref(selectedAd.whatsappNumber, selectedAd)
      : '';
    const websiteHref = sanitizeExternalWebsiteUrl(selectedAd.websiteUrl);

    return (
      <div className="bg-white dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          {isDirectPreview && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#BFDBFE] dark:border-blue-800/70 bg-[#EFF6FF] dark:bg-blue-950/40 px-4 py-2.5 text-xs font-semibold text-[#0F172A] dark:text-blue-100">
              <Eye className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
              <span>
                Private Advertisement Preview Mode — this advertisement is currently{' '}
                <strong className="uppercase">{selectedAd.status}</strong> and visible via your private preview link.
              </span>
            </div>
          )}

          {/* Top Navigation & Share Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onCloseAd}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer min-h-[40px] px-2 -ml-2 rounded-md"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Local Ads</span>
            </button>

            <AdShareBar
              ad={selectedAd}
              settings={settings}
              placement="direct"
              isPreview={isDirectPreview}
            />
          </div>

          {/* Editorial Metadata & Headline */}
          <div className="pt-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="font-mono font-bold text-[#2563EB] dark:text-[#60A5FA]">{selectedAd.adNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="uppercase tracking-wider font-semibold text-[#0F172A] dark:text-slate-200">
                {selectedAd.category}
              </span>
              {selectedAd.advertiserName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{selectedAd.advertiserName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Published {formatReadableAdDate(selectedAd.publishDate)} · Valid until{' '}
                  {formatReadableAdDate(selectedAd.expiryDate)}
                </span>
              </span>
            </div>

            <h1 className="font-kannada text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white leading-snug text-balance">
              {selectedAd.title}
            </h1>

            {/* Original Main Advertisement Image (Unmodified) */}
            <figure className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#162032]">
              <button
                type="button"
                onClick={() =>
                  setLightboxImage({ url: selectedAd.mainImageUrl, caption: selectedAd.title })
                }
                className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                aria-label="Open full-size advertisement image"
              >
                <AdImage
                  src={selectedAd.mainImageUrl}
                  alt={selectedAd.title}
                  fit="contain"
                  lazy={false}
                  className="w-full max-h-[580px] flex items-center justify-center bg-white dark:bg-[#0F172A]"
                  imgClassName="max-h-[580px] w-auto mx-auto"
                />
              </button>
            </figure>

            {/* Business Contact, CTA & Location Strip */}
            {(selectedAd.businessAddress || telHref || waHref || websiteHref || selectedAd.ctaUrl) && (
              <div className="rounded-xl border border-[#BFDBFE] dark:border-blue-900/70 bg-[#EFF6FF]/60 dark:bg-[#162032] p-4 sm:p-5 space-y-3.5">
                {selectedAd.businessAddress && (
                  <div className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200">
                    <MapPin className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="font-kannada leading-relaxed">{selectedAd.businessAddress}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <AdActionButtons
                    ad={selectedAd}
                    placement="direct"
                    isPreview={isDirectPreview}
                  />

                  {telHref && (
                    <a
                      href={telHref}
                      onClick={() =>
                        void trackAdInteraction(selectedAd.id, 'phone', {
                          placement: 'direct',
                          isPreview: isDirectPreview,
                        })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-[#0F172A] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Call {selectedAd.contactNumber}</span>
                    </a>
                  )}

                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void trackAdInteraction(selectedAd.id, 'whatsapp', {
                          placement: 'direct',
                          isPreview: isDirectPreview,
                        })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>
                  )}

                  {websiteHref && (
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void trackAdInteraction(selectedAd.id, 'website', {
                          placement: 'direct',
                          isPreview: isDirectPreview,
                        })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-[#0F172A] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Visit Website</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Full Description */}
            {selectedAd.description && (
              <div
                className="article-rich-content font-kannada text-base text-slate-800 dark:text-slate-200 leading-[1.85] space-y-4 pt-2"
                dangerouslySetInnerHTML={{ __html: sanitizeRichTextHtml(selectedAd.description) }}
              />
            )}

            {/* Share Bar below description */}
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Share this Advertisement (Kannada Message)
              </span>
              <AdShareBar
                ad={selectedAd}
                settings={settings}
                placement="direct"
                isPreview={isDirectPreview}
              />
            </div>

            {/* Additional Images Gallery */}
            {selectedAd.additionalImages && selectedAd.additionalImages.length > 0 && (
              <section
                aria-label="Additional advertisement photos"
                className="pt-6 mt-6 border-t border-slate-200 dark:border-slate-800 space-y-4"
              >
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#0F172A] dark:text-white">
                  Gallery ({selectedAd.additionalImages.length})
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {selectedAd.additionalImages.map((img, idx) => (
                    <figure
                      key={`${img.imageUrl.slice(0, 24)}-${idx}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-[#162032]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            url: img.imageUrl,
                            caption: img.caption || `${selectedAd.title} - Photo ${idx + 2}`,
                          })
                        }
                        className="block w-full cursor-zoom-in"
                      >
                        <AdImage
                          src={img.imageUrl}
                          alt={img.caption || `${selectedAd.title} - Photo ${idx + 2}`}
                          fit="contain"
                          className="w-full h-56 bg-white dark:bg-[#0F172A]"
                        />
                      </button>
                      {img.caption && (
                        <figcaption className="px-3.5 py-2 font-kannada text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800">
                          {img.caption}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Lightbox for Full-Size Viewing */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Full size advertisement image"
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-50 bg-slate-950/85 p-4 flex items-center justify-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-5xl max-h-[90vh] flex flex-col items-center"
            >
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
                className="absolute -top-10 right-0 rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={lightboxImage.url}
                alt={lightboxImage.caption || 'Advertisement image'}
                referrerPolicy="no-referrer"
                className="max-h-[82vh] max-w-full rounded-lg object-contain bg-white"
              />
              {lightboxImage.caption && (
                <p className="mt-2 font-kannada text-xs text-slate-200 text-center">
                  {lightboxImage.caption}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Dedicated Local Advertisements Listing Page ---
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBackToNews}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Latest News</span>
          </button>
          <div className="flex items-center gap-2.5">
            <Megaphone className="w-6 h-6 text-[#2563EB] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
              Local Advertisements
            </h1>
          </div>
          <p className="font-kannada text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            ಸ್ಥಳೀಯ ವ್ಯಾಪಾರ, ಶಿಕ್ಷಣ, ಸೇವೆಗಳು ಮತ್ತು ಕೊಪ್ಪ ತಾಲೂಕಿನ ಜಾಹೀರಾತುಗಳು
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search local ads or business..."
            aria-label="Search local advertisements"
            className="w-full pl-9 pr-8 py-2.5 text-sm bg-white dark:bg-[#162032] border border-slate-200 dark:border-slate-700 rounded-xl text-[#0F172A] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear advertisement search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Buttons */}
      {availableCategories.length > 1 && (
        <div
          role="tablist"
          aria-label="Advertisement categories"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {availableCategories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white dark:bg-[#162032] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#3B82F6] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {cat === 'All' ? 'All Ads' : cat}
              </button>
            );
          })}
        </div>
      )}

      {/* Spotlight Slider */}
      {selectedCategory === 'All' && !searchQuery.trim() && activeAds.length > 1 && (
        <AdSlider
          ads={activeAds}
          settings={settings}
          onOpenAd={onSelectAd}
          showAllActive
          placement="directory"
          title="Featured Local Advertisements"
        />
      )}

      {/* Listing Grid */}
      {isLoading && activeAds.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] overflow-hidden">
              <div className="h-48 bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="p-4 space-y-2.5">
                <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredAds.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] p-10 text-center space-y-2.5">
          <Megaphone className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0F172A] dark:text-white">
            {activeAds.length === 0
              ? 'No active local advertisements at the moment'
              : 'No matching advertisements found'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {activeAds.length === 0
              ? 'Local businesses and services in Koppa Taluk will appear here as soon as new advertisements are published.'
              : 'Try clearing your search or selecting another category.'}
          </p>
          {(selectedCategory !== 'All' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setSearchQuery('');
              }}
              className="mt-2 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] cursor-pointer"
            >
              Show All Advertisements
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredAds.map((ad) => {
            const excerpt = stripRichTextToPlainText(ad.description);
            const telHref = ad.contactNumber ? buildTelHref(ad.contactNumber) : '';
            const waHref = ad.whatsappNumber
              ? buildWhatsAppAdHref(ad.whatsappNumber, ad)
              : '';

            return (
              <article
                key={ad.id}
                onClick={() => {
                  void trackAdInteraction(ad.id, 'click', { placement: 'directory' });
                  onSelectAd(ad);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void trackAdInteraction(ad.id, 'click', { placement: 'directory' });
                    onSelectAd(ad);
                  }
                }}
                role="button"
                tabIndex={0}
                className="group flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#162032] overflow-hidden shadow-2xs hover:border-[#3B82F6] hover:shadow-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {/* Unmodified Original Advertisement Image */}
                <div className="h-52 w-full bg-[#F8FAFC] dark:bg-[#0F172A] border-b border-slate-100 dark:border-slate-800 p-2 flex items-center justify-center">
                  <AdImage
                    src={ad.mainImageUrl}
                    alt={ad.title}
                    fit="contain"
                    className="w-full h-full bg-white dark:bg-[#0F172A] rounded-lg"
                  />
                </div>

                {/* Card Content */}
                <div className="flex-1 p-4 flex flex-col justify-between gap-3.5">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-bold text-[#2563EB] dark:text-[#60A5FA]">{ad.adNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ad.category}</span>
                      {ad.additionalImages.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            +{ad.additionalImages.length} photos
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="font-kannada text-base font-extrabold text-[#0F172A] dark:text-white group-hover:text-[#2563EB] dark:group-hover:text-[#60A5FA] transition-colors leading-snug line-clamp-2">
                      {ad.title}
                    </h2>

                    {excerpt && (
                      <p className="font-kannada text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                        {excerpt}
                      </p>
                    )}

                    {ad.businessAddress && (
                      <p className="inline-flex items-center gap-1 font-kannada text-[11px] text-slate-500 dark:text-slate-400 max-w-full">
                        <MapPin className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{ad.businessAddress}</span>
                      </p>
                    )}
                  </div>

                  {/* Card Actions Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] group-hover:underline whitespace-nowrap">
                      <span>View More</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>

                    <div
                      className="flex items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {telHref && (
                        <a
                          href={telHref}
                          onClick={() => void trackAdInteraction(ad.id, 'phone', { placement: 'directory' })}
                          aria-label={`Call ${ad.title}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
                        >
                          <Phone className="w-3 h-3" aria-hidden="true" />
                          <span>Call</span>
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void trackAdInteraction(ad.id, 'whatsapp', { placement: 'directory' })}
                          aria-label={`WhatsApp ${ad.title}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3 h-3" aria-hidden="true" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <AdShareBar
                        ad={ad}
                        settings={settings}
                        placement="directory"
                        compact
                      />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
