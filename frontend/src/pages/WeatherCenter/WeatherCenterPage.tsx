import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Gauge,
  Info,
  RefreshCw,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { GlobalLocationPicker } from '@/components/forms/GlobalLocationPicker';
import { WeatherForecastMap } from '@/components/weather/WeatherForecastMap';
import { describeWmoCode, useOpenMeteo } from '@/hooks/useOpenMeteo';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type { GlobalLocation } from '@/types/agrotwin';
import {
  getClimateSuitabilityNote,
  irrigationVolumeLiters,
  runDailyWaterBalanceModel,
} from '@/utils/cropScience';

function AnimatedWeatherIcon({ code, className = 'h-7 w-7' }: { code: number; className?: string }) {
  if (code === 0) {
    return (
      <motion.span
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 28, ease: 'linear' }}
        className="inline-flex text-[#D4A373]"
      >
        <Sun className={className} />
      </motion.span>
    );
  }
  if (code >= 95) {
    return <CloudLightning className={`${className} text-amber-300`} />;
  }
  if (code >= 51) {
    return (
      <motion.span
        animate={{ y: [0, 2, 0] }}
        transition={{ repeat: Infinity, duration: 2.2 }}
        className="inline-flex text-sky-300"
      >
        <CloudRain className={className} />
      </motion.span>
    );
  }
  if (code <= 3) {
    return <CloudSun className={`${className} text-[#D4A373]`} />;
  }
  return <Cloud className={`${className} text-[#EDE0D4]`} />;
}

export const WeatherCenterPage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, setActiveFarmId, setActiveFarmLocation, language } = useAppStore();
  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const [location, setLocation] = useState<GlobalLocation>(activeFarm.location);
  const [chartTab, setChartTab] = useState<'forecast' | 'historical'>('forecast');

  // Always stay synced when user updates farm inputs or switches active farm
  useEffect(() => {
    setLocation(activeFarm.location);
  }, [activeFarm.id, activeFarm.location.latitude, activeFarm.location.longitude, activeFarm.location.label]);

  const weatherQuery = useOpenMeteo(location.latitude, location.longitude);

  const handleLocationChange = (loc: GlobalLocation) => {
    setLocation(loc);
    setActiveFarmLocation(loc);
  };

  const chartData = useMemo(() => {
    if (!weatherQuery.data) return [];
    const source =
      chartTab === 'forecast'
        ? weatherQuery.data.daily
        : weatherQuery.data.historicalPast14Days;
    return source.map((d) => ({
      day: d.date.slice(5),
      rainMm: Number(d.precipitationMm.toFixed(1)),
      et0Mm: Number(d.et0Mm.toFixed(1)),
      maxC: Number(d.tempMaxC.toFixed(1)),
    }));
  }, [weatherQuery.data, chartTab]);

  // Input-driven crop coefficient & 7-day crop water balance vs forecast rainfall
  const cropWeatherAnalysis = useMemo(() => {
    const sown = new Date(activeFarm.sowingDate);
    const daysSinceSown = Math.max(1, Math.floor((Date.now() - sown.getTime()) / (1000 * 60 * 60 * 24)));
    const kc =
      activeFarm.cropType === 'rice'
        ? daysSinceSown < 25 ? 1.05 : daysSinceSown < 90 ? 1.2 : 0.9
        : daysSinceSown < 25 ? 0.45 : daysSinceSown < 95 ? 1.15 : 0.55;

    const forecast7Et0 =
      weatherQuery.data?.daily.reduce((s, d) => s + d.et0Mm, 0) ?? 28;
    const forecast7Rain =
      weatherQuery.data?.daily.reduce((s, d) => s + d.precipitationMm, 0) ?? 0;
    const cropEtc7DaysMm = Number((forecast7Et0 * kc).toFixed(1));
    const netDeficitMm = Math.max(0, Number((cropEtc7DaysMm - forecast7Rain * 0.85).toFixed(1)));
    const deficitLiters = irrigationVolumeLiters(netDeficitMm, activeFarm.landArea.hectares);

    const simSeries = runDailyWaterBalanceModel(
      activeFarm,
      {
        waterSupplyMm: activeFarm.waterSupplyMm ?? 35,
        irrigationFrequency: activeFarm.irrigationFrequency ?? 'every_3_days',
        initialSoilMoisturePct: activeFarm.initialSoilMoisturePct ?? 58,
        tempOffsetC: 0,
        humidityPct: weatherQuery.data?.current.humidityPct ?? 65,
        rainMultiplier: 1,
        windSpeedKmh: weatherQuery.data?.current.windSpeedKmh ?? 10,
        solarRadiationWm2: weatherQuery.data?.current.solarRadiationWm2 ?? 520,
        cloudCoverPct: weatherQuery.data?.current.cloudCoverPct ?? 25,
        fertilityStressPct: 0,
        drainageRate: activeFarm.soilType === 'clay' ? 'poor' : 'well',
        groundwaterDepthM: activeFarm.scientificParams?.groundwaterDepthM ?? 3.5,
      },
      weatherQuery.data?.current.temperatureC ?? 25,
      (forecast7Rain / 7) || 2,
      (forecast7Et0 / 7) || 4,
    );

    const idx = Math.min(simSeries.length - 1, daysSinceSown);
    const currentPoint = simSeries[idx] ?? simSeries[0];

    const guidance =
      activeFarm.irrigationMethod === 'rainfed'
        ? forecast7Rain >= cropEtc7DaysMm * 0.8
          ? `Rainfed ${activeFarm.cropType} has sufficient forecast rainfall (${forecast7Rain.toFixed(1)} mm) against 7-day demand (${cropEtc7DaysMm} mm).`
          : `Rainfed ${activeFarm.cropType} faces a ${netDeficitMm} mm 7-day rainfall gap on ${activeFarm.soilType} soil; monitor root-zone moisture.`
        : netDeficitMm <= 4
          ? `Forecast rainfall (${forecast7Rain.toFixed(1)} mm) covers most of your ${activeFarm.cropType} demand (${cropEtc7DaysMm} mm). Consider delaying ${activeFarm.irrigationMethod.replace(/_/g, ' ')} cycles.`
          : `7-day ${activeFarm.cropType} ETc demand is ${cropEtc7DaysMm} mm (${kc.toFixed(2)} Kc). Net irrigation requirement after rain is ~${netDeficitMm} mm (${(deficitLiters / 1000).toFixed(1)} m³ across ${activeFarm.landArea.hectares} ha).`;

    return {
      daysSinceSown,
      kc,
      cropEtc7DaysMm,
      forecast7Rain,
      netDeficitMm,
      deficitLiters,
      currentMoisturePct: currentPoint?.soilMoisturePct ?? 55,
      guidance,
    };
  }, [activeFarm, weatherQuery.data]);

  const weatherAlerts = useMemo(() => {
    if (!weatherQuery.data) return [];
    const alerts: Array<{ title: string; detail: string }> = [];
    const suit = getClimateSuitabilityNote(
      activeFarm.cropType,
      location.latitude,
      weatherQuery.data.current.temperatureC,
    );
    if (suit.level === 'caution') {
      alerts.push({ title: `Crop Thermal Advisory (${activeFarm.cropType})`, detail: suit.message });
    }

    const heavyRain = weatherQuery.data.daily.find((d) => d.precipitationMm >= 15);
    if (heavyRain) {
      alerts.push({
        title: `Heavy Rainfall Forecast (${heavyRain.date})`,
        detail: `${heavyRain.precipitationMm.toFixed(1)} mm — ${
          activeFarm.soilType === 'clay' && activeFarm.cropType !== 'rice'
            ? `high waterlogging risk on ${activeFarm.soilType} soil for ${activeFarm.cropType}.`
            : 'verify field drainage and defer foliar sprays.'
        }`,
      });
    }

    const highWind = weatherQuery.data.daily.find((d) => d.windMaxKmh >= 28);
    if (highWind) {
      alerts.push({
        title: `Wind Drift Advisory (${highWind.date})`,
        detail: `Peak wind ${highWind.windMaxKmh.toFixed(0)} km/h — ${
          activeFarm.irrigationMethod === 'sprinkler'
            ? 'sprinkler uniformity drops significantly above 25 km/h; irrigate during calm hours.'
            : 'monitor tall canopy lodging risk.'
        }`,
      });
    }

    const hotDay = weatherQuery.data.daily.find((d) => d.tempMaxC >= 35);
    if (hotDay) {
      alerts.push({
        title: `Heat & ET Demand Spike (${hotDay.date})`,
        detail: `Max ${hotDay.tempMaxC.toFixed(1)}°C with ${hotDay.et0Mm.toFixed(1)} mm/day reference ET₀.`,
      });
    }
    return alerts;
  }, [weatherQuery.data, activeFarm, location.latitude]);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
        alt="Agricultural valley weather backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(20, 37, 27, 0.82) 0%, rgba(14, 19, 17, 0.46) 50%, rgba(20, 37, 27, 0.95) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A3B18A]/40 bg-[#18221E]/70 px-3 py-1 text-[11px] font-semibold text-[#9EB8AA]">
                Open-Meteo · Synced to {activeFarm.name} ({activeFarm.cropType}, {activeFarm.landArea.hectares} ha)
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('weather.title')}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select active farm"
                value={activeFarm.id}
                onChange={(e) => setActiveFarmId(e.target.value)}
                className="rounded-full border border-[#FEFAE0]/25 bg-[#151D1A]/90 px-4 py-2 text-xs font-semibold text-[#FEFAE0]"
              >
                {farms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({t(`common.${f.cropType}`)})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void weatherQuery.refetch()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-2 text-xs font-bold text-[#14251B] hover:bg-[#E2B587] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${weatherQuery.isFetching ? 'animate-spin' : ''}`} />
                {t('weather.refreshLive')}
              </button>
            </div>
          </div>

          <section className="agro-glass-dark mt-4 rounded-3xl p-5">
            <GlobalLocationPicker
              value={location}
              language={language}
              onChange={handleLocationChange}
            />
          </section>

          <div className="mt-5">
            <WeatherForecastMap
              location={location}
              geoPolygon={activeFarm.geoPolygon}
              weather={weatherQuery.data}
              isFetching={weatherQuery.isFetching}
              language={language}
              onSelectLocation={handleLocationChange}
            />
          </div>

          {weatherQuery.isLoading ? (
            <div className="agro-glass-dark mt-6 rounded-3xl p-10 text-center text-sm text-[#FEFAE0]/80">
              Loading live Open-Meteo observations, ET₀, pressure, and 7-day forecast...
            </div>
          ) : weatherQuery.isError || !weatherQuery.data ? (
            <div className="agro-glass-dark mt-6 rounded-3xl p-8 text-center">
              <p className="font-manrope text-base font-bold text-[#D4A373]">
                Unable to retrieve Open-Meteo weather data
              </p>
              <p className="mt-1 text-xs text-[#FEFAE0]/75">
                Check network connectivity or try another coordinate.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <section className="agro-glass-dark rounded-[30px] p-6 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-[#2F7A57]/35 border border-[#A3B18A]/40 px-3 py-1 text-[11px] font-semibold text-[#FEFAE0]">
                      {t('weather.currentTelemetry')}
                    </span>
                    <span className="text-[11px] text-[#FEFAE0]/70">
                      Local: {weatherQuery.data.localTimeFormatted} ({weatherQuery.data.timezoneAbbreviation}) · Elev {Math.round(weatherQuery.data.elevationMeters)}m
                    </span>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#18221E]/70 border border-[#D4A373]/30">
                        <AnimatedWeatherIcon code={weatherQuery.data.current.weatherCode} className="h-9 w-9" />
                      </div>
                      <div>
                        <p className="font-serif-editorial text-5xl text-[#FEFAE0]">
                          {weatherQuery.data.current.temperatureC.toFixed(1)}°C
                        </p>
                        <p className="mt-1 text-sm font-medium text-[#D4A373]">
                          {describeWmoCode(weatherQuery.data.current.weatherCode)} · Cloud {weatherQuery.data.current.cloudCoverPct}%
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Droplets className="h-3.5 w-3.5" /> Humidity
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {weatherQuery.data.current.humidityPct}%
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Wind className="h-3.5 w-3.5" /> Wind
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {weatherQuery.data.current.windSpeedKmh.toFixed(1)} km/h
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Compass className="h-3.5 w-3.5" /> Wind Dir
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {Math.round(weatherQuery.data.current.windDirectionDeg)}°
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <CloudRain className="h-3.5 w-3.5" /> Rainfall
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {weatherQuery.data.current.precipitationMm.toFixed(1)} mm
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Sun className="h-3.5 w-3.5" /> Radiation
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {Math.round(weatherQuery.data.current.solarRadiationWm2)} W/m²
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Gauge className="h-3.5 w-3.5" /> Pressure
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {Math.round(weatherQuery.data.current.surfacePressureHpa)} hPa
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          <Thermometer className="h-3.5 w-3.5" /> Ref ET₀
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {(weatherQuery.data.daily[0]?.et0Mm ?? 0).toFixed(1)} mm/d
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-3.5 py-2.5">
                        <span className="flex items-center gap-1 text-[#9EB8AA]">
                          Rain Prob.
                        </span>
                        <p className="mt-1 font-manrope text-sm font-bold">
                          {weatherQuery.data.daily[0]?.precipProbPct ?? 0}%
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {/* INPUT-DRIVEN SIMULATED FIELD CONDITION */}
                <section className="agro-glass-forest rounded-[30px] p-6 lg:col-span-5 flex flex-col justify-between">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/50 bg-[#D4A373]/20 px-3 py-1 text-[11px] font-bold text-[#D4A373]">
                      <Info className="h-3.5 w-3.5" />
                      Simulated Field Estimate (Not Sensor Data)
                    </span>
                    <h2 className="font-serif-editorial mt-3 text-2xl text-[#FEFAE0]">
                      Crop Water Balance — {activeFarm.cropType.toUpperCase()} (Day {cropWeatherAnalysis.daysSinceSown})
                    </h2>
                    <p className="mt-1 text-xs text-[#FEFAE0]/80">
                      Inputs: {activeFarm.soilType} soil · {activeFarm.irrigationMethod.replace(/_/g, ' ')} · {activeFarm.landArea.hectares} ha · {activeFarm.cropVariety}.
                    </p>

                    <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-xl bg-[#161E1B]/85 p-2.5">
                        <p className="text-[10px] text-[#9EB8AA]">7d Crop ETc</p>
                        <p className="font-bold text-[#FEFAE0]">{cropWeatherAnalysis.cropEtc7DaysMm} mm</p>
                      </div>
                      <div className="rounded-xl bg-[#161E1B]/85 p-2.5">
                        <p className="text-[10px] text-[#9EB8AA]">7d Forecast Rain</p>
                        <p className="font-bold text-sky-300">{cropWeatherAnalysis.forecast7Rain.toFixed(1)} mm</p>
                      </div>
                      <div className="rounded-xl bg-[#161E1B]/85 p-2.5">
                        <p className="text-[10px] text-[#9EB8AA]">Net Deficit</p>
                        <p className="font-bold text-[#D4A373]">{cropWeatherAnalysis.netDeficitMm} mm</p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>Modeled Root-Zone Moisture</span>
                        <span className="text-[#D4A373]">{cropWeatherAnalysis.currentMoisturePct}% (Estimated)</span>
                      </div>
                      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[#0F1413]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#588157] to-[#D4A373]"
                          style={{ width: `${Math.min(100, cropWeatherAnalysis.currentMoisturePct)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 rounded-2xl bg-[#161E1B]/85 border border-[#FEFAE0]/10 p-4 text-xs">
                    <p className="font-bold text-[#D4A373]">Input-Specific Irrigation Guidance</p>
                    <p className="mt-1 leading-relaxed text-[#FEFAE0]/85">
                      {cropWeatherAnalysis.guidance}
                    </p>
                  </div>
                </section>
              </div>

              {/* 7-Day Forecast */}
              <section className="agro-glass-dark rounded-[30px] p-6">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9EB8AA]">
                  Forecast Weather (Open-Meteo)
                </p>
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  {t('weather.forecast7Title')}
                </h2>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                  {weatherQuery.data.daily.map((day) => (
                    <div
                      key={day.date}
                      className="rounded-2xl border border-[#FEFAE0]/12 bg-[#17201D]/82 p-3.5 text-center"
                    >
                      <p className="text-xs font-semibold text-[#D4A373]">{day.date.slice(5)}</p>
                      <div className="my-2.5 flex justify-center">
                        <AnimatedWeatherIcon code={day.weatherCode} className="h-7 w-7" />
                      </div>
                      <p className="font-manrope text-sm font-bold text-[#FEFAE0]">
                        {Math.round(day.tempMaxC)}° / {Math.round(day.tempMinC)}°
                      </p>
                      <p className="mt-1 text-[11px] text-sky-200/85">
                        {day.precipitationMm.toFixed(1)} mm · {day.precipProbPct}%
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#9EB8AA]">ET₀ {day.et0Mm.toFixed(1)} mm</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Charts + Alerts */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <section className="agro-glass-dark rounded-[30px] p-6 lg:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9EB8AA]">
                        {chartTab === 'forecast'
                          ? 'Forecast Rainfall & ET₀ (Next 7 Days)'
                          : 'Historical Rainfall & ET₀ (Past 14 Days)'}
                      </p>
                      <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                        Precipitation vs Reference Evapotranspiration (mm)
                      </h2>
                    </div>

                    <div className="inline-flex rounded-full bg-[#0F1413] p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setChartTab('forecast')}
                        className={`rounded-full px-3.5 py-1.5 font-semibold cursor-pointer ${
                          chartTab === 'forecast' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/75'
                        }`}
                      >
                        7-Day Forecast
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartTab('historical')}
                        className={`rounded-full px-3.5 py-1.5 font-semibold cursor-pointer ${
                          chartTab === 'historical' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/75'
                        }`}
                      >
                        Past 14 Days
                      </button>
                    </div>
                  </div>

                  <div className="mt-5 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid stroke="rgba(254,250,224,0.08)" vertical={false} />
                        <XAxis dataKey="day" stroke="#A3B18A" fontSize={12} />
                        <YAxis stroke="#A3B18A" fontSize={12} unit=" mm" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#14251B',
                            borderColor: 'rgba(212,163,115,0.4)',
                            borderRadius: '14px',
                            color: '#FEFAE0',
                          }}
                        />
                        <Bar dataKey="rainMm" name="Rainfall (mm)" fill="#D4A373" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="et0Mm" name="Ref ET₀ (mm)" fill="#588157" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="agro-glass-dark rounded-[30px] p-6 lg:col-span-4">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[#D4A373]" />
                    <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                      {t('weather.advisoriesTitle')}
                    </h2>
                  </div>

                  <div className="mt-4 space-y-3">
                    {weatherAlerts.length === 0 ? (
                      <div className="rounded-2xl border border-[#3E8E63]/40 bg-[#18221E]/45 p-4 text-xs text-[#FEFAE0]/85">
                        No severe rainfall, wind, or thermal advisories detected for {activeFarm.cropType} at {location.label}.
                      </div>
                    ) : (
                      weatherAlerts.map((a) => (
                        <div
                          key={a.title}
                          className="rounded-2xl border border-[#D4A373]/40 bg-[#D4A373]/12 p-4 text-xs"
                        >
                          <p className="font-bold text-[#D4A373]">{a.title}</p>
                          <p className="mt-1 text-[#FEFAE0]/85">{a.detail}</p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
