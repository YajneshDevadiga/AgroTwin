import type LType from 'leaflet';

function getConfiguredCartoKey(): string {
  return (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim() ?? '';
}

/**
 * Returns CARTO Voyager basemap URL configured with VITE_CARTO_API_KEY when present.
 */
export function getCartoTileUrl(): string {
  const apiKey = getConfiguredCartoKey();
  const base = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
  return apiKey ? `${base}?key=${encodeURIComponent(apiKey)}` : base;
}

/**
 * Creates a non-satellite CARTO Voyager Leaflet TileLayer with automatic OSM fallback
 * if tile loading fails or when VITE_CARTO_API_KEY is omitted in static CI builds.
 */
export function createCartoTileLayer(L: typeof LType): LType.TileLayer {
  const apiKey = getConfiguredCartoKey();
  if (!apiKey) {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      crossOrigin: 'anonymous',
    });
  }

  const layer = L.tileLayer(getCartoTileUrl(), {
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    maxZoom: 19,
    crossOrigin: 'anonymous',
  });

  let fallbackApplied = false;
  layer.on('tileerror', () => {
    if (fallbackApplied) return;
    fallbackApplied = true;
    layer.setUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  });

  return layer;
}
