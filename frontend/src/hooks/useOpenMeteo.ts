import { useQuery } from '@tanstack/react-query';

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
}

export interface OpenMeteoData {
  latitude: number;
  longitude: number;
  elevationMeters: number;
  timezone: string;
  timezoneAbbreviation: string;
  localTimeFormatted: string;
  current: {
    temperatureC: number;
    humidityPct: number;
    windSpeedKmh: number;
    windDirectionDeg: number;
    precipitationMm: number;
    cloudCoverPct: number;
    solarRadiationWm2: number;
    surfacePressureHpa: number;
    weatherCode: number;
    observedAt: string;
  };
  daily: OpenMeteoDay[];
  historicalPast14Days: OpenMeteoDay[];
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

const OPEN_METEO_URL =
  import.meta.env.VITE_OPEN_METEO_BASE_URL ?? 'https://api.open-meteo.com/v1';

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
        'daily',
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,shortwave_radiation_sum,et0_fao_evapotranspiration',
      );
      url.searchParams.set('past_days', '14');
      url.searchParams.set('forecast_days', '7');
      url.searchParams.set('timezone', 'auto');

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
        current: {
          time: string;
          temperature_2m: number;
          relative_humidity_2m: number;
          precipitation: number;
          cloud_cover: number;
          surface_pressure: number;
          wind_speed_10m: number;
          wind_direction_10m: number;
          shortwave_radiation: number;
          weather_code: number;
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
      }));

      return {
        latitude: json.latitude,
        longitude: json.longitude,
        elevationMeters: json.elevation ?? 0,
        timezone: json.timezone,
        timezoneAbbreviation: json.timezone_abbreviation ?? 'UTC',
        localTimeFormatted: formatFarmLocalTime(json.timezone),
        current: {
          temperatureC: json.current.temperature_2m,
          humidityPct: json.current.relative_humidity_2m,
          windSpeedKmh: json.current.wind_speed_10m,
          windDirectionDeg: json.current.wind_direction_10m,
          precipitationMm: json.current.precipitation,
          cloudCoverPct: json.current.cloud_cover,
          solarRadiationWm2: json.current.shortwave_radiation,
          surfacePressureHpa: json.current.surface_pressure,
          weatherCode: json.current.weather_code,
          observedAt: json.current.time,
        },
        historicalPast14Days: allDays.slice(0, 14),
        daily: allDays.slice(14, 21),
      };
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
