import { useMemo } from 'react';
import { ChevronRight, Zap } from 'lucide-react';
import { getKannadaLocationLabel } from '../constants/newsData';
import type { NewsArticle } from '../types/news';
import { stripRichTextToPlainText } from '../utils/richText';

interface BreakingNewsStripProps {
  articles: NewsArticle[];
  onSelectArticle: (article: NewsArticle) => void;
}

export function BreakingNewsStrip({ articles, onSelectArticle }: BreakingNewsStripProps) {
  const items = useMemo(() => articles.slice(0, 8), [articles]);

  if (items.length === 0) {
    return null;
  }

  // Ensure the marquee track is wide enough to loop seamlessly even when 1–3 breaking stories exist
  const basePass =
    items.length === 1
      ? [items[0], items[0], items[0]]
      : items.length === 2
        ? [...items, ...items]
        : items;
  const trackItems = [...basePass, ...basePass];

  return (
    <div
      className="cn-ticker-container bg-[#060B18] text-white border-b border-[#2563EB]/40 dark:border-slate-800/90"
      role="region"
      aria-label="Breaking and top news headlines marquee"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 flex items-stretch h-10 sm:h-11 overflow-hidden">
        <div className="shrink-0 flex items-center gap-2 pr-3 sm:pr-4 border-r border-[#3B82F6]/30">
          <span className="inline-flex items-center gap-1 rounded bg-gradient-to-r from-[#2563EB] to-[#3B82F6] px-2 py-0.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-white shadow-[0_0_12px_rgba(37,99,235,0.45)]">
            <Zap className="w-3 h-3 fill-current" aria-hidden="true" />
            <span>Live Breaking</span>
          </span>
          <span className="hidden md:inline font-kannada text-xs font-bold text-[#93C5FD]">
            ತಾಜಾ ಸುದ್ದಿ
          </span>
        </div>

        <div className="relative flex-1 min-w-0 flex items-center overflow-hidden pl-4 [mask-image:linear-gradient(to_right,transparent,black_18px,black_calc(100%-18px),transparent)]">
          <div className="cn-ticker-track flex items-center gap-8 whitespace-nowrap">
            {trackItems.map((article, idx) => {
              const headline = stripRichTextToPlainText(article.titleKannada);
              const placeLabel = getKannadaLocationLabel(article.location).split('(')[0].trim();
              return (
                <button
                  key={`${article.id}-${idx}`}
                  type="button"
                  onClick={() => onSelectArticle(article)}
                  className="inline-flex items-center gap-2 text-xs sm:text-[13px] font-medium text-slate-100 hover:text-[#93C5FD] transition-colors cursor-pointer group shrink-0"
                >
                  <span className="font-kannada text-[11px] font-bold text-[#60A5FA] shrink-0">
                    {placeLabel}
                  </span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="font-kannada group-hover:underline">
                    {headline}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#93C5FD] group-hover:text-white shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
