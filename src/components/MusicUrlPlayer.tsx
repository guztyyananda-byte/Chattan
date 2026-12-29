import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Link2,
  Music2,
  Play,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  deriveTitleFromMusicUrl,
  parseMusicUrl,
  type ParsedMusicUrl,
} from '../utils/musicUrl';

interface SavedMusicEntry {
  url: string;
  title: string;
  kind: ParsedMusicUrl['kind'];
  label: string;
  addedAt: number;
}

interface MusicUrlPlayerProps {
  onShareToStatus?: (music: { url: string; title: string }) => void;
}

const STORAGE_KEY = 'obrol_music_urls_v1';
const MAX_SAVED_URLS = 8;

function loadSavedUrls(): SavedMusicEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: SavedMusicEntry[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const candidate = entry as Partial<SavedMusicEntry>;
      if (typeof candidate.url !== 'string') continue;
      const validated = parseMusicUrl(candidate.url);
      if (!validated) continue;
      items.push({
        url: validated.openUrl,
        title:
          typeof candidate.title === 'string' && candidate.title.trim()
            ? candidate.title.trim().slice(0, 80)
            : deriveTitleFromMusicUrl(validated.openUrl),
        kind: validated.kind,
        label: validated.label,
        addedAt: typeof candidate.addedAt === 'number' ? candidate.addedAt : Date.now(),
      });
    }
    return items.slice(0, MAX_SAVED_URLS);
  } catch {
    return [];
  }
}

export function MusicUrlPlayer({ onShareToStatus }: MusicUrlPlayerProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [audioFailed, setAudioFailed] = useState(false);

  const [savedUrls, setSavedUrls] = useState<SavedMusicEntry[]>(() => loadSavedUrls());
  const [activeItem, setActiveItem] = useState<{ title: string; parsed: ParsedMusicUrl } | null>(() => {
    const first = loadSavedUrls()[0];
    if (!first) return null;
    const parsed = parseMusicUrl(first.url);
    return parsed ? { title: first.title, parsed } : null;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedUrls));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedUrls]);

  const handleLoadUrl = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setAudioFailed(false);

    const parsed = parseMusicUrl(urlInput);
    if (!parsed) {
      setErrorMsg(
        isEn
          ? 'Enter a valid http:// or https:// music URL (e.g. .mp3, .m4a, YouTube, or SoundCloud).'
          : 'Masukkan URL musik http:// atau https:// yang valid (misalnya .mp3, .m4a, YouTube, atau SoundCloud).',
      );
      return;
    }

    const title = titleInput.trim() || deriveTitleFromMusicUrl(parsed.openUrl);
    setActiveItem({ title, parsed });

    setSavedUrls((prev) => {
      const next: SavedMusicEntry[] = [
        {
          url: parsed.openUrl,
          title,
          kind: parsed.kind,
          label: parsed.label,
          addedAt: Date.now(),
        },
        ...prev.filter((item) => item.url !== parsed.openUrl),
      ];
      return next.slice(0, MAX_SAVED_URLS);
    });

    setUrlInput('');
    setTitleInput('');
  };

  const handleSelectSaved = (entry: SavedMusicEntry) => {
    const parsed = parseMusicUrl(entry.url);
    if (!parsed) return;
    setErrorMsg(null);
    setAudioFailed(false);
    setActiveItem({ title: entry.title, parsed });
  };

  const handleRemoveSaved = (url: string) => {
    setSavedUrls((prev) => prev.filter((item) => item.url !== url));
    if (activeItem?.parsed.openUrl === url) {
      setActiveItem(null);
      setAudioFailed(false);
    }
  };

  const handleClearActive = () => {
    setActiveItem(null);
    setAudioFailed(false);
  };

  return (
    <div className="flex-1 overflow-y-auto chat-scrollbar ios-momentum-scroll px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 max-w-4xl w-full mx-auto space-y-4">
      {/* Header & URL input card */}
      <section className="ios-grouped-card p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] ios-accent-bg text-white shadow-xs">
            <Music2 className="h-5.5 w-5.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-black dark:text-white truncate">
              {isEn ? 'Music URL Player' : 'Pemutar URL Musik'}
            </h2>
            <p className="text-[12px] text-[#8E8E93] truncate">
              {isEn
                ? 'Paste an audio file (.mp3, .m4a, .ogg), YouTube, or SoundCloud URL'
                : 'Tempel URL audio (.mp3, .m4a, .ogg), YouTube, atau SoundCloud'}
            </p>
          </div>
        </div>

        <form onSubmit={handleLoadUrl} className="space-y-2.5">
          <div className="flex items-center gap-2 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 h-11 focus-within:ring-2 focus-within:ring-[var(--ios-accent)]/40 transition-shadow">
            <Link2 className="h-4 w-4 text-[var(--ios-accent)] shrink-0" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={
                isEn
                  ? 'https://example.com/song.mp3 or YouTube / SoundCloud link'
                  : 'https://contoh.com/lagu.mp3 atau link YouTube / SoundCloud'
              }
              aria-label={isEn ? 'Music URL' : 'URL Musik'}
              className="flex-1 bg-transparent text-[13.5px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none min-w-0"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                aria-label={isEn ? 'Clear URL' : 'Hapus URL'}
                className="rounded-full p-1 text-[#8E8E93] hover:text-black dark:hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              maxLength={80}
              placeholder={isEn ? 'Title (optional)' : 'Judul lagu (opsional)'}
              aria-label={isEn ? 'Song title' : 'Judul lagu'}
              className="flex-1 h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent)]/40 min-w-0"
            />
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[12px] ios-accent-bg px-5 text-[13px] font-semibold text-white hover:opacity-92 active:scale-[0.98] transition-all cursor-pointer shrink-0"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {isEn ? 'Play URL' : 'Putar URL'}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[11px] bg-red-500/10 border border-red-500/20 px-3 py-2 text-[12px] text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Active Player */}
      {activeItem && (
        <section className="ios-grouped-card overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full ios-accent-bg shrink-0" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-black dark:text-white truncate">
                  {activeItem.title}
                </div>
                <div className="text-[11px] text-[#8E8E93] truncate">
                  {activeItem.parsed.label} · {activeItem.parsed.host}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onShareToStatus && (
                <button
                  type="button"
                  onClick={() =>
                    onShareToStatus({
                      url: activeItem.parsed.openUrl,
                      title: activeItem.title,
                    })
                  }
                  className="inline-flex h-7.5 items-center gap-1 rounded-full ios-accent-soft ios-accent-text px-2.5 text-[11px] font-semibold cursor-pointer hover:opacity-85"
                >
                  <Share2 className="h-3 w-3" />
                  {isEn ? 'Post Status' : 'Ke Status'}
                </button>
              )}
              <a
                href={activeItem.parsed.openUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7.5 items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2.5 text-[11px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] hover:opacity-85"
              >
                <ExternalLink className="h-3 w-3" />
                {isEn ? 'Open' : 'Buka'}
              </a>
              <button
                type="button"
                onClick={handleClearActive}
                aria-label={isEn ? 'Close player' : 'Tutup pemutar'}
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="p-4">
            {activeItem.parsed.kind === 'audio' ? (
              <div className="space-y-2.5">
                <audio
                  key={activeItem.parsed.openUrl}
                  src={activeItem.parsed.openUrl}
                  controls
                  preload="metadata"
                  onError={() => setAudioFailed(true)}
                  onCanPlay={() => setAudioFailed(false)}
                  className="w-full"
                />
                {audioFailed && (
                  <p className="text-[12px] text-amber-700 dark:text-amber-300">
                    {isEn
                      ? 'This audio URL could not be played directly in the browser. Try opening it in a new tab.'
                      : 'URL audio ini tidak dapat diputar langsung di browser. Silakan buka di tab baru.'}
                  </p>
                )}
              </div>
            ) : activeItem.parsed.kind === 'youtube' && activeItem.parsed.embedUrl ? (
              <div className="relative w-full aspect-video rounded-[12px] overflow-hidden bg-black">
                <iframe
                  key={activeItem.parsed.embedUrl}
                  src={activeItem.parsed.embedUrl}
                  title={activeItem.title}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                  loading="lazy"
                  className="absolute inset-0 h-full w-full border-0"
                />
              </div>
            ) : activeItem.parsed.kind === 'soundcloud' && activeItem.parsed.embedUrl ? (
              <iframe
                key={activeItem.parsed.embedUrl}
                src={activeItem.parsed.embedUrl}
                title={activeItem.title}
                width="100%"
                height="166"
                allow="autoplay"
                loading="lazy"
                className="w-full border-0 rounded-[12px] overflow-hidden block"
              />
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[12px] bg-black/[0.03] dark:bg-white/[0.04] p-4">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-black dark:text-white truncate">
                    {activeItem.parsed.openUrl}
                  </p>
                  <p className="text-[11.5px] text-[#8E8E93] mt-0.5">
                    {isEn
                      ? 'This link cannot be embedded directly. Open it to listen.'
                      : 'Tautan ini tidak dapat diputar langsung di dalam halaman. Klik Buka untuk mendengarkan.'}
                  </p>
                </div>
                <a
                  href={activeItem.parsed.openUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full ios-accent-bg px-4 text-[12.5px] font-semibold text-white shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {isEn ? 'Open Link' : 'Buka Tautan'}
                </a>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Recent URLs list */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
            {isEn ? 'Recent Music URLs' : 'Riwayat URL Musik'}
          </h3>
          {savedUrls.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSavedUrls([]);
                setActiveItem(null);
              }}
              className="text-[11px] font-medium text-[#8E8E93] hover:text-red-500 cursor-pointer"
            >
              {isEn ? 'Clear all' : 'Hapus semua'}
            </button>
          )}
        </div>

        {savedUrls.length === 0 ? (
          <div className="ios-grouped-card p-8 text-center space-y-1.5">
            <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full ios-accent-soft ios-accent-text">
              <Music2 className="h-5 w-5" />
            </span>
            <p className="text-[13.5px] font-semibold text-black dark:text-white pt-1">
              {isEn ? 'No music URL added yet' : 'Belum ada URL musik'}
            </p>
            <p className="text-[12px] text-[#8E8E93]">
              {isEn
                ? 'Paste any music link above to play it right here and keep quick history on this device.'
                : 'Tempel tautan musik di atas untuk langsung memutar dan menyimpannya di perangkat ini.'}
            </p>
          </div>
        ) : (
          <div className="ios-grouped-card divide-y divide-black/[0.06] dark:divide-white/[0.08]">
            {savedUrls.map((entry) => {
              const isSelected = activeItem?.parsed.openUrl === entry.url;
              return (
                <div
                  key={entry.url}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSaved(entry)}
                    className="flex flex-1 items-center gap-3 text-left min-w-0 cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
                        isSelected ? 'ios-accent-bg text-white' : 'ios-accent-soft ios-accent-text'
                      }`}
                    >
                      <Play className="h-4 w-4 fill-current" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold text-black dark:text-white">
                        {entry.title}
                      </div>
                      <div className="truncate text-[11.5px] text-[#8E8E93]">
                        {entry.label} · {entry.url}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveSaved(entry.url)}
                    aria-label={isEn ? 'Remove URL' : 'Hapus URL'}
                    className="rounded-full p-1.5 text-[#8E8E93] hover:bg-red-500/10 hover:text-red-500 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
