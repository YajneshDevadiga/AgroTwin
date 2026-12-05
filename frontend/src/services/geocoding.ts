import type { GlobalLocation } from '@/types/agrotwin';

export interface GeocodingCandidate {
  id: string;
  label: string;
  country?: string;
  countryCode?: string;
  region?: string;
  locality?: string;
  latitude: number;
  longitude: number;
  elevationMeters?: number;
  timezone?: string;
  provider: 'open-meteo' | 'nominatim' | 'coordinates';
}

const searchCache = new Map<string, GeocodingCandidate[]>();
const reverseCache = new Map<string, GlobalLocation>();

/**
 * Parses direct coordinate queries such as "38.5449, -121.7405" or "12.52 76.89".
 */
export function parseCoordinateQuery(query: string): { lat: number; lon: number } | null {
  const match = query
    .trim()
    .match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/**
 * Searches global places (countries, states, districts, cities, towns, villages, postal codes)
 * using Open-Meteo Geocoding with OpenStreetMap Nominatim fallback for street/postal queries.
 */
export async function searchGlobalLocations(
  query: string,
  language = 'en',
): Promise<GeocodingCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const directCoords = parseCoordinateQuery(trimmed);
  if (directCoords) {
    return [
      {
        id: `coords-${directCoords.lat}-${directCoords.lon}`,
        label: `Coordinates (${directCoords.lat.toFixed(4)}°, ${directCoords.lon.toFixed(4)}°)`,
        latitude: directCoords.lat,
        longitude: directCoords.lon,
        provider: 'coordinates',
      },
    ];
  }

  const cacheKey = `${language}:${trimmed.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const candidates: GeocodingCandidate[] = [];

  try {
    const omUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
    omUrl.searchParams.set('name', trimmed);
    omUrl.searchParams.set('count', '8');
    omUrl.searchParams.set('language', language.split('-')[0] || 'en');
    omUrl.searchParams.set('format', 'json');

    const res = await fetch(omUrl.toString());
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{
          id: number;
          name: string;
          latitude: number;
          longitude: number;
          elevation?: number;
          country?: string;
          country_code?: string;
          admin1?: string;
          admin2?: string;
          timezone?: string;
        }>;
      };
      for (const r of json.results ?? []) {
        const parts = [r.name, r.admin2, r.admin1, r.country].filter(Boolean);
        candidates.push({
          id: `om-${r.id}`,
          label: parts.join(', '),
          locality: r.name,
          region: r.admin1 ?? r.admin2,
          country: r.country,
          countryCode: r.country_code,
          latitude: r.latitude,
          longitude: r.longitude,
          elevationMeters: r.elevation,
          timezone: r.timezone,
          provider: 'open-meteo',
        });
      }
    }
  } catch {
    // Fall through to Nominatim if Open-Meteo geocoder fails
  }

  // Fallback / enrichment via OpenStreetMap Nominatim for postal codes, villages & addresses
  if (candidates.length < 3) {
    try {
      const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
      nomUrl.searchParams.set('q', trimmed);
      nomUrl.searchParams.set('format', 'jsonv2');
      nomUrl.searchParams.set('addressdetails', '1');
      nomUrl.searchParams.set('limit', '6');

      const res = await fetch(nomUrl.toString(), {
        headers: { 'Accept-Language': language },
      });
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          place_id: number;
          display_name: string;
          lat: string;
          lon: string;
          address?: {
            village?: string;
            town?: string;
            city?: string;
            county?: string;
            state?: string;
            country?: string;
            country_code?: string;
          };
        }>;
        for (const r of rows) {
          const lat = Number(r.lat);
          const lon = Number(r.lon);
          if (
            candidates.some(
              (c) => Math.abs(c.latitude - lat) < 0.03 && Math.abs(c.longitude - lon) < 0.03,
            )
          ) {
            continue;
          }
          candidates.push({
            id: `nom-${r.place_id}`,
            label: r.display_name,
            locality:
              r.address?.village ?? r.address?.town ?? r.address?.city ?? r.address?.county,
            region: r.address?.state,
            country: r.address?.country,
            countryCode: r.address?.country_code?.toUpperCase(),
            latitude: lat,
            longitude: lon,
            provider: 'nominatim',
          });
        }
      }
    } catch {
      // Gracefully return any Open-Meteo results collected
    }
  }

  searchCache.set(cacheKey, candidates);
  return candidates;
}

/**
 * Reverse geocodes any world coordinates (lat, lon) via Nominatim, always
 * falling back cleanly to coordinate-only representation when unindexed.
 */
export async function reverseGeocodeLocation(
  latitude: number,
  longitude: number,
  source: GlobalLocation['source'] = 'map_pin',
  language = 'en',
): Promise<GlobalLocation> {
  const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = reverseCache.get(key);
  if (cached) return { ...cached, source };

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', latitude.toFixed(6));
    url.searchParams.set('lon', longitude.toFixed(6));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');

    const res = await fetch(url.toString(), {
      headers: { 'Accept-Language': language },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string;
        address?: {
          village?: string;
          town?: string;
          city?: string;
          county?: string;
          state?: string;
          country?: string;
          country_code?: string;
        };
      };
      const locality =
        data.address?.village ??
        data.address?.town ??
        data.address?.city ??
        data.address?.county;
      const parts = [locality, data.address?.state, data.address?.country].filter(Boolean);
      const loc: GlobalLocation = {
        label:
          parts.length > 0
            ? parts.join(', ')
            : `Coordinates (${latitude.toFixed(4)}°, ${longitude.toFixed(4)}°)`,
        country: data.address?.country,
        countryCode: data.address?.country_code?.toUpperCase(),
        region: data.address?.state,
        locality,
        latitude,
        longitude,
        source,
      };
      reverseCache.set(key, loc);
      return loc;
    }
  } catch {
    // Allow unindexed / offline coordinate-only selection
  }

  return {
    label: `Coordinates (${latitude.toFixed(4)}°, ${longitude.toFixed(4)}°)`,
    latitude,
    longitude,
    source,
  };
}

/**
 * Geodesic spherical polygon area in square metres for coordinates [lat, lon][].
 */
export function computeGeodesicAreaSqMeters(coords: Array<[number, number]>): number {
  if (coords.length < 3) return 0;
  const R = 6378137;
  let total = 0;
  for (let i = 0; i < coords.length; i++) {
    const [lat1, lon1] = coords[i];
    const [lat2, lon2] = coords[(i + 1) % coords.length];
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    total += dLon * (2 + Math.sin(phi1) + Math.sin(phi2));
  }
  return Math.abs((total * R * R) / 2);
}
