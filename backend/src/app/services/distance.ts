// Distance from a worker's previous job (or home) to the next booking, for
// the suggested worker in the App Inbox.
//
// With a Google Maps key in Company Settings: driving distance from Google's
// Distance Matrix, cached for a day per pair of points (rounded to ~10 m) so
// the Inbox doesn't pay for the same leg again. Without a key, or if Google
// doesn't answer: the straight-line distance. No other service is called.

import Settings from '../../models/Settings';

export interface Point {
  lat: number;
  lng: number;
}

export const straightKm = (a: Point, b: Point): number => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10;
};

const DAY = 24 * 60 * 60 * 1000;
const cache = new Map<string, { km: number; at: number }>();

export const clearDistanceCacheForTests = (): void => cache.clear();

const mapsKey = async (): Promise<string> => {
  const s = await Settings.findOne({ settingsId: 'global' }).select('googleMapsApiKey').lean();
  return (s?.googleMapsApiKey ?? '').trim();
};

/** Kilometres from [a] to [b]; `road` says whether it is a driving distance. */
export const legKm = async (a: Point, b: Point, key?: string): Promise<{ km: number; road: boolean }> => {
  const straight = straightKm(a, b);
  const apiKey = key ?? (await mapsKey());
  if (apiKey.length <= 10) return { km: straight, road: false };
  const id = [a.lat, a.lng, b.lat, b.lng].map((x) => x.toFixed(4)).join(',');
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < DAY) return { km: hit.km, road: true };
  try {
    const url =
      'https://maps.googleapis.com/maps/api/distancematrix/json' +
      `?origins=${a.lat},${a.lng}&destinations=${b.lat},${b.lng}&mode=driving&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const data = (await res.json()) as { status?: string; rows?: Array<{ elements?: Array<{ status?: string; distance?: { value?: number } }> }> };
    const el = data.rows?.[0]?.elements?.[0];
    if (res.ok && data.status === 'OK' && el?.status === 'OK' && typeof el.distance?.value === 'number') {
      const km = Math.round(el.distance.value / 100) / 10;
      cache.set(id, { km, at: Date.now() });
      return { km, road: true };
    }
  } catch {
    // Google unreachable: fall back to the straight line.
  }
  return { km: straight, road: false };
};
