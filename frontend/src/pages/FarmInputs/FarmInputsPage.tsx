import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { GlobalLocationPicker } from '@/components/forms/GlobalLocationPicker';
import { DashboardFarmScene } from '@/components/three/DashboardFarmScene';
import {
  describeWmoCode,
  estimateSoilMoistureFromOpenMeteo,
  useOpenMeteo,
} from '@/hooks/useOpenMeteo';
import { farmService } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type {
  AdvancedScientificParams,
  FertilizerApplication,
  GlobalLocation,
  InitialMoistureState,
  IrrigationFrequency,
  IrrigationMethod,
  LandShape,
  LandUnit,
  SoilType,
  SupportedCrop,
} from '@/types/agrotwin';
import {
  CROP_VARIETIES,
  getClimateSuitabilityNote,
  hasSelfIntersectingPolygon,
  irrigationVolumeLiters,
  LAND_UNIT_SQM,
  SOIL_HYDRAULIC_DEFAULTS,
} from '@/utils/cropScience';

const CROP_CARDS: Array<{ id: SupportedCrop; name: string; image: string; detail: string }> = [
  {
    id: 'rice',
    name: 'Rice (Paddy)',
    image: resolvePublicAsset('/assets/crop-blocks/rice-farm.webp'),
    detail: 'Supports flooded, AWD & rainfed paddy systems.',
  },
  {
    id: 'wheat',
    name: 'Wheat',
    image: resolvePublicAsset('/assets/crop-blocks/wheat-farm.webp'),
    detail: 'Calibrated for grain-fill and thermal GDD curves.',
  },
  {
    id: 'maize',
    name: 'Maize',
    image: resolvePublicAsset('/assets/crop-blocks/maize-farm.webp'),
    detail: 'Organized crop rows, raised beds & water furrows.',
  },
];

function shoelaceAreaSqMeters(pts: Array<{ x: number; y: number }>, scaleMeters = 2.4): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(sum / 2) * scaleMeters * scaleMeters;
}

export const FarmInputsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    farms,
    activeFarmId,
    draftFarm,
    setDraftFarm,
    resetDraftFarm,
    setActiveFarmLocation,
    addOrUpdateFarm,
    language,
    user,
  } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );
  const seed = Object.keys(draftFarm).length > 0 ? draftFarm : activeFarm;

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [farmName, setFarmName] = useState(
    seed.name?.replace(' (Demo)', '') || 'My Global Digital Twin Field',
  );
  const [location, setLocation] = useState<GlobalLocation>(
    seed.location ?? DEFAULT_DEMO_FARM.location,
  );

  // Sync when active farm's location is updated from Weather Forecast Map or Dashboard
  React.useEffect(() => {
    const ext = activeFarm.location;
    if (
      Math.abs(ext.latitude - location.latitude) > 0.0001 ||
      Math.abs(ext.longitude - location.longitude) > 0.0001 ||
      ext.label !== location.label
    ) {
      setLocation(ext);
    }
  }, [activeFarm.id, activeFarm.location.latitude, activeFarm.location.longitude, activeFarm.location.label]);
  const [areaValue, setAreaValue] = useState(String(seed.landArea?.value ?? 4.5));
  const [areaUnit, setAreaUnit] = useState<LandUnit>(seed.landArea?.unit ?? 'acres');
  const [landShape, setLandShape] = useState<LandShape>(seed.landShape ?? 'rectangular');
  const [lengthM, setLengthM] = useState(String(seed.dimensions?.lengthMeters ?? 150));
  const [widthM, setWidthM] = useState(String(seed.dimensions?.widthMeters ?? 121));
  const [polygonPts, setPolygonPts] = useState<Array<{ x: number; y: number }>>(
    seed.polygon ?? [
      { x: 40, y: 35 },
      { x: 245, y: 40 },
      { x: 255, y: 175 },
      { x: 48, y: 165 },
    ],
  );
  const [geoPolygon, setGeoPolygon] = useState<Array<[number, number]> | undefined>(
    seed.geoPolygon,
  );
  const [drawnBoundarySqM, setDrawnBoundarySqM] = useState<number | null>(null);

  // Step 2: Crop & Sowing
  const [cropType, setCropType] = useState<SupportedCrop>(seed.cropType ?? 'wheat');
  const [cropVariety, setCropVariety] = useState<string>(
    seed.cropVariety ?? CROP_VARIETIES[seed.cropType ?? 'wheat'][0].label,
  );
  const [sowingDate, setSowingDate] = useState(seed.sowingDate ?? '2026-10-15');

  // Step 3: Soil & Nutrients
  const [soilType, setSoilType] = useState<SoilType>(seed.soilType ?? 'loamy');
  const [initialSoilMoisture, setInitialSoilMoisture] = useState<InitialMoistureState>(
    seed.initialSoilMoisture ?? 'moist',
  );
  const [useMeasuredMoistureOverride, setUseMeasuredMoistureOverride] = useState(false);
  const [initialMoisturePct, setInitialMoisturePct] = useState(
    String(seed.initialSoilMoisturePct ?? 58),
  );
  const [fertilizerApp, setFertilizerApp] = useState<FertilizerApplication>(
    seed.fertilizerApplication ?? 'balanced_npk',
  );
  const [optionalFertilizer, setOptionalFertilizer] = useState(
    seed.optionalFertilizer ?? '',
  );

  // Step 4: Irrigation & Water Management
  const [irrigationMethod, setIrrigationMethod] = useState<IrrigationMethod>(
    seed.irrigationMethod ?? 'drip',
  );
  const [waterSupplyUnknown, setWaterSupplyUnknown] = useState(false);
  const [waterSupplyMm, setWaterSupplyMm] = useState(String(seed.waterSupplyMm ?? 30));
  const [irrigationFrequency, setIrrigationFrequency] = useState<IrrigationFrequency>(
    seed.irrigationFrequency ?? 'every_3_days',
  );

  // Expandable Advanced Scientific Settings
  const [showAdvanced, setShowAdvanced] = useState(false);
  const soilDefault = SOIL_HYDRAULIC_DEFAULTS[soilType];
  const [sciParams, setSciParams] = useState<Partial<AdvancedScientificParams>>({
    soilDepthCm: soilDefault.soilDepthCm ?? 120,
    fieldCapacityPct: soilDefault.fieldCapacityPct ?? 31,
    wiltingPointPct: soilDefault.wiltingPointPct ?? 15,
    saturationPct: soilDefault.saturationPct ?? 46,
    hydraulicConductivityMmDay: soilDefault.hydraulicConductivityMmDay ?? 180,
    organicMatterPct: 1.8,
    soilPh: 6.7,
    nitrogenKgHa: 90,
    phosphorusKgHa: 45,
    potassiumKgHa: 45,
    plantingDensityPerSqm: cropType === 'wheat' ? 220 : cropType === 'rice' ? 35 : 7,
    rowSpacingCm: cropType === 'maize' ? 75 : 22,
    plantSpacingCm: cropType === 'maize' ? 22 : 10,
    sowingDepthCm: 4,
    groundwaterDepthM: 3.5,
    landSlopePct: 1.2,
    drainageClass: soilDefault.drainageClass ?? 'well',
    irrigationEfficiencyPct: irrigationMethod === 'drip' ? 90 : irrigationMethod === 'sprinkler' ? 78 : 55,
  });

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const weatherQuery = useOpenMeteo(location.latitude, location.longitude);

  const computedSqMeters = useMemo(() => {
    const val = Number(areaValue);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return val * LAND_UNIT_SQM[areaUnit].sqmPerUnit;
  }, [areaValue, areaUnit]);

  const computedHectares = computedSqMeters / 10000;
  const polygonSqMeters = useMemo(() => shoelaceAreaSqMeters(polygonPts), [polygonPts]);
  const selfIntersecting = useMemo(() => hasSelfIntersectingPolygon(polygonPts), [polygonPts]);

  const areaMismatchWarning = useMemo(() => {
    const refArea = drawnBoundarySqM ?? (landShape === 'irregular' ? polygonSqMeters : null);
    if (!refArea || computedSqMeters <= 0) return null;
    const diffRatio = Math.abs(refArea - computedSqMeters) / computedSqMeters;
    if (diffRatio > 0.2) {
      return `Entered area (${(computedSqMeters / 10000).toFixed(2)} ha) differs by ${(diffRatio * 100).toFixed(0)}% from drawn boundary (${(refArea / 10000).toFixed(2)} ha).`;
    }
    return null;
  }, [drawnBoundarySqM, landShape, polygonSqMeters, computedSqMeters]);

  const climateNote = useMemo(
    () =>
      getClimateSuitabilityNote(
        cropType,
        location.latitude,
        weatherQuery.data?.current.temperatureC,
      ),
    [cropType, location.latitude, weatherQuery.data?.current.temperatureC],
  );

  const autoSoilEstimate = useMemo(() => {
    const past14 = weatherQuery.data?.historicalPast14Days ?? [];
    const rain14d = past14.reduce((s, d) => s + d.precipitationMm, 0);
    const et014d = past14.reduce((s, d) => s + d.et0Mm, 0);
    return estimateSoilMoistureFromOpenMeteo(
      soilType,
      weatherQuery.data?.current?.soilMoistureVolumetricM3M3 ?? null,
      rain14d,
      et014d > 0 ? et014d : 45,
    );
  }, [
    soilType,
    weatherQuery.data?.current?.soilMoistureVolumetricM3M3,
    weatherQuery.data?.historicalPast14Days,
  ]);

  useEffect(() => {
    if (!useMeasuredMoistureOverride) {
      setInitialSoilMoisture(autoSoilEstimate.soilMoistureBand);
      setInitialMoisturePct(String(autoSoilEstimate.estimatedSoilMoisturePct));
    }
  }, [
    useMeasuredMoistureOverride,
    autoSoilEstimate.soilMoistureBand,
    autoSoilEstimate.estimatedSoilMoisturePct,
  ]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (landShape !== 'irregular') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 300);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 200);
    const nextPts = [...polygonPts, { x, y }];
    setPolygonPts(nextPts);
    if (nextPts.length >= 3) {
      const sqm = shoelaceAreaSqMeters(nextPts);
      setDrawnBoundarySqM(sqm);
      setAreaValue((sqm / LAND_UNIT_SQM[areaUnit].sqmPerUnit).toFixed(2));
    }
  };

  const handleDimensionChange = (nextL: string, nextW: string) => {
    setLengthM(nextL);
    setWidthM(nextW);
    const l = Number(nextL);
    const w = landShape === 'square' ? l : Number(nextW);
    if (l > 0 && w > 0) {
      const sqm = l * w;
      setAreaValue((sqm / LAND_UNIT_SQM[areaUnit].sqmPerUnit).toFixed(2));
    }
  };

  const validateStep = (target: 1 | 2 | 3 | 4): boolean => {
    setErrorMsg(null);
    if (target >= 1) {
      if (!farmName.trim()) {
        setErrorMsg('Please enter a farm name.');
        return false;
      }
      if (computedHectares <= 0) {
        setErrorMsg('Land area must be greater than zero.');
        return false;
      }
      if (landShape === 'irregular') {
        if (polygonPts.length < 3) {
          setErrorMsg('Draw at least 3 boundary vertices for an irregular field.');
          return false;
        }
        if (selfIntersecting) {
          setErrorMsg('Boundary polygon lines cross each other (self-intersecting). Please adjust vertices.');
          return false;
        }
      }
    }
    return true;
  };

  const buildPayload = (preserveActiveId = false) => ({
    id: preserveActiveId && activeFarm && !activeFarm.isDemonstration ? activeFarm.id : `farm-${Date.now()}`,
    name: farmName.trim(),
    location: {
      ...location,
      elevationMeters: weatherQuery.data?.elevationMeters ?? location.elevationMeters,
      timezone: weatherQuery.data?.timezone ?? location.timezone,
    },
    landArea: {
      value: Number(areaValue) || 1,
      unit: areaUnit,
      hectares: Number(computedHectares.toFixed(3)),
    },
    landShape,
    dimensions:
      landShape !== 'irregular'
        ? {
            lengthMeters: Number(lengthM) || 100,
            widthMeters: landShape === 'square' ? Number(lengthM) || 100 : Number(widthM) || 100,
          }
        : undefined,
    polygon: landShape === 'irregular' ? polygonPts : undefined,
    geoPolygon,
    cropType,
    cropVariety,
    sowingDate,
    soilType,
    irrigationMethod,
    waterSupplyMm: waterSupplyUnknown ? null : Number(waterSupplyMm) || 30,
    irrigationFrequency,
    initialSoilMoisture,
    initialSoilMoisturePct: Number(initialMoisturePct) || autoSoilEstimate.estimatedSoilMoisturePct,
    fertilizerApplication: fertilizerApp,
    optionalFertilizer: optionalFertilizer.trim() || undefined,
    scientificParams: sciParams,
    updatedAt: new Date().toISOString(),
    isDemonstration: false,
  });

  // Keep active farm & draft synchronized automatically whenever user navigates to Weather or Reports
  React.useEffect(() => {
    if (isGuestUser) return;
    const timer = window.setTimeout(() => {
      if (computedHectares > 0 && !selfIntersecting) {
        const synced = buildPayload(true);
        setDraftFarm(synced);
        addOrUpdateFarm({
          ...synced,
          id: activeFarm?.id ?? synced.id,
          isDemonstration: activeFarm?.isDemonstration ?? false,
        });
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    farmName,
    location,
    areaValue,
    areaUnit,
    landShape,
    lengthM,
    widthM,
    polygonPts,
    cropType,
    cropVariety,
    sowingDate,
    soilType,
    irrigationMethod,
    waterSupplyMm,
    waterSupplyUnknown,
    irrigationFrequency,
    initialSoilMoisture,
    initialMoisturePct,
    fertilizerApp,
    optionalFertilizer,
    sciParams,
  ]);

  const handleSaveDraft = () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    setDraftFarm(buildPayload());
    setStatusMessage('Draft saved locally with all 12 input groups.');
  };

  const handleReset = () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    resetDraftFarm();
    setStep(1);
    setStatusMessage('Inputs reset.');
    setErrorMsg(null);
  };

  const handleGenerate = async (destination: '/dashboard' | '/digital-twin' | '/weather' | '/reports') => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    if (!validateStep(4)) return;
    const localFarm = buildPayload(false);
    addOrUpdateFarm(localFarm);
    const currentUser = useAppStore.getState().user;
    if (currentUser) {
      try {
        const isExistingUuid =
          activeFarm &&
          !activeFarm.id.startsWith('demo-') &&
          !activeFarm.id.startsWith('farm-');
        const persisted = isExistingUuid
          ? await farmService.update(activeFarm.id, localFarm)
          : await farmService.create(localFarm);
        addOrUpdateFarm({ ...persisted, isDemonstration: false });
      } catch {
        // Keep local store farm active if backend session is unauthenticated or offline.
      }
    }
    resetDraftFarm();
    navigate(destination);
  };

  const supplyMmNum = waterSupplyUnknown ? 30 : Math.max(0, Number(waterSupplyMm) || 0);
  const supplyLiters = irrigationVolumeLiters(supplyMmNum, Math.max(0.01, computedHectares));

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/editorial-sustainable-field.jpg')}
        alt="Sustainable agricultural crop rows"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.56) 0%, rgba(14, 19, 17, 0.46) 50%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D4A373]">
                {t('farmInputs.eyebrow')}
              </p>
              <h1 className="font-serif-editorial mt-1 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('farmInputs.title')}
              </h1>
            </div>

            {/* 4-Step Progress Indicator */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-full agro-glass-dark px-3 py-1.5 text-xs">
              {[
                { num: 1 as const, label: t('farmInputs.step1') },
                { num: 2 as const, label: t('farmInputs.step2') },
                { num: 3 as const, label: t('farmInputs.step3') },
                { num: 4 as const, label: t('farmInputs.step4') },
              ].map((s) => (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    if (s.num < step || validateStep(step)) setStep(s.num);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                    step === s.num
                      ? 'bg-[#D4A373] text-[#14251B]'
                      : step > s.num
                        ? 'bg-[#2F7A57] text-[#FEFAE0]'
                        : 'text-[#FEFAE0]/70 hover:text-[#FEFAE0]'
                  }`}
                >
                  {step > s.num && <Check className="h-3.5 w-3.5" />}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-4">
              <GuestRestrictionPrompt featureName="Farm Inputs & Parcel Creation" />
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="mt-4 flex items-center gap-2 rounded-2xl border border-red-400/40 bg-red-950/75 px-4 py-3 text-xs text-red-100">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-300" />
              <span>{errorMsg}</span>
            </div>
          )}

          {areaMismatchWarning && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-[#D4A373]/50 bg-[#141B18]/92 px-4 py-3 text-xs text-[#D4A373]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{areaMismatchWarning}</span>
            </div>
          )}

          {statusMessage && (
            <div role="status" className="mt-4 flex items-center gap-2 rounded-2xl border border-[#3E8E63]/60 bg-[#1C2823]/88 px-4 py-3 text-xs text-[#FEFAE0]">
              <CheckCircle2 className="h-4 w-4 text-[#D4A373]" />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* LEFT: 4-Step 12-Input Form */}
            <section className="agro-glass-dark rounded-[30px] p-6 sm:p-8 lg:col-span-6">
              <fieldset disabled={isGuestUser} className="contents">
              {step === 1 && (
                <div className="space-y-5">
                  <label className="block">
                    <span className="text-xs font-semibold text-[#FEFAE0]/85">{t('farmInputs.farmName')}</span>
                    <input
                      type="text"
                      value={farmName}
                      onChange={(e) => setFarmName(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0] focus:border-[#D4A373] focus:outline-none"
                    />
                  </label>

                  {/* Input 1: Worldwide Farm Location */}
                  <div className="rounded-2xl border border-[#FEFAE0]/15 bg-[#0F1413]/55 p-4">
                    <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#D4A373]">
                      {t('farmInputs.input1Location')}
                    </p>
                    <GlobalLocationPicker
                      value={location}
                      language={language}
                      initialGeoPolygon={geoPolygon}
                      onChange={(loc) => {
                        setLocation(loc);
                        setActiveFarmLocation(loc);
                      }}
                      onMapPolygonDrawn={(coordsPoly, sqm) => {
                        setGeoPolygon(coordsPoly);
                        setLandShape('irregular');
                        setDrawnBoundarySqM(sqm);
                        setAreaValue((sqm / LAND_UNIT_SQM[areaUnit].sqmPerUnit).toFixed(2));
                      }}
                    />
                    <div className="mt-2 text-[11px] text-[#9EB8AA]">
                      {weatherQuery.data
                        ? `Open-Meteo Synced (${weatherQuery.data.timezone}): ${weatherQuery.data.current.temperatureC.toFixed(1)}°C · ${describeWmoCode(weatherQuery.data.current.weatherCode)} · Local: ${weatherQuery.data.localTimeFormatted}`
                        : 'Connecting Open-Meteo for selected coordinates...'}
                    </div>
                  </div>

                  {/* Input 2: Land Area & Units */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">{t('farmInputs.input2Area')}</span>
                      <input
                        type="number"
                        min="0.01"
                        step="0.1"
                        value={areaValue}
                        onChange={(e) => setAreaValue(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">{t('farmInputs.unit')}</span>
                      <select
                        value={areaUnit}
                        onChange={(e) => setAreaUnit(e.target.value as LandUnit)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-3 py-2.5 text-sm text-[#FEFAE0]"
                      >
                        {(Object.keys(LAND_UNIT_SQM) as LandUnit[]).map((u) => (
                          <option key={u} value={u}>
                            {LAND_UNIT_SQM[u].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="rounded-xl border border-[#FEFAE0]/15 bg-[#17201D]/82 px-4 py-2 flex flex-col justify-center">
                      <span className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                        Metric Normalized
                      </span>
                      <span className="font-manrope text-sm font-bold text-[#D4A373]">
                        {computedHectares.toFixed(2)} ha ({Math.round(computedSqMeters).toLocaleString()} m²)
                      </span>
                    </div>
                  </div>

                  {/* Input 3: Land Shape & Manual Boundary Drawing */}
                  <div>
                    <span className="text-xs font-semibold text-[#FEFAE0]/85">
                      {t('farmInputs.input3Shape')}
                    </span>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {(['rectangular', 'square', 'irregular'] as LandShape[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setLandShape(s)}
                          className={`rounded-xl py-2.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                            landShape === s
                              ? 'bg-[#D4A373] text-[#14251B]'
                              : 'border border-[#FEFAE0]/15 bg-[#17201D]/72 text-[#FEFAE0]/80 hover:bg-[#23312C]'
                          }`}
                        >
                          {t(`common.${s}`)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {landShape !== 'irregular' ? (
                    <div className="grid grid-cols-2 gap-4">
                      <label className="block">
                        <span className="text-xs font-semibold text-[#FEFAE0]/85">Length (metres)</span>
                        <input
                          type="number"
                          min="10"
                          value={lengthM}
                          onChange={(e) => handleDimensionChange(e.target.value, widthM)}
                          className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs font-semibold text-[#FEFAE0]/85">Width (metres)</span>
                        <input
                          type="number"
                          min="10"
                          disabled={landShape === 'square'}
                          value={landShape === 'square' ? lengthM : widthM}
                          onChange={(e) => handleDimensionChange(lengthM, e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0] disabled:opacity-55"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-[#D4A373]/30 bg-[#151D1A]/90 p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#D4A373]">
                          Grid Boundary Designer ({polygonPts.length} vertices · {Math.round(polygonSqMeters).toLocaleString()} m²)
                          {selfIntersecting && ' — Invalid crossing edges!'}
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setPolygonPts((p) => p.slice(0, -1))}
                            className="rounded-lg border border-[#FEFAE0]/20 px-2.5 py-1 hover:bg-[#23312C] cursor-pointer"
                          >
                            Undo Point
                          </button>
                          <button
                            type="button"
                            onClick={() => setPolygonPts([])}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-400/30 px-2.5 py-1 text-red-200 hover:bg-red-900/40 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" /> Clear
                          </button>
                        </div>
                      </div>
                      <svg
                        viewBox="0 0 300 200"
                        onClick={handleSvgClick}
                        className="h-44 w-full cursor-crosshair rounded-xl border border-[#3E8E63]/40 bg-[#182C20]"
                      >
                        <defs>
                          <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse">
                            <path d="M 25 0 L 0 0 0 25" fill="none" stroke="rgba(163, 177, 138, 0.14)" strokeWidth="1" />
                          </pattern>
                        </defs>
                        <rect width="300" height="200" fill="url(#grid)" />
                        {polygonPts.length >= 2 && (
                          <polygon
                            points={polygonPts.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                            fill={selfIntersecting ? 'rgba(220,38,38,0.28)' : 'rgba(88, 129, 87, 0.38)'}
                            stroke={selfIntersecting ? '#FCA5A5' : '#D4A373'}
                            strokeWidth="2.2"
                          />
                        )}
                        {polygonPts.map((pt, idx) => (
                          <circle key={idx} cx={pt.x} cy={pt.y} r="4.5" fill="#FEFAE0" stroke="#D4A373" strokeWidth="2" />
                        ))}
                      </svg>
                    </div>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="space-y-5">
                  {/* Input 4: Crop Type */}
                  <div>
                    <span className="text-xs font-semibold text-[#FEFAE0]/85">
                      {t('farmInputs.input4Crop')}
                    </span>
                    <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {CROP_CARDS.map((card) => {
                        const selected = cropType === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => {
                              setCropType(card.id);
                              setCropVariety(CROP_VARIETIES[card.id][0].label);
                            }}
                            className={`overflow-hidden rounded-2xl border text-left transition-all cursor-pointer ${
                              selected
                                ? 'border-[#D4A373] bg-[#18221E] ring-2 ring-[#D4A373]/50'
                                : 'border-[#FEFAE0]/15 bg-[#17201D]/82 hover:border-[#FEFAE0]/40'
                            }`}
                          >
                            <img src={card.image} alt={card.name} className="h-32 w-full object-cover" />
                            <div className="p-3.5">
                              <p className="font-manrope text-sm font-bold text-[#FEFAE0]">{t(`common.${card.id}`)}</p>
                              <p className="mt-1 text-[11px] leading-snug text-[#FEFAE0]/75">{card.detail}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Input 12: Crop Variety + Input 5: Sowing Date */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">
                        {t('farmInputs.input12Variety')}
                      </span>
                      <select
                        value={cropVariety}
                        onChange={(e) => setCropVariety(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      >
                        {CROP_VARIETIES[cropType].map((v) => (
                          <option key={v.id} value={v.label}>
                            {v.label} ({v.cycleDays}d)
                          </option>
                        ))}
                      </select>
                      <span className="mt-1 block text-[11px] text-[#9EB8AA]">
                        Generic parameter set is used whenever an exact local cultivar is unavailable.
                      </span>
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">{t('farmInputs.input5Sowing')}</span>
                      <input
                        type="date"
                        value={sowingDate}
                        onChange={(e) => setSowingDate(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      />
                    </label>
                  </div>

                  {/* Climate Suitability Advisory */}
                  <div
                    className={`rounded-2xl border px-4 py-3 text-xs ${
                      climateNote.level === 'caution'
                        ? 'border-[#D4A373]/50 bg-[#D4A373]/12 text-[#FEFAE0]'
                        : 'border-[#3E8E63]/45 bg-[#18221E]/45 text-[#FEFAE0]/90'
                    }`}
                  >
                    <strong className="text-[#D4A373]">Climate Suitability Check:</strong>{' '}
                    {climateNote.message}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-5">
                  {/* Input 6: Soil Type */}
                  <div>
                    <span className="text-xs font-semibold text-[#FEFAE0]/85">{t('farmInputs.input6Soil')}</span>
                    <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {(
                        [
                          { id: 'loamy', label: t('common.loamy'), desc: 'Balanced retention' },
                          { id: 'clay', label: t('common.clay'), desc: 'High retention' },
                          { id: 'sandy', label: t('common.sandy'), desc: 'Rapid drainage' },
                          { id: 'unknown', label: t('common.unknown'), desc: 'Use documented default' },
                        ] as const
                      ).map((soil) => (
                        <button
                          key={soil.id}
                          type="button"
                          onClick={() => {
                            setSoilType(soil.id);
                            const def = SOIL_HYDRAULIC_DEFAULTS[soil.id];
                            setSciParams((p) => ({ ...p, ...def }));
                          }}
                          className={`rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                            soilType === soil.id
                              ? 'border-[#D4A373] bg-[#18221E]'
                              : 'border-[#FEFAE0]/15 bg-[#17201D]/82'
                          }`}
                        >
                          <p className="font-manrope text-sm font-bold text-[#FEFAE0]">{soil.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#FEFAE0]/70">{soil.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Input 10: Automatic Location-Based Soil Moisture Estimate */}
                  <div className="rounded-2xl border border-[#2F7A57]/40 bg-[#15211D]/85 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-[#FEFAE0]">
                          10. Initial Soil Moisture (Automatic Location-Based Estimate)
                        </span>
                        <p className="mt-0.5 text-[11px] text-[#9EB8AA]">
                          {autoSoilEstimate.disclaimer}
                        </p>
                      </div>
                      <span className="rounded-full border border-[#52B788]/40 bg-[#1B3A2C] px-3 py-1 text-xs font-bold text-[#74C69D]">
                        {useMeasuredMoistureOverride
                          ? `Measured Probe: ${initialMoisturePct}%`
                          : `Est. ${autoSoilEstimate.estimatedSoilMoisturePct}% (${autoSoilEstimate.soilMoistureBand.toUpperCase()})`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-[11px]">
                      <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-3 py-2">
                        <span className="text-[#9EB8AA]">Moisture Condition</span>
                        <p className="mt-0.5 font-semibold capitalize text-[#FEFAE0]">
                          {initialSoilMoisture}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-3 py-2">
                        <span className="text-[#9EB8AA]">Open-Meteo VWC</span>
                        <p className="mt-0.5 font-semibold text-[#FEFAE0]">
                          {autoSoilEstimate.volumetricMoistureM3M3 !== null
                            ? `${autoSoilEstimate.volumetricMoistureM3M3} m³/m³`
                            : 'Rain Balance Est.'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-3 py-2">
                        <span className="text-[#9EB8AA]">14d Rain / ET₀</span>
                        <p className="mt-0.5 font-semibold text-[#FEFAE0]">
                          {autoSoilEstimate.rain14dMm} / {autoSoilEstimate.et0_14dMm} mm
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/75 px-3 py-2">
                        <span className="text-[#9EB8AA]">Measurement Type</span>
                        <p className="mt-0.5 font-semibold text-[#D4A373]">
                          {useMeasuredMoistureOverride ? 'Physical Override' : 'Model Estimate'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Input 11: Fertilizer Application */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">
                        11. Fertilizer Application
                      </span>
                      <select
                        value={fertilizerApp}
                        onChange={(e) => setFertilizerApp(e.target.value as FertilizerApplication)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      >
                        <option value="balanced_npk">Balanced NPK</option>
                        <option value="urea_split">Nitrogen / Urea Split</option>
                        <option value="organic">Organic / Compost</option>
                        <option value="none">No Fertilizer Applied</option>
                        <option value="custom">Custom Mix</option>
                        <option value="unknown">Unknown</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">
                        Nutrient Note (Optional)
                      </span>
                      <input
                        type="text"
                        value={optionalFertilizer}
                        onChange={(e) => setOptionalFertilizer(e.target.value)}
                        placeholder="e.g., 100-50-50 kg/ha NPK"
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      />
                    </label>
                  </div>

                  {/* Expandable Advanced Scientific Settings */}
                  <div className="rounded-2xl border border-[#D4A373]/30 bg-[#161E1B]/85">
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((p) => !p)}
                      className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-[#D4A373] cursor-pointer"
                    >
                      <span>Advanced Scientific Settings (Soil Hydraulics, NPK & Planting Geometry)</span>
                      <ChevronDown className={`h-4 w-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
                    </button>
                    {showAdvanced && (
                      <div className="grid grid-cols-2 gap-3 border-t border-[#FEFAE0]/10 p-4 sm:grid-cols-3 text-xs">
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Soil Depth (cm) [Model]</span>
                          <input
                            type="number"
                            value={sciParams.soilDepthCm}
                            onChange={(e) => setSciParams((p) => ({ ...p, soilDepthCm: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Field Capacity (%) [Model]</span>
                          <input
                            type="number"
                            value={sciParams.fieldCapacityPct}
                            onChange={(e) => setSciParams((p) => ({ ...p, fieldCapacityPct: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Wilting Point (%) [Model]</span>
                          <input
                            type="number"
                            value={sciParams.wiltingPointPct}
                            onChange={(e) => setSciParams((p) => ({ ...p, wiltingPointPct: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Saturation (%) [Model]</span>
                          <input
                            type="number"
                            value={sciParams.saturationPct}
                            onChange={(e) => setSciParams((p) => ({ ...p, saturationPct: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Ksat (mm/day) [Model]</span>
                          <input
                            type="number"
                            value={sciParams.hydraulicConductivityMmDay}
                            onChange={(e) => setSciParams((p) => ({ ...p, hydraulicConductivityMmDay: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Soil pH [Record]</span>
                          <input
                            type="number"
                            step="0.1"
                            value={sciParams.soilPh}
                            onChange={(e) => setSciParams((p) => ({ ...p, soilPh: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Organic Matter (%) [Record]</span>
                          <input
                            type="number"
                            step="0.1"
                            value={sciParams.organicMatterPct}
                            onChange={(e) => setSciParams((p) => ({ ...p, organicMatterPct: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">N / P / K (kg/ha) [Record]</span>
                          <input
                            type="number"
                            value={sciParams.nitrogenKgHa}
                            onChange={(e) => setSciParams((p) => ({ ...p, nitrogenKgHa: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Row Spacing (cm) [3D]</span>
                          <input
                            type="number"
                            value={sciParams.rowSpacingCm}
                            onChange={(e) => setSciParams((p) => ({ ...p, rowSpacingCm: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Groundwater Depth (m)</span>
                          <input
                            type="number"
                            step="0.5"
                            value={sciParams.groundwaterDepthM}
                            onChange={(e) => setSciParams((p) => ({ ...p, groundwaterDepthM: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Land Slope (%)</span>
                          <input
                            type="number"
                            step="0.1"
                            value={sciParams.landSlopePct}
                            onChange={(e) => setSciParams((p) => ({ ...p, landSlopePct: Number(e.target.value) }))}
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2.5 py-1.5"
                          />
                        </label>
                        <label>
                          <span className="text-[10px] text-[#9EB8AA]">Drainage Class [Model]</span>
                          <select
                            value={sciParams.drainageClass}
                            onChange={(e) =>
                              setSciParams((p) => ({
                                ...p,
                                drainageClass: e.target.value as 'well' | 'moderate' | 'poor',
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-[#FEFAE0]/20 bg-[#0F1413] px-2 py-1.5"
                          >
                            <option value="well">Well Drained</option>
                            <option value="moderate">Moderate</option>
                            <option value="poor">Poor / Ponding</option>
                          </select>
                        </label>
                        <div className="col-span-2 sm:col-span-3 rounded-xl border border-[#FEFAE0]/10 bg-[#0F1413]/70 p-2.5 flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-[11px] text-[#FEFAE0]/85 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={useMeasuredMoistureOverride}
                              onChange={(e) => setUseMeasuredMoistureOverride(e.target.checked)}
                              className="accent-[#D4A373]"
                            />
                            Optional physical measured soil moisture (%)
                          </label>
                          {useMeasuredMoistureOverride && (
                            <input
                              type="number"
                              min="5"
                              max="100"
                              value={initialMoisturePct}
                              onChange={(e) => {
                                const val = e.target.value;
                                setInitialMoisturePct(val);
                                const num = Number(val);
                                if (Number.isFinite(num)) {
                                  setInitialSoilMoisture(
                                    num < 35 ? 'dry' : num > 78 ? 'saturated' : 'moist',
                                  );
                                }
                              }}
                              className="w-28 rounded-lg border border-[#D4A373]/50 bg-[#0F1413] px-2.5 py-1 text-xs text-[#FEFAE0]"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-5">
                  {/* Input 7: Irrigation Method */}
                  <div>
                    <span className="text-xs font-semibold text-[#FEFAE0]/85">
                      {t('farmInputs.input7Irrigation')}
                    </span>
                    <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {(
                        [
                          { id: 'flood', label: t('common.flood') },
                          { id: 'drip', label: t('common.drip') },
                          { id: 'sprinkler', label: t('common.sprinkler') },
                          { id: 'furrow', label: t('common.furrow') },
                          { id: 'rainfed', label: t('common.rainfed') },
                          { id: 'alternate_wetting_drying', label: t('common.alternate_wetting_drying') },
                        ] as Array<{ id: IrrigationMethod; label: string }>
                      ).map((method) => (
                        <button
                          key={method.id}
                          type="button"
                          onClick={() => setIrrigationMethod(method.id)}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            irrigationMethod === method.id
                              ? 'border-[#D4A373] bg-[#2F7A57] text-[#FEFAE0]'
                              : 'border-[#FEFAE0]/15 bg-[#17201D]/82 text-[#FEFAE0]/80'
                          }`}
                        >
                          {method.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Input 8 & 9: Water Supply Quantity & Irrigation Frequency */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#FEFAE0]/85">
                          8. Water Supply Quantity (mm / event)
                        </span>
                        <label className="inline-flex items-center gap-1 text-[11px] text-[#D4A373] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={waterSupplyUnknown}
                            onChange={(e) => setWaterSupplyUnknown(e.target.checked)}
                            className="accent-[#D4A373]"
                          />
                          Unknown
                        </label>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="250"
                        disabled={waterSupplyUnknown || irrigationMethod === 'rainfed'}
                        value={waterSupplyMm}
                        onChange={(e) => setWaterSupplyMm(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0] disabled:opacity-45"
                      />
                      <p className="mt-1 text-[11px] text-[#9EB8AA]">
                        Equivalent volume: {supplyLiters.toLocaleString()} L ({(supplyLiters / 1000).toFixed(1)} m³) across {computedHectares.toFixed(2)} ha.
                      </p>
                    </div>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#FEFAE0]/85">
                        9. Irrigation Frequency
                      </span>
                      <select
                        value={irrigationFrequency}
                        onChange={(e) => setIrrigationFrequency(e.target.value as IrrigationFrequency)}
                        className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-4 py-2.5 text-sm text-[#FEFAE0]"
                      >
                        <option value="daily">Daily</option>
                        <option value="every_3_days">Every 3 Days</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Every 14 Days</option>
                        <option value="stage_based">Crop-Stage Triggered</option>
                        <option value="rainfed_only">Rainfed Only</option>
                        <option value="unknown">Unknown (Use Default)</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              {/* Bottom Action Bar */}
              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#FEFAE0]/12 pt-5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/25 px-3.5 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5 text-[#D4A373]" />
                    {t('common.saveDraft')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/20 px-3.5 py-2 text-xs font-semibold text-[#FEFAE0]/85 hover:bg-[#23312C] cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {t('common.editInputs')}
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/15 px-3.5 py-2 text-xs font-semibold text-[#FEFAE0]/75 hover:bg-[#23312C] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('common.reset')}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {step > 1 && (
                    <button
                      type="button"
                      onClick={() => setStep((s) => (s === 4 ? 3 : s === 3 ? 2 : 1))}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/25 px-4 py-2 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      {t('common.previous')}
                    </button>
                  )}

                  {step < 4 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (validateStep(step)) setStep((s) => (s === 1 ? 2 : s === 2 ? 3 : 4));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-5 py-2.5 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                    >
                      {t('common.next')}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleGenerate('/dashboard')}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-5 py-2.5 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {t('farmInputs.generateFarm')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenerate('/digital-twin')}
                        className="agro-gold-glow inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-5 py-2.5 text-xs font-bold text-[#14251B] hover:bg-[#E2B587] cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        {t('common.runSimulation')}
                      </button>
                    </>
                  )}
                </div>
              </div>
              </fieldset>
            </section>

            {/* RIGHT: Live 3D Field Preview */}
            <aside className="agro-glass-dark flex flex-col justify-between rounded-[30px] p-5 lg:col-span-6">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-[0.15em] text-[#D4A373]">
                    {t('farmInputs.livePreview')}
                  </span>
                  <span className="rounded-full bg-[#18221E] px-3 py-1 text-[11px] font-semibold capitalize text-[#FEFAE0]">
                    {cropType} · {soilType} · {landShape}
                  </span>
                </div>

                <DashboardFarmScene
                  crop={cropType}
                  soilType={soilType}
                  irrigationMethod={irrigationMethod}
                  landShape={landShape}
                  hectares={computedHectares || 1.82}
                  dimensions={
                    landShape !== 'irregular'
                      ? {
                          lengthMeters: Number(lengthM) || 150,
                          widthMeters: landShape === 'square' ? Number(lengthM) || 150 : Number(widthM) || 120,
                        }
                      : undefined
                  }
                  polygon={landShape === 'irregular' ? polygonPts : undefined}
                  latitude={location.latitude}
                  longitude={location.longitude}
                  elevationMeters={weatherQuery.data?.elevationMeters ?? location.elevationMeters}
                  humidityPct={weatherQuery.data?.current.humidityPct}
                  soilMoisturePct={Number(initialMoisturePct) || autoSoilEstimate.estimatedSoilMoisturePct}
                  growthProgress={0.86}
                  weatherRain={(weatherQuery.data?.current.precipitationMm ?? 0) > 0.2}
                  windSpeedKmh={weatherQuery.data?.current.windSpeedKmh ?? 10}
                  heightClass="h-[460px] sm:h-[540px]"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-[#161E1B]/85 border border-[#FEFAE0]/10 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">Location</p>
                  <p className="mt-0.5 truncate font-semibold text-[#FEFAE0]">{location.label}</p>
                </div>
                <div className="rounded-2xl bg-[#161E1B]/85 border border-[#FEFAE0]/10 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                    Area & Variety
                  </p>
                  <p className="mt-0.5 truncate font-semibold text-[#FEFAE0]">
                    {computedHectares.toFixed(2)} ha · {cropVariety.split(' ')[0]}
                  </p>
                </div>
              </div>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
};
