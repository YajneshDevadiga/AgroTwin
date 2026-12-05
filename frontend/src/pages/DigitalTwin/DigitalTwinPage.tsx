import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CloudRain,
  Download,
  FastForward,
  Info,
  Layers,
  Moon,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  SlidersHorizontal,
  Sprout,
  Sun,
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
import { fetchHistoricalSeasonWeather, useOpenMeteo, type OpenMeteoDay } from '@/hooks/useOpenMeteo';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import type { IrrigationFrequency } from '@/types/agrotwin';
import {
  computeAgronomicYieldEstimate,
  runDailyWaterBalanceModel,
  type EnvironmentalOverrides,
} from '@/utils/cropScience';

type SimulationMode = 'real_weather' | 'what_if' | 'historical_replay' | 'growth_timeline';

export const DigitalTwinPage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, setActiveFarmId, user } = useAppStore();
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

  const baselineOverrides: EnvironmentalOverrides = useMemo(
    () => ({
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
    }),
    [activeFarm, weatherQuery.data],
  );

  const [mode, setMode] = useState<SimulationMode>('growth_timeline');
  const [overrides, setOverrides] = useState<EnvironmentalOverrides>(baselineOverrides);
  const [appliedOverrides, setAppliedOverrides] = useState<EnvironmentalOverrides>(baselineOverrides);
  const [historicalDays, setHistoricalDays] = useState<OpenMeteoDay[] | null>(null);
  const [histError, setHistError] = useState<string | null>(null);

  const [dayIndex, setDayIndex] = useState(58);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [showSoilSection, setShowSoilSection] = useState(true);
  const [showRoots, setShowRoots] = useState(true);
  const [showIrrigation, setShowIrrigation] = useState(true);
  const [weatherEffects, setWeatherEffects] = useState(true);
  const [timeOfDay, setTimeOfDay] = useState<'golden' | 'day' | 'night'>('golden');
  const [showEnvControls, setShowEnvControls] = useState(true);

  useEffect(() => {
    if (mode !== 'what_if') {
      setOverrides(baselineOverrides);
      setAppliedOverrides(baselineOverrides);
    }
  }, [activeFarm.id, activeFarm.updatedAt, weatherQuery.data, mode]);

  // Historical Replay fetch when mode === 'historical_replay'
  useEffect(() => {
    if (mode !== 'historical_replay') return;
    const year = new Date().getFullYear() - 1;
    const start = `${year}-06-01`;
    const end = `${year}-09-30`;
    setHistError(null);
    void fetchHistoricalSeasonWeather(
      activeFarm.location.latitude,
      activeFarm.location.longitude,
      start,
      end,
    )
      .then((rows) => setHistoricalDays(rows))
      .catch(() => setHistError('Historical Archive request unavailable for this range.'));
  }, [mode, activeFarm.location.latitude, activeFarm.location.longitude]);

  const activeTempBase = useMemo(() => {
    if (mode === 'historical_replay' && historicalDays && historicalDays.length > 0) {
      const avg =
        historicalDays.reduce((s, d) => s + (d.tempMaxC + d.tempMinC) / 2, 0) /
        historicalDays.length;
      return avg;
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
        appliedOverrides,
        activeTempBase,
        activeRainBase,
        weatherQuery.data?.daily[0]?.et0Mm ?? 4.2,
      ),
    [activeFarm, appliedOverrides, activeTempBase, activeRainBase, weatherQuery.data],
  );

  const clampedDay = Math.min(dayIndex, series.length - 1);
  const currentPoint = series[clampedDay] ?? series[0];

  const simulatedYieldEstimate = useMemo(
    () =>
      computeAgronomicYieldEstimate(
        activeFarm,
        series,
        activeTempBase + appliedOverrides.tempOffsetC,
      ),
    [activeFarm, series, activeTempBase, appliedOverrides.tempOffsetC],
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

  const exportCsv = () => {
    const headers = [
      'Day',
      'Date',
      'Stage',
      'DaysToHarvest',
      'EstHarvestDate',
      'CanopyPct',
      'RootDepthCm',
      'BiomassKgHa',
      'SoilMoisturePct',
      'ETmm',
      'RainMm',
      'IrrigationMm',
      'DrainageMm',
      'WaterStress',
      'GDD',
    ];
    const rows = series.map((p) =>
      [
        p.day,
        p.date,
        p.stage,
        p.daysToHarvest,
        p.estimatedHarvestDate,
        p.canopyPct,
        p.rootDepthCm,
        p.biomassKgHa,
        p.soilMoisturePct,
        p.etMm,
        p.rainMm,
        p.irrigationMm,
        p.drainageMm,
        p.waterStressIndex,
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
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                <Info className="h-3.5 w-3.5" />
                Active Mode: {mode.replace(/_/g, ' ').toUpperCase()} · Model-Based Representation
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('digitalTwin.title')} — {activeFarm.name}
              </h1>
              <p className="mt-1 text-xs text-[#9EB8AA]">
                Location: <strong className="text-[#FEFAE0]">{activeFarm.location.label}</strong> ({activeFarm.location.latitude.toFixed(4)}°, {activeFarm.location.longitude.toFixed(4)}°) · <span className="capitalize">{activeFarm.cropType}</span>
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
                    {f.name} ({f.cropType})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowEnvControls((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#151D1A]/90 px-4 py-2 text-xs font-semibold text-[#D4A373] cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showEnvControls ? 'Hide Env Controls' : 'Show Env Controls'}
              </button>
            </div>
          </div>

          {/* 4 Simulation Mode Tabs */}
          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { id: 'real_weather', label: t('digitalTwin.modeReal') },
                { id: 'what_if', label: t('digitalTwin.modeWhatIf') },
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
              <GuestRestrictionPrompt featureName="Interactive Crop Simulation Controls" />
            </div>
          )}

          {histError && mode === 'historical_replay' && (
            <p className="mt-2 text-xs text-amber-300">{histError}</p>
          )}

          {/* Main 3D Viewport + Floating Env Controls + Scientific Telemetry */}
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className={`agro-glass-dark rounded-[30px] p-5 ${showEnvControls ? 'lg:col-span-8' : 'lg:col-span-8'}`}>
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

                {/* Day / Golden / Night Lighting */}
                <div className="flex items-center gap-1 rounded-full bg-[#0F1413] p-1">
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
                        onClick={() => setTimeOfDay(l.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          timeOfDay === l.id ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/70'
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
                showSoilSection={showSoilSection}
                showRoots={showRoots}
                showWater={showIrrigation}
                weatherRain={weatherEffects && currentPoint.rainMm > 3}
                weatherCloudy={weatherEffects && appliedOverrides.cloudCoverPct > 65}
                windSpeedKmh={weatherEffects ? appliedOverrides.windSpeedKmh : 5}
                timeOfDay={timeOfDay}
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
                      onClick={() => {
                        if (isGuestUser) {
                          setGuestPromptVisible(true);
                          return;
                        }
                        setIsPlaying((p) => !p);
                      }}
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

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-semibold text-[#D4A373]">
                      {currentPoint.date} · {currentPoint.stage} (Day {currentPoint.day}/{series.length - 1})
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

                {/* Growth-Stage Time-to-Harvest Matrix (Every Growth Stage) */}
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

            {/* Floating Environmental Control Panel OR Telemetry */}
            <aside className="space-y-5 lg:col-span-4">
              {showEnvControls && (
                <section className="agro-glass-dark rounded-[28px] p-5 text-xs">
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                      Environmental Controls
                    </h2>
                    <span className="rounded-full bg-[#D4A373]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#D4A373]">
                      What-If Overrides
                    </span>
                  </div>

                  <fieldset disabled={isGuestUser} className="contents">
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label>
                      <span className="text-[#9EB8AA]">Water Supply ({overrides.waterSupplyMm} mm)</span>
                      <input
                        type="range"
                        min={0}
                        max={120}
                        value={overrides.waterSupplyMm}
                        onChange={(e) => setOverrides((p) => ({ ...p, waterSupplyMm: Number(e.target.value) }))}
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Temp Offset ({overrides.tempOffsetC > 0 ? `+${overrides.tempOffsetC}` : overrides.tempOffsetC}°C)</span>
                      <input
                        type="range"
                        min={-5}
                        max={6}
                        step={0.5}
                        value={overrides.tempOffsetC}
                        onChange={(e) => setOverrides((p) => ({ ...p, tempOffsetC: Number(e.target.value) }))}
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Rain Multiplier ({overrides.rainMultiplier}x)</span>
                      <input
                        type="range"
                        min={0}
                        max={2.5}
                        step={0.1}
                        value={overrides.rainMultiplier}
                        onChange={(e) => setOverrides((p) => ({ ...p, rainMultiplier: Number(e.target.value) }))}
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Initial Moisture ({overrides.initialSoilMoisturePct}%)</span>
                      <input
                        type="range"
                        min={15}
                        max={95}
                        value={overrides.initialSoilMoisturePct}
                        onChange={(e) =>
                          setOverrides((p) => ({ ...p, initialSoilMoisturePct: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Wind ({Math.round(overrides.windSpeedKmh)} km/h)</span>
                      <input
                        type="range"
                        min={0}
                        max={45}
                        value={overrides.windSpeedKmh}
                        onChange={(e) => setOverrides((p) => ({ ...p, windSpeedKmh: Number(e.target.value) }))}
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Cloud Cover ({overrides.cloudCoverPct}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={overrides.cloudCoverPct}
                        onChange={(e) => setOverrides((p) => ({ ...p, cloudCoverPct: Number(e.target.value) }))}
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Fertility Stress ({overrides.fertilityStressPct}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        value={overrides.fertilityStressPct}
                        onChange={(e) =>
                          setOverrides((p) => ({ ...p, fertilityStressPct: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-[#D4A373]"
                      />
                    </label>
                    <label>
                      <span className="text-[#9EB8AA]">Frequency</span>
                      <select
                        value={overrides.irrigationFrequency}
                        onChange={(e) =>
                          setOverrides((p) => ({
                            ...p,
                            irrigationFrequency: e.target.value as IrrigationFrequency,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2 py-1"
                      >
                        <option value="daily">Daily</option>
                        <option value="every_3_days">Every 3d</option>
                        <option value="weekly">Weekly</option>
                        <option value="rainfed_only">Rainfed</option>
                      </select>
                    </label>
                  </div>
                  </fieldset>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isGuestUser) {
                          setGuestPromptVisible(true);
                          return;
                        }
                        setAppliedOverrides(overrides);
                        setMode('what_if');
                      }}
                      className="rounded-full bg-[#D4A373] px-4 py-1.5 font-bold text-[#14251B] cursor-pointer"
                    >
                      Apply Scenario
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isGuestUser) {
                          setGuestPromptVisible(true);
                          return;
                        }
                        setOverrides(baselineOverrides);
                        setAppliedOverrides(baselineOverrides);
                      }}
                      className="rounded-full border border-[#FEFAE0]/20 px-3 py-1.5 font-semibold cursor-pointer"
                    >
                      Reset Baseline
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOverrides(baselineOverrides);
                        setAppliedOverrides(baselineOverrides);
                        setMode('real_weather');
                      }}
                      className="rounded-full border border-[#3E8E63] px-3 py-1.5 font-semibold text-[#9EB8AA] cursor-pointer"
                    >
                      Restore Actual Weather
                    </button>
                  </div>
                </section>
              )}

              <section className="agro-glass-dark rounded-[28px] p-5">
                <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                  Daily Root-Zone Outputs
                </h2>
                <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                  {[
                    { label: 'Growth Stage', value: currentPoint.stage },
                    { label: 'Cumulative GDD', value: `${currentPoint.gddCumulative} °C·d` },
                    { label: 'Canopy Coverage', value: `${currentPoint.canopyPct}%` },
                    { label: 'Root Depth', value: `${currentPoint.rootDepthCm} cm` },
                    { label: 'Biomass (Model)', value: `${currentPoint.biomassKgHa} kg/ha` },
                    { label: 'Soil Moisture', value: `${currentPoint.soilMoisturePct}%` },
                    { label: 'Evapotranspiration', value: `${currentPoint.etMm} mm/d` },
                    { label: 'Water Stress', value: `${(currentPoint.waterStressIndex * 100).toFixed(0)}%` },
                    { label: 'Drainage Loss', value: `${currentPoint.drainageMm} mm` },
                    {
                      label: 'Time to Harvest',
                      value:
                        currentPoint.daysToHarvest === 0
                          ? 'Harvest Ready (0d)'
                          : `${currentPoint.daysToHarvest} days (${(currentPoint.daysToHarvest / 7).toFixed(1)} wks)`,
                    },
                    { label: 'Est. Harvest Date', value: currentPoint.estimatedHarvestDate },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl bg-[#161E1B]/85 p-2.5 border border-[#FEFAE0]/10">
                      <dt className="text-[10px] text-[#9EB8AA]">{item.label}</dt>
                      <dd className="mt-0.5 font-manrope font-bold text-[#FEFAE0]">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </aside>
          </div>

          {/* Highlighted Harvest Yield Forecast synchronized with Simulation Sliders */}
          <div className="mt-6">
            <YieldSpotlightCard
              farm={activeFarm}
              estimate={simulatedYieldEstimate}
              actionTo="/yield"
              actionLabel="Compare With ML Yield Model"
            />
          </div>

          {/* SECTION 23: SIMULATION ANALYTICS CHARTS */}
          <section className="agro-glass-dark mt-6 rounded-[30px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4A373]">
                  Simulation Analytics (Water Balance & Crop Progression — Demo Model)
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
              <div className="h-60 rounded-2xl bg-[#17201D]/78 p-4 border border-[#FEFAE0]/10">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Canopy (%) & Biomass (kg/ha)</p>
                <ResponsiveContainer width="100%" height="88%">
                  <AreaChart data={series}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="day" stroke="#A3B18A" fontSize={10} />
                    <YAxis stroke="#A3B18A" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                    <Area type="monotone" dataKey="canopyPct" name="Canopy %" stroke="#A3B18A" fill="#588157" fillOpacity={0.35} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="h-60 rounded-2xl bg-[#17201D]/78 p-4 border border-[#FEFAE0]/10">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Root-Zone Moisture (%) & Stress</p>
                <ResponsiveContainer width="100%" height="88%">
                  <LineChart data={series}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="day" stroke="#A3B18A" fontSize={10} />
                    <YAxis stroke="#A3B18A" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line type="monotone" dataKey="soilMoisturePct" name="Moisture %" stroke="#D4A373" dot={false} />
                    <Line type="monotone" dataKey="waterStressIndex" name="Stress (0-1)" stroke="#F87171" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="h-60 rounded-2xl bg-[#17201D]/78 p-4 border border-[#FEFAE0]/10">
                <p className="mb-2 text-xs font-semibold text-[#D4A373]">Rainfall vs Irrigation vs ET₀ (mm)</p>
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
