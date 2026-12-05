import { useQuery } from '@tanstack/react-query';
import type { SoilType } from '@/types/agrotwin';

export interface OpenMeteoDay {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationMm: number;
  precipProbPct: number;
  windMaxKmh: number;
  solarRadiationMj: number;
  et0Mm: number;
  weatherCode: number;
  sunrise?: string | null;
  sunset?: string | null;
}

export interface OpenMeteoData {
  latitude: number;
  longitude: number;
  elevationMeters: number;
  timezone: string;
  timezoneAbbreviation: string;
  utcOffsetSeconds: number;
  localTimeFormatted: string;
  lastUpdatedIso: string;
  dataSource: string;
  isStaleCache: boolean;
  cacheTimestamp?: string;
  availabilityStatus: 'live' | 'cached_fallback';
  current: {
    temperatureC: number;
    tMinC: number | null;
    tMaxC: number | null;
    humidityPct: number;
    windSpeedKmh: number;
    windDirectionDeg: number;
    precipitationMm: number;
    precipProbabilityPct: number | null;
    cloudCoverPct: number;
    solarRadiationWm2: number;
    surfacePressureHpa: number;
    et0Mm: number | null;
    soilTemperatureC: number | null;
    soilMoistureEstimatePct: number | null;
    soilMoistureVolumetricM3M3: number | null;
    sunrise: string | null;
    sunset: string | null;
    weatherCode: number;
    observedAt: string;
  };
  daily: OpenMeteoDay[];
  historicalPast14Days: OpenMeteoDay[];
}

export interface InitialSoilEstimate {
  estimatedSoilMoisturePct: number;
  soilMoistureBand: 'dry' | 'moist' | 'saturated';
  volumetricMoistureM3M3: number | null;
  rain14dMm: number;
  et0_14dMm: number;
  estimationMethod: 'open_meteo_soil_and_rain_blend' | 'hydrological_rain_balance_fallback';
  isPhysicalSensor: false;
  disclaimer: string;
}

const SOIL_VWC_PROFILES: Record<SoilType, { wp: number; fc: number; sat: number }> = {
  clay: { wp: 0.22, fc: 0.39, sat: 0.50 },
  loamy: { wp: 0.15, fc: 0.31, sat: 0.46 },
  sandy: { wp: 0.08, fc: 0.18, sat: 0.41 },
  unknown: { wp: 0.15, fc: 0.30, sat: 0.45 },
};

export function estimateSoilMoistureFromOpenMeteo(
  soilType: SoilType,
  vwcM3M3: number | null | undefined,
  rain14dMm: number,
  et014dMm: number,
): InitialSoilEstimate {
  const profile = SOIL_VWC_PROFILES[soilType] ?? SOIL_VWC_PROFILES.loamy;
  const { wp, fc, sat } = profile;
  const net14d = rain14dMm - et014dMm;
  const rainAdjustPct = Math.max(-14, Math.min(16, net14d * 0.18));

  let estimatedPct: number;
  let method: InitialSoilEstimate['estimationMethod'];

  if (typeof vwcM3M3 === 'number' && Number.isFinite(vwcM3M3)) {
    const vwc = Math.max(0.02, Math.min(0.60, vwcM3M3));
    let basePct: number;
    if (vwc <= wp) {
      basePct = Math.max(8, 22 * (vwc / Math.max(wp, 0.05)));
    } else if (vwc <= fc) {
      basePct = 22 + 50 * ((vwc - wp) / Math.max(fc - wp, 0.05));
    } else {
      basePct = 72 + 25 * Math.min(1, (vwc - fc) / Math.max(sat - fc, 0.05));
    }
    estimatedPct = Number(Math.max(10, Math.min(96, basePct + rainAdjustPct * 0.35)).toFixed(1));
    method = 'open_meteo_soil_and_rain_blend';
  } else {
    estimatedPct = Number(Math.max(15, Math.min(92, 48 + rainAdjustPct)).toFixed(1));
    method = 'hydrological_rain_balance_fallback';
  }

  const band: InitialSoilEstimate['soilMoistureBand'] =
    estimatedPct < 35 ? 'dry' : estimatedPct > 78 ? 'saturated' : 'moist';

  return {
    estimatedSoilMoisturePct: estimatedPct,
    soilMoistureBand: band,
    volumetricMoistureM3M3:
      typeof vwcM3M3 === 'number' && Number.isFinite(vwcM3M3) ? Number(vwcM3M3.toFixed(3)) : null,
    rain14dMm: Number(rain14dMm.toFixed(1)),
    et0_14dMm: Number(et014dMm.toFixed(1)),
    estimationMethod: method,
    isPhysicalSensor: false,
    disclaimer:
      'Location-based estimate derived from Open-Meteo soil moisture reanalysis, recent 14-day rainfall balance, and soil hydraulic profile (not an in-field sensor probe).',
  };
}

export function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Mist / Fog';
  if (code <= 57) return 'Light Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow / Hail';
  if (code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable Conditions';
}

export function formatFarmLocalTime(timezone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || 'UTC',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

export interface FarmSolarLightingState {
  phase: 'night' | 'sunrise' | 'morning' | 'afternoon' | 'sunset' | 'evening';
  timeOfDay3D: 'golden' | 'day' | 'night';
  localHourDecimal: number;
  sunriseHourDecimal: number;
  sunsetHourDecimal: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  isDaylight: boolean;
}

function parseIsoClockHour(iso: string | null | undefined, fallbackHour: number): number {
  if (!iso) return fallbackHour;
  const match = iso.match(/T(\d{2}):(\d{2})/);
  if (!match) return fallbackHour;
  return Number(match[1]) + Number(match[2]) / 60;
}

/**
 * Computes automatic Day & Night lighting phase from the farm's actual timezone
 * and Open-Meteo sunrise/sunset timestamps (with optional date override hour).
 */
export function computeFarmSolarLighting(
  timezone?: string,
  sunriseIso?: string | null,
  sunsetIso?: string | null,
  overrideHourDecimal?: number | null,
): FarmSolarLightingState {
  let localHour = 12;
  if (typeof overrideHourDecimal === 'number' && Number.isFinite(overrideHourDecimal)) {
    localHour = ((overrideHourDecimal % 24) + 24) % 24;
  } else {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: timezone || 'UTC',
      }).formatToParts(new Date());
      const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
      const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
      localHour = (hh % 24) + mm / 60;
    } catch {
      const now = new Date();
      localHour = now.getUTCHours() + now.getUTCMinutes() / 60;
    }
  }

  const sunriseH = parseIsoClockHour(sunriseIso, 6.2);
  const sunsetH = parseIsoClockHour(sunsetIso, 18.3);
  const dayLen = Math.max(sunsetH - sunriseH, 4);

  let phase: FarmSolarLightingState['phase'];
  let timeOfDay3D: FarmSolarLightingState['timeOfDay3D'];
  let sunElevationDeg = -15;

  if (localHour >= sunriseH && localHour <= sunsetH) {
    const dayProgress = (localHour - sunriseH) / dayLen;
    sunElevationDeg = Math.max(2, Math.sin(Math.PI * dayProgress) * 72);
    if (localHour - sunriseH <= 1.25) {
      phase = 'sunrise';
      timeOfDay3D = 'golden';
    } else if (sunsetH - localHour <= 1.35) {
      phase = 'sunset';
      timeOfDay3D = 'golden';
    } else if (dayProgress < 0.5) {
      phase = 'morning';
      timeOfDay3D = 'day';
    } else {
      phase = 'afternoon';
      timeOfDay3D = 'day';
    }
  } else {
    const afterSunset = localHour > sunsetH ? localHour - sunsetH : 24 - sunsetH + localHour;
    phase = afterSunset <= 1.4 ? 'evening' : 'night';
    timeOfDay3D = 'night';
    sunElevationDeg = -18;
  }

  const dayFrac = Math.max(0, Math.min(1, (localHour - sunriseH) / dayLen));
  const sunAzimuthDeg = 75 + dayFrac * 210;

  return {
    phase,
    timeOfDay3D,
    localHourDecimal: Number(localHour.toFixed(2)),
    sunriseHourDecimal: Number(sunriseH.toFixed(2)),
    sunsetHourDecimal: Number(sunsetH.toFixed(2)),
    sunElevationDeg: Number(sunElevationDeg.toFixed(1)),
    sunAzimuthDeg: Number(sunAzimuthDeg.toFixed(1)),
    isDaylight: localHour >= sunriseH && localHour <= sunsetH,
  };
}

const OPEN_METEO_URL =
  import.meta.env.VITE_OPEN_METEO_BASE_URL ?? 'https://api.open-meteo.com/v1';

function cacheKey(lat: number, lon: number): string {
  return `agrotwin:weather-cache:${lat.toFixed(2)}:${lon.toFixed(2)}`;
}

function readStaleWeatherCache(lat: number, lon: number): OpenMeteoData | null {
  try {
    const raw = localStorage.getItem(cacheKey(lat, lon));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OpenMeteoData;
    if (!parsed?.current || !Array.isArray(parsed.daily)) return null;
    return {
      ...parsed,
      isStaleCache: true,
      availabilityStatus: 'cached_fallback',
      dataSource: 'Open-Meteo (Cached Fallback)',
      cacheTimestamp: parsed.lastUpdatedIso,
      localTimeFormatted: formatFarmLocalTime(parsed.timezone),
    };
  } catch {
    return null;
  }
}

function pickNearestHourly(
  times: string[],
  targetIso: string,
  ...arrays: Array<Array<number | null> | undefined>
): number | null {
  const prefix = targetIso.slice(0, 13);
  const idx = times.findIndex((ts) => ts.startsWith(prefix));
  for (const arr of arrays) {
    if (!arr) continue;
    if (idx >= 0 && arr[idx] !== null && arr[idx] !== undefined) {
      return Number(arr[idx]);
    }
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] !== null && arr[i] !== undefined) return Number(arr[i]);
    }
  }
  return null;
}

export function useOpenMeteo(latitude: number, longitude: number) {
  return useQuery<OpenMeteoData>({
    queryKey: ['open-meteo', latitude.toFixed(3), longitude.toFixed(3)],
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const url = new URL(`${OPEN_METEO_URL}/forecast`);
      url.searchParams.set('latitude', String(latitude));
      url.searchParams.set('longitude', String(longitude));
      url.searchParams.set(
        'current',
        'temperature_2m,relative_humidity_2m,precipitation,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,shortwave_radiation,weather_code',
      );
      url.searchParams.set(
        'hourly',
        'soil_temperature_0cm,soil_temperature_6cm,soil_moisture_0_to_1cm,soil_moisture_3_to_9cm,shortwave_radiation,precipitation_probability',
      );
      url.searchParams.set(
        'daily',
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,shortwave_radiation_sum,et0_fao_evapotranspiration,sunrise,sunset',
      );
      url.searchParams.set('past_days', '14');
      url.searchParams.set('forecast_days', '7');
      url.searchParams.set('timezone', 'auto');

      try {
        const res = await fetch(url.toString());
        if (!res.ok) {
          throw new Error(`Open-Meteo request failed (${res.status})`);
        }

        const json = (await res.json()) as {
          latitude: number;
          longitude: number;
          elevation?: number;
          timezone: string;
          timezone_abbreviation?: string;
          utc_offset_seconds?: number;
          current: {
            time: string;
            temperature_2m: number;
            relative_humidity_2m: number;
            precipitation: number;
            cloud_cover: number;
            surface_pressure: number;
            wind_speed_10m: number;
            wind_direction_10m: number;
            shortwave_radiation: number | null;
            weather_code: number;
          };
          hourly?: {
            time?: string[];
            soil_temperature_0cm?: Array<number | null>;
            soil_temperature_6cm?: Array<number | null>;
            soil_moisture_0_to_1cm?: Array<number | null>;
            soil_moisture_3_to_9cm?: Array<number | null>;
            shortwave_radiation?: Array<number | null>;
            precipitation_probability?: Array<number | null>;
          };
          daily: {
            time: string[];
            weather_code: number[];
            temperature_2m_max: number[];
            temperature_2m_min: number[];
            precipitation_sum: number[];
            precipitation_probability_max: Array<number | null>;
            wind_speed_10m_max: number[];
            shortwave_radiation_sum: number[];
            et0_fao_evapotranspiration: Array<number | null>;
            sunrise?: string[];
            sunset?: string[];
          };
        };

        const allDays: OpenMeteoDay[] = json.daily.time.map((date, idx) => ({
          date,
          tempMaxC: json.daily.temperature_2m_max[idx] ?? 0,
          tempMinC: json.daily.temperature_2m_min[idx] ?? 0,
          precipitationMm: json.daily.precipitation_sum[idx] ?? 0,
          precipProbPct: json.daily.precipitation_probability_max[idx] ?? 0,
          windMaxKmh: json.daily.wind_speed_10m_max[idx] ?? 0,
          solarRadiationMj: json.daily.shortwave_radiation_sum[idx] ?? 0,
          et0Mm: json.daily.et0_fao_evapotranspiration?.[idx] ?? 3.5,
          weatherCode: json.daily.weather_code[idx] ?? 0,
          sunrise: json.daily.sunrise?.[idx] ?? null,
          sunset: json.daily.sunset?.[idx] ?? null,
        }));

        const localDate = json.current.time.slice(0, 10);
        const todayIdx = Math.max(
          allDays.findIndex((d) => d.date === localDate),
          Math.min(14, Math.max(allDays.length - 1, 0)),
        );
        const todayDay = allDays[todayIdx];
        const hourlyTimes = json.hourly?.time ?? [];
        const solarFromHourly = pickNearestHourly(
          hourlyTimes,
          json.current.time,
          json.hourly?.shortwave_radiation,
        );
        const soilTempC = pickNearestHourly(
          hourlyTimes,
          json.current.time,
          json.hourly?.soil_temperature_6cm,
          json.hourly?.soil_temperature_0cm,
        );
        const soilVwc = pickNearestHourly(
          hourlyTimes,
          json.current.time,
          json.hourly?.soil_moisture_3_to_9cm,
          json.hourly?.soil_moisture_0_to_1cm,
        );
        const precipProb = pickNearestHourly(
          hourlyTimes,
          json.current.time,
          json.hourly?.precipitation_probability,
        );

        const past14 = allDays.slice(0, 14);
        const rain14d = past14.reduce((s, d) => s + d.precipitationMm, 0);
        const et014d = past14.reduce((s, d) => s + d.et0Mm, 0);
        const soilEst = estimateSoilMoistureFromOpenMeteo('loamy', soilVwc, rain14d, et014d);

        const payload: OpenMeteoData = {
          latitude: json.latitude,
          longitude: json.longitude,
          elevationMeters: json.elevation ?? 0,
          timezone: json.timezone,
          timezoneAbbreviation: json.timezone_abbreviation ?? 'UTC',
          utcOffsetSeconds: json.utc_offset_seconds ?? 0,
          localTimeFormatted: formatFarmLocalTime(json.timezone),
          lastUpdatedIso: new Date().toISOString(),
          dataSource: 'Open-Meteo',
          isStaleCache: false,
          availabilityStatus: 'live',
          current: {
            temperatureC: json.current.temperature_2m,
            tMinC: todayDay?.tempMinC ?? null,
            tMaxC: todayDay?.tempMaxC ?? null,
            humidityPct: json.current.relative_humidity_2m,
            windSpeedKmh: json.current.wind_speed_10m,
            windDirectionDeg: json.current.wind_direction_10m,
            precipitationMm: json.current.precipitation,
            precipProbabilityPct: precipProb ?? todayDay?.precipProbPct ?? null,
            cloudCoverPct: json.current.cloud_cover,
            solarRadiationWm2: json.current.shortwave_radiation ?? solarFromHourly ?? 0,
            surfacePressureHpa: json.current.surface_pressure,
            et0Mm: todayDay?.et0Mm ?? null,
            soilTemperatureC: soilTempC !== null ? Number(soilTempC.toFixed(1)) : null,
            soilMoistureEstimatePct: soilEst.estimatedSoilMoisturePct,
            soilMoistureVolumetricM3M3: soilEst.volumetricMoistureM3M3,
            sunrise: todayDay?.sunrise ?? null,
            sunset: todayDay?.sunset ?? null,
            weatherCode: json.current.weather_code,
            observedAt: json.current.time,
          },
          historicalPast14Days: past14,
          daily: allDays.slice(14, 21),
        };

        try {
          localStorage.setItem(cacheKey(latitude, longitude), JSON.stringify(payload));
        } catch {
          // ignore storage quota errors
        }
        return payload;
      } catch (err) {
        const cached = readStaleWeatherCache(latitude, longitude);
        if (cached) return cached;
        throw err;
      }
    },
  });
}

/**
 * Fetches historical growing-season observations from Open-Meteo Archive API
 * for Historical Replay Mode.
 */
export async function fetchHistoricalSeasonWeather(
  latitude: number,
  longitude: number,
  startDate: string,
  endDate: string,
): Promise<OpenMeteoDay[]> {
  const url = new URL('https://archive-api.open-meteo.com/v1/archive');
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('start_date', startDate);
  url.searchParams.set('end_date', endDate);
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,shortwave_radiation_sum,et0_fao_evapotranspiration',
  );
  url.searchParams.set('timezone', 'auto');

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Open-Meteo Archive unavailable (${res.status})`);
  }
  const json = (await res.json()) as {
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_sum: number[];
      wind_speed_10m_max: number[];
      shortwave_radiation_sum: number[];
      et0_fao_evapotranspiration: Array<number | null>;
    };
  };

  return json.daily.time.map((date, idx) => ({
    date,
    tempMaxC: json.daily.temperature_2m_max[idx] ?? 0,
    tempMinC: json.daily.temperature_2m_min[idx] ?? 0,
    precipitationMm: json.daily.precipitation_sum[idx] ?? 0,
    precipProbPct: (json.daily.precipitation_sum[idx] ?? 0) > 0.5 ? 100 : 0,
    windMaxKmh: json.daily.wind_speed_10m_max[idx] ?? 0,
    solarRadiationMj: json.daily.shortwave_radiation_sum[idx] ?? 0,
    et0Mm: json.daily.et0_fao_evapotranspiration?.[idx] ?? 3.5,
    weatherCode: json.daily.weather_code[idx] ?? 0,
  }));
}
