import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  CloudRain,
  Download,
  Droplets,
  FastForward,
  FlaskConical,
  Info,
  Layers,
  MapPin,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  RotateCcw,
  SlidersHorizontal,
  Sprout,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { DashboardFarmScene } from '@/components/three/DashboardFarmScene';
import { YieldSpotlightCard } from '@/components/common/YieldSpotlightCard';
import {
  computeFarmSolarLighting,
  describeWmoCode,
  estimateSoilMoistureFromOpenMeteo,
  fetchHistoricalSeasonWeather,
  formatFarmLocalTime,
  useOpenMeteo,
  type OpenMeteoDay,
} from '@/hooks/useOpenMeteo';
import { simulationService } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import type { SimulationOutputs } from '@/types/agrotwin';
import {
  computeAgronomicYieldEstimate,
  computeRecommendedIrrigationPerEventMm,
  irrigationVolumeLiters,
  runDailyWaterBalanceModel,
  type DailyWeatherLookupItem,
  type EnvironmentalOverrides,
} from '@/utils/cropScience';

type SimulationMode = 'real_weather' | 'historical_replay' | 'growth_timeline';

function windDirectionCompass(deg?: number | null): string {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${dirs[idx]} (${Math.round(deg)}°)`;
}

function formatClockOnly(iso?: string | null): string {
  if (!iso) return 'Unavailable';
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : iso.slice(0, 16);
}

export const DigitalTwinPage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, setActiveFarmId, addOrUpdateFarm, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const weatherQuery = useOpenMeteo(
    activeFarm.location.latitude,
    activeFarm.location.longitude,
  );

  // Automatic location-based initial soil moisture (only overridden if user recorded a probe reading in Farm Inputs)
  const autoSoilInit = useMemo(() => {
    const past14 = weatherQuery.data?.historicalPast14Days ?? [];
    const rain14d = past14.reduce((s, d) => s + d.precipitationMm, 0);
    const et014d = past14.reduce((s, d) => s + d.et0Mm, 0);
    return estimateSoilMoistureFromOpenMeteo(
      activeFarm.soilType,
      weatherQuery.data?.current.soilMoistureVolumetricM3M3 ?? null,
      rain14d,
      et014d > 0 ? et014d : 45,
    );
  }, [
    activeFarm.soilType,
    weatherQuery.data?.current.soilMoistureVolumetricM3M3,
    weatherQuery.data?.historicalPast14Days,
  ]);

  const initialMoistureForSim =
    activeFarm.initialSoilMoisturePct ?? autoSoilInit.estimatedSoilMoisturePct;

  const [mode, setMode] = useState<SimulationMode>('real_weather');
  const [waterSupplyInputMm, setWaterSupplyInputMm] = useState<number>(
    activeFarm.waterSupplyMm ?? 35,
  );
  const [appliedWaterSupplyMm, setAppliedWaterSupplyMm] = useState<number>(
    activeFarm.waterSupplyMm ?? 35,
  );
  const [isApplyingWater, setIsApplyingWater] = useState(false);
  const [waterStatusMsg, setWaterStatusMsg] = useState<string | null>(null);
  const [waterErrorMsg, setWaterErrorMsg] = useState<string | null>(null);
  const [backendSim, setBackendSim] = useState<SimulationOutputs | null>(null);

  const [historicalDays, setHistoricalDays] = useState<OpenMeteoDay[] | null>(null);
  const [histError, setHistError] = useState<string | null>(null);

  const [dayIndex, setDayIndex] = useState(45);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [showSoilSection, setShowSoilSection] = useState(true);
  const [showRoots, setShowRoots] = useState(true);
  const [showIrrigation, setShowIrrigation] = useState(true);
  const [weatherEffects, setWeatherEffects] = useState(true);
  const [lightingMode, setLightingMode] = useState<'auto' | 'day' | 'golden' | 'night'>('auto');
  const [showEnvControls, setShowEnvControls] = useState(true);

  useEffect(() => {
    const farmWater = activeFarm.waterSupplyMm ?? 35;
    setWaterSupplyInputMm(farmWater);
    setAppliedWaterSupplyMm(farmWater);
    setWaterStatusMsg(null);
    setWaterErrorMsg(null);
    setBackendSim(null);
  }, [activeFarm.id, activeFarm.waterSupplyMm]);

  // Automatic background simulation fetch for authenticated saved farms
  useEffect(() => {
    if (isGuestUser || activeFarm.isDemonstration) return;
    let cancelled = false;
    void simulationService
      .run(activeFarm.id)
      .then((res) => {
        if (!cancelled) setBackendSim(res);
      })
      .catch(() => {
        // Non-blocking: local hydrological balance still runs from live Open-Meteo data
      });
    return () => {
      cancelled = true;
    };
  }, [activeFarm.id, activeFarm.isDemonstration, isGuestUser]);

  // Fetch season Open-Meteo Archive weather from sowing date up to T-2d automatically (and in Historical Replay)
  useEffect(() => {
    const lat = activeFarm.location.latitude;
    const lon = activeFarm.location.longitude;
    const today = new Date();
    const yesterdayMinus2 = new Date(today.getTime() - 2 * 86400000);
    const yesterdayIso = yesterdayMinus2.toISOString().slice(0, 10);

    let start = activeFarm.sowingDate || yesterdayIso;
    let end = yesterdayIso;

    if (mode === 'historical_replay') {
      const year = today.getFullYear() - 1;
      start = `${year}-06-01`;
      end = `${year}-09-30`;
    } else if (start >= end) {
      setHistoricalDays([]);
      return;
    }

    let cancelled = false;
    setHistError(null);
    void fetchHistoricalSeasonWeather(lat, lon, start, end)
      .then((rows) => {
        if (!cancelled) setHistoricalDays(rows);
      })
      .catch(() => {
        if (!cancelled && mode === 'historical_replay') {
          setHistError('Historical Archive request unavailable for this range.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    activeFarm.sowingDate,
    activeFarm.location.latitude,
    activeFarm.location.longitude,
  ]);

  // Automatic Day/Night Solar Cycle derived strictly from farm location timezone + sunrise/sunset
  const locationSolarState = useMemo(() => {
    const overrideHour =
      lightingMode === 'auto'
        ? null
        : lightingMode === 'day'
          ? 12.5
          : lightingMode === 'golden'
            ? 17.6
            : 23.0;
    return computeFarmSolarLighting(
      weatherQuery.data?.timezone ?? activeFarm.location.timezone,
      weatherQuery.data?.current?.sunrise ?? null,
      weatherQuery.data?.current?.sunset ?? null,
      overrideHour,
    );
  }, [
    lightingMode,
    weatherQuery.data?.timezone,
    weatherQuery.data?.current?.sunrise,
    weatherQuery.data?.current?.sunset,
    activeFarm.location.timezone,
  ]);

  // Real location weather envelope — NO manual overrides other than Water Supply
  const locationEnvModel: EnvironmentalOverrides = useMemo(
    () => ({
      waterSupplyMm: appliedWaterSupplyMm,
      irrigationFrequency: activeFarm.irrigationFrequency ?? 'every_3_days',
      initialSoilMoisturePct: initialMoistureForSim,
      tempOffsetC: 0,
      humidityPct: weatherQuery.data?.current.humidityPct ?? 65,
      rainMultiplier: 1,
      windSpeedKmh: weatherQuery.data?.current.windSpeedKmh ?? 8,
      solarRadiationWm2: weatherQuery.data?.current.solarRadiationWm2 ?? 480,
      cloudCoverPct: weatherQuery.data?.current.cloudCoverPct ?? 20,
      fertilityStressPct: 0,
      drainageRate:
        activeFarm.scientificParams?.drainageClass ??
        (activeFarm.soilType === 'clay' ? 'poor' : 'well'),
      groundwaterDepthM: activeFarm.scientificParams?.groundwaterDepthM ?? 3.5,
    }),
    [appliedWaterSupplyMm, activeFarm, initialMoistureForSim, weatherQuery.data],
  );

  // Date-indexed Open-Meteo Archive + 14d Observed + 7d Forecast lookup
  const dailyWeatherByDate = useMemo(() => {
    const map: Record<string, DailyWeatherLookupItem> = {};
    for (const d of historicalDays ?? []) {
      map[d.date] = {
        date: d.date,
        tempMaxC: d.tempMaxC,
        tempMinC: d.tempMinC,
        precipitationMm: d.precipitationMm,
        et0Mm: d.et0Mm,
        source: 'historical_archive',
      };
    }
    for (const d of weatherQuery.data?.historicalPast14Days ?? []) {
      map[d.date] = {
        date: d.date,
        tempMaxC: d.tempMaxC,
        tempMinC: d.tempMinC,
        precipitationMm: d.precipitationMm,
        et0Mm: d.et0Mm,
        source: 'observed',
      };
    }
    for (const d of weatherQuery.data?.daily ?? []) {
      map[d.date] = {
        date: d.date,
        tempMaxC: d.tempMaxC,
        tempMinC: d.tempMinC,
        precipitationMm: d.precipitationMm,
        et0Mm: d.et0Mm,
        source: 'forecast',
      };
    }
    return map;
  }, [historicalDays, weatherQuery.data]);

  const activeTempBase = useMemo(() => {
    if (mode === 'historical_replay' && historicalDays && historicalDays.length > 0) {
      return (
        historicalDays.reduce((s, d) => s + (d.tempMaxC + d.tempMinC) / 2, 0) /
        historicalDays.length
      );
    }
    return weatherQuery.data?.current.temperatureC ?? 25;
  }, [mode, historicalDays, weatherQuery.data]);

  const activeRainBase = useMemo(() => {
    if (mode === 'historical_replay' && historicalDays && historicalDays.length > 0) {
      return historicalDays.reduce((s, d) => s + d.precipitationMm, 0) / historicalDays.length;
    }
    return weatherQuery.data?.daily[0]?.precipitationMm ?? 2.2;
  }, [mode, historicalDays, weatherQuery.data]);

  const series = useMemo(
    () =>
      runDailyWaterBalanceModel(
        activeFarm,
        locationEnvModel,
        activeTempBase,
        activeRainBase,
        weatherQuery.data?.daily[0]?.et0Mm ?? 4.2,
        mode === 'historical_replay' ? undefined : dailyWeatherByDate,
      ),
    [
      activeFarm,
      locationEnvModel,
      activeTempBase,
      activeRainBase,
      weatherQuery.data,
      mode,
      dailyWeatherByDate,
    ],
  );

  // Sync default dayIndex smoothly with elapsed days since sowing when switching farms in Real Weather mode
  useEffect(() => {
    if (!activeFarm.sowingDate) return;
    const sownMs = new Date(activeFarm.sowingDate).getTime();
    const diffDays = Math.floor((Date.now() - sownMs) / 86400000);
    if (diffDays >= 0 && diffDays < series.length) {
      setDayIndex(diffDays);
    } else {
      setDayIndex(Math.min(45, series.length - 1));
    }
  }, [activeFarm.id, activeFarm.sowingDate, series.length]);

  const recommendedEventMm = useMemo(
    () => computeRecommendedIrrigationPerEventMm(activeFarm, series),
    [activeFarm, series],
  );

  const clampedDay = Math.min(dayIndex, Math.max(0, series.length - 1));
  const currentPoint = series[clampedDay] ?? series[0];

  const matchedOpenMeteoDay = useMemo(() => {
    const allDays = [
      ...(weatherQuery.data?.historicalPast14Days ?? []),
      ...(weatherQuery.data?.daily ?? []),
    ];
    return allDays.find((d) => d.date === currentPoint?.date);
  }, [weatherQuery.data, currentPoint?.date]);

  const effectiveSceneRainMm =
    currentPoint?.weatherSource === 'seasonal_expectation'
      ? currentPoint.rainMm
      : (matchedOpenMeteoDay?.precipitationMm ?? weatherQuery.data?.current.precipitationMm ?? currentPoint.rainMm);

  const effectiveSceneWindKmh =
    matchedOpenMeteoDay?.windMaxKmh ?? weatherQuery.data?.current.windSpeedKmh ?? 10;
  const effectiveSceneWindDeg = weatherQuery.data?.current.windDirectionDeg ?? 220;
  const effectiveSceneCloudPct = weatherQuery.data?.current.cloudCoverPct ?? 20;
  const effectiveSceneTempC =
    matchedOpenMeteoDay
      ? (matchedOpenMeteoDay.tempMaxC + matchedOpenMeteoDay.tempMinC) / 2
      : (weatherQuery.data?.current.temperatureC ?? 25);

  const simulatedYieldEstimate = useMemo(
    () => computeAgronomicYieldEstimate(activeFarm, series, activeTempBase),
    [activeFarm, series, activeTempBase],
  );

  const stageSchedule = useMemo(() => {
    const seen = new Set<string>();
    const stages: Array<{
      stage: string;
      day: number;
      date: string;
      daysToHarvest: number;
      gddCumulative: number;
    }> = [];
    for (const pt of series) {
      if (!seen.has(pt.stage)) {
        seen.add(pt.stage);
        stages.push({
          stage: pt.stage,
          day: pt.day,
          date: pt.date,
          daysToHarvest: pt.daysToHarvest,
          gddCumulative: pt.gddCumulative,
        });
      }
    }
    return stages;
  }, [series]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setDayIndex((prev) => {
        if (prev >= series.length - 1) {
          setIsPlaying(false);
          return series.length - 1;
        }
        return Math.min(series.length - 1, prev + speed);
      });
    }, 300);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, series.length]);

  const handleApplyWaterSupply = async () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const cleanMm = Math.max(0, Math.min(250, Number(waterSupplyInputMm) || 0));
    setWaterSupplyInputMm(cleanMm);
    setAppliedWaterSupplyMm(cleanMm);
    setWaterErrorMsg(null);
    setWaterStatusMsg(null);
    setIsApplyingWater(true);

    addOrUpdateFarm({
      ...activeFarm,
      waterSupplyMm: cleanMm,
      updatedAt: new Date().toISOString(),
    });

    if (!activeFarm.isDemonstration) {
      try {
        const res = await simulationService.run(activeFarm.id, {
          waterSupplyMm: cleanMm,
          persistWaterSupply: true,
        });
        setBackendSim(res);
        setWaterStatusMsg(
          `Applied ${cleanMm} mm (${irrigationVolumeLiters(cleanMm, activeFarm.landArea.hectares).toLocaleString()} L) and recalculated AquaCrop/FAO-56 water balance.`,
        );
      } catch (err) {
        setWaterStatusMsg(
          `Updated local water balance to ${cleanMm} mm (backend persistence pending sync).`,
        );
        if (err instanceof Error && err.message) {
          setWaterErrorMsg(err.message);
        }
      } finally {
        setIsApplyingWater(false);
      }
    } else {
      setIsApplyingWater(false);
      setWaterStatusMsg(
        `Applied ${cleanMm} mm (${irrigationVolumeLiters(cleanMm, activeFarm.landArea.hectares).toLocaleString()} L) to active simulation model.`,
      );
    }
  };

  const exportCsv = () => {
    const headers = [
      'Day',
      'Date',
      'WeatherSource',
      'Stage',
      'DaysToHarvest',
      'EstHarvestDate',
      'CanopyPct',
      'RootDepthCm',
      'BiomassKgHa',
      'SoilMoisturePct',
      'ETmm',
      'RainMm',
      'InfiltrationMm',
      'RunoffMm',
      'IrrigationMm',
      'DrainageMm',
      'WaterStress',
      'TempStress',
      'GDD',
    ];
    const rows = series.map((p) =>
      [
        p.day,
        p.date,
        p.weatherSource,
        p.stage,
        p.daysToHarvest,
        p.estimatedHarvestDate,
        p.canopyPct,
        p.rootDepthCm,
        p.biomassKgHa,
        p.soilMoisturePct,
        p.etMm,
        p.rainMm,
        p.infiltrationMm,
        p.runoffMm,
        p.irrigationMm,
        p.drainageMm,
        p.waterStressIndex,
        p.tempStressIndex,
        p.gddCumulative,
      ].join(','),
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrotwin-simulation-${activeFarm.cropType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const weatherCur = weatherQuery.data?.current;
  const totalVolLiters = irrigationVolumeLiters(waterSupplyInputMm, activeFarm.landArea.hectares);
  const totalVolCubicMeters = (totalVolLiters / 1000).toFixed(1);
  const weatherAvailability = weatherQuery.isError
    ? 'Weather Unavailable'
    : weatherQuery.data?.isStaleCache
      ? `Cached Fallback (${weatherQuery.data.cacheTimestamp ? new Date(weatherQuery.data.cacheTimestamp).toLocaleTimeString() : 'cached'})`
      : weatherQuery.isLoading
        ? 'Syncing Open-Meteo...'
        : 'Live Open-Meteo Feed';

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src="/assets/photographs/sunset-mountain-farm.jpg"
        alt="Digital Twin Studio agricultural horizon"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.54) 0%, rgba(14, 19, 17, 0.44) 45%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-5 pb-16 sm:px-6 lg:pl-20 lg:pr-8">
          {/* Header & Simulation Mode Selector */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#52B788]/45 bg-[#193528]/85 px-3 py-1 text-[11px] font-semibold text-[#74C69D]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Automatic Weather Mode · Open-Meteo Location Driven
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                  <Info className="h-3.5 w-3.5" />
                  {mode.replace(/_/g, ' ').toUpperCase()}
                </span>
              </div>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('digitalTwin.title')} — {activeFarm.name}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9EB8AA]">
                <MapPin className="h-3.5 w-3.5 text-[#D4A373]" />
                <span>
                  <strong className="text-[#FEFAE0]">{activeFarm.location.label}</strong> (
                  {activeFarm.location.latitude.toFixed(4)}°, {activeFarm.location.longitude.toFixed(4)}°)
                </span>
                <span>·</span>
                <span className="capitalize">{activeFarm.cropType}</span>
                <span>·</span>
                <span>
                  Local Time:{' '}
                  <strong className="text-[#FEFAE0]">
                    {weatherQuery.data
                      ? formatFarmLocalTime(weatherQuery.data.timezone)
                      : formatFarmLocalTime(activeFarm.location.timezone)}
                  </strong>
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select farm for Digital Twin Studio"
                value={activeFarm.id}
                onChange={(e) => setActiveFarmId(e.target.value)}
                className="rounded-full border border-[#FEFAE0]/25 bg-[#151D1A]/90 px-4 py-2 text-xs font-semibold text-[#FEFAE0]"
              >
                {farms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.cropType} · {f.location.label.split(',')[0]})
                  </option>
                ))}
              </select>

              <Link
                to="/scenario-lab"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#52B788]/40 bg-[#151D1A]/90 px-4 py-2 text-xs font-semibold text-[#74C69D] hover:bg-[#1D2D26]"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Scenario Lab
              </Link>

              <button
                type="button"
                onClick={() => setShowEnvControls((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#151D1A]/90 px-4 py-2 text-xs font-semibold text-[#D4A373] cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showEnvControls ? 'Hide Water Control' : 'Show Water Control'}
              </button>
            </div>
          </div>

          {/* Automatic Simulation Mode Tabs (Hypothetical What-If resides exclusively in Scenario Lab) */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'real_weather', label: t('digitalTwin.modeReal') },
                { id: 'historical_replay', label: t('digitalTwin.modeHistorical') },
                { id: 'growth_timeline', label: t('digitalTwin.modeGrowth') },
              ] as Array<{ id: SimulationMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === tab.id
                    ? 'bg-[#D4A373] text-[#14251B]'
                    : 'border border-[#FEFAE0]/20 bg-[#161E1B]/85 text-[#FEFAE0]/80 hover:bg-[#23312C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-4">
              <GuestRestrictionPrompt featureName="Water Supply Adjustment & Saved Simulation Controls" />
            </div>
          )}

          {histError && mode === 'historical_replay' && (
            <p className="mt-2 text-xs text-amber-300">{histError}</p>
          )}

          {/* Main 3D Viewport + Water-Supply-Only Controls + Location Weather Telemetry */}
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="agro-glass-dark rounded-[30px] p-5 lg:col-span-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowSoilSection((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold cursor-pointer ${
                      showSoilSection ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#0F1413] text-[#FEFAE0]/70'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" /> Soil
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRoots((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold cursor-pointer ${
                      showRoots ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#0F1413] text-[#FEFAE0]/70'
                    }`}
                  >
                    <Sprout className="h-3.5 w-3.5" /> Roots
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowIrrigation((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold cursor-pointer ${
                      showIrrigation ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#0F1413] text-[#FEFAE0]/70'
                    }`}
                  >
                    Irrigation
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeatherEffects((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold cursor-pointer ${
                      weatherEffects ? 'bg-[#D4A373] text-[#14251B]' : 'bg-[#0F1413] text-[#FEFAE0]/70'
                    }`}
                  >
                    <CloudRain className="h-3.5 w-3.5" /> Weather Fx
                  </button>
                </div>

                {/* Automatic Farm Clock Solar Lighting (with optional quick lighting preview) */}
                <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#0F1413] p-1">
                  <button
                    type="button"
                    onClick={() => setLightingMode('auto')}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      lightingMode === 'auto' ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'text-[#FEFAE0]/70'
                    }`}
                    title="Follows farm timezone and Open-Meteo sunrise/sunset automatically"
                  >
                    <Sunrise className="h-3 w-3" /> Auto ({locationSolarState.phase})
                  </button>
                  {(
                    [
                      { id: 'day', icon: Sun, label: 'Day' },
                      { id: 'golden', icon: Sunset, label: 'Golden' },
                      { id: 'night', icon: Moon, label: 'Night' },
                    ] as const
                  ).map((l) => {
                    const Icon = l.icon;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setLightingMode(l.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          lightingMode === l.id ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/70'
                        }`}
                      >
                        <Icon className="h-3 w-3" /> {l.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <DashboardFarmScene
                crop={activeFarm.cropType}
                soilType={activeFarm.soilType}
                irrigationMethod={activeFarm.irrigationMethod}
                landShape={activeFarm.landShape}
                hectares={activeFarm.landArea.hectares}
                dimensions={activeFarm.dimensions}
                polygon={activeFarm.polygon}
                growthProgress={Math.max(0.08, clampedDay / Math.max(1, series.length - 1))}
                soilMoisturePct={currentPoint.soilMoisturePct}
                stressLevel={currentPoint.waterStressIndex}
                temperatureC={effectiveSceneTempC}
                pondedDepthMm={
                  activeFarm.cropType === 'rice' && activeFarm.irrigationMethod === 'flood'
                    ? Math.max(12, Math.min(85, currentPoint.irrigationMm + currentPoint.rainMm * 0.8))
                    : currentPoint.rainMm > 28
                      ? (currentPoint.rainMm - 24) * 0.6
                      : 0
                }
                showSoilSection={showSoilSection}
                showRoots={showRoots}
                showWater={showIrrigation}
                weatherRain={weatherEffects && effectiveSceneRainMm > 0.6}
                rainIntensityMm={weatherEffects ? effectiveSceneRainMm : 0}
                weatherCloudy={weatherEffects && effectiveSceneCloudPct > 60}
                cloudCoverPct={weatherEffects ? effectiveSceneCloudPct : 10}
                windSpeedKmh={weatherEffects ? effectiveSceneWindKmh : 4}
                windDirectionDeg={effectiveSceneWindDeg}
                irrigationActive={currentPoint.irrigationMm > 0}
                lightingState={locationSolarState}
                heightClass="h-[430px]"
              />

              {/* Daily Scientific Growth Timeline */}
              <div className="mt-4 rounded-2xl border border-[#FEFAE0]/15 bg-[#161E1B]/88 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setDayIndex(0);
                      }}
                      aria-label="Restart timeline"
                      className="rounded-full border border-[#FEFAE0]/20 p-2 hover:bg-[#23312C] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDayIndex((d) => Math.max(0, d - 7))}
                      aria-label="Backward 7 days"
                      className="rounded-full border border-[#FEFAE0]/20 p-2 hover:bg-[#23312C] cursor-pointer"
                    >
                      <Rewind className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-2 text-xs font-bold text-[#14251B] cursor-pointer"
                    >
                      {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {isPlaying ? 'Pause' : 'Play'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDayIndex((d) => Math.min(series.length - 1, d + 7))}
                      aria-label="Forward 7 days"
                      className="rounded-full border border-[#FEFAE0]/20 p-2 hover:bg-[#23312C] cursor-pointer"
                    >
                      <FastForward className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[#D4A373]">
                      {currentPoint.date} · {currentPoint.stage} (Day {currentPoint.day}/{series.length - 1})
                    </span>
                    <span className="rounded-full border border-[#FEFAE0]/15 bg-[#0F1413] px-2.5 py-0.5 text-[10px] text-[#9EB8AA]">
                      {currentPoint.weatherSource === 'open_meteo_observed'
                        ? 'Observed Open-Meteo'
                        : currentPoint.weatherSource === 'open_meteo_forecast'
                          ? 'Forecast Open-Meteo'
                          : 'Seasonal Climate Expectation'}
                    </span>
                    <span className="rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-0.5 font-bold text-[#FEFAE0]">
                      {currentPoint.daysToHarvest === 0
                        ? 'Harvest Ready'
                        : `Time to Harvest: ${currentPoint.daysToHarvest}d (${(currentPoint.daysToHarvest / 7).toFixed(1)} wks)`}
                    </span>
                    <div className="flex gap-1">
                      {([1, 2, 4] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setSpeed(sp)}
                          className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                            speed === sp ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#1E2A25]/60'
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={series.length - 1}
                  value={clampedDay}
                  onChange={(e) => setDayIndex(Number(e.target.value))}
                  aria-label="Daily growth simulation timeline"
                  className="mt-3 w-full accent-[#D4A373] cursor-pointer"
                />

                {/* Growth-Stage Time-to-Harvest Matrix */}
                <div className="mt-3 border-t border-[#FEFAE0]/10 pt-3">
                  <div className="mb-2 flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-[#9EB8AA]">
                      Time to Harvest by Growth Stage (Click stage to inspect)
                    </span>
                    <span className="text-[#D4A373]">
                      Est. Harvest: {currentPoint.estimatedHarvestDate} ({currentPoint.totalCycleDays}d cycle)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
                    {stageSchedule.map((st) => {
                      const isCurrent = st.stage === currentPoint.stage;
                      return (
                        <button
                          key={st.stage}
                          type="button"
                          onClick={() => {
                            setIsPlaying(false);
                            setDayIndex(st.day);
                          }}
                          className={`rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            isCurrent
                              ? 'border-[#D4A373] bg-[#D4A373]/20 text-[#FEFAE0]'
                              : 'border-[#FEFAE0]/10 bg-[#17201D]/82 text-[#FEFAE0]/80 hover:border-[#A3B18A]/50'
                          }`}
                        >
                          <p className="truncate text-[10px] font-bold uppercase tracking-wide text-[#D4A373]">
                            {st.stage}
                          </p>
                          <p className="mt-0.5 text-[11px] font-bold text-[#FEFAE0]">
                            {st.daysToHarvest === 0 ? '0d left' : `${st.daysToHarvest}d left`}
                          </p>
                          <p className="text-[10px] text-[#9EB8AA]">
                            Day {st.day} · {st.gddCumulative} GDD
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Right Sidebar: Water-Supply-Only Controls + Read-Only Location Weather + Daily Root-Zone Outputs */}
            <aside className="space-y-5 lg:col-span-4">
              {showEnvControls && (
                <section className="agro-glass-dark rounded-[28px] p-5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-serif-editorial flex items-center gap-2 text-xl text-[#FEFAE0]">
                      <Droplets className="h-4 w-4 text-[#75DCFA]" />
                      Environmental Controls
                    </h2>
                    <span className="rounded-full border border-[#52B788]/40 bg-[#1B3A2C] px-2.5 py-0.5 text-[10px] font-bold text-[#74C69D]">
                      Water Supply Only
                    </span>
                  </div>

                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#9EB8AA]">
                    All weather and soil conditions update automatically from{' '}
                    <strong className="text-[#FEFAE0]">{activeFarm.location.label}</strong>. Adjust only
                    water delivery below, or visit{' '}
                    <Link to="/scenario-lab" className="text-[#D4A373] underline">
                      Scenario Lab
                    </Link>{' '}
                    for climate what-if tests.
                  </p>

                  <fieldset disabled={isGuestUser} className="mt-4 space-y-3">
                    <div className="rounded-2xl border border-[#FEFAE0]/15 bg-[#121917]/90 p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <label htmlFor="water-supply-slider" className="font-semibold text-[#FEFAE0]">
                          Water Supply per Irrigation Event
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={250}
                            step={1}
                            value={waterSupplyInputMm}
                            onChange={(e) => setWaterSupplyInputMm(Number(e.target.value))}
                            aria-label="Water supply numeric input in mm"
                            className="w-20 rounded-lg border border-[#D4A373]/40 bg-[#0F1413] px-2.5 py-1 text-right font-bold text-[#FEFAE0]"
                          />
                          <span className="text-[11px] text-[#9EB8AA]">mm</span>
                        </div>
                      </div>

                      <input
                        id="water-supply-slider"
                        type="range"
                        min={0}
                        max={150}
                        step={1}
                        value={Math.min(150, waterSupplyInputMm)}
                        onChange={(e) => setWaterSupplyInputMm(Number(e.target.value))}
                        className="w-full accent-[#D4A373] cursor-pointer"
                      />

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-2.5 py-2">
                          <span className="text-[#9EB8AA]">Area Volume ({activeFarm.landArea.hectares} ha)</span>
                          <p className="mt-0.5 font-bold text-[#FEFAE0]">
                            {totalVolLiters.toLocaleString()} L ({totalVolCubicMeters} m³)
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-2.5 py-2">
                          <span className="text-[#9EB8AA]">Recommended Event Qty</span>
                          <p className="mt-0.5 font-bold text-[#74C69D]">
                            {recommendedEventMm > 0 ? `${recommendedEventMm} mm` : 'Rainfed (0 mm)'}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-2.5 py-2">
                          <span className="text-[#9EB8AA]">Saved Irrigation Method</span>
                          <p className="mt-0.5 font-semibold capitalize text-[#FEFAE0]">
                            {activeFarm.irrigationMethod.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-2.5 py-2">
                          <span className="text-[#9EB8AA]">Saved Frequency</span>
                          <p className="mt-0.5 font-semibold capitalize text-[#FEFAE0]">
                            {activeFarm.irrigationFrequency.replace(/_/g, ' ')}
                          </p>
                        </div>
                      </div>

                      {recommendedEventMm > 0 && waterSupplyInputMm !== recommendedEventMm && (
                        <button
                          type="button"
                          onClick={() => setWaterSupplyInputMm(recommendedEventMm)}
                          className="text-[11px] font-semibold text-[#D4A373] hover:underline cursor-pointer"
                        >
                          Use Recommended ({recommendedEventMm} mm)
                        </button>
                      )}
                    </div>
                  </fieldset>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isApplyingWater}
                      onClick={handleApplyWaterSupply}
                      className="rounded-full bg-[#D4A373] px-4 py-2 font-bold text-[#14251B] hover:brightness-105 disabled:opacity-60 cursor-pointer"
                    >
                      {isApplyingWater ? 'Applying Water Supply...' : 'Apply Water Supply'}
                    </button>
                  </div>

                  {waterStatusMsg && (
                    <p className="mt-2.5 rounded-xl border border-[#52B788]/35 bg-[#162720] px-3 py-2 text-[11px] text-[#B7E4C7]">
                      {waterStatusMsg}
                    </p>
                  )}
                  {waterErrorMsg && (
                    <p className="mt-2 text-[11px] text-amber-300">{waterErrorMsg}</p>
                  )}
                </section>
              )}

              {/* Read-Only Automatic Location-Based Environmental Panel */}
              <section className="agro-glass-dark rounded-[28px] p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                      Automatic Location Weather
                    </h2>
                    <p className="mt-0.5 text-[10px] text-[#9EB8AA]">
                      Source: {weatherQuery.data?.dataSource ?? 'Open-Meteo'} · {weatherAvailability}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void weatherQuery.refetch()}
                    disabled={weatherQuery.isFetching}
                    className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 bg-[#151D1A] px-3 py-1.5 text-[11px] font-semibold text-[#D4A373] hover:bg-[#23312C] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${weatherQuery.isFetching ? 'animate-spin' : ''}`}
                    />
                    Refresh Weather
                  </button>
                </div>

                {weatherQuery.data?.isStaleCache && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Displaying cached Open-Meteo fallback from{' '}
                      {weatherQuery.data.cacheTimestamp
                        ? new Date(weatherQuery.data.cacheTimestamp).toLocaleString()
                        : 'earlier sync'}
                      .
                    </span>
                  </div>
                )}

                {weatherQuery.isError && !weatherQuery.data ? (
                  <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-950/35 px-3 py-2 text-[11px] text-rose-200">
                    Open-Meteo weather data is temporarily unavailable for these coordinates.
                  </p>
                ) : (
                  <>
                    <dl className="mt-3 grid grid-cols-2 gap-2">
                      {[
                        {
                          label: 'Condition',
                          value: weatherCur ? describeWmoCode(weatherCur.weatherCode) : 'Unavailable',
                        },
                        {
                          label: 'Local Solar Phase',
                          value: `${locationSolarState.phase.toUpperCase()} (${formatClockOnly(weatherCur?.sunrise)}–${formatClockOnly(weatherCur?.sunset)})`,
                        },
                        {
                          label: 'Temperature',
                          value: weatherCur
                            ? `${weatherCur.temperatureC.toFixed(1)}°C (${weatherCur.tMinC ?? '—'}..${weatherCur.tMaxC ?? '—'}°)`
                            : 'Unavailable',
                        },
                        {
                          label: 'Relative Humidity',
                          value: weatherCur ? `${Math.round(weatherCur.humidityPct)}%` : 'Unavailable',
                        },
                        {
                          label: 'Rainfall / Prob',
                          value: weatherCur
                            ? `${weatherCur.precipitationMm} mm (${weatherCur.precipProbabilityPct ?? '—'}%)`
                            : 'Unavailable',
                        },
                        {
                          label: 'Wind Speed & Dir',
                          value: weatherCur
                            ? `${weatherCur.windSpeedKmh} km/h ${windDirectionCompass(weatherCur.windDirectionDeg)}`
                            : 'Unavailable',
                        },
                        {
                          label: 'Cloud Cover',
                          value: weatherCur ? `${Math.round(weatherCur.cloudCoverPct)}%` : 'Unavailable',
                        },
                        {
                          label: 'Solar Radiation',
                          value: weatherCur ? `${weatherCur.solarRadiationWm2} W/m²` : 'Unavailable',
                        },
                        {
                          label: 'Reference ET₀',
                          value:
                            weatherCur?.et0Mm !== null && weatherCur?.et0Mm !== undefined
                              ? `${weatherCur.et0Mm} mm/d`
                              : 'Unavailable',
                        },
                        {
                          label: 'Soil Temp (Est.)',
                          value:
                            weatherCur?.soilTemperatureC !== null &&
                            weatherCur?.soilTemperatureC !== undefined
                              ? `${weatherCur.soilTemperatureC}°C (0–6cm)`
                              : 'Unavailable',
                        },
                        {
                          label: 'Surface Soil Moisture (Est.)',
                          value:
                            weatherCur?.soilMoistureEstimatePct !== null &&
                            weatherCur?.soilMoistureEstimatePct !== undefined
                              ? `${weatherCur.soilMoistureEstimatePct}%${weatherCur.soilMoistureVolumetricM3M3 !== null ? ` (${weatherCur.soilMoistureVolumetricM3M3} m³/m³)` : ''}`
                              : 'Unavailable',
                        },
                        {
                          label: 'Last Updated',
                          value: weatherQuery.data?.lastUpdatedIso
                            ? new Date(weatherQuery.data.lastUpdatedIso).toLocaleTimeString()
                            : 'Unavailable',
                        },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-xl border border-[#FEFAE0]/10 bg-[#161E1B]/85 p-2.5"
                        >
                          <dt className="text-[10px] text-[#9EB8AA]">{metric.label}</dt>
                          <dd className="mt-0.5 font-manrope font-semibold text-[#FEFAE0]">
                            {metric.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-2 text-[10px] text-[#9EB8AA]">
                      Open-Meteo soil values reflect meteorological grid estimates (not in-field probe sensors).
                    </p>
                  </>
                )}
              </section>

              {/* Daily Root-Zone Outputs */}
              <section className="agro-glass-dark rounded-[28px] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                    Daily Root-Zone Outputs
                  </h2>
                  {backendSim && (
                    <span className="rounded-full bg-[#1B3A2C] px-2 py-0.5 text-[10px] font-semibold text-[#74C69D]">
                      Backend Synced
                    </span>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                  {[
                    { label: 'Growth Stage', value: currentPoint.stage },
                    { label: 'Cumulative GDD', value: `${currentPoint.gddCumulative} °C·d` },
                    { label: 'Canopy Coverage', value: `${currentPoint.canopyPct}%` },
                    { label: 'Root Depth', value: `${currentPoint.rootDepthCm} cm` },
                    { label: 'Biomass (Model)', value: `${currentPoint.biomassKgHa} kg/ha` },
                    { label: 'Sim. Root-Zone Moisture', value: `${currentPoint.soilMoisturePct}%` },
                    { label: 'Evapotranspiration', value: `${currentPoint.etMm} mm/d` },
                    { label: 'Rain / Infiltration', value: `${currentPoint.rainMm} / ${currentPoint.infiltrationMm} mm` },
                    { label: 'Drainage / Runoff', value: `${currentPoint.drainageMm} / ${currentPoint.runoffMm} mm` },
                    { label: 'Water Stress', value: `${(currentPoint.waterStressIndex * 100).toFixed(0)}%` },
                    { label: 'Thermal Stress', value: `${(currentPoint.tempStressIndex * 100).toFixed(0)}%` },
                    {
                      label: 'Time to Harvest',
                      value:
                        currentPoint.daysToHarvest === 0
                          ? 'Harvest Ready (0d)'
                          : `${currentPoint.daysToHarvest} days (${(currentPoint.daysToHarvest / 7).toFixed(1)} wks)`,
                    },
                    { label: 'Est. Harvest Date', value: currentPoint.estimatedHarvestDate },
                    {
                      label: 'Day Tmin / Tmax',
                      value: `${currentPoint.tMinC}° / ${currentPoint.tMaxC}°C`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-[#FEFAE0]/10 bg-[#161E1B]/85 p-2.5">
                      <dt className="text-[10px] text-[#9EB8AA]">{item.label}</dt>
                      <dd className="mt-0.5 font-manrope font-bold text-[#FEFAE0]">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </aside>
          </div>

          {/* Highlighted Harvest Yield Forecast synchronized with Water Supply & Open-Meteo */}
          <div className="mt-6">
            <YieldSpotlightCard
              farm={activeFarm}
              estimate={simulatedYieldEstimate}
              actionTo="/yield"
              actionLabel="Compare With ML Yield Model"
            />
          </div>

          {/* SIMULATION ANALYTICS CHARTS */}
          <section className="agro-glass-dark mt-6 rounded-[30px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4A373]">
                  Simulation Analytics (Automatic Location Weather + Water Supply Balance)
                </p>
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  Daily Seasonal Trajectories
                </h2>
              </div>
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 px-4 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV Report
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="h-60 rounded-2xl border border-[#FEFAE0]/10 bg-[#17201D]/78 p-4">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Canopy (%) & Biomass (kg/ha)</p>
                <ResponsiveContainer width="100%" height="88%">
                  <AreaChart data={series}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="day" stroke="#A3B18A" fontSize={10} />
                    <YAxis stroke="#A3B18A" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                    <Area
                      type="monotone"
                      dataKey="canopyPct"
                      name="Canopy %"
                      stroke="#A3B18A"
                      fill="#588157"
                      fillOpacity={0.35}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="h-60 rounded-2xl border border-[#FEFAE0]/10 bg-[#17201D]/78 p-4">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Root-Zone Moisture (%) & Stress</p>
                <ResponsiveContainer width="100%" height="88%">
                  <LineChart data={series}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="day" stroke="#A3B18A" fontSize={10} />
                    <YAxis stroke="#A3B18A" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line
                      type="monotone"
                      dataKey="soilMoisturePct"
                      name="Moisture %"
                      stroke="#D4A373"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="waterStressIndex"
                      name="Stress (0-1)"
                      stroke="#F87171"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="h-60 rounded-2xl border border-[#FEFAE0]/10 bg-[#17201D]/78 p-4">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Rainfall vs Irrigation vs ET (mm)</p>
                <ResponsiveContainer width="100%" height="88%">
                  <BarChart data={series.filter((_, idx) => idx % 4 === 0)}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="day" stroke="#A3B18A" fontSize={10} />
                    <YAxis stroke="#A3B18A" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                    <Bar dataKey="rainMm" name="Rain (mm)" fill="#60A5FA" />
                    <Bar dataKey="irrigationMm" name="Irrigation (mm)" fill="#D4A373" />
                    <Bar dataKey="etMm" name="ET (mm)" fill="#588157" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};
