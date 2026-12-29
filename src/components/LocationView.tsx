import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Move,
  Navigation,
  Radar,
  RefreshCw,
  ShieldCheck,
  Square,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { authFetch } from '../lib/firebase';
import type { UserProfile } from '../types/chat';
import {
  classifyAccuracy,
  formatAccuracyMeters,
  pickBetterFix,
  shouldAcceptLiveFix,
  shouldFinishGpsBurst,
  type LocationFix,
} from '../utils/locationAccuracy';
import {
  buildGoogleMapsExternalUrl,
  formatDistanceId,
  formatRelativeLocationTime,
  haversineDistanceKm,
  isValidLatLng,
  type SharedLocationDTO,
} from '../utils/locationShorts';
import { Avatar } from './Avatar';
import { LocationPlaceSearch } from './LocationPlaceSearch';

interface LocationViewProps {
  user: UserProfile;
  onlineUserIds: number[];
  isDark?: boolean;
}

const MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_CENTER = { lat: -2.5489, lng: 118.0149 }; // Indonesia center before first fix

interface CameraTarget {
  lat: number;
  lng: number;
  zoom?: number;
  nonce: number;
}

function MapCameraController({ target }: { target: CameraTarget | null }) {
  const map = useMap();
  const lastNonceRef = useRef(0);

  useEffect(() => {
    if (!map || !target || target.nonce === lastNonceRef.current) return;
    lastNonceRef.current = target.nonce;
    map.panTo({ lat: target.lat, lng: target.lng });
    if (typeof target.zoom === 'number') {
      map.setZoom(target.zoom);
    }
  }, [map, target]);

  return null;
}

/**
 * Renders an imperative google.maps.Circle stored in useRef to visualize GPS uncertainty radius.
 */
function AccuracyCircleOverlay({
  lat,
  lng,
  accuracy,
  isRough,
}: {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  isRough: boolean;
}) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;
    if (lat === null || lng === null || accuracy === null || !Number.isFinite(accuracy) || accuracy <= 0) {
      if (circleRef.current) {
        circleRef.current.setMap(null);
      }
      return;
    }

    // Clamp visual radius so a huge IP fallback doesn't blank the entire globe view.
    const visualRadius = Math.max(8, Math.min(accuracy, 25000));
    const fillColor = isRough ? '#F59E0B' : '#007AFF';
    const strokeColor = isRough ? '#D97706' : '#007AFF';

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center: { lat, lng },
        radius: visualRadius,
        clickable: false,
        fillColor,
        fillOpacity: isRough ? 0.14 : 0.12,
        strokeColor,
        strokeOpacity: 0.45,
        strokeWeight: 1.5,
      });
    } else {
      circleRef.current.setMap(map);
      circleRef.current.setCenter({ lat, lng });
      circleRef.current.setRadius(visualRadius);
      circleRef.current.setOptions({
        fillColor,
        fillOpacity: isRough ? 0.14 : 0.12,
        strokeColor,
      });
    }
  }, [map, lat, lng, accuracy, isRough]);

  useEffect(() => {
    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, []);

  return null;
}

export function LocationView({ user, onlineUserIds, isDark = false }: LocationViewProps) {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const [locations, setLocations] = useState<SharedLocationDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [acquiringStatus, setAcquiringStatus] = useState<string | null>(null);
  const [liveWatching, setLiveWatching] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [customLabelTouched, setCustomLabelTouched] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pinAdjustMode, setPinAdjustMode] = useState(false);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [cameraTarget, setCameraTarget] = useState<CameraTarget | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const burstWatchIdRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoCenteredRef = useRef(false);
  const lastSavedFixRef = useRef<LocationFix | null>(null);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const clearBurstWatcher = useCallback(() => {
    if (burstTimerRef.current !== null) {
      window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
    if (burstWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(burstWatchIdRef.current);
      burstWatchIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      clearBurstWatcher();
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [clearBurstWatcher]);

  const resolveAreaLabel = useCallback(async (lat: number, lng: number): Promise<string | null> => {
    try {
      const res = await authFetch(
        `/api/locations/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { label?: string | null };
      return data.label?.trim() || null;
    } catch {
      return null;
    }
  }, []);

  const fetchLocations = useCallback(
    async (withRadar = false) => {
      if (withRadar) setScanning(true);
      try {
        const res = await authFetch('/api/locations');
        if (res.ok) {
          const data = (await res.json()) as { locations?: SharedLocationDTO[] };
          const list = (data.locations ?? []).map((item) => ({
            ...item,
            isOnline: item.isMe || onlineSet.has(item.userId),
          }));
          setLocations(list);
          const me = list.find((l) => l.isMe);
          if (me) {
            lastSavedFixRef.current = { lat: me.lat, lng: me.lng, accuracy: me.accuracy };
            setNoteInput((prev) => (prev ? prev : me.note));
            setLabelInput((prev) => (prev ? prev : me.label));
          }
          if (!autoCenteredRef.current && list.length > 0) {
            autoCenteredRef.current = true;
            const focusTarget = me ?? list[0];
            const assessment = classifyAccuracy(focusTarget.accuracy);
            setCameraTarget({
              lat: focusTarget.lat,
              lng: focusTarget.lng,
              zoom: assessment.recommendedZoom,
              nonce: Date.now(),
            });
          }
        }
      } catch {
        setErrorMsg(isEn ? 'Failed to load location list.' : 'Gagal memuat daftar lokasi.');
      } finally {
        setLoading(false);
        if (withRadar) {
          window.setTimeout(() => setScanning(false), 1100);
        }
      }
    },
    [isEn, onlineSet],
  );

  useEffect(() => {
    void fetchLocations(true);
    const interval = window.setInterval(() => {
      void fetchLocations(false);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [fetchLocations]);

  const myLocation = useMemo(() => locations.find((l) => l.isMe) ?? null, [locations]);
  const otherLocations = useMemo(() => locations.filter((l) => !l.isMe), [locations]);
  const selectedLocation = useMemo(
    () => locations.find((l) => l.userId === selectedUserId) ?? null,
    [locations, selectedUserId],
  );

  const myAccuracyInfo = useMemo(
    () => classifyAccuracy(myLocation?.accuracy ?? null),
    [myLocation?.accuracy],
  );

  const focusLocation = useCallback((loc: SharedLocationDTO) => {
    setSelectedUserId(loc.userId);
    const zoom = classifyAccuracy(loc.accuracy).recommendedZoom;
    setCameraTarget({ lat: loc.lat, lng: loc.lng, zoom, nonce: Date.now() });
  }, []);

  const saveMyLocation = useCallback(
    async (
      lat: number,
      lng: number,
      accuracy: number | null,
      options?: { explicitLabel?: string; resolveLabel?: boolean; focusZoom?: number },
    ) => {
      if (!isValidLatLng(lat, lng)) {
        setErrorMsg(isEn ? 'Invalid location coordinates.' : 'Koordinat lokasi tidak valid.');
        return;
      }
      setSharingBusy(true);
      setErrorMsg(null);
      try {
        let finalLabel = (options?.explicitLabel ?? (customLabelTouched ? labelInput : '')).trim();
        if (!finalLabel && options?.resolveLabel !== false) {
          finalLabel = (await resolveAreaLabel(lat, lng)) || '';
        }
        if (!finalLabel) {
          finalLabel =
            labelInput.trim() ||
            (accuracy === null
              ? isEn
                ? 'Adjusted Map Pin'
                : 'Titik Peta Pilihan'
              : isEn
                ? 'Current GPS Location'
                : 'Lokasi GPS Saat Ini');
        }

        const res = await authFetch('/api/locations/me', {
          method: 'PUT',
          body: JSON.stringify({
            lat,
            lng,
            accuracy,
            label: finalLabel.slice(0, 120),
            note: noteInput.trim(),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setErrorMsg(err.error || (isEn ? 'Failed to save location.' : 'Gagal menyimpan lokasi.'));
          return;
        }
        const data = (await res.json()) as { location: SharedLocationDTO };
        lastSavedFixRef.current = { lat, lng, accuracy };
        setLocations((prev) => {
          const rest = prev.filter((x) => x.userId !== user.id);
          return [{ ...data.location, isMe: true, isOnline: true }, ...rest];
        });
        if (!customLabelTouched || options?.explicitLabel) {
          setLabelInput(finalLabel);
        }
        setSelectedUserId(user.id);
        autoCenteredRef.current = true;
        const zoom = options?.focusZoom ?? classifyAccuracy(accuracy).recommendedZoom;
        setCameraTarget({ lat, lng, zoom, nonce: Date.now() });

        const accInfo = classifyAccuracy(accuracy);
        if (accInfo.isRough) {
          notify(
            isEn
              ? `Approximate location (${formatAccuracyMeters(accuracy)}). Adjust pin if needed.`
              : `Lokasi perkiraan jaringan (${formatAccuracyMeters(accuracy)}). Geser pin bila kurang tepat.`,
          );
        } else {
          notify(
            isEn
              ? `Location updated (${formatAccuracyMeters(accuracy)}).`
              : `Lokasi diperbarui (${formatAccuracyMeters(accuracy)}).`,
          );
        }
      } catch {
        setErrorMsg(isEn ? 'Unable to reach server.' : 'Tidak dapat terhubung ke server.');
      } finally {
        setSharingBusy(false);
        setAcquiringStatus(null);
      }
    },
    [customLabelTouched, isEn, labelInput, noteInput, notify, resolveAreaLabel, user.id],
  );

  /**
   * Performs a fresh multi-sample high-accuracy GPS burst (maximumAge: 0)
   * so browsers don't lock onto a stale cache or rough cell-tower estimate.
   */
  const handleCheckAndShareMyLocation = () => {
    if (!navigator.geolocation) {
      setErrorMsg(
        isEn
          ? 'This browser does not support GPS. Use Search or Adjust Pin on the map.'
          : 'Browser ini tidak mendukung GPS. Gunakan Pencarian Alamat atau tombol Geser Pin di peta.',
      );
      return;
    }
    clearBurstWatcher();
    setPinAdjustMode(false);
    setDraftPin(null);
    setSharingBusy(true);
    setScanning(true);
    setErrorMsg(null);
    setAcquiringStatus(isEn ? 'Locking accurate GPS signal...' : 'Mengunci sinyal GPS akurat...');

    const startedAt = Date.now();
    let bestFix: LocationFix | null = null;
    let settled = false;

    const finalize = () => {
      if (settled) return;
      settled = true;
      clearBurstWatcher();
      setScanning(false);
      if (!bestFix) {
        setSharingBusy(false);
        setAcquiringStatus(null);
        setErrorMsg(
          isEn
            ? 'GPS signal timed out. Try searching your address or click Adjust Pin on the map.'
            : 'Sinyal GPS belum ditemukan. Coba cari alamat asli Anda atau tekan Geser Pin di peta.',
        );
        return;
      }
      setAcquiringStatus(isEn ? 'Finding area name...' : 'Mengenali nama daerah...');
      void saveMyLocation(bestFix.lat, bestFix.lng, bestFix.accuracy, {
        resolveLabel: true,
      });
    };

    burstTimerRef.current = window.setTimeout(finalize, 7200);

    burstWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (settled) return;
        const candidate: LocationFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp || Date.now(),
        };
        bestFix = pickBetterFix(bestFix, candidate);
        setAcquiringStatus(
          isEn
            ? `Refining GPS (${formatAccuracyMeters(bestFix.accuracy)})...`
            : `Mempertajam GPS (${formatAccuracyMeters(bestFix.accuracy)})...`,
        );

        // Immediately pan preview camera so user sees progress right away.
        setCameraTarget({
          lat: bestFix.lat,
          lng: bestFix.lng,
          zoom: classifyAccuracy(bestFix.accuracy).recommendedZoom,
          nonce: Date.now(),
        });

        if (shouldFinishGpsBurst(bestFix, Date.now() - startedAt, 7000, 25)) {
          finalize();
        }
      },
      (geoErr) => {
        if (settled) return;
        if (bestFix) {
          finalize();
          return;
        }
        settled = true;
        clearBurstWatcher();
        setSharingBusy(false);
        setScanning(false);
        setAcquiringStatus(null);
        if (geoErr.code === 1) {
          setErrorMsg(
            isEn
              ? 'Location permission denied. Enable browser location or use Search / Adjust Pin.'
              : 'Izin lokasi ditolak browser. Aktifkan izin lokasi atau gunakan Pencarian / Geser Pin.',
          );
        } else {
          setErrorMsg(
            isEn
              ? 'Unable to lock GPS signal. Use Search or Adjust Pin on the map to set your exact spot.'
              : 'Sinyal GPS belum akurat atau terganggu. Gunakan Pencarian Alamat atau Geser Pin untuk memilih titik tepat.',
          );
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 },
    );
  };

  const handleToggleLiveWatch = () => {
    if (liveWatching) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setLiveWatching(false);
      notify(isEn ? 'Live GPS stopped.' : 'Pembaruan GPS otomatis dihentikan.');
      return;
    }
    if (!navigator.geolocation) {
      setErrorMsg(isEn ? 'Browser does not support live GPS.' : 'Browser tidak mendukung pelacakan GPS live.');
      return;
    }
    clearBurstWatcher();
    setLiveWatching(true);
    setErrorMsg(null);
    notify(isEn ? 'Live GPS tracking enabled.' : 'Pelacakan GPS live akurat aktif.');
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const candidate: LocationFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: pos.timestamp || Date.now(),
        };
        if (!shouldAcceptLiveFix(lastSavedFixRef.current, candidate)) {
          return;
        }
        void saveMyLocation(candidate.lat, candidate.lng, candidate.accuracy, {
          resolveLabel: true,
        });
      },
      () => {
        setLiveWatching(false);
        setErrorMsg(isEn ? 'Unable to read live GPS updates.' : 'Tidak dapat membaca pembaruan GPS live.');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  };

  const handleStopSharing = async () => {
    clearBurstWatcher();
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setLiveWatching(false);
    setPinAdjustMode(false);
    setDraftPin(null);
    setSharingBusy(true);
    try {
      const res = await authFetch('/api/locations/me', { method: 'DELETE' });
      if (res.ok) {
        lastSavedFixRef.current = null;
        setLocations((prev) => prev.filter((l) => !l.isMe));
        if (selectedUserId === user.id) setSelectedUserId(null);
        notify(isEn ? 'Location sharing stopped.' : 'Berbagi lokasi dihentikan.');
      }
    } finally {
      setSharingBusy(false);
    }
  };

  const handleEnterPinAdjust = () => {
    setPinAdjustMode(true);
    setSelectedUserId(null);
    const seed = draftPin ?? (myLocation ? { lat: myLocation.lat, lng: myLocation.lng } : null);
    if (seed) {
      setDraftPin(seed);
      setCameraTarget({ lat: seed.lat, lng: seed.lng, zoom: 17, nonce: Date.now() });
    }
  };

  const handleConfirmDraftPin = () => {
    if (!draftPin) return;
    const { lat, lng, label } = draftPin;
    setPinAdjustMode(false);
    setDraftPin(null);
    void saveMyLocation(lat, lng, null, {
      explicitLabel: label,
      resolveLabel: !label,
      focusZoom: 17,
    });
  };

  const handlePlaceSearchSelect = (place: { lat: number; lng: number; label: string }) => {
    setPinAdjustMode(true);
    setDraftPin({ lat: place.lat, lng: place.lng, label: place.label });
    setCustomLabelTouched(true);
    setLabelInput(place.label);
    setSelectedUserId(null);
    setCameraTarget({ lat: place.lat, lng: place.lng, zoom: 17, nonce: Date.now() });
    notify(
      isEn
        ? 'Pin placed. Drag to fine-tune, then tap Save Pin.'
        : 'Titik ditemukan. Geser pin bila perlu, lalu tekan Simpan Titik.',
    );
  };

  const handleCopyCoords = async (loc: SharedLocationDTO) => {
    const txt = `${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}`;
    await navigator.clipboard.writeText(txt).catch(() => undefined);
    notify(isEn ? `Coordinates copied: ${txt}` : `Koordinat disalin: ${txt}`);
  };

  const initialCenter = myLocation
    ? { lat: myLocation.lat, lng: myLocation.lng }
    : otherLocations[0]
      ? { lat: otherLocations[0].lat, lng: otherLocations[0].lng }
      : DEFAULT_CENTER;

  const activeCircleCoords = draftPin
    ? { lat: draftPin.lat, lng: draftPin.lng, accuracy: null, isRough: false }
    : myLocation
      ? {
          lat: myLocation.lat,
          lng: myLocation.lng,
          accuracy: myLocation.accuracy,
          isRough: myAccuracyInfo.isRough,
        }
      : { lat: null, lng: null, accuracy: null, isRough: false };

  return (
    <div className="flex h-full w-full flex-col bg-[#F2F2F7] dark:bg-[#000000] overflow-hidden">
      {/* Frosted Header */}
      <header className="ios-glass sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pt-3 pb-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#000000] dark:text-white leading-none">
              {t('location.title')}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full ios-accent-soft px-2.5 py-0.5 text-[11px] font-semibold ios-accent-text whitespace-nowrap">
              {locations.length} {isEn ? 'Active' : 'Aktif'}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-[#8E8E93]">
            {t('location.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {toast && (
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full ios-accent-bg px-3 py-1 text-[12px] font-medium text-white animate-ios-context-pop whitespace-nowrap">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> {toast}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchLocations(true)}
            aria-label={t('location.scanRadar')}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 px-3.5 text-[13px] font-medium ios-accent-text hover:opacity-85 cursor-pointer whitespace-nowrap"
          >
            <Radar className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">{t('location.scanRadar')}</span>
          </button>
          <button
            type="button"
            onClick={handleCheckAndShareMyLocation}
            disabled={sharingBusy}
            className="inline-flex h-10 items-center gap-1.5 rounded-full ios-accent-bg px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-55 cursor-pointer whitespace-nowrap shadow-xs"
          >
            {sharingBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Crosshair className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{myLocation ? t('location.updateGps') : t('location.checkMyLocation')}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {/* Interactive Google Maps Container */}
        <div className="relative h-[48vh] lg:h-full lg:flex-1 min-h-[300px] w-full overflow-hidden bg-[#E5EAF2] dark:bg-[#0B0F17]">
          {MAPS_API_KEY ? (
            <APIProvider apiKey={MAPS_API_KEY} language="id" region="ID">
              <div className="relative h-full w-full">
                {/* Search bar overlay using Places API (New) */}
                <div className="absolute left-3 right-14 top-3 z-20 max-w-md">
                  <LocationPlaceSearch
                    biasLatLng={
                      draftPin ??
                      (myLocation ? { lat: myLocation.lat, lng: myLocation.lng } : null)
                    }
                    onSelectPlace={handlePlaceSearchSelect}
                    placeholder={
                      isEn
                        ? 'Search your real street or city...'
                        : 'Cari alamat, jalan, atau kota asli Anda...'
                    }
                  />
                </div>

                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  defaultCenter={initialCenter}
                  defaultZoom={myLocation ? myAccuracyInfo.recommendedZoom : otherLocations.length > 0 ? 12 : 5}
                  colorScheme={isDark ? 'DARK' : 'LIGHT'}
                  gestureHandling="greedy"
                  disableDefaultUI={false}
                  streetViewControl={false}
                  mapTypeControl={false}
                  style={{ width: '100%', height: '100%' }}
                  onClick={(ev) => {
                    const latLng = ev.detail.latLng;
                    if (pinAdjustMode && latLng) {
                      setDraftPin((prev) => ({
                        lat: latLng.lat,
                        lng: latLng.lng,
                        label: prev?.label,
                      }));
                      return;
                    }
                    setSelectedUserId(null);
                  }}
                >
                  <MapCameraController target={cameraTarget} />

                  <AccuracyCircleOverlay
                    lat={activeCircleCoords.lat}
                    lng={activeCircleCoords.lng}
                    accuracy={activeCircleCoords.accuracy}
                    isRough={activeCircleCoords.isRough}
                  />

                {/* Live shared markers */}
                {locations.map((loc) => {
                  if (loc.isMe && draftPin) return null;
                  return (
                    <AdvancedMarker
                      key={loc.userId}
                      position={{ lat: loc.lat, lng: loc.lng }}
                      title={loc.displayName}
                      onClick={() => focusLocation(loc)}
                    >
                      <div className="relative flex items-center justify-center animate-ios-pin-drop cursor-pointer select-none">
                        <span
                          className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-14 w-14 rounded-full animate-ios-radar-pulse ${
                            loc.isMe ? 'bg-[#007AFF]/35' : 'bg-[#34C759]/35'
                          }`}
                        />
                        <div className={`relative flex flex-col items-center ${loc.isMe ? 'z-20' : 'z-10'}`}>
                          <div
                            className={`rounded-full p-[3px] shadow-[0_6px_18px_rgba(0,0,0,0.3)] ${
                              loc.isMe
                                ? myAccuracyInfo.isRough
                                  ? 'bg-[#F59E0B]'
                                  : 'bg-[#007AFF] animate-ios-pin-glow'
                                : 'bg-[#34C759]'
                            }`}
                          >
                            <Avatar
                              name={loc.displayName}
                              avatarUrl={loc.avatarUrl}
                              seed={loc.userId}
                              size="sm"
                            />
                          </div>
                          <span className="mt-1 rounded-full bg-white/95 dark:bg-[#1C1C1E]/95 px-2 py-0.5 text-[10px] font-semibold text-[#000000] dark:text-white shadow-sm whitespace-nowrap border border-black/10 dark:border-white/15">
                            {loc.isMe ? (isEn ? 'Me' : 'Saya') : loc.displayName.split(' ')[0]}
                          </span>
                        </div>
                      </div>
                    </AdvancedMarker>
                  );
                })}

                {/* Draggable preview pin during manual adjustment */}
                {pinAdjustMode && draftPin && (
                  <AdvancedMarker
                    position={{ lat: draftPin.lat, lng: draftPin.lng }}
                    draggable
                    title={isEn ? 'Drag to exact location' : 'Geser ke lokasi tepat'}
                    onDragEnd={(ev) => {
                      const latLng = ev.latLng;
                      if (!latLng) return;
                      setDraftPin({
                        lat: latLng.lat(),
                        lng: latLng.lng(),
                      });
                    }}
                  >
                    <div className="relative flex flex-col items-center cursor-grab active:cursor-grabbing select-none">
                      <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-md mb-1 whitespace-nowrap">
                        {isEn ? 'Drag or tap map' : 'Geser / klik peta'}
                      </span>
                      <div className="rounded-full bg-amber-500 p-[3px] shadow-[0_8px_22px_rgba(245,158,11,0.45)] ring-4 ring-amber-500/25">
                        <Avatar
                          name={user.displayName}
                          avatarUrl={user.avatarUrl}
                          seed={user.id}
                          size="sm"
                        />
                      </div>
                    </div>
                  </AdvancedMarker>
                )}

                {selectedLocation && !pinAdjustMode && (
                  <InfoWindow
                    position={{ lat: selectedLocation.lat, lng: selectedLocation.lng }}
                    pixelOffset={[0, -48]}
                    onCloseClick={() => setSelectedUserId(null)}
                  >
                    <div className="min-w-[200px] max-w-[250px] p-1 text-[#000000] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold truncate">
                          {selectedLocation.isMe
                            ? `${selectedLocation.displayName} (${isEn ? 'You' : 'Anda'})`
                            : selectedLocation.displayName}
                        </span>
                        <span className="text-[10px] font-medium text-[#248A3D] shrink-0">
                          {formatRelativeLocationTime(selectedLocation.updatedAt)}
                        </span>
                      </div>
                      {selectedLocation.label && (
                        <div className="text-[11px] font-medium text-[#3C3C43]">
                          {selectedLocation.label}
                        </div>
                      )}
                      {selectedLocation.note && (
                        <div className="rounded-md bg-[#F2F2F7] px-2 py-1 text-[11px] text-[#3C3C43]">
                          &ldquo;{selectedLocation.note}&rdquo;
                        </div>
                      )}
                      <div className="text-[10px] font-mono tabular-nums text-[#6D6D72]">
                        {selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)}
                        {' · '}
                        {formatAccuracyMeters(selectedLocation.accuracy)}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyCoords(selectedLocation)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#007AFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007AFF] cursor-pointer"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" /> {isEn ? 'Copy' : 'Salin'}
                        </button>
                        <a
                          href={buildGoogleMapsExternalUrl(selectedLocation.lat, selectedLocation.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/12 px-2.5 py-1 text-[11px] font-semibold text-[#248A3D]"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" /> Maps
                        </a>
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
              </div>
            </APIProvider>
          ) : (
            <div className="flex h-full w-full items-center justify-center p-6 text-center">
              <div className="ios-grouped-card max-w-sm p-6 space-y-2">
                <MapPin className="mx-auto h-8 w-8 ios-accent-text" aria-hidden="true" />
                <div className="text-[15px] font-semibold text-[#000000] dark:text-white">
                  {isEn ? 'Google Maps Not Active' : 'Peta Google Maps Belum Aktif'}
                </div>
                <p className="text-[12px] text-[#8E8E93]">
                  {isEn
                    ? 'VITE_GOOGLE_MAPS_API_KEY is not configured yet.'
                    : 'Kunci VITE_GOOGLE_MAPS_API_KEY belum tersedia. Aktifkan Google Maps untuk menampilkan peta langsung.'}
                </p>
              </div>
            </div>
          )}

          {/* Animated Find My Radar Sweep Overlay */}
          {scanning && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#007AFF]/[0.04] backdrop-blur-[0.5px]">
              <div className="relative h-60 w-60 rounded-full border border-[#007AFF]/35">
                <div className="absolute inset-8 rounded-full border border-[#007AFF]/25" />
                <div className="absolute inset-16 rounded-full border border-[#007AFF]/20" />
                <div
                  className="absolute inset-0 rounded-full animate-ios-radar-sweep"
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(0,122,255,0.34) 0deg, rgba(0,122,255,0.06) 60deg, transparent 85deg)',
                  }}
                />
                <div className="absolute inset-x-0 bottom-3 text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 dark:bg-[#1C1C1E]/95 px-3 py-1 text-[11px] font-semibold ios-accent-text shadow-md whitespace-nowrap">
                    <Compass className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    {acquiringStatus || (isEn ? 'Scanning location...' : 'Memindai lokasi...')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Floating Confirm Bar when adjusting pin manually */}
          {pinAdjustMode && (
            <div className="absolute inset-x-3 bottom-4 z-20 mx-auto flex max-w-md items-center justify-between gap-2.5 rounded-[18px] bg-white/96 dark:bg-[#1C1C1E]/96 backdrop-blur-xl border border-black/10 dark:border-white/15 px-3.5 py-2.5 shadow-2xl animate-ios-context-pop">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-black dark:text-white truncate">
                  {draftPin
                    ? isEn
                      ? 'Confirm exact pin position'
                      : 'Konfirmasi titik lokasi tepat'
                    : isEn
                      ? 'Tap anywhere on the map'
                      : 'Ketuk lokasi asli Anda di peta'}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#8E8E93] truncate">
                  {draftPin
                    ? `${draftPin.lat.toFixed(5)}, ${draftPin.lng.toFixed(5)}`
                    : isEn
                      ? 'Or drag the pin to your exact building'
                      : 'Lalu geser pin sampai tepat di posisi Anda'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPinAdjustMode(false);
                    setDraftPin(null);
                  }}
                  aria-label={isEn ? 'Cancel pin adjustment' : 'Batalkan geser pin'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[#3C3C43] dark:text-[#EBEBF5] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={!draftPin || sharingBusy}
                  onClick={handleConfirmDraftPin}
                  className="inline-flex h-9 items-center gap-1 rounded-full ios-accent-bg px-3.5 text-[12px] font-semibold text-white disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {isEn ? 'Save Pin' : 'Simpan Titik'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right / Bottom iOS Grouped Inset Control Panel */}
        <aside className="flex-1 lg:flex-none lg:w-[360px] xl:w-[390px] overflow-y-auto chat-scrollbar border-t lg:border-t-0 lg:border-l border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#000000] p-3.5 sm:p-4 pb-24 lg:pb-6 space-y-4">
          {errorMsg && (
            <div className="rounded-[12px] border border-amber-300/70 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-[12px] text-amber-900 dark:text-amber-200 flex items-start justify-between gap-2">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="font-semibold underline shrink-0 cursor-pointer"
              >
                {isEn ? 'Close' : 'Tutup'}
              </button>
            </div>
          )}

          {/* Coarse-accuracy warning advising quick correction */}
          {myLocation && myAccuracyInfo.isRough && !pinAdjustMode && (
            <div className="rounded-[14px] border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/35 px-3.5 py-3 text-[12px] text-amber-950 dark:text-amber-100 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <div className="font-semibold">
                    {isEn
                      ? `Approximate location (${formatAccuracyMeters(myLocation.accuracy)})`
                      : `Lokasi masih perkiraan jaringan (${formatAccuracyMeters(myLocation.accuracy)})`}
                  </div>
                  <p className="text-[11.5px] opacity-85 leading-snug">
                    {isEn
                      ? 'Laptops, Wi-Fi, or VPNs can show the wrong city. Search your real address or drag the pin to correct it.'
                      : 'Sinyal Wi-Fi, laptop, atau VPN sering membuat titik salah kota. Cari alamat asli Anda di peta atau tekan Geser Pin untuk memperbaiki titik.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleEnterPinAdjust}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-600 px-3 text-[11.5px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Move className="h-3.5 w-3.5" aria-hidden="true" />
                {isEn ? 'Fix Pin Position' : 'Perbaiki Titik Sekarang'}
              </button>
            </div>
          )}

          {/* My Location Card */}
          <section className="space-y-1.5">
            <h2 className="px-2 text-[12px] font-semibold text-[#6D6D72] dark:text-[#8E8E93]">
              {isEn ? 'My Location' : 'Lokasi Saya'}
            </h2>
            <div className="ios-grouped-card p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Avatar name={user.displayName} avatarUrl={user.avatarUrl} seed={user.id} size="md" />
                  {myLocation && (
                    <span
                      aria-hidden="true"
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-[#1C1C1E] ${
                        myAccuracyInfo.isRough ? 'bg-amber-500' : 'bg-[#34C759]'
                      }`}
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-[#000000] dark:text-white truncate">
                    {user.displayName}
                  </div>
                  <div className="text-[11.5px] text-[#8E8E93] tabular-nums truncate">
                    {myLocation
                      ? `${isEn ? myAccuracyInfo.labelEn : myAccuracyInfo.labelId} · ${formatAccuracyMeters(myLocation.accuracy)} · ${formatRelativeLocationTime(myLocation.updatedAt)}`
                      : isEn
                        ? 'Not shared with friends yet'
                        : 'Belum dibagikan ke teman'}
                  </div>
                  {myLocation && (
                    <div className="text-[11px] font-mono tabular-nums text-[#8E8E93] truncate">
                      {myLocation.lat.toFixed(5)}, {myLocation.lng.toFixed(5)}
                    </div>
                  )}
                </div>
                {myLocation && (
                  <button
                    type="button"
                    onClick={() => focusLocation(myLocation)}
                    aria-label={isEn ? 'Focus on my location' : 'Fokus ke lokasi saya'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full ios-accent-soft ios-accent-text cursor-pointer shrink-0"
                  >
                    <Navigation className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2">
                <input
                  value={labelInput}
                  onChange={(e) => {
                    setCustomLabelTouched(true);
                    setLabelInput(e.target.value);
                  }}
                  placeholder={
                    isEn
                      ? 'Place label (e.g. Home, Campus, Office)'
                      : 'Label tempat (mis. Rumah, Kampus, Kantor)'
                  }
                  className="h-9 rounded-[10px] border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 text-[13px] text-[#000000] dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 ios-accent-ring"
                />
                <input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    isEn ? 'Short note (optional)' : 'Catatan singkat (opsional)'
                  }
                  className="h-9 rounded-[10px] border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 text-[13px] text-[#000000] dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 ios-accent-ring"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleToggleLiveWatch}
                  className={`h-9 inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    liveWatching
                      ? 'bg-[#34C759] text-white'
                      : 'ios-accent-soft ios-accent-text'
                  }`}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${liveWatching ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {liveWatching ? (isEn ? 'Live GPS On' : 'Live GPS Aktif') : isEn ? 'Live GPS' : 'Pantau Live'}
                </button>

                <button
                  type="button"
                  onClick={handleEnterPinAdjust}
                  className={`h-9 inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    pinAdjustMode
                      ? 'bg-amber-500 text-white'
                      : 'bg-[#767680]/12 dark:bg-[#2C2C2E] text-[#000000] dark:text-white'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" aria-hidden="true" />
                  {isEn ? 'Adjust Pin' : 'Geser Pin'}
                </button>
              </div>

              {myLocation && (
                <button
                  type="button"
                  onClick={() => void handleStopSharing()}
                  disabled={sharingBusy}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FF3B30]/12 text-[12px] font-semibold text-[#FF3B30] hover:bg-[#FF3B30]/20 cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  {isEn ? 'Stop Sharing' : 'Hentikan Berbagi'}
                </button>
              )}
            </div>
          </section>

          {/* Other Users' Shared Locations */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between px-2">
              <h2 className="text-[12px] font-semibold text-[#6D6D72] dark:text-[#8E8E93]">
                {isEn ? `Others' Locations (${otherLocations.length})` : `Lokasi Orang Lain (${otherLocations.length})`}
              </h2>
              <span className="text-[11px] text-[#8E8E93]">
                {isEn ? 'Opt-in only' : 'Hanya yang mengizinkan'}
              </span>
            </div>

            {loading ? (
              <div className="ios-grouped-card p-6 text-center text-[13px] text-[#8E8E93]">
                <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" aria-hidden="true" />
                {isEn ? 'Loading active locations...' : 'Memuat lokasi aktif...'}
              </div>
            ) : otherLocations.length === 0 ? (
              <div className="ios-grouped-card p-6 text-center space-y-1.5">
                <Users className="mx-auto h-7 w-7 text-[#8E8E93]" aria-hidden="true" />
                <div className="text-[14px] font-semibold text-[#000000] dark:text-white">
                  {isEn ? 'No friends sharing yet' : 'Belum ada teman membagikan lokasi'}
                </div>
                <p className="text-[12px] text-[#8E8E93] leading-relaxed">
                  {isEn
                    ? 'When friends tap Check My Location, their live pin and distance appear here.'
                    : 'Saat teman Anda mengaktifkan Cek Lokasi Saya di halaman ini, pin animasi & jaraknya otomatis muncul di peta.'}
                </p>
              </div>
            ) : (
              <div className="ios-grouped-card overflow-hidden divide-y divide-[#C6C6C8]/50 dark:divide-[#38383A]">
                {otherLocations.map((loc) => {
                  const distanceKm = myLocation
                    ? haversineDistanceKm(myLocation.lat, myLocation.lng, loc.lat, loc.lng)
                    : null;
                  const active = selectedUserId === loc.userId;
                  return (
                    <button
                      key={loc.userId}
                      type="button"
                      onClick={() => focusLocation(loc)}
                      className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                        active ? 'ios-accent-soft' : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <Avatar
                        name={loc.displayName}
                        avatarUrl={loc.avatarUrl}
                        seed={loc.userId}
                        size="md"
                        online={loc.isOnline}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[14px] font-semibold text-[#000000] dark:text-white">
                            {loc.displayName}
                          </span>
                          {distanceKm !== null && (
                            <span className="shrink-0 text-[11px] font-semibold text-[#248A3D] dark:text-[#30D158] tabular-nums">
                              {formatDistanceId(distanceKm)}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[12px] text-[#8E8E93]">
                          {loc.label || `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`}
                        </div>
                        {loc.note && (
                          <div className="truncate text-[11px] ios-accent-text mt-0.5">
                            &ldquo;{loc.note}&rdquo;
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] text-[#8E8E93] shrink-0 whitespace-nowrap">
                        {formatRelativeLocationTime(loc.updatedAt)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Privacy & Terms Transparency */}
          <div className="rounded-[12px] bg-white/70 dark:bg-[#1C1C1E]/70 px-3.5 py-2.5 text-[11px] text-[#8E8E93] leading-relaxed flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#34C759] mt-0.5" aria-hidden="true" />
            <span>
              {isEn ? (
                <>
                  Location sharing is <strong>opt-in and can be stopped anytime</strong>. Map powered by{' '}
                  <a
                    href="https://maps.google.com/help/terms_maps/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:opacity-80"
                  >
                    Google Maps End User Terms
                  </a>
                  .
                </>
              ) : (
                <>
                  Berbagi lokasi bersifat <strong>sukarela & dapat dihentikan kapan saja</strong>. Peta menggunakan{' '}
                  <a
                    href="https://maps.google.com/help/terms_maps/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:opacity-80"
                  >
                    Google Maps End User Terms
                  </a>
                  .
                </>
              )}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
