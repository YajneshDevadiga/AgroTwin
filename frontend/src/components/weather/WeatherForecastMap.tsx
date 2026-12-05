import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CloudRain, Layers, Loader2, MapPin, Navigation, Thermometer, Wind } from 'lucide-react';
import { reverseGeocodeLocation } from '@/services/geocoding';
import type { GlobalLocation } from '@/types/agrotwin';
import type { OpenMeteoData } from '@/hooks/useOpenMeteo';
import { describeWmoCode } from '@/hooks/useOpenMeteo';

interface WeatherForecastMapProps {
  location: GlobalLocation;
  geoPolygon?: Array<[number, number]>;
  weather?: OpenMeteoData;
  isFetching?: boolean;
  language?: string;
  onSelectLocation: (loc: GlobalLocation) => void;
}

/**
 * Interactive non-satellite Weather Forecast Map synchronized with the active farm coordinates.
 * Clicking anywhere on the map updates global location & live Open-Meteo forecast across AgroTwin.
 */
export const WeatherForecastMap: React.FC<WeatherForecastMapProps> = ({
  location,
  geoPolygon,
  weather,
  isFetching = false,
  language = 'en',
  onSelectLocation,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const polyRef = useRef<L.Polygon | null>(null);
  const radarLayerRef = useRef<L.TileLayer | null>(null);

  const [radarEnabled, setRadarEnabled] = useState(true);
  const [radarTimestamp, setRadarTimestamp] = useState<string | null>(null);
  const [resolvingClick, setResolvingClick] = useState(false);

  // Initialize Leaflet cartographic map once
  useEffect(() => {
    if (!containerRef.current) return;

    const map = L.map(containerRef.current, {
      center: [location.latitude, location.longitude],
      zoom: 7,
      worldCopyJump: true,
    });

    // Clean cartographic base layer (NO satellite imagery)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.circleMarker([location.latitude, location.longitude], {
      radius: 10,
      color: '#14251B',
      weight: 3,
      fillColor: '#D4A373',
      fillOpacity: 1,
    }).addTo(map);

    mapRef.current = map;
    markerRef.current = marker;

    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.clearTimeout(sizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      polyRef.current = null;
      radarLayerRef.current = null;
    };
  }, []);

  // Load RainViewer public live precipitation radar overlay when toggled on
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!radarEnabled) {
      if (radarLayerRef.current) {
        radarLayerRef.current.remove();
        radarLayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    fetch('https://api.rainviewer.com/public/weather-maps.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { radar?: { past?: Array<{ path: string; time: number }> } } | null) => {
        if (cancelled || !mapRef.current) return;
        const past = json?.radar?.past;
        const latest = past && past.length > 0 ? past[past.length - 1] : null;
        if (!latest) return;

        if (radarLayerRef.current) {
          radarLayerRef.current.remove();
        }
        const layer = L.tileLayer(
          `https://tilecache.rainviewer.com${latest.path}/256/{z}/{x}/{y}/2/1_1.png`,
          { opacity: 0.55, zIndex: 20, attribution: 'Radar &copy; RainViewer' },
        );
        layer.addTo(mapRef.current);
        radarLayerRef.current = layer;
        setRadarTimestamp(
          new Date(latest.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        );
      })
      .catch(() => {
        // Gracefully stay on clean cartographic base tiles if radar endpoint is unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [radarEnabled]);

  // Synchronize pin, popup, polygon, and map viewport whenever global location updates
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const latLng: [number, number] = [location.latitude, location.longitude];
    marker.setLatLng(latLng);
    map.panTo(latLng, { animate: true, duration: 0.55 });

    if (weather) {
      const html = `
        <div style="font-family:Inter,sans-serif;min-width:170px;color:#14251B">
          <div style="font-weight:700;font-size:12px;margin-bottom:3px">${location.label}</div>
          <div style="font-size:13px;font-weight:800;color:#2F7A57">${weather.current.temperatureC.toFixed(1)}°C · ${describeWmoCode(weather.current.weatherCode)}</div>
          <div style="font-size:11px;margin-top:3px;color:#344E41">
            Rain: ${(weather.daily[0]?.precipitationMm ?? 0).toFixed(1)} mm · ET₀: ${(weather.daily[0]?.et0Mm ?? 0).toFixed(1)} mm<br/>
            Humidity: ${weather.current.humidityPct}% · Wind: ${weather.current.windSpeedKmh.toFixed(0)} km/h
          </div>
        </div>
      `;
      marker.bindPopup(html).openPopup();
    }

    if (polyRef.current) {
      polyRef.current.remove();
      polyRef.current = null;
    }
    if (geoPolygon && geoPolygon.length >= 3) {
      polyRef.current = L.polygon(geoPolygon, {
        color: '#D4A373',
        fillColor: '#3E8E63',
        fillOpacity: 0.3,
        weight: 2.5,
      }).addTo(map);
    }
  }, [location.latitude, location.longitude, location.label, weather, geoPolygon]);

  // Bind click-to-forecast handler
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const onMapClick = async (e: L.LeafletMouseEvent) => {
      const clampedLat = Math.max(-85, Math.min(85, e.latlng.lat));
      const wrappedLng = ((((e.latlng.lng + 180) % 360) + 360) % 360) - 180;

      // Immediately move pin and broadcast coordinate change across app while name resolves
      markerRef.current?.setLatLng([clampedLat, wrappedLng]);
      setResolvingClick(true);
      onSelectLocation({
        label: `Coordinates (${clampedLat.toFixed(4)}°, ${wrappedLng.toFixed(4)}°)`,
        latitude: clampedLat,
        longitude: wrappedLng,
        source: 'map_pin',
      });

      try {
        const resolved = await reverseGeocodeLocation(clampedLat, wrappedLng, 'map_pin', language);
        onSelectLocation(resolved);
      } finally {
        setResolvingClick(false);
      }
    };

    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [language, onSelectLocation]);

  return (
    <section className="agro-glass-dark overflow-hidden rounded-[30px] border border-[#D4A373]/25">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#FEFAE0]/10 px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#D4A373]" />
            <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
              Interactive Weather Forecast Map
            </h2>
            {(isFetching || resolvingClick) && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A373]" />
            )}
          </div>
          <p className="text-[11px] text-[#9EB8AA]">
            Click anywhere on the map to update forecast & sync all AgroTwin pages to that location.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setRadarEnabled((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold transition-colors cursor-pointer ${
              radarEnabled
                ? 'bg-[#2F7A57] text-[#FEFAE0]'
                : 'border border-[#FEFAE0]/20 bg-[#151D1A] text-[#FEFAE0]/75'
            }`}
          >
            <CloudRain className="h-3.5 w-3.5" />
            {radarEnabled
              ? `Rain Radar On${radarTimestamp ? ` (${radarTimestamp})` : ''}`
              : 'Rain Radar Off'}
          </button>

          <button
            type="button"
            onClick={() => mapRef.current?.setView([location.latitude, location.longitude], 9, { animate: true })}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#151D1A] px-3.5 py-1.5 font-semibold text-[#D4A373] hover:bg-[#1E2A25] cursor-pointer"
          >
            <Navigation className="h-3.5 w-3.5" />
            Center Pin
          </button>
        </div>
      </div>

      <div className="relative h-[320px] sm:h-[360px] w-full">
        <div ref={containerRef} className="h-full w-full" />

        {weather && (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 sm:right-auto z-[400] flex flex-wrap items-center gap-3 rounded-2xl border border-[#D4A373]/35 bg-[#111715]/92 px-4 py-2.5 text-xs shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-1.5 font-bold text-[#E2B377]">
              <Thermometer className="h-3.5 w-3.5" />
              <span>{weather.current.temperatureC.toFixed(1)}°C</span>
            </div>
            <span className="text-[#FEFAE0]/85">{describeWmoCode(weather.current.weatherCode)}</span>
            <div className="flex items-center gap-1 text-[#9EB8AA]">
              <CloudRain className="h-3.5 w-3.5 text-sky-300" />
              <span>Today: {(weather.daily[0]?.precipitationMm ?? 0).toFixed(1)} mm</span>
            </div>
            <div className="flex items-center gap-1 text-[#9EB8AA]">
              <Wind className="h-3.5 w-3.5 text-[#D4A373]" />
              <span>{weather.current.windSpeedKmh.toFixed(0)} km/h</span>
            </div>
            <div className="flex items-center gap-1 text-[#9EB8AA]">
              <Layers className="h-3.5 w-3.5 text-[#3E8E63]" />
              <span>ET₀ {(weather.daily[0]?.et0Mm ?? 0).toFixed(1)} mm</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
