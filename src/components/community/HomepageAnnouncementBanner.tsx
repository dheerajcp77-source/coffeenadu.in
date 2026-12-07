import { ArrowRight, PlusCircle, ShoppingBag, Users } from 'lucide-react';
import type {
  AnnouncementButtonConfig,
  HomepageAnnouncementConfig,
  PlatformLanguage,
} from '../../types/platform';
import { isAnnouncementScheduledActive } from '../../utils/unifiedFeedHelpers';

interface HomepageAnnouncementBannerProps {
  config: HomepageAnnouncementConfig;
  language: PlatformLanguage;
  onButtonClick: (button: AnnouncementButtonConfig) => void;
}

function renderButtonIcon(action: AnnouncementButtonConfig['action']) {
  if (action === 'open-submit-modal') {
    return <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
  if (action === 'filter:marketplace' || action === 'route:/marketplace') {
    return <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
  if (action === 'route:/community' || action === 'filter:community') {
    return <Users className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
  return <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />;
}

export function HomepageAnnouncementBanner({
  config,
  language,
  onButtonClick,
}: HomepageAnnouncementBannerProps) {
  if (!isAnnouncementScheduledActive(config)) return null;

  const heading =
    language === 'kn'
      ? config.headingKn || config.headingEn
      : config.headingEn || config.headingKn;
  const description =
    language === 'kn'
      ? config.descriptionKn || config.descriptionEn
      : config.descriptionEn || config.descriptionKn;
  const hasImage = Boolean(config.imageUrl && config.imageUrl.trim());

  return (
    <section
      aria-label="Coffeenadu community invitation"
      data-testid="homepage-announcement-banner"
      className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-1"
    >
      <div className="rounded-2xl border border-[#BFDBFE] dark:border-[#1E3A8A] bg-white dark:bg-[#162032] shadow-2xs overflow-hidden relative">
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-[#0F172A] via-[#2563EB] to-[#3B82F6]"
        />
        <div
          className={`flex flex-col ${
            hasImage ? 'lg:flex-row lg:items-center' : ''
          }`}
        >
          {hasImage && (
            <div className="lg:w-72 xl:w-80 shrink-0 bg-[#EFF6FF] dark:bg-[#0F172A] flex items-center justify-center p-2">
              <img
                src={config.imageUrl}
                alt={heading}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  (e.currentTarget.parentElement as HTMLElement | null)?.classList.add('hidden');
                }}
                className="w-full h-auto max-h-56 object-contain rounded-lg"
              />
            </div>
          )}

          <div className="flex-1 p-4 sm:p-5 lg:px-6 lg:py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2563EB] dark:text-[#60A5FA]">
                COFFEENADU COMMUNITY · {language === 'kn' ? 'ಕಾಫಿನಾಡು ಸಮುದಾಯ' : 'Malnad Local Hub'}
              </p>
              <h2
                className={`text-base sm:text-lg lg:text-xl font-extrabold text-[#0F172A] dark:text-white leading-snug ${
                  language === 'kn' ? 'font-kannada' : ''
                }`}
              >
                {heading}
              </h2>
              {description && (
                <p
                  className={`text-sm text-slate-600 dark:text-slate-300 leading-relaxed ${
                    language === 'kn' ? 'font-kannada' : ''
                  }`}
                >
                  {description}
                </p>
              )}
            </div>

            {Array.isArray(config.buttons) && config.buttons.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {config.buttons.map((btn) => {
                  const label =
                    language === 'kn'
                      ? btn.labelKn || btn.labelEn
                      : btn.labelEn || btn.labelKn;

                  const variantClasses =
                    btn.variant === 'primary'
                      ? 'bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:from-[#1D4ED8] hover:to-[#2563EB] text-white border-[#2563EB] shadow-2xs'
                      : btn.variant === 'secondary'
                        ? 'bg-[#0F172A] hover:bg-[#1E293B] text-white border-[#0F172A] dark:bg-[#1E293B] dark:hover:bg-slate-700 dark:text-white dark:border-slate-700'
                        : 'bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#0F172A] border-[#BFDBFE] dark:bg-[#0F172A] dark:hover:bg-[#1E293B] dark:text-slate-100 dark:border-slate-700';

                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => onButtonClick(btn)}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${variantClasses} ${
                        language === 'kn' ? 'font-kannada' : ''
                      }`}
                    >
                      {renderButtonIcon(btn.action)}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
