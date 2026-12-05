import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check,
  Compass,
  Crosshair,
  Globe2,
  Loader2,
  MapPin,
  PenTool,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeGeodesicAreaSqMeters,
  reverseGeocodeLocation,
  searchGlobalLocations,
  type GeocodingCandidate,
} from '@/services/geocoding';
import { locationService } from '@/services/api';
import type { GlobalLocation } from '@/types/agrotwin';

interface GlobalLocationPickerProps {
  value: GlobalLocation;
  onChange: (loc: GlobalLocation) => void;
  onMapPolygonDrawn?: (coords: Array<[number, number]>, areaSqMeters: number) => void;
  initialGeoPolygon?: Array<[number, number]>;
  language?: string;
  compact?: boolean;
}

/**
 * Worldwide 4-Method Location Selector:
 * 1. Global search (Open-Meteo + Nominatim)
 * 2. Interactive non-satellite Leaflet world map (click/drag pin + optional boundary polygon)
 * 3. Browser GPS geolocation (explicit permission, manual adjustment)
 * 4. Manual validated latitude/longitude entry
 */
export const GlobalLocationPicker: React.FC<GlobalLocationPickerProps> = ({
  value,
  onChange,
  onMapPolygonDrawn,
  initialGeoPolygon,
  language = 'en',
  compact = false,
}) => {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState(value.label);
  const [suggestions, setSuggestions] = useState<GeocodingCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [latInput, setLatInput] = useState(value.latitude.toFixed(4));
  const [lonInput, setLonInput] = useState(value.longitude.toFixed(4));
  const [coordError, setCoordError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [mapDraftLoc, setMapDraftLoc] = useState<GlobalLocation>(value);
  const [mapSearchText, setMapSearchText] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<GeocodingCandidate[]>([]);
  const [drawMode, setDrawMode] = useState(false);
  const [geoPolygon, setGeoPolygon] = useState<Array<[number, number]>>(
    initialGeoPolygon ?? [],
  );

  // Method 3: Hierarchical Browse (Country -> State -> District -> Locality)
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseCountries, setBrowseCountries] = useState<string[]>([]);
  const [browseStates, setBrowseStates] = useState<string[]>([]);
  const [browseDistricts, setBrowseDistricts] = useState<string[]>([]);
  const [browseLocalities, setBrowseLocalities] = useState<Array<Record<string, unknown>>>([]);
  const [selCountry, setSelCountry] = useState('');
  const [selState, setSelState] = useState('');
  const [selDistrict, setSelDistrict] = useState('');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const polygonLayerRef = useRef<L.Polygon | null>(null);

  useEffect(() => {
    setSearchText(value.label);
    setLatInput(value.latitude.toFixed(4));
    setLonInput(value.longitude.toFixed(4));
    setMapDraftLoc(value);
  }, [value]);

  const [mapWeatherPreview, setMapWeatherPreview] = useState<{
    tempC: number;
    humidityPct: number;
    windKmh: number;
    rainMm: number;
  } | null>(null);

  useEffect(() => {
    if (!mapModalOpen) return;
    let cancelled = false;
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(mapDraftLoc.latitude));
    url.searchParams.set('longitude', String(mapDraftLoc.longitude));
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m');
    fetch(url.toString())
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json?.current) return;
        setMapWeatherPreview({
          tempC: Number(json.current.temperature_2m ?? 0),
          humidityPct: Number(json.current.relative_humidity_2m ?? 0),
          rainMm: Number(json.current.precipitation ?? 0),
          windKmh: Number(json.current.wind_speed_10m ?? 0),
        });
      })
      .catch(() => {
        if (!cancelled) setMapWeatherPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [mapModalOpen, mapDraftLoc.latitude, mapDraftLoc.longitude]);

  // Debounced Method 1 Global Search
  useEffect(() => {
    if (!showSuggestions || searchText.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      const results = await searchGlobalLocations(searchText, language);
      setSuggestions(results);
      setIsSearching(false);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchText, showSuggestions, language]);

  // Initialize Leaflet World Map inside Modal (Natural non-satellite CARTO Voyager + OSM fallback)
  useEffect(() => {
    if (!mapModalOpen || !mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [mapDraftLoc.latitude, mapDraftLoc.longitude],
      zoom: 6,
      worldCopyJump: true,
    });

    // Clean natural terrain/cartographic tiles matching AgroTwin (NO satellite imagery!)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    const pin = L.circleMarker([mapDraftLoc.latitude, mapDraftLoc.longitude], {
      radius: 9,
      color: '#14251B',
      weight: 3,
      fillColor: '#D4A373',
      fillOpacity: 1,
    }).addTo(map);

    mapInstanceRef.current = map;
    markerRef.current = pin;

    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    if (geoPolygon.length >= 3) {
      polygonLayerRef.current = L.polygon(geoPolygon, {
        color: '#D4A373',
        fillColor: '#588157',
        fillOpacity: 0.35,
        weight: 2.5,
      }).addTo(map);
    }

    return () => {
      window.clearTimeout(sizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      polygonLayerRef.current = null;
    };
  }, [mapModalOpen]);

  // Bind click & draw handlers dynamically
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleClick = async (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const clampedLat = Math.max(-85, Math.min(85, lat));
      const wrappedLng = ((((lng + 180) % 360) + 360) % 360) - 180;

      if (drawMode) {
        const nextPoly: Array<[number, number]> = [...geoPolygon, [clampedLat, wrappedLng]];
        setGeoPolygon(nextPoly);
        if (polygonLayerRef.current) polygonLayerRef.current.remove();
        if (nextPoly.length >= 2) {
          polygonLayerRef.current = L.polygon(nextPoly, {
            color: '#D4A373',
            fillColor: '#588157',
            fillOpacity: 0.35,
            weight: 2.5,
          }).addTo(map);
        }
        return;
      }

      markerRef.current?.setLatLng([clampedLat, wrappedLng]);
      setMapDraftLoc({
        label: `Coordinates (${clampedLat.toFixed(4)}°, ${wrappedLng.toFixed(4)}°)`,
        latitude: clampedLat,
        longitude: wrappedLng,
        source: 'map_pin',
      });
      const resolved = await reverseGeocodeLocation(clampedLat, wrappedLng, 'map_pin', language);
      setMapDraftLoc(resolved);
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mapModalOpen, drawMode, geoPolygon, language]);

  const handleSelectCandidate = (item: GeocodingCandidate) => {
    setShowSuggestions(false);
    const loc: GlobalLocation = {
      label: item.label,
      country: item.country,
      countryCode: item.countryCode,
      region: item.region,
      locality: item.locality,
      latitude: item.latitude,
      longitude: item.longitude,
      elevationMeters: item.elevationMeters,
      timezone: item.timezone,
      source: 'search',
    };
    onChange(loc);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported by this browser. Please search or click the map.');
      return;
    }
    setGpsLoading(true);
    setGpsStatus('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const resolved = await reverseGeocodeLocation(lat, lon, 'geolocation', language);
        onChange(resolved);
        setMapDraftLoc(resolved);
        setGpsLoading(false);
        setGpsStatus(`Detected (±${Math.round(pos.coords.accuracy)}m). Adjust pin on map if needed.`);
      },
      (err) => {
        setGpsLoading(false);
        setGpsStatus(
          err.code === err.PERMISSION_DENIED
            ? 'GPS permission denied. Select any location via search, map pin, or coordinates.'
            : 'Unable to determine GPS fix. Please use search or the world map.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleApplyManualCoords = async () => {
    const lat = Number(latInput);
    const lon = Number(lonInput);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setCoordError('Latitude must be between -90° and 90°.');
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setCoordError('Longitude must be between -180° and 180°.');
      return;
    }
    setCoordError(null);
    const resolved = await reverseGeocodeLocation(lat, lon, 'manual_coords', language);
    onChange(resolved);
    setMapDraftLoc(resolved);
  };

  const handleMapSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mapSearchText.trim().length < 2) return;
    const res = await searchGlobalLocations(mapSearchText, language);
    setMapSearchResults(res);
    if (res[0] && mapInstanceRef.current) {
      const first = res[0];
      mapInstanceRef.current.setView([first.latitude, first.longitude], 11);
      markerRef.current?.setLatLng([first.latitude, first.longitude]);
      setMapDraftLoc({
        label: first.label,
        country: first.country,
        countryCode: first.countryCode,
        region: first.region,
        locality: first.locality,
        latitude: first.latitude,
        longitude: first.longitude,
        elevationMeters: first.elevationMeters,
        timezone: first.timezone,
        source: 'map_pin',
      });
    }
  };

  const polyAreaSqM = computeGeodesicAreaSqMeters(geoPolygon);

  return (
    <div className="space-y-3 text-xs">
      {/* Method 1: Global Autocomplete Search */}
      <div className="relative">
        <label className="block">
          <span className="flex items-center gap-1.5 font-semibold text-[#FEFAE0]/90">
            <Globe2 className="h-3.5 w-3.5 text-[#D4A373]" />
            Global Location Search (Country, Region, City, Village, Postal or Coords)
          </span>
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#D4A373]" />
            <input
              type="text"
              value={searchText}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setSearchText(e.target.value);
                setShowSuggestions(true);
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (suggestions.length > 0) {
                    handleSelectCandidate(suggestions[0]);
                  } else if (searchText.trim().length >= 2) {
                    const fresh = await searchGlobalLocations(searchText, language);
                    if (fresh[0]) handleSelectCandidate(fresh[0]);
                  }
                }
              }}
              placeholder={t('farmInputs.searchPlaceholder')}
              className="w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 py-2.5 pr-9 pl-9 text-xs text-[#FEFAE0] placeholder:text-[#FEFAE0]/45 focus:border-[#D4A373] focus:outline-none"
            />
            {isSearching && (
              <Loader2 className="absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#D4A373]" />
            )}
          </div>
        </label>

        {showSuggestions && suggestions.length > 0 && (
          <ul className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-2xl border border-[#D4A373]/35 bg-[#131917]/98 p-1.5 shadow-2xl backdrop-blur-xl">
            {suggestions.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelectCandidate(item)}
                  className="flex w-full items-start justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[#23312C] cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-[#FEFAE0]">{item.label}</p>
                    <p className="text-[10px] text-[#9EB8AA]">
                      {item.latitude.toFixed(4)}°, {item.longitude.toFixed(4)}° ·{' '}
                      {item.provider === 'open-meteo'
                        ? 'Open-Meteo Geocoder'
                        : item.provider === 'nominatim'
                          ? 'OSM Nominatim'
                          : 'Direct Coordinates'}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Method 2 & 3 Action Buttons: World Map + Current GPS */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setMapDraftLoc(value);
            setMapModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-3.5 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
        >
          <MapPin className="h-3.5 w-3.5 text-[#D4A373]" />
          {t('farmInputs.openWorldMap')}
        </button>

        <button
          type="button"
          disabled={gpsLoading}
          onClick={handleUseCurrentLocation}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/25 bg-[#161E1B]/88 px-3.5 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
        >
          {gpsLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A373]" />
          ) : (
            <Crosshair className="h-3.5 w-3.5 text-[#D4A373]" />
          )}
          {t('farmInputs.useCurrentLocation')}
        </button>

        <button
          type="button"
          onClick={async () => {
            const next = !browseOpen;
            setBrowseOpen(next);
            if (next && browseCountries.length === 0) {
              try {
                const res = await locationService.browse();
                setBrowseCountries(res.items.map((i) => String(i.name ?? '')));
              } catch {
                // Keep manual/search active if backend is offline.
              }
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#161E1B]/88 px-3.5 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
        >
          <Globe2 className="h-3.5 w-3.5" />
          Browse Regions
        </button>
      </div>

      {browseOpen && (
        <div className="grid grid-cols-1 gap-2 rounded-2xl border border-[#D4A373]/25 bg-[#151D1A]/90 p-3 sm:grid-cols-4">
          <select
            value={selCountry}
            onChange={async (e) => {
              const c = e.target.value;
              setSelCountry(c);
              setSelState('');
              setSelDistrict('');
              setBrowseDistricts([]);
              setBrowseLocalities([]);
              if (!c) {
                setBrowseStates([]);
                return;
              }
              try {
                const res = await locationService.browse({ country: c });
                setBrowseStates(res.items.map((i) => String(i.name ?? '')));
              } catch {
                setBrowseStates([]);
              }
            }}
            className="rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-2 text-xs text-[#FEFAE0]"
          >
            <option value="">Country...</option>
            {browseCountries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={selState}
            disabled={!selCountry}
            onChange={async (e) => {
              const s = e.target.value;
              setSelState(s);
              setSelDistrict('');
              setBrowseLocalities([]);
              if (!s) {
                setBrowseDistricts([]);
                return;
              }
              try {
                const res = await locationService.browse({ country: selCountry, state: s });
                setBrowseDistricts(res.items.map((i) => String(i.name ?? '')));
              } catch {
                setBrowseDistricts([]);
              }
            }}
            className="rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-2 text-xs text-[#FEFAE0] disabled:opacity-45"
          >
            <option value="">State / Region...</option>
            {browseStates.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={selDistrict}
            disabled={!selState}
            onChange={async (e) => {
              const d = e.target.value;
              setSelDistrict(d);
              if (!d) {
                setBrowseLocalities([]);
                return;
              }
              try {
                const res = await locationService.browse({
                  country: selCountry,
                  state: selState,
                  district: d,
                });
                setBrowseLocalities(res.items);
              } catch {
                setBrowseLocalities([]);
              }
            }}
            className="rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-2 text-xs text-[#FEFAE0] disabled:opacity-45"
          >
            <option value="">District / County...</option>
            {browseDistricts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            disabled={browseLocalities.length === 0}
            defaultValue=""
            onChange={(e) => {
              const picked = browseLocalities.find((l) => String(l.name) === e.target.value);
              if (!picked) return;
              const loc: GlobalLocation = {
                label: `${picked.name}, ${selDistrict}, ${selState}, ${selCountry}`,
                country: selCountry,
                region: `${selDistrict}, ${selState}`,
                locality: String(picked.name),
                latitude: Number(picked.latitude),
                longitude: Number(picked.longitude),
                elevationMeters: picked.elevation_m ? Number(picked.elevation_m) : undefined,
                source: 'search',
              };
              onChange(loc);
              setMapDraftLoc(loc);
              setBrowseOpen(false);
            }}
            className="rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-2 text-xs text-[#FEFAE0] disabled:opacity-45"
          >
            <option value="">City / Locality...</option>
            {browseLocalities.map((l) => (
              <option key={String(l.name)} value={String(l.name)}>
                {String(l.name)}
              </option>
            ))}
          </select>
        </div>
      )}

      {gpsStatus && <p className="text-[11px] text-[#9EB8AA]">{gpsStatus}</p>}

      {/* Method 4: Manual Latitude & Longitude Entry */}
      {!compact && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 sm:items-end">
          <label className="sm:col-span-2 block">
            <span className="text-[11px] font-semibold text-[#FEFAE0]/80">Latitude (-90 to 90)</span>
            <input
              type="number"
              step="0.0001"
              min="-90"
              max="90"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-3 py-2 text-xs text-[#FEFAE0]"
            />
          </label>
          <label className="sm:col-span-2 block">
            <span className="text-[11px] font-semibold text-[#FEFAE0]/80">Longitude (-180 to 180)</span>
            <input
              type="number"
              step="0.0001"
              min="-180"
              max="180"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-3 py-2 text-xs text-[#FEFAE0]"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleApplyManualCoords()}
            className="rounded-xl border border-[#D4A373]/50 bg-[#D4A373]/15 px-3 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#D4A373] hover:text-[#14251B] cursor-pointer"
          >
            {t('farmInputs.setCoords')}
          </button>
        </div>
      )}

      {coordError && <p className="text-xs text-red-300">{coordError}</p>}

      {/* Confirmed Context Summary */}
      <div className="rounded-2xl border border-[#FEFAE0]/12 bg-[#17201D]/82 px-3.5 py-2.5 text-[11px] text-[#FEFAE0]/85 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <Compass className="h-3.5 w-3.5 text-[#D4A373]" />
          <span>
            {value.country ?? 'Global Coordinates'}
            {value.region ? ` · ${value.region}` : ''}
            {value.elevationMeters !== undefined ? ` · ${Math.round(value.elevationMeters)}m elev` : ''}
          </span>
        </span>
        <span className="font-mono text-[10px] text-[#D4A373]">
          {value.latitude.toFixed(4)}°, {value.longitude.toFixed(4)}°
          {value.timezone ? ` (${value.timezone})` : ''}
        </span>
      </div>

      {/* FULLSCREEN WORLD MAP MODAL */}
      {mapModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-6 backdrop-blur-sm">
          <div className="agro-glass-dark flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] border border-[#D4A373]/35">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FEFAE0]/15 px-5 py-3.5">
              <div>
                <h3 className="font-serif-editorial text-xl text-[#FEFAE0]">
                  Global Farm Location & Boundary Map
                </h3>
                <p className="text-[11px] text-[#9EB8AA]">
                  Click anywhere to drop a farm pin, search globally, or toggle boundary polygon drawing. Non-satellite cartographic view.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onMapPolygonDrawn && (
                  <button
                    type="button"
                    onClick={() => setDrawMode((p) => !p)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      drawMode ? 'bg-[#D4A373] text-[#14251B]' : 'border border-[#FEFAE0]/25 text-[#FEFAE0]'
                    }`}
                  >
                    <PenTool className="h-3.5 w-3.5" />
                    {drawMode ? 'Drawing Boundary (Click Map)' : 'Draw Field Boundary'}
                  </button>
                )}

                {geoPolygon.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setGeoPolygon([]);
                      polygonLayerRef.current?.remove();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-red-400/35 px-3 py-1.5 text-xs text-red-200 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Clear Poly
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMapModalOpen(false)}
                  aria-label="Close world map"
                  className="rounded-full border border-[#FEFAE0]/20 p-2 text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Map Top Search Bar */}
            <form
              onSubmit={handleMapSearch}
              className="flex flex-wrap items-center gap-2 border-b border-[#FEFAE0]/10 bg-[#161E1B]/88 px-5 py-2.5"
            >
              <input
                type="text"
                value={mapSearchText}
                onChange={(e) => setMapSearchText(e.target.value)}
                placeholder="Jump map to any country, state, town, village, or postal code..."
                className="flex-1 rounded-full border border-[#FEFAE0]/20 bg-[#0F1413] px-4 py-1.5 text-xs text-[#FEFAE0]"
              />
              <button
                type="submit"
                className="rounded-full bg-[#2F7A57] px-4 py-1.5 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
              >
                Find on Map
              </button>
              {mapSearchResults.length > 1 && (
                <select
                  aria-label="Map search matches"
                  onChange={(e) => {
                    const match = mapSearchResults.find((r) => r.id === e.target.value);
                    if (match && mapInstanceRef.current) {
                      mapInstanceRef.current.setView([match.latitude, match.longitude], 11);
                      markerRef.current?.setLatLng([match.latitude, match.longitude]);
                      setMapDraftLoc({
                        label: match.label,
                        country: match.country,
                        countryCode: match.countryCode,
                        region: match.region,
                        locality: match.locality,
                        latitude: match.latitude,
                        longitude: match.longitude,
                        source: 'map_pin',
                      });
                    }
                  }}
                  className="rounded-full border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-1.5 text-xs text-[#FEFAE0]"
                >
                  {mapSearchResults.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              )}
            </form>

            {/* Leaflet Map Container */}
            <div ref={mapContainerRef} className="flex-1 w-full min-h-[300px]" />

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#FEFAE0]/15 bg-[#131917]/95 px-5 py-3.5">
              <div className="text-xs">
                <p className="font-semibold text-[#FEFAE0]">{mapDraftLoc.label}</p>
                <p className="text-[11px] text-[#9EB8AA]">
                  {mapDraftLoc.latitude.toFixed(5)}°, {mapDraftLoc.longitude.toFixed(5)}°
                  {geoPolygon.length >= 3 &&
                    ` · Boundary: ${(polyAreaSqM / 10000).toFixed(2)} ha (${(polyAreaSqM / 4046.86).toFixed(2)} ac)`}
                  {mapWeatherPreview &&
                    ` · Weather: ${mapWeatherPreview.tempC.toFixed(1)}°C, ${mapWeatherPreview.humidityPct}% RH, Wind ${mapWeatherPreview.windKmh.toFixed(0)} km/h`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMapDraftLoc(value);
                    mapInstanceRef.current?.setView([value.latitude, value.longitude], 6);
                    markerRef.current?.setLatLng([value.latitude, value.longitude]);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 px-4 py-2 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(mapDraftLoc);
                    if (geoPolygon.length >= 3 && onMapPolygonDrawn) {
                      onMapPolygonDrawn(geoPolygon, polyAreaSqM);
                    }
                    setMapModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-5 py-2 text-xs font-bold text-[#14251B] cursor-pointer"
                >
                  <Check className="h-4 w-4" /> Confirm Location
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
