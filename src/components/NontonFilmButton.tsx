import { Clapperboard, ExternalLink, Film, Play, Sparkles } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

export const NONTON_FILM_URL = 'https://tv14.lk21official.cc/';

interface NontonFilmButtonProps {
  variant?: 'card' | 'rail' | 'compact';
  className?: string;
}

export function NontonFilmButton({ variant = 'card', className = '' }: NontonFilmButtonProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';

  if (variant === 'rail') {
    return (
      <a
        href={NONTON_FILM_URL}
        target="_blank"
        rel="noopener noreferrer"
        title={isEn ? 'Watch Movies (LK21)' : 'Nonton Film (LK21)'}
        aria-label={isEn ? 'Watch Movies on LK21' : 'Buka Nonton Film LK21'}
        className={`group relative inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-[13px] bg-gradient-to-br from-[#F43F5E] via-[#E11D48] to-[#F97316] text-white shadow-md transition-transform duration-200 hover:scale-110 active:scale-95 animate-cinema-glow ${className}`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent cinema-shimmer-layer"
        />
        <Clapperboard className="relative h-4.5 w-4.5 transition-transform duration-300 group-hover:-rotate-12" />
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[#FEF08A] animate-cinema-dot"
        />
      </a>
    );
  }

  if (variant === 'compact') {
    return (
      <a
        href={NONTON_FILM_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`group relative inline-flex items-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-[#F43F5E] via-[#E11D48] to-[#F97316] px-4 py-2 text-[13px] font-semibold text-white shadow-md transition-transform duration-200 hover:scale-[1.03] active:scale-95 animate-cinema-glow ${className}`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent cinema-shimmer-layer"
        />
        <Play className="relative h-3.5 w-3.5 fill-current transition-transform duration-200 group-hover:scale-110" />
        <span className="relative">{isEn ? 'Watch Movies' : 'Nonton Film'}</span>
        <ExternalLink className="relative h-3 w-3 opacity-85 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </a>
    );
  }

  return (
    <a
      href={NONTON_FILM_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={isEn ? 'Open LK21 movie streaming in a new tab' : 'Buka halaman Nonton Film LK21 di tab baru'}
      className={`group relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-[20px] bg-gradient-to-r from-[#1E1023] via-[#3A1128] to-[#4A1C16] p-4 sm:p-4.5 text-white border border-white/15 transition-all duration-300 hover:-translate-y-0.5 active:scale-[0.985] animate-cinema-glow ${className}`}
    >
      {/* Subtle diagonal shimmer sweep */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/18 to-transparent cinema-shimmer-layer"
      />

      {/* Ambient decorative glow */}
      <span
        aria-hidden="true"
        className="pointer-events-none -right-8 -top-8 absolute h-28 w-28 rounded-full bg-[#F97316]/30 blur-2xl transition-opacity duration-300 group-hover:opacity-90"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none -left-6 -bottom-10 absolute h-24 w-24 rounded-full bg-[#F43F5E]/30 blur-2xl"
      />

      <div className="relative flex items-center gap-3.5 min-w-0">
        <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] bg-gradient-to-br from-[#F43F5E] to-[#FB923C] text-white shadow-lg ring-1 ring-white/25 animate-cinema-reel">
          <Film className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15.5px] font-bold tracking-[-0.02em] text-white">
              {isEn ? 'Watch Movies Now' : 'Nonton Film'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#FDE68A] backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80] animate-cinema-dot" />
              LK21 HD
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-white/75 truncate">
            {isEn
              ? 'Stream latest movies, series & box office hits'
              : 'Bioskop online film terbaru, serial & subtitle Indonesia'}
          </p>
        </div>
      </div>

      <span className="relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[12.5px] font-bold text-[#BE123C] shadow-md transition-all duration-200 group-hover:scale-105 group-hover:bg-[#FFF1F2]">
        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        <span className="hidden sm:inline">{isEn ? 'Watch' : 'Tonton'}</span>
        <ExternalLink className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
      </span>

      <Sparkles
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute top-2.5 right-36 h-3.5 w-3.5 text-[#FDE68A]/70 transition-transform duration-300 group-hover:rotate-45 group-hover:scale-125"
      />
    </a>
  );
}
