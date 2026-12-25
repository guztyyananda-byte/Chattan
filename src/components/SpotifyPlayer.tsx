import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Link2,
  Loader2,
  LogOut,
  Music2,
  Play,
  Radio,
  Search,
  Share2,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  SPOTIFY_CURATED_PRESETS,
  parseSpotifyUrl,
  type ParsedSpotifyLink,
} from '../utils/spotify';

interface SpotifyStatus {
  configured: boolean;
  connected: boolean;
  redirectUri: string;
  profile: {
    id: string;
    displayName: string;
    email: string | null;
    imageUrl: string | null;
    product: string | null;
  } | null;
}

interface SpotifyTrackItem {
  id: string;
  name: string;
  artist: string;
  imageUrl: string | null;
  url: string;
}

interface SpotifyPlaylistItem {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  url: string;
}

interface SpotifyPlayerProps {
  onShareToStatus?: (music: { url: string; title: string }) => void;
}

export function SpotifyPlayer({ onShareToStatus }: SpotifyPlayerProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const [status, setStatus] = useState<SpotifyStatus | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTitle, setActiveTitle] = useState(SPOTIFY_CURATED_PRESETS[0]!.title);
  const [activeLink, setActiveLink] = useState<ParsedSpotifyLink>(
    () => parseSpotifyUrl(SPOTIFY_CURATED_PRESETS[0]!.url)!,
  );
  const [urlInput, setUrlInput] = useState('');

  // Connected account data
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SpotifyTrackItem[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyPlaylistItem[]>([]);
  const [recentTracks, setRecentTracks] = useState<SpotifyTrackItem[]>([]);
  const [loadingPersonal, setLoadingPersonal] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/spotify/status', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as SpotifyStatus;
      setStatus(data);
    } catch {
      // silent
    }
  }, []);

  const loadPersonalData = useCallback(async () => {
    setLoadingPersonal(true);
    try {
      const [pRes, rRes] = await Promise.all([
        fetch('/api/spotify/playlists', { credentials: 'include' }),
        fetch('/api/spotify/recent', { credentials: 'include' }),
      ]);
      if (pRes.ok) {
        const pd = (await pRes.json()) as { playlists?: SpotifyPlaylistItem[] };
        setPlaylists(pd.playlists ?? []);
      }
      if (rRes.ok) {
        const rd = (await rRes.json()) as { tracks?: SpotifyTrackItem[] };
        setRecentTracks(rd.tracks ?? []);
      }
    } finally {
      setLoadingPersonal(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (status?.connected) {
      void loadPersonalData();
    } else {
      setPlaylists([]);
      setRecentTracks([]);
    }
  }, [status?.connected, loadPersonalData]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;
      const data = event.data as { type?: string; provider?: string; error?: string } | null;
      if (!data || data.provider !== 'spotify') return;

      if (pollRef.current) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
      setConnecting(false);
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        setErrorMsg(null);
        setNotice(isEn ? 'Spotify account connected!' : 'Akun Spotify berhasil terhubung!');
        void loadStatus();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        setErrorMsg(data.error || (isEn ? 'Failed to connect Spotify.' : 'Gagal menghubungkan Spotify.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [isEn, loadStatus]);

  const handleConnect = async () => {
    setErrorMsg(null);
    setNotice(null);
    if (status && !status.configured) {
      setErrorMsg(
        isEn
          ? 'Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings → Secrets to connect your personal account. Meanwhile you can listen to any Spotify playlist or link below!'
          : 'Tambahkan SPOTIFY_CLIENT_ID dan SPOTIFY_CLIENT_SECRET di Pengaturan → Secrets untuk menghubungkan akun pribadi. Sementara itu Anda tetap bisa memutar lagu & playlist Spotify di bawah!',
      );
      return;
    }

    setConnecting(true);
    try {
      const res = await fetch('/api/spotify/auth/url', { credentials: 'include' });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setConnecting(false);
        setErrorMsg(data.error || (isEn ? 'Could not start Spotify sign in.' : 'Gagal membuka halaman login Spotify.'));
        return;
      }

      const popup = window.open(data.url, 'spotify_oauth_popup', 'width=520,height=720');
      if (!popup) {
        setConnecting(false);
        setErrorMsg(
          isEn
            ? 'Popup blocked by browser. Please allow popups and try again.'
            : 'Jendela login diblokir browser. Izinkan popup lalu coba lagi.',
        );
        return;
      }
      popupRef.current = popup;
      pollRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setConnecting(false);
          void loadStatus();
        }
      }, 600);
    } catch {
      setConnecting(false);
      setErrorMsg(isEn ? 'Network error while connecting Spotify.' : 'Koneksi gagal saat menghubungkan Spotify.');
    }
  };

  const handleDisconnect = async () => {
    try {
      await fetch('/api/spotify/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setNotice(isEn ? 'Spotify disconnected.' : 'Koneksi Spotify diputus.');
      setSearchResults([]);
      await loadStatus();
    } catch {
      setErrorMsg(isEn ? 'Failed to disconnect.' : 'Gagal memutus koneksi.');
    }
  };

  const handlePlayUrl = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = parseSpotifyUrl(urlInput);
    if (!parsed) {
      setErrorMsg(
        isEn
          ? 'Paste a valid open.spotify.com track, playlist, album, or episode link.'
          : 'Tempel link open.spotify.com (lagu, playlist, album, atau podcast) yang valid.',
      );
      return;
    }
    setActiveLink(parsed);
    setActiveTitle(isEn ? `Spotify ${parsed.type}` : `Spotify ${parsed.type}`);
    setUrlInput('');
    setNotice(isEn ? 'Loaded into player!' : 'Berhasil dimuat ke pemutar Spotify!');
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setErrorMsg(null);
    setSearching(true);
    try {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(searchQuery.trim())}`, {
        credentials: 'include',
      });
      const data = (await res.json()) as { tracks?: SpotifyTrackItem[]; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Search failed.' : 'Pencarian gagal.'));
        return;
      }
      setSearchResults(data.tracks ?? []);
    } finally {
      setSearching(false);
    }
  };

  const playItem = (url: string, title: string) => {
    const parsed = parseSpotifyUrl(url);
    if (!parsed) return;
    setActiveLink(parsed);
    setActiveTitle(title);
    setErrorMsg(null);
  };

  const callbackUrl = `${window.location.origin}/auth/callback`;

  return (
    <div className="flex-1 overflow-y-auto chat-scrollbar px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 max-w-4xl w-full mx-auto space-y-4">
      {/* Connection header card */}
      <section className="ios-grouped-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#1DB954] text-white shadow-xs">
            <Music2 className="h-5.5 w-5.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15.5px] font-bold text-black dark:text-white truncate">
                Spotify Music Hub
              </h2>
              {status?.connected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#1DB954]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[#1DB954]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1DB954]" />
                  {isEn ? 'Connected' : 'Terhubung'}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[#8E8E93] truncate">
              {status?.connected && status.profile
                ? `${status.profile.displayName}${status.profile.product ? ` · ${status.profile.product}` : ''}`
                : isEn
                  ? 'Listen to songs, playlists & podcasts right inside Obrol'
                  : 'Dengarkan lagu, playlist & podcast sesuka hati langsung di Obrol'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          {status?.connected ? (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex h-9 w-full sm:w-auto justify-center items-center gap-1.5 rounded-full bg-red-500/10 px-3.5 text-[12px] font-semibold text-red-600 dark:text-red-400 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              {isEn ? 'Disconnect' : 'Putuskan'}
            </button>
          ) : (
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnect()}
              className="inline-flex h-9 w-full sm:w-auto justify-center items-center gap-1.5 rounded-full bg-[#1DB954] px-4 text-[12.5px] font-semibold text-white hover:brightness-95 active:scale-95 transition-all cursor-pointer shadow-xs disabled:opacity-60"
            >
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radio className="h-3.5 w-3.5" />}
              {isEn ? 'Connect Spotify' : 'Hubungkan Spotify'}
            </button>
          )}
        </div>
      </section>

      {/* Notices & errors */}
      {errorMsg && (
        <div className="rounded-[12px] bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
          <p>{errorMsg}</p>
          {status && !status.configured && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono">
              <span className="truncate opacity-80">Callback: {callbackUrl}</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(callbackUrl).catch(() => {});
                  setCopiedUri(true);
                  window.setTimeout(() => setCopiedUri(false), 1600);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 font-sans font-semibold cursor-pointer"
              >
                {copiedUri ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                {copiedUri ? (isEn ? 'Copied' : 'Disalin') : isEn ? 'Copy URL' : 'Salin URL'}
              </button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="rounded-[12px] bg-[#1DB954]/12 border border-[#1DB954]/25 px-3.5 py-2 text-xs font-medium text-[#15803d] dark:text-[#4ade80] flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5" /> {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline cursor-pointer">
            OK
          </button>
        </div>
      )}

      {/* Embedded Spotify Player */}
      <section className="ios-grouped-card overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2 w-2 rounded-full bg-[#1DB954] animate-pulse shrink-0" />
            <span className="text-[13px] font-semibold text-black dark:text-white truncate">
              {activeTitle}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onShareToStatus && (
              <button
                type="button"
                onClick={() => onShareToStatus({ url: activeLink.openUrl, title: activeTitle })}
                className="inline-flex h-7 items-center gap-1 rounded-full ios-accent-soft ios-accent-text px-2.5 text-[11px] font-semibold cursor-pointer hover:opacity-85"
              >
                <Share2 className="h-3 w-3" />
                {isEn ? 'Post Status' : 'Ke Status'}
              </button>
            )}
            <a
              href={activeLink.openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-2.5 text-[11px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2]"
            >
              <ExternalLink className="h-3 w-3" />
              Spotify
            </a>
          </div>
        </div>
        <div className="p-2 sm:p-2.5 bg-transparent">
          <iframe
            key={activeLink.embedUrl}
            src={activeLink.embedUrl}
            title={`Spotify Player - ${activeTitle}`}
            width="100%"
            height="352"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            className="w-full border-0 block rounded-[12px] overflow-hidden"
          />
        </div>
      </section>

      {/* Paste any Spotify link */}
      <form onSubmit={handlePlayUrl} className="ios-grouped-card p-3 flex items-center gap-2">
        <Link2 className="h-4 w-4 text-[#1DB954] shrink-0 ml-1" />
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder={
            isEn
              ? 'Paste any open.spotify.com song, playlist, or album link...'
              : 'Tempel link lagu, playlist, atau album open.spotify.com...'
          }
          className="flex-1 h-9 bg-transparent text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none min-w-0"
        />
        <button
          type="submit"
          className="inline-flex h-9 items-center gap-1 rounded-full bg-[#1DB954] px-3.5 text-[12px] font-semibold text-white cursor-pointer shrink-0"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          {isEn ? 'Play' : 'Putar'}
        </button>
      </form>

      {/* Connected account: Search + Playlists + Recent */}
      {status?.connected && (
        <section className="space-y-3">
          <form onSubmit={handleSearch} className="ios-grouped-card p-3 flex items-center gap-2">
            <Search className="h-4 w-4 text-[#8E8E93] shrink-0 ml-1" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search any song or artist on Spotify...' : 'Cari lagu atau artis favorit di Spotify...'}
              className="flex-1 h-9 bg-transparent text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="h-9 rounded-full ios-accent-bg px-3.5 text-[12px] font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isEn ? 'Search' : 'Cari'}
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="ios-grouped-card p-3 space-y-2">
              <h3 className="px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                {isEn ? 'Search Results' : 'Hasil Pencarian Spotify'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {searchResults.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => playItem(track.url, `${track.name} — ${track.artist}`)}
                    className="flex items-center gap-2.5 rounded-[11px] p-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
                  >
                    {track.imageUrl ? (
                      <img src={track.imageUrl} alt="" className="h-10 w-10 rounded-[8px] object-cover shrink-0" />
                    ) : (
                      <span className="h-10 w-10 rounded-[8px] bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
                        <Music2 className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-black dark:text-white">{track.name}</div>
                      <div className="truncate text-[11.5px] text-[#8E8E93]">{track.artist}</div>
                    </div>
                    <Play className="h-4 w-4 text-[#1DB954] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {loadingPersonal ? (
            <div className="py-4 flex justify-center text-xs text-[#8E8E93]">
              <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> {isEn ? 'Loading your library...' : 'Memuat koleksi Spotify Anda...'}
            </div>
          ) : (
            <>
              {playlists.length > 0 && (
                <div className="space-y-2">
                  <h3 className="px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                    {isEn ? 'Your Spotify Playlists' : 'Playlist Spotify Anda'}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => playItem(pl.url, pl.name)}
                        className="ios-grouped-card p-2.5 flex items-center gap-2.5 text-left hover:scale-[1.01] transition-transform cursor-pointer"
                      >
                        {pl.imageUrl ? (
                          <img src={pl.imageUrl} alt="" className="h-11 w-11 rounded-[9px] object-cover shrink-0" />
                        ) : (
                          <span className="h-11 w-11 rounded-[9px] bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
                            <Music2 className="h-5 w-5" />
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-black dark:text-white">{pl.name}</div>
                          <div className="text-[11px] text-[#8E8E93]">{pl.trackCount} lagu</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recentTracks.length > 0 && (
                <div className="ios-grouped-card p-3 space-y-2">
                  <h3 className="px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                    {isEn ? 'Recently Played' : 'Terakhir Diputar'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {recentTracks.map((track, idx) => (
                      <button
                        key={`${track.id}-${idx}`}
                        type="button"
                        onClick={() => playItem(track.url, `${track.name} — ${track.artist}`)}
                        className="flex items-center gap-2.5 rounded-[11px] p-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
                      >
                        {track.imageUrl ? (
                          <img src={track.imageUrl} alt="" className="h-9 w-9 rounded-[7px] object-cover shrink-0" />
                        ) : (
                          <Music2 className="h-4 w-4 text-[#1DB954]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-semibold text-black dark:text-white">{track.name}</div>
                          <div className="truncate text-[11px] text-[#8E8E93]">{track.artist}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Curated instant-play playlists */}
      <section className="space-y-2">
        <h3 className="px-1 text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
          {isEn ? 'Featured Spotify Playlists' : 'Playlist Pilihan Siap Putar'}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {SPOTIFY_CURATED_PRESETS.map((preset) => {
            const isSelected = activeLink.openUrl === parseSpotifyUrl(preset.url)?.openUrl;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => playItem(preset.url, preset.title)}
                className={`ios-grouped-card p-3.5 text-left transition-all cursor-pointer ${
                  isSelected ? 'border-2 border-[#1DB954]' : 'hover:scale-[1.01]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#1DB954]/15 text-[#1DB954]">
                    {isSelected ? <Radio className="h-4 w-4 animate-pulse" /> : <Play className="h-4 w-4 fill-current" />}
                  </span>
                  <span className="text-[10px] font-semibold uppercase text-[#8E8E93]">{preset.category}</span>
                </div>
                <div className="mt-2.5 text-[13.5px] font-semibold text-black dark:text-white truncate">
                  {preset.title}
                </div>
                <div className="text-[11.5px] text-[#8E8E93] truncate">{preset.subtitle}</div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
