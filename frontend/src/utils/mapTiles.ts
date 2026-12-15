import type LType from 'leaflet';

/**
 * Returns CARTO Voyager basemap URL configured with VITE_CARTO_API_KEY when present.
 */
export function getCartoTileUrl(): string {
  const apiKey = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
  const base = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
  return apiKey ? `${base}?key=${encodeURIComponent(apiKey)}` : base;
}

/**
 * Creates a non-satellite CARTO Voyager Leaflet TileLayer with automatic OSM fallback on tile errors.
 */
export function createCartoTileLayer(L: typeof LType): LType.TileLayer {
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
