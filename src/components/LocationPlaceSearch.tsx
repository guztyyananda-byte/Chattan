import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';

interface SelectedPlace {
  lat: number;
  lng: number;
  label: string;
}

interface LocationPlaceSearchProps {
  biasLatLng?: { lat: number; lng: number } | null;
  onSelectPlace: (place: SelectedPlace) => void;
  placeholder?: string;
}

/**
 * Modern Places API (New) autocomplete search using @vis.gl/react-google-maps
 * AutocompleteSuggestion + Place.fetchFields with session-token reuse.
 */
export function LocationPlaceSearch({
  biasLatLng,
  onSelectPlace,
  placeholder = 'Cari alamat, jalan, atau kota asli Anda...',
}: LocationPlaceSearchProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fetchingDetails, setFetchingDetails] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const biasLat = biasLatLng?.lat ?? null;
  const biasLng = biasLatLng?.lng ?? null;

  useEffect(() => {
    const onOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setErrorMsg(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${biasLat?.toFixed(2) ?? ''},${biasLng?.toFixed(2) ?? ''}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        language: 'id',
        region: 'id',
      };

      if (biasLat !== null && biasLng !== null) {
        request.locationBias = {
          center: { lat: biasLat, lng: biasLng },
          radius: 50000,
        };
      }

      setIsLoading(true);
      setErrorMsg(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsOpen(true);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          setErrorMsg('Pencarian alamat tidak tersedia saat ini. Gunakan tombol Geser Pin di peta.');
          console.error('Places autocomplete failed:', err);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!completed && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
      }
      setIsLoading(false);
    };
  }, [placesLib, query, biasLat, biasLng]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setIsOpen(false);
    setErrorMsg(null);
  }, []);

  const handleSelect = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;
    setFetchingDetails(true);
    setErrorMsg(null);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] });
      const loc = place.location;
      if (!loc) {
        setErrorMsg('Lokasi tidak ditemukan untuk tempat ini.');
        return;
      }
      const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
      const mainLabel =
        place.displayName?.trim() ||
        prediction.mainText?.text?.trim() ||
        place.formattedAddress?.split(',').slice(0, 2).join(', ').trim() ||
        'Lokasi Pilihan';

      onSelectPlace({ lat, lng, label: mainLabel });
      setQuery(mainLabel);
      resetSession();
    } catch (err) {
      console.error('Place fetchFields failed:', err);
      setErrorMsg('Gagal memuat koordinat tempat. Coba pilih tempat lain.');
    } finally {
      setFetchingDetails(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex h-10 items-center gap-2 rounded-full bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-xl border border-black/10 dark:border-white/15 px-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
        {isLoading || fetchingDetails ? (
          <Loader2 className="h-4 w-4 shrink-0 ios-accent-text animate-spin" aria-hidden="true" />
        ) : (
          <Search className="h-4 w-4 shrink-0 text-[#8E8E93]" aria-hidden="true" />
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen && e.target.value.trim().length >= 2) setIsOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          aria-label="Cari alamat atau lokasi"
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              resetSession();
            }}
            aria-label="Hapus pencarian"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#8E8E93] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {isOpen && (suggestions.length > 0 || errorMsg) && (
        <div
          role="listbox"
          aria-label="Hasil pencarian lokasi"
          className="absolute left-0 right-0 top-full mt-1.5 max-h-60 overflow-y-auto chat-scrollbar rounded-[16px] border border-black/10 dark:border-white/12 bg-white/98 dark:bg-[#1C1C1E]/98 backdrop-blur-2xl p-1.5 shadow-2xl z-30"
        >
          {errorMsg ? (
            <div className="px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
              {errorMsg}
            </div>
          ) : (
            suggestions.map((sug, idx) => {
              const pred = sug.placePrediction;
              if (!pred) return null;
              const mainText = pred.mainText?.text || pred.text?.text || 'Tempat';
              const secondaryText = pred.secondaryText?.text || '';
              return (
                <button
                  key={pred.placeId || idx}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => void handleSelect(sug)}
                  className="flex w-full items-start gap-2.5 rounded-[11px] px-2.5 py-2 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer transition-colors"
                >
                  <MapPin className="h-4 w-4 shrink-0 ios-accent-text mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-black dark:text-white">
                      {mainText}
                    </div>
                    {secondaryText && (
                      <div className="truncate text-[11px] text-[#8E8E93]">{secondaryText}</div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
