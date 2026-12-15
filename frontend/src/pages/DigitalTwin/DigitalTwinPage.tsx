import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  FileText,
  Flag,
  FlaskConical,
  HeartPulse,
  Layers,
  MapPin,
  Maximize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sprout,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
} from 'lucide-react';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { CultivationRoadmapSection } from '@/components/digitalTwin/CultivationRoadmapSection';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { DashboardFarmScene } from '@/components/three/DashboardFarmScene';
import {
  computeFarmSolarLighting,
  describeWmoCode,
  estimateSoilMoistureFromOpenMeteo,
  fetchHistoricalSeasonWeather,
  formatFarmLocalTime,
  useOpenMeteo,
  type OpenMeteoDay,
} from '@/hooks/useOpenMeteo';
import { farmService, reportService, simulationService, yieldService } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type {
  CultivationActivityItem,
  SimulationOutputs,
  YieldPredictionResponse,
  YieldRecommendationItem,
} from '@/types/agrotwin';
import {
  buildPreviewCultivationRoadmap,
  buildPreviewRecommendations,
  computeAgronomicYieldEstimate,
  computeRecommendedIrrigationPerEventMm,
  CROP_VARIETIES,
  irrigationVolumeLiters,
  runDailyWaterBalanceModel,
  SOIL_HYDRAULIC_DEFAULTS,
  type DailyWeatherLookupItem,
  type EnvironmentalOverrides,
} from '@/utils/cropScience';

type SimulationMode = 'real_weather' | 'historical_replay' | 'growth_timeline';

interface UnifiedDailyPoint {
  day: number;
  date: string;
  stage: string;
  detailedStage: string;
  developmentPct: number;
  daysToHarvest: number;
  estimatedHarvestDate: string;
  totalCycleDays: number;
  gddCum: number;
  canopyPct: number;
  lai: number;
  plantHeightM: number;
  rootDepthCm: number;
  biomassKgHa: number;
  referenceBiomassKgHa?: number;
  soilMoisturePct: number;
  soilTempC?: number | null;
  et0Mm: number;
  etcMm: number;
  rainMm: number;
  infiltrationMm: number;
  irrigationMm: number;
  drainageMm: number;
  runoffMm: number;
  availableWaterMm?: number | null;
  waterStressIdx: number;
  tempStressIdx: number;
  heatStressIdx: number;
  coldStressIdx: number;
  aerationStressIdx: number;
  fertilityStressIdx: number;
  senescencePct: number;
  dailyYieldTHa: number;
  cropFailed: boolean;
  failureReason?: string | null;
  tMaxC: number;
  tMinC: number;
  weatherSource: string;
}

function windDirectionCompass(deg?: number | null): string {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${dirs[idx]} ${Math.round(deg)}°`;
}

function formatClockOnly(iso?: string | null): string {
  if (!iso) return 'Unavailable';
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : iso.slice(0, 16);
}

function conditionBadgeClass(condition: string): string {
  if (condition.includes('Critical') || condition.includes('Severe')) {
    return 'border-rose-400/50 bg-rose-950/60 text-rose-200';
  }
  if (condition.includes('Moderate')) {
    return 'border-amber-400/50 bg-amber-950/55 text-amber-200';
  }
  if (condition.includes('Mild')) {
    return 'border-yellow-400/40 bg-yellow-950/45 text-yellow-200';
  }
  return 'border-[#52B788]/50 bg-[#1B3A2C]/85 text-[#95D5B2]';
}

export const DigitalTwinPage: React.FC = () => {
  const { farms, activeFarmId, setActiveFarmId, addOrUpdateFarm, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);

  const viewportWrapperRef = useRef<HTMLDivElement>(null);

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const weatherQuery = useOpenMeteo(
    activeFarm.location.latitude,
    activeFarm.location.longitude,
  );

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
    activeFarm.waterSupplyMm ?? 45,
  );
  const [appliedWaterSupplyMm, setAppliedWaterSupplyMm] = useState<number>(
    activeFarm.waterSupplyMm ?? 45,
  );
  const [effectiveDayIdx, setEffectiveDayIdx] = useState<number>(1);
  const [waterDrawerOpen, setWaterDrawerOpen] = useState(false);
  const [isApplyingWater, setIsApplyingWater] = useState(false);
  const [waterStatusMsg, setWaterStatusMsg] = useState<string | null>(null);
  const [waterErrorMsg, setWaterErrorMsg] = useState<string | null>(null);

  const [backendSim, setBackendSim] = useState<SimulationOutputs | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [mlPrediction, setMlPrediction] = useState<YieldPredictionResponse | null>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [localCompletedIds, setLocalCompletedIds] = useState<string[]>(() => {
    const raw = (activeFarm.scientificParams as Record<string, unknown> | undefined)
      ?.completed_activities;
    return Array.isArray(raw) ? raw.map(String) : [];
  });
  const [weatherExpanded, setWeatherExpanded] = useState(false);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  const [reportStatus, setReportStatus] = useState<{ url?: string; msg?: string } | null>(null);
  const [reportBusy, setReportBusy] = useState(false);

  const [historicalDays, setHistoricalDays] = useState<OpenMeteoDay[] | null>(null);
  const [histError, setHistError] = useState<string | null>(null);

  const [dayIndex, setDayIndex] = useState(40);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [showSoilSection, setShowSoilSection] = useState(false);
  const [showRoots, setShowRoots] = useState(true);
  const [showIrrigation, setShowIrrigation] = useState(true);
  const [weatherEffects, setWeatherEffects] = useState(true);
  const [lightingMode, setLightingMode] = useState<'auto' | 'day' | 'golden' | 'night'>('auto');

  useEffect(() => {
    const farmWater = activeFarm.waterSupplyMm ?? 45;
    setWaterSupplyInputMm(farmWater);
    setAppliedWaterSupplyMm(farmWater);
    setEffectiveDayIdx(1);
    setWaterStatusMsg(null);
    setWaterErrorMsg(null);
    setBackendSim(null);
    setMlPrediction(null);
    setReportStatus(null);
    const done = (activeFarm.scientificParams as Record<string, unknown> | undefined)
      ?.completed_activities;
    setLocalCompletedIds(Array.isArray(done) ? done.map(String) : []);
  }, [activeFarm.id]);

  // Run backend AquaCrop/FAO-56 engine automatically for authenticated saved farms
  useEffect(() => {
    if (isGuestUser || activeFarm.isDemonstration || mode === 'historical_replay') return;
    let cancelled = false;
    setSimLoading(true);
    void simulationService
      .run(activeFarm.id)
      .then((res) => {
        if (!cancelled) setBackendSim(res);
      })
      .catch(() => {
        // Preview water-balance model still executes seamlessly from live Open-Meteo data
      })
      .finally(() => {
        if (!cancelled) setSimLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFarm.id, activeFarm.isDemonstration, isGuestUser, mode]);

  // Historical Archive weather from sowing date (up to T-2d) or Historical Replay year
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
          setHistError('Historical Archive request unavailable for this coordinate/date span.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, activeFarm.sowingDate, activeFarm.location.latitude, activeFarm.location.longitude]);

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

  const previewOverrides: EnvironmentalOverrides = useMemo(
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
      fertilityStressPct:
        activeFarm.fertilizerApplication === 'none'
          ? 28
          : activeFarm.fertilizerApplication === 'organic'
            ? 8
            : 0,
      drainageRate:
        activeFarm.scientificParams?.drainageClass ??
        (activeFarm.soilType === 'clay' ? 'poor' : 'well'),
      groundwaterDepthM: activeFarm.scientificParams?.groundwaterDepthM ?? 3.5,
      effectiveDayIndex: effectiveDayIdx,
      baselineWaterSupplyMm: activeFarm.waterSupplyMm ?? appliedWaterSupplyMm,
    }),
    [appliedWaterSupplyMm, activeFarm, initialMoistureForSim, weatherQuery.data, effectiveDayIdx],
  );

  const previewSeries = useMemo(
    () =>
      runDailyWaterBalanceModel(
        activeFarm,
        previewOverrides,
        activeTempBase,
        activeRainBase,
        weatherQuery.data?.daily[0]?.et0Mm ?? 4.2,
        mode === 'historical_replay' ? undefined : dailyWeatherByDate,
      ),
    [
      activeFarm,
      previewOverrides,
      activeTempBase,
      activeRainBase,
      weatherQuery.data,
      mode,
      dailyWeatherByDate,
    ],
  );

  // Reference potential baseline for preview mode
  const previewRefSeries = useMemo(
    () =>
      runDailyWaterBalanceModel(
        {
          ...activeFarm,
          irrigationMethod: activeFarm.irrigationMethod === 'rainfed' ? 'drip' : activeFarm.irrigationMethod,
          fertilizerApplication: 'balanced_npk',
        },
        {
          ...previewOverrides,
          waterSupplyMm: activeFarm.cropType === 'rice' ? 95 : 55,
          irrigationFrequency: 'every_3_days',
          initialSoilMoisturePct: 68,
          fertilityStressPct: 0,
          drainageRate: 'well',
        },
        24,
        3.5,
        3.9,
      ),
    [activeFarm, previewOverrides],
  );

  const usingBackend = Boolean(backendSim?.timeline && backendSim.timeline.length > 0 && mode !== 'historical_replay');

  // Unified Daily Scientific Timeline (Backend source of truth when available, preview mirror otherwise)
  const timeline: UnifiedDailyPoint[] = useMemo(() => {
    if (usingBackend && backendSim?.timeline) {
      const refBiomass = backendSim.referenceBiomassSeries ?? [];
      return backendSim.timeline.map((row, idx) => ({
        day: row.day,
        date: row.date,
        stage: (row.detailedStage || row.stage).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        detailedStage: row.detailedStage || row.stage,
        developmentPct: row.developmentPct ?? Math.round((row.day / Math.max(1, backendSim.timeline!.length)) * 100),
        daysToHarvest: row.daysToHarvest,
        estimatedHarvestDate: row.estimatedHarvestDate,
        totalCycleDays: backendSim.cycleDays ?? backendSim.timeline!.length,
        gddCum: row.gddCum,
        canopyPct: row.canopyCoverPct,
        lai: row.lai,
        plantHeightM: row.plantHeightM,
        rootDepthCm: Math.round(row.rootDepthM * 100),
        biomassKgHa: Math.round(row.biomassTHa * 1000),
        referenceBiomassKgHa:
          refBiomass[idx] !== undefined ? Math.round(refBiomass[idx] * 1000) : undefined,
        soilMoisturePct: row.soilMoisturePct,
        soilTempC: row.soilTempC,
        et0Mm: row.et0Mm,
        etcMm: row.etcMm,
        rainMm: row.rainMm,
        infiltrationMm: row.infiltrationMm ?? row.rainMm,
        irrigationMm: row.irrigationMm,
        drainageMm: row.drainageMm ?? 0,
        runoffMm: row.runoffMm ?? 0,
        availableWaterMm: row.availableWaterMm,
        waterStressIdx: row.waterStressIdx,
        tempStressIdx: row.tempStressIdx ?? 0,
        heatStressIdx: row.heatStressIdx ?? 0,
        coldStressIdx: row.coldStressIdx ?? 0,
        aerationStressIdx: row.aerationStressIdx ?? 0,
        fertilityStressIdx: row.fertilityStressIdx ?? 0,
        senescencePct: row.senescencePct ?? 0,
        dailyYieldTHa: row.dailyYieldEstimateTHa ?? 0,
        cropFailed: Boolean(row.cropFailed),
        failureReason: backendSim.failureReason,
        tMaxC: row.tMaxC ?? activeTempBase + 4,
        tMinC: row.tMinC ?? activeTempBase - 4,
        weatherSource: row.weatherSource ?? 'seasonal_climate_assumption',
      }));
    }

    return previewSeries.map((p, idx) => ({
      day: p.day,
      date: p.date,
      stage: p.stage,
      detailedStage: p.stage.toLowerCase().replace(/\s+/g, '_'),
      developmentPct: p.developmentPct,
      daysToHarvest: p.daysToHarvest,
      estimatedHarvestDate: p.estimatedHarvestDate,
      totalCycleDays: p.totalCycleDays,
      gddCum: p.gddCumulative,
      canopyPct: p.canopyPct,
      lai: p.lai,
      plantHeightM: p.plantHeightM,
      rootDepthCm: p.rootDepthCm,
      biomassKgHa: p.biomassKgHa,
      referenceBiomassKgHa: previewRefSeries[idx]?.biomassKgHa,
      soilMoisturePct: p.soilMoisturePct,
      soilTempC: Number((((p.tMaxC + p.tMinC) * 0.5) * 0.85 + 3).toFixed(1)),
      et0Mm: Number((p.etMm * 0.95).toFixed(2)),
      etcMm: p.etMm,
      rainMm: p.rainMm,
      infiltrationMm: p.infiltrationMm,
      irrigationMm: p.irrigationMm,
      drainageMm: p.drainageMm,
      runoffMm: p.runoffMm,
      availableWaterMm: Number((p.soilMoisturePct * 1.4).toFixed(1)),
      waterStressIdx: p.waterStressIndex,
      tempStressIdx: p.tempStressIndex,
      heatStressIdx: p.heatStressIndex,
      coldStressIdx: p.coldStressIndex,
      aerationStressIdx: p.aerationStressIndex,
      fertilityStressIdx: activeFarm.fertilizerApplication === 'none' ? 0.34 : 0,
      senescencePct: p.senescencePct,
      dailyYieldTHa: p.dailyYieldEstimateTHa,
      cropFailed: p.cropFailed,
      failureReason: p.failureReason,
      tMaxC: p.tMaxC,
      tMinC: p.tMinC,
      weatherSource: p.weatherSource,
    }));
  }, [usingBackend, backendSim, previewSeries, previewRefSeries, activeTempBase, activeFarm.fertilizerApplication]);

  // Default timeline position to current DAS
  useEffect(() => {
    if (!activeFarm.sowingDate || timeline.length === 0) return;
    const sownMs = new Date(activeFarm.sowingDate).getTime();
    const diffDays = Math.floor((Date.now() - sownMs) / 86400000);
    if (diffDays >= 0 && diffDays < timeline.length) {
      setDayIndex(diffDays);
    } else {
      setDayIndex(Math.min(Math.round(timeline.length * 0.45), timeline.length - 1));
    }
  }, [activeFarm.id, activeFarm.sowingDate, timeline.length]);

  const clampedDay = Math.min(Math.max(dayIndex, 0), Math.max(0, timeline.length - 1));
  const currentPoint = timeline[clampedDay] ?? timeline[0];

  // Unified Yield Summary Metrics (from backend when synced, or preview mirror otherwise)
  const previewYieldEst = useMemo(
    () => computeAgronomicYieldEstimate(activeFarm, previewSeries, activeTempBase),
    [activeFarm, previewSeries, activeTempBase],
  );
  const previewRefYieldEst = useMemo(
    () => computeAgronomicYieldEstimate(activeFarm, previewRefSeries, 24),
    [activeFarm, previewRefSeries],
  );

  const yieldSummary = useMemo(() => {
    const hectares = Math.max(0.01, activeFarm.landArea.hectares || 1);
    if (usingBackend && backendSim) {
      const yTHa = backendSim.estimatedYieldTonnesPerHa ?? Number((backendSim.simulatedYieldKgPerHa / 1000).toFixed(2));
      const refTHa = backendSim.referencePotentialYieldTHa ?? null;
      const lossTHa = backendSim.yieldReductionTHa ?? (refTHa !== null ? Number(Math.max(refTHa - yTHa, 0).toFixed(2)) : null);
      const lossPct = backendSim.yieldLossPct ?? (refTHa && refTHa > 0 && lossTHa !== null ? Number(((lossTHa / refTHa) * 100).toFixed(1)) : null);
      return {
        yieldTHa: yTHa,
        yieldKgHa: Math.round(backendSim.simulatedYieldKgPerHa),
        yieldPerAcreT: backendSim.estimatedYieldPerAcre ?? Number((yTHa * 0.404686).toFixed(2)),
        totalTonnes: backendSim.estimatedTotalTonnes ?? Number((yTHa * hectares).toFixed(2)),
        referenceTHa: refTHa,
        lossTHa,
        lossPct,
        harvestDate: backendSim.estimatedHarvestDate,
        condition: backendSim.cropCondition ?? 'Healthy',
        cropFailed: Boolean(backendSim.cropFailed),
        failureReason: backendSim.failureReason,
        failureRisk: backendSim.failureRisk ?? 'Low',
        limitingFactors: backendSim.limitingFactors ?? [],
        totalRainMm: backendSim.totalRainMm ?? timeline.reduce((s, r) => s + r.rainMm, 0),
        totalIrrigMm: backendSim.totalEffectiveIrrigationMm ?? timeline.reduce((s, r) => s + r.irrigationMm, 0),
        totalEtcMm: backendSim.totalEtcMm ?? timeline.reduce((s, r) => s + r.etcMm, 0),
        finalBiomassTHa: backendSim.finalBiomassTHa ?? (timeline[timeline.length - 1]?.biomassKgHa ?? 0) / 1000,
        harvestIndex: backendSim.harvestIndex ?? 0.48,
        meanWaterStress: backendSim.meanWaterStressIdx ?? 0,
        meanHeatStress: backendSim.meanHeatStressIdx ?? 0,
        meanColdStress: backendSim.meanColdStressIdx ?? 0,
        meanAerationStress: backendSim.meanAerationStressIdx ?? 0,
        fertilityStress: backendSim.fertilityStressIdx ?? 0,
        recommendedMm: backendSim.recommendedIrrigationMm ?? computeRecommendedIrrigationPerEventMm(activeFarm, previewSeries),
      };
    }

    const yTHa = previewYieldEst.estimatedYieldTonnesPerHa;
    const refTHa = previewRefYieldEst.estimatedYieldTonnesPerHa;
    const lossTHa = Number(Math.max(refTHa - yTHa, 0).toFixed(2));
    const lossPct = refTHa > 0 ? Number(((lossTHa / refTHa) * 100).toFixed(1)) : null;
    const maxWaterS = timeline.reduce((s, r) => s + r.waterStressIdx, 0) / Math.max(timeline.length, 1);
    const maxHeatS = timeline.reduce((s, r) => s + r.heatStressIdx, 0) / Math.max(timeline.length, 1);
    const maxColdS = timeline.reduce((s, r) => s + r.coldStressIdx, 0) / Math.max(timeline.length, 1);
    const maxAerS = timeline.reduce((s, r) => s + r.aerationStressIdx, 0) / Math.max(timeline.length, 1);
    const comb = Math.max(maxWaterS, maxHeatS, maxColdS, maxAerS);
    const failed = Boolean(timeline[timeline.length - 1]?.cropFailed);
    const cond = failed
      ? 'Critical condition'
      : comb >= 0.52
        ? 'Severe stress'
        : comb >= 0.3
          ? 'Moderate stress'
          : comb >= 0.12
            ? 'Mild stress'
            : 'Healthy';
    const factors: string[] = [];
    if (failed && timeline[timeline.length - 1]?.failureReason) factors.push(timeline[timeline.length - 1]!.failureReason!);
    if (maxWaterS > 0.18) factors.push(`Water stress across season (${(maxWaterS * 100).toFixed(0)}% avg)`);
    if (maxAerS > 0.14) factors.push('Root-zone waterlogging / poor aeration');
    if (maxHeatS > 0.12) factors.push('Elevated canopy heat stress');
    if (maxColdS > 0.12) factors.push('Low-temperature delay / cold injury');
    if (factors.length === 0) factors.push('No major abiotic limitations modeled');

    return {
      yieldTHa: yTHa,
      yieldKgHa: previewYieldEst.estimatedYieldKgPerHa,
      yieldPerAcreT: Number((yTHa * 0.404686).toFixed(2)),
      totalTonnes: previewYieldEst.estimatedTotalProductionTonnes,
      referenceTHa: refTHa,
      lossTHa,
      lossPct,
      harvestDate: previewYieldEst.estimatedHarvestDate,
      condition: cond,
      cropFailed: failed,
      failureReason: timeline[timeline.length - 1]?.failureReason,
      failureRisk: failed ? 'Critical / Failed' : comb >= 0.42 ? 'High' : comb >= 0.2 ? 'Moderate' : 'Low',
      limitingFactors: factors,
      totalRainMm: Number(timeline.reduce((s, r) => s + r.rainMm, 0).toFixed(1)),
      totalIrrigMm: Number(timeline.reduce((s, r) => s + r.irrigationMm, 0).toFixed(1)),
      totalEtcMm: Number(timeline.reduce((s, r) => s + r.etcMm, 0).toFixed(1)),
      finalBiomassTHa: Number(((timeline[timeline.length - 1]?.biomassKgHa ?? 0) / 1000).toFixed(2)),
      harvestIndex: previewYieldEst.harvestIndex,
      meanWaterStress: Number(maxWaterS.toFixed(2)),
      meanHeatStress: Number(maxHeatS.toFixed(2)),
      meanColdStress: Number(maxColdS.toFixed(2)),
      meanAerationStress: Number(maxAerS.toFixed(2)),
      fertilityStress: activeFarm.fertilizerApplication === 'none' ? 0.34 : 0,
      recommendedMm: computeRecommendedIrrigationPerEventMm(activeFarm, previewSeries),
    };
  }, [activeFarm, usingBackend, backendSim, timeline, previewSeries, previewYieldEst, previewRefYieldEst]);

  // Cultivation Roadmap & Yield Recommendations (from backend when available, mirrored fallback for demo/guest)
  const roadmapItems: CultivationActivityItem[] = useMemo(() => {
    const raw =
      usingBackend && backendSim?.roadmap && backendSim.roadmap.length > 0
        ? backendSim.roadmap
        : buildPreviewCultivationRoadmap(activeFarm, previewSeries, localCompletedIds);
    return raw.map((item) => {
      const done = localCompletedIds.includes(item.id) || item.completed;
      return {
        ...item,
        completed: done,
        status: done ? 'Completed' : item.status,
      };
    });
  }, [usingBackend, backendSim?.roadmap, activeFarm, previewSeries, localCompletedIds]);

  const recommendations: YieldRecommendationItem[] = useMemo(() => {
    if (usingBackend && backendSim?.recommendations && backendSim.recommendations.length > 0) {
      return backendSim.recommendations;
    }
    return buildPreviewRecommendations(activeFarm, previewSeries, previewYieldEst);
  }, [usingBackend, backendSim?.recommendations, activeFarm, previewSeries, previewYieldEst]);

  const stageMilestones = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ stage: string; day: number; date: string; daysToHarvest: number; gdd: number }> = [];
    for (const pt of timeline) {
      if (!seen.has(pt.stage)) {
        seen.add(pt.stage);
        out.push({
          stage: pt.stage,
          day: pt.day,
          date: pt.date,
          daysToHarvest: pt.daysToHarvest,
          gdd: pt.gddCum,
        });
      }
    }
    return out;
  }, [timeline]);

  const currentMilestoneIdx = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < stageMilestones.length; i++) {
      if (stageMilestones[i].day <= clampedDay) idx = i;
    }
    return idx;
  }, [stageMilestones, clampedDay]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setDayIndex((prev) => {
        if (prev >= timeline.length - 1) {
          setIsPlaying(false);
          return timeline.length - 1;
        }
        return Math.min(timeline.length - 1, prev + speed);
      });
    }, 300);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, timeline.length]);

  const matchedOpenMeteoDay = useMemo(() => {
    const allDays = [
      ...(weatherQuery.data?.historicalPast14Days ?? []),
      ...(weatherQuery.data?.daily ?? []),
    ];
    return allDays.find((d) => d.date === currentPoint?.date);
  }, [weatherQuery.data, currentPoint?.date]);

  const effectiveSceneRainMm =
    currentPoint?.weatherSource === 'seasonal_climate_assumption' ||
    currentPoint?.weatherSource === 'seasonal_expectation'
      ? currentPoint.rainMm
      : (matchedOpenMeteoDay?.precipitationMm ?? weatherQuery.data?.current.precipitationMm ?? currentPoint?.rainMm ?? 0);

  const effectiveSceneWindKmh =
    matchedOpenMeteoDay?.windMaxKmh ?? weatherQuery.data?.current.windSpeedKmh ?? 10;
  const effectiveSceneWindDeg = weatherQuery.data?.current.windDirectionDeg ?? 220;
  const effectiveSceneCloudPct = weatherQuery.data?.current.cloudCoverPct ?? 20;
  const effectiveSceneTempC =
    matchedOpenMeteoDay
      ? (matchedOpenMeteoDay.tempMaxC + matchedOpenMeteoDay.tempMinC) / 2
      : currentPoint
        ? (currentPoint.tMaxC + currentPoint.tMinC) * 0.5
        : (weatherQuery.data?.current.temperatureC ?? 25);

  const cropVarietySpec = useMemo(
    () =>
      CROP_VARIETIES[activeFarm.cropType].find((v) => v.label === activeFarm.cropVariety) ??
      CROP_VARIETIES[activeFarm.cropType][0],
    [activeFarm.cropType, activeFarm.cropVariety],
  );
  const maxCropHeightM =
    activeFarm.cropType === 'maize' ? 2.35 : activeFarm.cropType === 'rice' ? 1.15 : 1.05;

  const handleApplyWaterSupply = async (persistAsFarmDefault = false) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const cleanMm = Math.max(0, Math.min(2000, Number(waterSupplyInputMm) || 0));
    const effectiveFromDay = persistAsFarmDefault ? 1 : Math.max(1, clampedDay + 1);
    setWaterSupplyInputMm(cleanMm);
    setAppliedWaterSupplyMm(cleanMm);
    setEffectiveDayIdx(effectiveFromDay);
    setWaterErrorMsg(null);
    setWaterStatusMsg(null);
    setIsApplyingWater(true);

    if (persistAsFarmDefault) {
      addOrUpdateFarm({
        ...activeFarm,
        waterSupplyMm: cleanMm,
        updatedAt: new Date().toISOString(),
      });
    }

    if (!activeFarm.isDemonstration) {
      try {
        const res = await simulationService.run(activeFarm.id, {
          waterSupplyMm: cleanMm,
          effectiveDayIndex: effectiveFromDay,
          persistWaterSupply: persistAsFarmDefault,
        });
        setBackendSim(res);
        setWaterStatusMsg(
          persistAsFarmDefault
            ? `Saved ${cleanMm} mm (${irrigationVolumeLiters(cleanMm, activeFarm.landArea.hectares).toLocaleString()} L) as farm irrigation setting and recalculated season.`
            : `Applied ${cleanMm} mm from Day ${effectiveFromDay} (${currentPoint?.date}); historical stress before Day ${effectiveFromDay} preserved.`,
        );
      } catch (err) {
        setWaterStatusMsg(
          `Updated local water balance from Day ${effectiveFromDay} to ${cleanMm} mm.`,
        );
        if (err instanceof Error && err.message) setWaterErrorMsg(err.message);
      } finally {
        setIsApplyingWater(false);
      }
    } else {
      setIsApplyingWater(false);
      setWaterStatusMsg(
        `Applied ${cleanMm} mm (${irrigationVolumeLiters(cleanMm, activeFarm.landArea.hectares).toLocaleString()} L) from Day ${effectiveFromDay} in active simulation.`,
      );
    }
  };

  const handleToggleActivity = async (item: CultivationActivityItem) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const nextDone = !item.completed;
    const nextList = nextDone
      ? Array.from(new Set([...localCompletedIds, item.id]))
      : localCompletedIds.filter((x) => x !== item.id);
    setLocalCompletedIds(nextList);

    if (!activeFarm.isDemonstration) {
      try {
        await farmService.toggleActivityCompletion(activeFarm.id, item.id, nextDone);
      } catch {
        // Optimistic state retained
      }
    }
  };

  const handleRunMlPrediction = async () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    setMlLoading(true);
    try {
      const pred = activeFarm.isDemonstration
        ? await yieldService.predictPreview(activeFarm, 'random_forest')
        : await yieldService.predict(activeFarm.id, 'random_forest');
      setMlPrediction(pred);
    } catch {
      // Leave ML section gracefully explaining unavailability
    } finally {
      setMlLoading(false);
    }
  };

  const handleGeneratePdfReport = async () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    if (activeFarm.isDemonstration) {
      setReportStatus({ msg: 'Create or select a saved farm in Farm Inputs to generate a persistent PDF report.' });
      return;
    }
    setReportBusy(true);
    setReportStatus(null);
    try {
      const res = await reportService.generate(activeFarm.id, 'en');
      setReportStatus({
        url: reportService.downloadUrl(res.id),
        msg: 'PDF scientific harvest report generated and ready to download.',
      });
    } catch (err) {
      setReportStatus({
        msg: err instanceof Error ? err.message : 'Unable to generate PDF report right now.',
      });
    } finally {
      setReportBusy(false);
    }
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

  const soilHydraulics =
    SOIL_HYDRAULIC_DEFAULTS[activeFarm.soilType] ?? SOIL_HYDRAULIC_DEFAULTS.loamy;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
        alt="Digital Twin Studio agricultural horizon"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.56) 0%, rgba(14, 19, 17, 0.48) 38%, rgba(9, 12, 11, 0.94) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1560px] px-3 pt-3 pb-20 sm:px-6 lg:pl-20 lg:pr-6">
          {(isGuestUser || guestPromptVisible) && (
            <div className="mb-3">
              <GuestRestrictionPrompt featureName="Interactive Simulation Controls, Activity Logging & Report Export" />
            </div>
          )}

          {histError && mode === 'historical_replay' && (
            <p className="mb-2 text-xs text-amber-300">{histError}</p>
          )}

          {/* SECTION 1: FULL-SCREEN INTERACTIVE 3D FARM SIMULATION */}
          <section
            ref={viewportWrapperRef}
            className="relative w-full overflow-hidden rounded-[28px] border border-[#FEFAE0]/15 bg-[#0B110F] shadow-2xl"
          >
            <DashboardFarmScene
              crop={activeFarm.cropType}
              soilType={activeFarm.soilType}
              irrigationMethod={activeFarm.irrigationMethod}
              landShape={activeFarm.landShape}
              hectares={activeFarm.landArea.hectares}
              dimensions={activeFarm.dimensions}
              polygon={activeFarm.polygon}
              latitude={activeFarm.location.latitude}
              longitude={activeFarm.location.longitude}
              elevationMeters={weatherQuery.data?.elevationMeters ?? activeFarm.location.elevationMeters}
              humidityPct={weatherCur?.humidityPct}
              growthProgress={
                currentPoint ? Math.max(0.05, currentPoint.developmentPct / 100) : 0.45
              }
              soilMoisturePct={currentPoint?.soilMoisturePct}
              stressLevel={currentPoint?.waterStressIdx ?? 0}
              aerationStressLevel={currentPoint?.aerationStressIdx ?? 0}
              senescencePct={currentPoint?.senescencePct ?? 0}
              plantHeightFactor={
                currentPoint ? currentPoint.plantHeightM / maxCropHeightM : undefined
              }
              cropFailed={currentPoint?.cropFailed ?? false}
              temperatureC={effectiveSceneTempC}
              pondedDepthMm={
                activeFarm.cropType === 'rice' && activeFarm.irrigationMethod === 'flood'
                  ? Math.max(12, Math.min(85, (currentPoint?.irrigationMm ?? 0) + (currentPoint?.rainMm ?? 0) * 0.8))
                  : (currentPoint?.rainMm ?? 0) > 28
                    ? (currentPoint.rainMm - 24) * 0.6
                    : 0
              }
              showSoilSection={showSoilSection}
              onSoilSectionChange={setShowSoilSection}
              showRoots={showRoots}
              showWater={showIrrigation}
              weatherRain={weatherEffects && effectiveSceneRainMm > 0.6}
              rainIntensityMm={weatherEffects ? effectiveSceneRainMm : 0}
              weatherCloudy={weatherEffects && effectiveSceneCloudPct > 60}
              cloudCoverPct={weatherEffects ? effectiveSceneCloudPct : 10}
              windSpeedKmh={weatherEffects ? effectiveSceneWindKmh : 4}
              windDirectionDeg={effectiveSceneWindDeg}
              irrigationActive={(currentPoint?.irrigationMm ?? 0) > 0}
              lightingState={locationSolarState}
              heightClass="h-[calc(100vh-145px)] min-h-[520px] max-h-[820px]"
            />

            {/* Minimal Floating HUD: Top-Left Farm Switcher, Compact Weather Pill & Collapsible Water Control */}
            <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100%-175px)] flex-col items-start gap-2">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[#FEFAE0]/15 bg-[#121917]/85 px-3 py-2 text-xs backdrop-blur-md">
                <select
                  aria-label="Select farm parcel"
                  value={activeFarm.id}
                  onChange={(e) => setActiveFarmId(e.target.value)}
                  className="rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1 text-xs font-semibold text-[#FEFAE0]"
                >
                  {farms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.cropType})
                    </option>
                  ))}
                </select>

                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#9EB8AA]">
                  <MapPin className="h-3 w-3 text-[#D4A373]" />
                  {activeFarm.location.label.split(',')[0]}
                </span>

                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${conditionBadgeClass(yieldSummary.condition)}`}>
                  {yieldSummary.cropFailed ? 'Crop Failed' : yieldSummary.condition}
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/15 bg-[#0F1413]/85 px-2.5 py-0.5 text-[11px] text-[#FEFAE0]">
                  {weatherCur
                    ? `${weatherCur.temperatureC.toFixed(1)}°C · ${describeWmoCode(weatherCur.weatherCode)}`
                    : 'Loading weather...'}
                  <span className="hidden md:inline text-[#9EB8AA]">
                    · {formatFarmLocalTime(weatherQuery.data?.timezone ?? activeFarm.location.timezone)}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => setMode((m) => (m === 'real_weather' ? 'historical_replay' : 'real_weather'))}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    mode === 'historical_replay'
                      ? 'bg-[#2F7A57] text-[#FEFAE0]'
                      : 'border border-[#FEFAE0]/15 bg-[#0F1413]/85 text-[#9EB8AA]'
                  }`}
                >
                  {mode === 'historical_replay' ? 'Archive Replay' : 'Live Season'}
                </button>

                <button
                  type="button"
                  onClick={() => setWaterDrawerOpen((p) => !p)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer ${
                    waterDrawerOpen
                      ? 'bg-[#D4A373] text-[#14251B]'
                      : 'border border-[#75DCFA]/40 bg-[#14272D]/85 text-[#9BE0F0]'
                  }`}
                >
                  <Droplets className="h-3 w-3" />
                  Water Supply ({appliedWaterSupplyMm} mm)
                </button>
              </div>

              {/* Small Collapsible Floating Panel: WATER SUPPLY ONLY */}
              {waterDrawerOpen && (
                <div className="pointer-events-auto w-80 max-w-[92vw] rounded-2xl border border-[#D4A373]/40 bg-[#111815]/95 p-4 text-xs shadow-2xl backdrop-blur-md">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#FEFAE0] flex items-center gap-1.5">
                      <Droplets className="h-3.5 w-3.5 text-[#75DCFA]" /> Water Supply Only
                    </span>
                    <span className="text-[10px] text-[#9EB8AA] capitalize">
                      {activeFarm.irrigationMethod.replace(/_/g, ' ')} ·{' '}
                      {activeFarm.irrigationFrequency.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <fieldset disabled={isGuestUser} className="mt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9EB8AA]">Supply Dose (mm):</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={2000}
                          value={waterSupplyInputMm}
                          onChange={(e) => setWaterSupplyInputMm(Number(e.target.value))}
                          aria-label="Water supply numeric mm"
                          className="w-20 rounded-lg border border-[#D4A373]/40 bg-[#0F1413] px-2 py-1 text-right font-bold text-[#FEFAE0]"
                        />
                        <span className="text-[11px] text-[#9EB8AA]">mm</span>
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={300}
                      step={5}
                      value={Math.min(300, waterSupplyInputMm)}
                      onChange={(e) => setWaterSupplyInputMm(Number(e.target.value))}
                      aria-label="Water supply slider"
                      className="w-full accent-[#D4A373] cursor-pointer"
                    />

                    <div className="flex items-center justify-between text-[11px] text-[#9EB8AA]">
                      <span>
                        Volume: <strong className="text-[#FEFAE0]">{totalVolLiters.toLocaleString()} L</strong> ({totalVolCubicMeters} m³)
                      </span>
                      {yieldSummary.recommendedMm > 0 && (
                        <button
                          type="button"
                          onClick={() => setWaterSupplyInputMm(yieldSummary.recommendedMm)}
                          className="text-[#74C69D] hover:underline cursor-pointer"
                        >
                          Rec: {yieldSummary.recommendedMm} mm
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isApplyingWater}
                        onClick={() => void handleApplyWaterSupply(false)}
                        className="rounded-full bg-[#D4A373] px-3.5 py-1.5 text-[11px] font-bold text-[#14251B] disabled:opacity-60 cursor-pointer"
                      >
                        {isApplyingWater ? 'Calculating...' : 'Apply Water Supply'}
                      </button>
                      {!activeFarm.isDemonstration && (
                        <button
                          type="button"
                          disabled={isApplyingWater}
                          onClick={() => void handleApplyWaterSupply(true)}
                          className="rounded-full border border-[#52B788]/45 px-3 py-1.5 text-[11px] font-semibold text-[#95D5B2] cursor-pointer"
                        >
                          Save Default
                        </button>
                      )}
                    </div>
                  </fieldset>

                  {waterStatusMsg && (
                    <p className="mt-2 rounded-lg bg-[#162720] px-2.5 py-1.5 text-[10px] text-[#B7E4C7]">
                      {waterStatusMsg}
                    </p>
                  )}
                  {waterErrorMsg && <p className="mt-1 text-[10px] text-amber-300">{waterErrorMsg}</p>}
                </div>
              )}
            </div>

            {/* Minimal Floating Bottom Layer Controls inside Viewport */}
            <div className="pointer-events-auto absolute bottom-11 left-3 z-20 flex flex-wrap items-center gap-1.5 rounded-full border border-[#FEFAE0]/15 bg-[#121917]/85 px-2.5 py-1.5 text-[11px] backdrop-blur-md">
              <button
                type="button"
                onClick={() => setShowSoilSection((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                  showSoilSection ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'text-[#FEFAE0]/70'
                }`}
              >
                <Layers className="h-3 w-3" /> Soil
              </button>
              <button
                type="button"
                onClick={() => setShowRoots((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                  showRoots ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'text-[#FEFAE0]/70'
                }`}
              >
                <Sprout className="h-3 w-3" /> Roots
              </button>
              <button
                type="button"
                onClick={() => setShowIrrigation((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                  showIrrigation ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'text-[#FEFAE0]/70'
                }`}
              >
                Water
              </button>
              <button
                type="button"
                onClick={() => setWeatherEffects((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                  weatherEffects ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/70'
                }`}
              >
                <CloudRain className="h-3 w-3" /> Weather Fx
              </button>
              <span className="text-[#FEFAE0]/20">|</span>
              <button
                type="button"
                onClick={() => setLightingMode('auto')}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold cursor-pointer ${
                  lightingMode === 'auto' ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'text-[#FEFAE0]/70'
                }`}
              >
                <Sunrise className="h-3 w-3" /> Auto ({locationSolarState.phase})
              </button>
              {(
                [
                  { id: 'day', icon: Sun },
                  { id: 'golden', icon: Sunset },
                  { id: 'night', icon: Moon },
                ] as const
              ).map((l) => {
                const Icon = l.icon;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLightingMode(l.id)}
                    aria-label={`Set ${l.id} lighting`}
                    className={`rounded-full p-1 cursor-pointer ${
                      lightingMode === l.id ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/65'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 2: COMPLETE SOWING-TO-HARVEST TIMELINE & PLAYBACK */}
          <section className="agro-glass-dark mt-4 rounded-[26px] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Playback Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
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
                  onClick={() => {
                    setIsPlaying(false);
                    setDayIndex((d) => Math.max(0, d - 1));
                  }}
                  aria-label="Previous day"
                  className="rounded-full border border-[#FEFAE0]/20 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[#23312C] cursor-pointer"
                >
                  -1d
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    const prev = stageMilestones[Math.max(0, currentMilestoneIdx - 1)];
                    if (prev) setDayIndex(prev.day);
                  }}
                  aria-label="Previous growth stage"
                  className="inline-flex items-center gap-0.5 rounded-full border border-[#FEFAE0]/20 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[#23312C] cursor-pointer"
                >
                  <ChevronLeft className="h-3 w-3" /> Prev Stage
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-1.5 text-xs font-bold text-[#14251B] cursor-pointer"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {isPlaying ? 'Pause' : 'Play Season'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    const next = stageMilestones[Math.min(stageMilestones.length - 1, currentMilestoneIdx + 1)];
                    if (next) setDayIndex(next.day);
                  }}
                  aria-label="Next growth stage"
                  className="inline-flex items-center gap-0.5 rounded-full border border-[#FEFAE0]/20 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[#23312C] cursor-pointer"
                >
                  Next Stage <ChevronRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setDayIndex((d) => Math.min(timeline.length - 1, d + 1));
                  }}
                  aria-label="Next day"
                  className="rounded-full border border-[#FEFAE0]/20 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[#23312C] cursor-pointer"
                >
                  +1d
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setDayIndex(Math.max(0, timeline.length - 1));
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D4A373]/45 px-3 py-1.5 text-[11px] font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                >
                  <Flag className="h-3 w-3" /> Jump to Harvest
                </button>
              </div>

              {/* Date Picker, Speed & Fullscreen */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/20 bg-[#151D1A] px-3 py-1">
                  <Calendar className="h-3 w-3 text-[#D4A373]" />
                  <input
                    type="date"
                    value={currentPoint?.date ?? activeFarm.sowingDate}
                    min={timeline[0]?.date}
                    max={timeline[timeline.length - 1]?.date}
                    onChange={(e) => {
                      const idx = timeline.findIndex((p) => p.date === e.target.value);
                      if (idx >= 0) {
                        setIsPlaying(false);
                        setDayIndex(idx);
                      }
                    }}
                    className="bg-transparent text-[11px] text-[#FEFAE0] focus:outline-none"
                  />
                </label>

                <div className="flex gap-1">
                  {([1, 2, 4] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        speed === sp ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#151D1A] text-[#9EB8AA]'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void viewportWrapperRef.current?.requestFullscreen?.()}
                  aria-label="Fullscreen 3D Simulation"
                  className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 px-2.5 py-1 text-[11px] hover:bg-[#23312C] cursor-pointer"
                >
                  <Maximize2 className="h-3 w-3 text-[#D4A373]" /> Fullscreen
                </button>
              </div>
            </div>

            {/* Key Dates & Development Strip */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7 text-xs">
              {[
                { label: 'Sowing Date', value: activeFarm.sowingDate },
                { label: 'Current Sim Date', value: currentPoint?.date ?? '—' },
                { label: 'Days After Sowing', value: `DAS ${currentPoint?.day ?? 0}` },
                { label: 'Current Stage', value: currentPoint?.stage ?? '—' },
                { label: 'Development', value: `${currentPoint?.developmentPct ?? 0}%` },
                { label: 'Est. Harvest Date', value: yieldSummary.harvestDate || '—' },
                {
                  label: 'Remaining to Harvest',
                  value:
                    currentPoint?.cropFailed
                      ? 'Crop Failed'
                      : currentPoint?.daysToHarvest === 0
                        ? 'Harvest Ready (0d)'
                        : `${currentPoint?.daysToHarvest ?? 0}d left`,
                },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-[#FEFAE0]/10 bg-[#151D1A]/85 px-3 py-2">
                  <span className="text-[10px] text-[#9EB8AA]">{stat.label}</span>
                  <p className="mt-0.5 font-manrope font-bold text-[#FEFAE0]">{stat.value}</p>
                </div>
              ))}
            </div>

            {/* Timeline Scrubber */}
            <input
              type="range"
              min={0}
              max={Math.max(0, timeline.length - 1)}
              value={clampedDay}
              onChange={(e) => setDayIndex(Number(e.target.value))}
              aria-label="Sowing to harvest simulation timeline"
              className="mt-3 w-full accent-[#D4A373] cursor-pointer"
            />

            {/* Crop-Specific Stage Markers */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {stageMilestones.map((st) => {
                const isCurrent = st.stage === currentPoint?.stage;
                return (
                  <button
                    key={st.stage}
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setDayIndex(st.day);
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-[#D4A373] bg-[#D4A373]/20 text-[#FEFAE0]'
                        : 'border-[#FEFAE0]/10 bg-[#17201D]/82 text-[#FEFAE0]/80 hover:border-[#A3B18A]/45'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#D4A373]">
                      {st.stage}
                    </p>
                    <p className="text-[11px] font-semibold">
                      Day {st.day} · {st.gdd} GDD
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 3: HIGHLIGHTED ESTIMATED HARVEST YIELD & PRODUCTION */}
          <section className="agro-glass-forest mt-6 rounded-[32px] border border-[#D4A373]/40 p-6 sm:p-8 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/45 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4A373]">
                  <Award className="h-3.5 w-3.5" />
                  Scientific Yield Intelligence ({usingBackend ? 'AquaCrop / FAO-56 Backend' : 'FAO-56 Location Model'})
                </span>
                <h2 className="font-serif-editorial mt-2 text-2xl sm:text-3xl text-[#FEFAE0]">
                  Estimated Harvest Yield & Total Production
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full border px-3 py-1 font-bold ${conditionBadgeClass(yieldSummary.condition)}`}>
                  {yieldSummary.condition}
                </span>
                <span className="rounded-full border border-[#FEFAE0]/20 bg-[#121917] px-3 py-1 font-semibold text-[#9EB8AA]">
                  Failure Risk: <strong className="text-[#FEFAE0]">{yieldSummary.failureRisk}</strong>
                </span>
                {simLoading && <span className="text-[11px] text-[#D4A373]">Syncing scientific backend...</span>}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Primary Giant Typography Hero Card */}
              <div className="rounded-3xl border border-[#D4A373]/40 bg-[#101815]/90 p-6 lg:col-span-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#9EB8AA]">
                  Simulated Harvest Yield ({activeFarm.cropType})
                </p>
                <div className="mt-2 flex items-baseline gap-2.5">
                  <span className="font-serif-editorial text-5xl sm:text-6xl font-bold text-[#FEFAE0]">
                    {yieldSummary.yieldTHa.toFixed(2)}
                  </span>
                  <span className="text-lg font-bold text-[#D4A373]">t/ha</span>
                </div>
                <p className="mt-1.5 text-sm text-[#9EB8AA]">
                  {yieldSummary.yieldKgHa.toLocaleString()} kg/ha ·{' '}
                  <strong className="text-[#FEFAE0]">{yieldSummary.yieldPerAcreT} t/acre</strong>
                </p>

                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#FEFAE0]/10 pt-4 text-xs">
                  <div>
                    <span className="text-[#9EB8AA]">Total Expected Production ({activeFarm.landArea.hectares} ha)</span>
                    <p className="mt-0.5 text-2xl font-bold text-[#74C69D]">
                      {yieldSummary.totalTonnes.toFixed(2)} tonnes
                    </p>
                  </div>
                  <div>
                    <span className="text-[#9EB8AA]">Estimated Harvest Date</span>
                    <p className="mt-0.5 text-lg font-bold text-[#FEFAE0]">
                      {yieldSummary.harvestDate || '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Reference Potential & Yield Gap */}
              <div className="rounded-3xl border border-[#FEFAE0]/15 bg-[#121B17]/90 p-6 lg:col-span-4 space-y-4">
                <h3 className="font-serif-editorial text-xl text-[#FEFAE0]">
                  Reference Benchmark & Yield Impact
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-2xl border border-[#FEFAE0]/10 bg-[#0D1311] p-3">
                    <span className="text-[#9EB8AA]">Reference Potential</span>
                    <p className="mt-1 text-xl font-bold text-[#FEFAE0]">
                      {yieldSummary.referenceTHa !== null ? `${yieldSummary.referenceTHa.toFixed(2)} t/ha` : 'Unavailable'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#FEFAE0]/10 bg-[#0D1311] p-3">
                    <span className="text-[#9EB8AA]">Estimated Yield Loss</span>
                    <p className="mt-1 text-xl font-bold text-amber-300">
                      {yieldSummary.lossTHa !== null && yieldSummary.lossPct !== null
                        ? `-${yieldSummary.lossTHa.toFixed(2)} t/ha (${yieldSummary.lossPct}%)`
                        : 'Unavailable'}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4A373]">
                    Main Yield-Limiting Factors
                  </p>
                  <ul className="mt-2 space-y-1.5 text-xs text-[#FEFAE0]/90">
                    {yieldSummary.limitingFactors.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D4A373]" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Distinct ML vs Scientific Simulation Card (Never Averaged) */}
              <div className="rounded-3xl border border-[#FEFAE0]/15 bg-[#111917]/90 p-6 lg:col-span-3 flex flex-col justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9EB8AA]">
                    ML Model vs Simulation (Distinct)
                  </span>
                  <h3 className="font-serif-editorial mt-1 text-lg text-[#FEFAE0]">
                    Random Forest / XGBoost
                  </h3>
                  {mlPrediction ? (
                    <div className="mt-3 rounded-2xl border border-[#52B788]/40 bg-[#162720] p-3 text-xs">
                      <span className="text-[#9EB8AA]">ML Predicted ({mlPrediction.modelName.replace('_', ' ')})</span>
                      <p className="mt-0.5 text-xl font-bold text-[#95D5B2]">
                        {(mlPrediction.estimatedYieldKgPerHa / 1000).toFixed(2)} t/ha
                      </p>
                      <p className="text-[10px] text-[#9EB8AA]">
                        Model v{mlPrediction.modelVersion} (trained dataset features)
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] leading-relaxed text-[#9EB8AA]">
                      Statistical ML predictions (Random Forest / XGBoost) are kept strictly separate
                      from dynamic mechanistic simulation outputs and never averaged.
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRunMlPrediction()}
                    disabled={mlLoading}
                    className="rounded-full border border-[#D4A373]/45 px-3 py-1.5 text-[11px] font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                  >
                    {mlLoading ? 'Running ML...' : 'Run Separate ML Prediction'}
                  </button>
                  <Link
                    to="/yield"
                    className="rounded-full bg-[#1C2A24] px-3 py-1.5 text-[11px] font-semibold text-[#FEFAE0] hover:bg-[#263830]"
                  >
                    Open Yield Intelligence
                  </Link>
                </div>
              </div>
            </div>

            <p className="mt-4 text-[11px] text-[#9EB8AA]">
              Disclaimer: Values above are simulated scientific estimates based on modeled soil-crop-weather
              interactions, not guaranteed physical harvest quantities.
            </p>
          </section>

          {/* SECTION 4: CROP HEALTH & YIELD LIMITATION SUMMARY */}
          <section className="agro-glass-dark mt-6 rounded-[28px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HeartPulse className="h-5 w-5 text-[#D4A373]" />
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  Crop Health & Stress Breakdown
                </h2>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${conditionBadgeClass(yieldSummary.condition)}`}>
                {yieldSummary.condition} · Stage: {currentPoint?.stage}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8 text-xs">
              {[
                { label: 'Water Stress', val: `${((currentPoint?.waterStressIdx ?? 0) * 100).toFixed(0)}%`, avg: `Season ${(yieldSummary.meanWaterStress * 100).toFixed(0)}%` },
                { label: 'Heat Stress', val: `${((currentPoint?.heatStressIdx ?? 0) * 100).toFixed(0)}%`, avg: `Season ${(yieldSummary.meanHeatStress * 100).toFixed(0)}%` },
                { label: 'Cold Stress', val: `${((currentPoint?.coldStressIdx ?? 0) * 100).toFixed(0)}%`, avg: `Season ${(yieldSummary.meanColdStress * 100).toFixed(0)}%` },
                { label: 'Aeration Stress', val: `${((currentPoint?.aerationStressIdx ?? 0) * 100).toFixed(0)}%`, avg: `Season ${(yieldSummary.meanAerationStress * 100).toFixed(0)}%` },
                { label: 'Fertility Stress', val: `${((currentPoint?.fertilityStressIdx ?? 0) * 100).toFixed(0)}%`, avg: activeFarm.fertilizerApplication.replace(/_/g, ' ') },
                { label: 'Biomass Today', val: `${((currentPoint?.biomassKgHa ?? 0) / 1000).toFixed(2)} t/ha`, avg: `Final ${yieldSummary.finalBiomassTHa} t/ha` },
                { label: 'Root-Zone Water', val: currentPoint?.availableWaterMm !== undefined && currentPoint?.availableWaterMm !== null ? `${currentPoint.availableWaterMm} mm` : `${currentPoint?.soilMoisturePct}%`, avg: `Root ${currentPoint?.rootDepthCm} cm` },
                { label: 'Failure Risk', val: yieldSummary.failureRisk, avg: yieldSummary.cropFailed ? 'Failed' : 'Active Stand' },
              ].map((m) => (
                <div key={m.label} className="rounded-2xl border border-[#FEFAE0]/10 bg-[#151D1A]/85 p-3">
                  <span className="text-[10px] text-[#9EB8AA]">{m.label}</span>
                  <p className="mt-1 text-base font-bold text-[#FEFAE0]">{m.val}</p>
                  <p className="mt-0.5 text-[10px] text-[#9EB8AA] truncate">{m.avg}</p>
                </div>
              ))}
            </div>
          </section>

          {/* SECTION 5: YOUR CULTIVATION ROADMAP */}
          <CultivationRoadmapSection
            activities={roadmapItems}
            farm={activeFarm}
            onToggleComplete={(act) => void handleToggleActivity(act)}
          />

          {/* SECTION 6: HOW TO ACHIEVE BETTER YIELD */}
          <section className="agro-glass-dark mt-6 rounded-[28px] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#74C69D]">
                  SIMULATION-BACKED DECISION SUPPORT
                </p>
                <h2 className="font-serif-editorial mt-1 text-2xl sm:text-3xl text-[#FEFAE0]">
                  HOW TO ACHIEVE BETTER YIELD
                </h2>
              </div>
              <TrendingUp className="h-6 w-6 text-[#D4A373]" />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-2xl border border-[#FEFAE0]/15 bg-[#141D1A]/90 p-5 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        rec.priority === 'High'
                          ? 'bg-rose-950/80 text-rose-200 border border-rose-400/50'
                          : rec.priority === 'Medium'
                            ? 'bg-amber-950/70 text-amber-200 border border-amber-400/40'
                            : 'bg-[#1B3A2C] text-[#95D5B2] border border-[#52B788]/40'
                      }`}
                    >
                      {rec.priority} Priority
                    </span>
                    {rec.potential_gain_t_ha !== null && rec.potential_gain_t_ha !== undefined && (
                      <span className="rounded-full bg-[#1B3A2C] px-2.5 py-0.5 text-[10px] font-bold text-[#74C69D]">
                        Comparison Run Gain: +{rec.potential_gain_t_ha.toFixed(2)} t/ha
                      </span>
                    )}
                  </div>
                  <h3 className="font-manrope text-sm font-bold text-[#FEFAE0]">{rec.problem}</h3>
                  <p className="text-[#B7E4C7]"><strong>Recommended Action:</strong> {rec.action}</p>
                  <p className="text-[#9EB8AA]"><strong>Timing:</strong> {rec.timing}</p>
                  <p className="text-[#9EB8AA]"><strong>Reason:</strong> {rec.reason}</p>
                  <p className="text-[#9EB8AA]"><strong>Expected Benefit:</strong> {rec.expected_benefit}</p>
                  <p className="pt-1 text-[10px] text-[#9EB8AA]/80">Source: {rec.source_reference}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-[#9EB8AA]">
              Potential gains are reported only when verified by a counterfactual model simulation; results support agronomic planning and are not guaranteed.
            </p>
          </section>

          {/* SECTION 7: COMPACT AUTOMATIC ENVIRONMENTAL INFORMATION */}
          <section className="agro-glass-dark mt-6 rounded-[28px] p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setWeatherExpanded((p) => !p)}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                  Automatic Location Weather & Atmospheric Details (Read-Only)
                </h2>
                <ChevronDown className={`h-4 w-4 text-[#D4A373] transition-transform ${weatherExpanded ? 'rotate-180' : ''}`} />
              </button>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#9EB8AA]">
                  Source: {weatherQuery.data?.dataSource ?? 'Open-Meteo'} · {weatherAvailability}
                </span>
                <button
                  type="button"
                  onClick={() => void weatherQuery.refetch()}
                  disabled={weatherQuery.isFetching}
                  className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 bg-[#151D1A] px-3 py-1 text-[11px] font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${weatherQuery.isFetching ? 'animate-spin' : ''}`} />
                  Refresh Weather
                </button>
              </div>
            </div>

            {weatherExpanded && (
              <div className="mt-4 space-y-3 border-t border-[#FEFAE0]/10 pt-4">
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                  {[
                    { label: 'Temperature (Cur / Min / Max)', value: weatherCur ? `${weatherCur.temperatureC.toFixed(1)}° (${weatherCur.tMinC ?? '—'}..${weatherCur.tMaxC ?? '—'}°C)` : 'Unavailable' },
                    { label: 'Humidity', value: weatherCur ? `${Math.round(weatherCur.humidityPct)}%` : 'Unavailable' },
                    { label: 'Rainfall / Prob', value: weatherCur ? `${weatherCur.precipitationMm} mm (${weatherCur.precipProbabilityPct ?? '—'}%)` : 'Unavailable' },
                    { label: 'Wind Speed & Dir', value: weatherCur ? `${weatherCur.windSpeedKmh} km/h ${windDirectionCompass(weatherCur.windDirectionDeg)}` : 'Unavailable' },
                    { label: 'Cloud Cover', value: weatherCur ? `${Math.round(weatherCur.cloudCoverPct)}%` : 'Unavailable' },
                    { label: 'Solar Radiation', value: weatherCur ? `${weatherCur.solarRadiationWm2} W/m²` : 'Unavailable' },
                    { label: 'Soil Temp (Est.)', value: weatherCur?.soilTemperatureC !== null && weatherCur?.soilTemperatureC !== undefined ? `${weatherCur.soilTemperatureC}°C (0–6cm)` : 'Unavailable' },
                    { label: 'Weather Soil Moisture (Est.)', value: weatherCur?.soilMoistureEstimatePct !== null && weatherCur?.soilMoistureEstimatePct !== undefined ? `${weatherCur.soilMoistureEstimatePct}% (Not Probe)` : 'Unavailable' },
                    { label: 'Simulated Root-Zone Moisture', value: `${currentPoint?.soilMoisturePct ?? 0}% (Model)` },
                    { label: 'Reference ET₀', value: weatherCur?.et0Mm !== null && weatherCur?.et0Mm !== undefined ? `${weatherCur.et0Mm} mm/d` : 'Unavailable' },
                    { label: 'Sunrise / Sunset', value: `${formatClockOnly(weatherCur?.sunrise)} / ${formatClockOnly(weatherCur?.sunset)}` },
                    { label: 'Last Updated', value: weatherQuery.data?.lastUpdatedIso ? new Date(weatherQuery.data.lastUpdatedIso).toLocaleTimeString() : 'Unavailable' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-[#FEFAE0]/10 bg-[#151D1A]/85 p-2.5">
                      <dt className="text-[10px] text-[#9EB8AA]">{item.label}</dt>
                      <dd className="mt-0.5 font-semibold text-[#FEFAE0]">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>

          {/* SECTION 8: HIGHLIGHTED OUTPUT & DETAILS SUMMARY */}
          <section className="mt-6 rounded-[30px] border border-[#95D5B2]/70 bg-gradient-to-br from-[#ECF7F0] via-[#E1F3E8] to-[#D4EDE0] p-6 sm:p-7 text-xs text-[#14251B] shadow-xl">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2D6A4F]">
                  SIMULATION OUTPUT &amp; HARVEST SUMMARY ({currentPoint?.date})
                </p>
                <h2 className="font-serif-editorial mt-1 text-2xl sm:text-3xl text-[#14251B]">
                  {activeFarm.cropType.toUpperCase()} · {activeFarm.landArea.hectares} ha — Key Field Output
                </h2>
                <p className="mt-1 text-xs text-[#2D6A4F]">
                  {timeline.length}d cycle ({activeFarm.sowingDate} → {yieldSummary.harvestDate || '—'}) · Outcome:{' '}
                  <strong>{yieldSummary.cropFailed ? 'Crop Failure Risk' : yieldSummary.condition}</strong>
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleApplyWaterSupply(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#1B4332] px-4 py-2 font-semibold text-[#FEFAE0] hover:bg-[#143326] cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5 text-[#95D5B2]" />
                  Save Simulation State
                </button>
                <button
                  type="button"
                  disabled={reportBusy}
                  onClick={() => void handleGeneratePdfReport()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2D6A4F] px-4 py-2 font-bold text-[#FEFAE0] hover:bg-[#245640] disabled:opacity-60 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {reportBusy ? 'Generating PDF...' : 'Generate PDF Report'}
                </button>
                <Link
                  to="/scenario-lab"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#2D6A4F]/40 bg-[#C7E9D5] px-4 py-2 font-semibold text-[#14251B] hover:bg-[#B7E4C7]"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-[#1B4332]" />
                  Compare in Scenario Lab
                </Link>
              </div>
            </div>

            {reportStatus && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#52B788]/60 bg-[#D8F3DC] px-4 py-2.5 text-xs text-[#14251B]">
                <span className="font-medium">{reportStatus.msg}</span>
                {reportStatus.url && (
                  <a
                    href={reportStatus.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-[#1B4332] underline"
                  >
                    Download Tabular PDF Report
                  </a>
                )}
              </div>
            )}

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: 'Final Yield Estimate',
                  value: `${yieldSummary.yieldTHa.toFixed(2)} t/ha`,
                  sub: `Total: ${yieldSummary.totalTonnes.toFixed(2)} t`,
                },
                {
                  label: 'Reference & Yield Gap',
                  value: yieldSummary.referenceTHa !== null ? `${yieldSummary.referenceTHa.toFixed(2)} t/ha` : '—',
                  sub:
                    yieldSummary.lossTHa !== null
                      ? `-${yieldSummary.lossTHa.toFixed(2)} t/ha (${yieldSummary.lossPct}%)`
                      : 'On target',
                },
                {
                  label: 'Harvest Date',
                  value: yieldSummary.harvestDate || '—',
                  sub: `${timeline.length} growing days`,
                },
                {
                  label: 'Season Water Balance',
                  value: `${yieldSummary.totalEtcMm} mm ETc`,
                  sub: `Rain ${yieldSummary.totalRainMm} · Irrig ${yieldSummary.totalIrrigMm} mm`,
                },
                {
                  label: 'Root-Zone & Stage',
                  value: `${currentPoint?.soilMoisturePct ?? 0}% moisture`,
                  sub: `${currentPoint?.stage ?? '—'} · Root ${currentPoint?.rootDepthCm ?? 0} cm`,
                },
                {
                  label: 'Field Checklist',
                  value: `${roadmapItems.filter((r) => r.completed).length} / ${roadmapItems.length} done`,
                  sub: `Biomass ${yieldSummary.finalBiomassTHa} t/ha`,
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border border-[#74C69D]/55 bg-[#F5FBF7]/90 p-3.5 shadow-sm"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#2D6A4F]">
                    {card.label}
                  </span>
                  <p className="mt-1 text-base font-bold text-[#14251B]">{card.value}</p>
                  <p className="mt-0.5 text-[10px] text-[#407056]">{card.sub}</p>
                </div>
              ))}
            </div>

            {yieldSummary.cropFailed && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-100/90 p-4 text-rose-950">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
                <div>
                  <p className="font-bold">Modeled Crop Failure Outcome</p>
                  <p className="mt-0.5">{yieldSummary.failureReason || 'Unsuitable environmental conditions prevented successful harvest.'}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setAdvancedExpanded((p) => !p)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#52B788]/50 bg-[#D8F3DC] px-3.5 py-1.5 text-[11px] font-bold text-[#1B4332] hover:bg-[#C7E9D5] cursor-pointer"
            >
              {advancedExpanded ? 'Hide' : 'Show'} Root-Zone &amp; Variety Details ({currentPoint?.date})
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advancedExpanded ? 'rotate-180' : ''}`} />
            </button>

            {advancedExpanded && (
              <dl className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#74C69D]/40 pt-3 sm:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: 'Cumulative GDD', value: `${currentPoint?.gddCum ?? 0} °C·d` },
                  { label: 'Canopy Cover / LAI', value: `${currentPoint?.canopyPct ?? 0}% (${currentPoint?.lai ?? 0})` },
                  { label: 'Daily Biomass', value: `${currentPoint?.biomassKgHa ?? 0} kg/ha` },
                  { label: 'ET₀ / ETc', value: `${currentPoint?.et0Mm ?? 0} / ${currentPoint?.etcMm ?? 0} mm/d` },
                  { label: 'Water Stress', value: `${((currentPoint?.waterStressIdx ?? 0) * 100).toFixed(0)}%` },
                  { label: 'Heat / Cold Stress', value: `${((currentPoint?.heatStressIdx ?? 0) * 100).toFixed(0)}% / ${((currentPoint?.coldStressIdx ?? 0) * 100).toFixed(0)}%` },
                  { label: 'Variety (Tbase)', value: `${cropVarietySpec.label} (${cropVarietySpec.baseTempC}°C)` },
                  { label: 'FC / WP Soil', value: `${soilHydraulics.fieldCapacityPct}% / ${soilHydraulics.wiltingPointPct}%` },
                  { label: 'Harvest Index (HI)', value: `${yieldSummary.harvestIndex}` },
                ].map((row) => (
                  <div key={row.label} className="rounded-xl border border-[#95D5B2]/50 bg-[#F7FCF9] p-2.5">
                    <dt className="text-[10px] font-medium text-[#2D6A4F]">{row.label}</dt>
                    <dd className="mt-0.5 font-bold text-[#14251B]">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};
