// The area a booking is in ("Nishat Park", near "Dwarka Mor" metro), worked out
// from the address and the GPS point with the list in data/ncrAreas.ts. Runs on
// the server only: no map service is called and no customer location is sent out.

import { AREAS, METRO_STATIONS } from '../data/ncrAreas';
import { isValidIndiaCoord, parseCoordsFromText } from '../services/googleMapsService';

interface Place { name: string; lat: number; lng: number; kind: number; city: string; key: string }

const lines = (s: string) => s.trim().split('\n').map((l) => l.split('|'));

/** Lower case, only letters and digits, with the usual ways of writing a name
 *  made one: "sec-12" is "sector 12", "Janak Puri" is "janakpuri". */
const plain = (s: string): string =>
  ` ${s.toLowerCase().replace(/https?:\S+/g, ' ').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bsec(?:tor)? ?(\d+[a-z]?)\b/g, 'sector $1').replace(/\bgurugram\b/g, 'gurgaon')
    .replace(/\s+/g, ' ').replace(/ (puri|pur|pura|garh)\b/g, '$1').trim()} `;

const AREA_LIST: Place[] = lines(AREAS).map(([name, lat, lng, kind, city]) =>
  ({ name, lat: +lat, lng: +lng, kind: +kind, city, key: plain(name) }));
const METRO_LIST: Place[] = lines(METRO_STATIONS).map(([name, lat, lng]) =>
  ({ name, lat: +lat, lng: +lng, kind: 1, city: '', key: plain(name) }));

const MAX_AREA_KM = 3;
const MAX_METRO_KM = 3;
/** An address may name a place this far from the pin (big colonies). */
const SAME_PLACE_KM = 3;

const km = (aLat: number, aLng: number, bLat: number, bLng: number): number =>
  111.2 * Math.hypot(aLat - bLat, (aLng - bLng) * Math.cos((aLat * Math.PI) / 180));

/** Colonies win over villages and small localities that are about as close. */
const WEIGHT: Record<number, number> = { 1: 1, 1.5: 1.2, 2: 1.3, 3: 1.7 };

const nearest = (list: Place[], lat: number, lng: number, maxKm: number): { place: Place; km: number } | null => {
  let best: { place: Place; km: number; score: number } | null = null;
  for (const place of list) {
    const d = km(lat, lng, place.lat, place.lng);
    const score = d * WEIGHT[place.kind];
    if (d <= maxKm && (!best || score < best.score)) best = { place, km: d, score };
  }
  return best;
};

/** Names to look for in an address, longest first, under a word they need. */
const NAMES = new Map<string, { key: string; places: Place[] }[]>();
{
  const byKey = new Map<string, Place[]>();
  for (const p of AREA_LIST) byKey.set(p.key, [...(byKey.get(p.key) || []), p]);
  // People also say the station: "Dwarka Mor". One-word stations are colonies already.
  // A station far from the colony of that name (Shiv Vihar) makes the name unsure.
  for (const m of METRO_LIST) {
    const same = byKey.get(m.key);
    if (same ? same.every((p) => km(p.lat, p.lng, m.lat, m.lng) > 4) : m.key.trim().includes(' ')) byKey.set(m.key, [...(same || []), m]);
  }
  for (const [key, places] of byKey) {
    if (key.length < 7) continue; // too short to trust inside an address
    const words = key.trim().split(' ');
    const word = words[0] === 'sector' ? words[1] : words[0];
    NAMES.set(word, [...(NAMES.get(word) || []), { key, places }]);
  }
}

const CITY_WORDS: [RegExp, string[]][] = [
  [/ gurgaon /, ['Gurgaon']],
  [/ ghaziabad /, ['Ghaziabad']],
  [/ faridabad /, ['Faridabad']],
  [/ noida /, ['Noida', 'Greater Noida']],
  [/ delhi /, ['Delhi']],
];

/** The places an address names, in the order they are written. */
const namedIn = (address: string): Place[][] => {
  const text = plain(address);
  // "Sun City, Ghaziabad" is not the Sun City in Gurgaon.
  const cities = CITY_WORDS.filter(([re]) => re.test(text)).flatMap(([, c]) => c);
  const fits = (p: Place) => !p.city || cities.length === 0 || cities.includes(p.city);

  const names = [...new Set(text.trim().split(' '))].flatMap((w) => NAMES.get(w) || []).sort((a, b) => b.key.length - a.key.length);
  let rest = text;
  const found: { at: number; places: Place[] }[] = [];
  for (const { key, places } of names) {
    // "Sector 12, Dwarka" may have words between, or be the other way round.
    const sector = /^ (sector \w+) (.+) $/.exec(key);
    const at = sector ? (text.includes(` ${sector[2]} `) ? text.indexOf(` ${sector[1]} `) : -1) : rest.indexOf(key);
    if (at < 0) continue;
    const ok = places.filter(fits);
    if (ok.length > 0) found.push({ at, places: ok });
    // Longest first: "dwarka mor" must not also count as "dwarka".
    if (!sector) rest = rest.replace(key, ` ${'#'.repeat(key.length - 2)} `);
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.places);
};

/** One place, even when the list has it twice close together. */
const onePlace = (places: Place[]): boolean => places.every((p) => km(p.lat, p.lng, places[0].lat, places[0].lng) <= 4);

/** Other cities are named, Delhi is not: "Indirapuram, Ghaziabad" but "Janakpuri". */
const label = (p: Place): string => (!p.city || p.city === 'Delhi' || p.name.includes(',') ? p.name : `${p.name}, ${p.city}`);

export interface AreaInfo {
  /** Colony or sector, '' when unknown. */
  area: string;
  /** Closest metro station within 3 km, '' when none. */
  nearMetro: string;
  /** Distance to that station in km, one decimal. */
  metroKm: number | null;
}

interface HasPlace {
  address?: string;
  locationName?: string;
  landmark?: string;
  city?: string;
  location?: { lat?: number; lng?: number } | null;
  source?: string;
}

const work = (j: HasPlace): AreaInfo => {
  const text = [j.address, j.locationName, j.landmark, j.city].filter(Boolean).join(' , ');
  const typed = parseCoordsFromText(j.locationName || '') || parseCoordsFromText(j.address || '');
  const saved = isValidIndiaCoord(j.location?.lat, j.location?.lng) ? { lat: Number(j.location!.lat), lng: Number(j.location!.lng) } : null;
  let point = saved || typed;
  // A pin the customer set or a map link is exact. Otherwise it was guessed from the address.
  const exact = !!typed || j.source === 'app' || /goo\.gl|maps\.app|google\.[a-z.]+\/maps/i.test(text);

  const named = namedIn(text);
  let area = '';
  if (point) {
    const { lat, lng } = point;
    const close = nearest(AREA_LIST, lat, lng, MAX_AREA_KM);
    const written = named.flat()
      .map((place) => ({ place, d: km(lat, lng, place.lat, place.lng) }))
      .filter((x) => x.d <= SAME_PLACE_KM)
      .sort((a, b) => a.d - b.d)[0];
    if (written) {
      // "Dwarka" in the address and "Sector 12, Dwarka" on the map: keep the exact one.
      area = label(close && close.place.key.includes(written.place.key) ? close.place : written.place);
    } else if (exact || named.length === 0) {
      area = close ? label(close.place) : '';
    }
  }
  if (!area) {
    // No pin, or a guessed pin far from the place in the address: trust the
    // address, but only a name that exists once in Delhi NCR.
    const sure = named.find(onePlace)?.[0];
    if (sure) {
      area = label(sure);
      point = { lat: sure.lat, lng: sure.lng };
    } else if (point && !exact) {
      point = null; // the address and the guessed pin disagree: say nothing
    }
  }

  const metro = point ? nearest(METRO_LIST, point.lat, point.lng, MAX_METRO_KM) : null;
  return { area, nearMetro: metro ? metro.place.name : '', metroKm: metro ? Math.round(metro.km * 10) / 10 : null };
};

const cache = new Map<string, AreaInfo>();

/** The area of a booking or address. Same place, same answer: kept in memory. */
export const areaOf = (j: HasPlace): AreaInfo => {
  const key = JSON.stringify([j.address, j.locationName, j.landmark, j.city, j.location?.lat, j.location?.lng, j.source]);
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size > 20000) cache.clear();
    hit = work(j);
    cache.set(key, hit);
  }
  return hit;
};

/** The bookings with `area`, `nearMetro` and `metroKm` added. */
export const withArea = <T extends object>(jobs: T[]): (T & AreaInfo)[] => jobs.map((j) => ({ ...j, ...areaOf(j as HasPlace) }));

/** "Dwarka Mor (0.5 km)", or ''. */
export const metroText = (a: AreaInfo): string => (a.nearMetro ? `${a.nearMetro} (${a.metroKm} km)` : '');
