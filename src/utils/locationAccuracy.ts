import { haversineDistanceKm, isValidLatLng } from './locationShorts';

export interface LocationFix {
  lat: number;
  lng: number;
  accuracy: number | null;
  timestamp?: number;
}

export type AccuracyTier = 'high' | 'medium' | 'coarse' | 'unknown';

export interface AccuracyAssessment {
  tier: AccuracyTier;
  labelId: string;
  labelEn: string;
  isRough: boolean;
  recommendedZoom: number;
}

export function classifyAccuracy(accuracy: number | null): AccuracyAssessment {
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy <= 0) {
    return {
      tier: 'unknown',
      labelId: 'Titik Manual',
      labelEn: 'Manual Pin',
      isRough: false,
      recommendedZoom: 16,
    };
  }
  if (accuracy <= 35) {
    return {
      tier: 'high',
      labelId: 'GPS Akurat',
      labelEn: 'High Accuracy GPS',
      isRough: false,
      recommendedZoom: 17,
    };
  }
  if (accuracy <= 150) {
    return {
      tier: 'medium',
      labelId: 'Cukup Akurat',
      labelEn: 'Good Accuracy',
      isRough: false,
      recommendedZoom: 15,
    };
  }
  return {
    tier: 'coarse',
    labelId: 'Perkiraan Jaringan',
    labelEn: 'Network Estimate',
    isRough: true,
    recommendedZoom: accuracy <= 2500 ? 13 : 11,
  };
}

export function formatAccuracyMeters(accuracy: number | null): string {
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy <= 0) {
    return 'Manual';
  }
  if (accuracy < 1000) {
    return `±${Math.max(1, Math.round(accuracy))} m`;
  }
  return `±${(accuracy / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * Selects the sharper (smaller uncertainty radius) valid fix between current best and candidate.
 */
export function pickBetterFix(best: LocationFix | null, candidate: LocationFix): LocationFix {
  if (!isValidLatLng(candidate.lat, candidate.lng)) {
    return best ?? candidate;
  }
  if (!best || !isValidLatLng(best.lat, best.lng)) {
    return candidate;
  }
  const bestAcc = best.accuracy !== null && Number.isFinite(best.accuracy) && best.accuracy > 0
    ? best.accuracy
    : Number.POSITIVE_INFINITY;
  const candAcc = candidate.accuracy !== null && Number.isFinite(candidate.accuracy) && candidate.accuracy > 0
    ? candidate.accuracy
    : Number.POSITIVE_INFINITY;

  if (candAcc < bestAcc) return candidate;
  if (candAcc === bestAcc && (candidate.timestamp ?? 0) >= (best.timestamp ?? 0)) {
    return candidate;
  }
  return best;
}

/**
 * Guards live watchPosition against noisy cell/IP regressions overwriting a sharp GPS fix.
 */
export function shouldAcceptLiveFix(
  current: LocationFix | null,
  candidate: LocationFix,
): boolean {
  if (!isValidLatLng(candidate.lat, candidate.lng)) return false;
  if (!current || !isValidLatLng(current.lat, current.lng)) return true;

  const curAcc = current.accuracy ?? 9999;
  const candAcc = candidate.accuracy ?? 9999;

  // Always accept a meaningfully sharper reading.
  if (candAcc <= curAcc * 0.85 || candAcc <= 35) return true;

  // Reject sudden large degradation (e.g., ±15m GPS jumping to ±1200m IP fallback).
  if (candAcc > Math.max(150, curAcc * 3)) return false;

  const movedMeters = haversineDistanceKm(current.lat, current.lng, candidate.lat, candidate.lng) * 1000;
  return movedMeters >= Math.max(12, candAcc * 0.4);
}

/**
 * Determines whether multi-sample GPS acquisition can stop early with a sharp lock.
 */
export function shouldFinishGpsBurst(
  bestFix: LocationFix,
  elapsedMs: number,
  maxWaitMs = 7000,
  targetAccuracyM = 25,
): boolean {
  if (elapsedMs >= maxWaitMs) return true;
  if (bestFix.accuracy !== null && Number.isFinite(bestFix.accuracy)) {
    if (bestFix.accuracy <= 12) return true;
    if (bestFix.accuracy <= targetAccuracyM && elapsedMs >= 1000) return true;
  }
  return false;
}

interface GeocodeComponent {
  long_name?: string;
  short_name?: string;
  types?: string[];
}

export interface GeocodeResultLike {
  formatted_address?: string;
  address_components?: GeocodeComponent[];
}

/**
 * Builds a concise, human-friendly area label (e.g. "Kemang, Jakarta Selatan") from Geocoding API data.
 */
export function formatReverseGeocodeLabel(result: GeocodeResultLike | null | undefined): string | null {
  if (!result) return null;
  const comps = Array.isArray(result.address_components) ? result.address_components : [];
  const findType = (...types: string[]) =>
    comps.find((c) => Array.isArray(c.types) && types.some((t) => c.types!.includes(t)))?.long_name?.trim() || '';

  const area =
    findType('sublocality_level_2', 'neighborhood', 'sublocality_level_1', 'sublocality') ||
    findType('administrative_area_level_3');
  const city =
    findType('administrative_area_level_2', 'locality') ||
    findType('administrative_area_level_1');

  if (area && city && area.toLowerCase() !== city.toLowerCase()) {
    return `${area}, ${city}`.slice(0, 120);
  }
  if (city) return city.slice(0, 120);
  if (area) return area.slice(0, 120);

  if (typeof result.formatted_address === 'string' && result.formatted_address.trim()) {
    const parts = result.formatted_address
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/^\d{5}$/.test(s) && s.toLowerCase() !== 'indonesia');
    if (parts.length >= 2) return `${parts[0]}, ${parts[1]}`.slice(0, 120);
    if (parts[0]) return parts[0].slice(0, 120);
  }

  return null;
}
