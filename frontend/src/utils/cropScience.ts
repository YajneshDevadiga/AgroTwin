import type {
  AdvancedScientificParams,
  FarmProfile,
  IrrigationFrequency,
  LandUnit,
  SoilType,
  SupportedCrop,
} from '@/types/agrotwin';

export const LAND_UNIT_SQM: Record<LandUnit, { label: string; sqmPerUnit: number; note?: string }> = {
  acres: { label: 'Acres', sqmPerUnit: 4046.8564 },
  hectares: { label: 'Hectares', sqmPerUnit: 10000 },
  sqm: { label: 'Square metres (m²)', sqmPerUnit: 1 },
  sqft: { label: 'Square feet (ft²)', sqmPerUnit: 0.092903 },
  bigha: { label: 'Bigha (Standard 1,618.7 m²)', sqmPerUnit: 1618.74, note: 'Regional conversion (varies locally)' },
  guntha: { label: 'Guntha (101.17 m²)', sqmPerUnit: 101.1714 },
};

export interface CropVarietySpec {
  id: string;
  label: string;
  cycleDays: number;
  baseTempC: number;
  maxRootDepthCm: number;
  isGeneric?: boolean;
  notes: string;
}

export const CROP_VARIETIES: Record<SupportedCrop, CropVarietySpec[]> = {
  rice: [
    {
      id: 'generic-rice',
      label: 'Generic Documented Rice Set',
      cycleDays: 125,
      baseTempC: 10,
      maxRootDepthCm: 50,
      isGeneric: true,
      notes: 'Standard lowland/irrigated Oryza sativa physiological curve.',
    },
    {
      id: 'ir64',
      label: 'IR-64 (Medium Duration)',
      cycleDays: 120,
      baseTempC: 10,
      maxRootDepthCm: 48,
      notes: 'Widely documented tropical & subtropical irrigated variety.',
    },
    {
      id: 'japonica-temperate',
      label: 'Temperate Japonica',
      cycleDays: 135,
      baseTempC: 9,
      maxRootDepthCm: 52,
      notes: 'Adapted for mid-latitude temperate rice basins.',
    },
  ],
  wheat: [
    {
      id: 'generic-wheat',
      label: 'Generic Documented Wheat Set',
      cycleDays: 135,
      baseTempC: 4,
      maxRootDepthCm: 110,
      isGeneric: true,
      notes: 'Standard spring/winter Triticum aestivum canopy & GDD parameters.',
    },
    {
      id: 'hd-2967',
      label: 'HD-2967 (Spring Bread Wheat)',
      cycleDays: 140,
      baseTempC: 4.5,
      maxRootDepthCm: 115,
      notes: 'High-tillering irrigated bread wheat benchmark.',
    },
    {
      id: 'hard-red-winter',
      label: 'Hard Red Winter Wheat',
      cycleDays: 165,
      baseTempC: 2,
      maxRootDepthCm: 130,
      notes: 'Longer cool-season grain-fill variety for temperate plains.',
    },
  ],
  maize: [
    {
      id: 'generic-maize',
      label: 'Generic Documented Maize Set',
      cycleDays: 115,
      baseTempC: 8,
      maxRootDepthCm: 135,
      isGeneric: true,
      notes: 'Standard Zea mays row-crop canopy and root-zone extraction profile.',
    },
    {
      id: 'dent-hybrid-115',
      label: 'Yellow Dent Hybrid (115-Day)',
      cycleDays: 115,
      baseTempC: 8,
      maxRootDepthCm: 140,
      notes: 'High biomass hybrid suited to warm growing seasons.',
    },
    {
      id: 'early-flint-95',
      label: 'Early Flint Maize (95-Day)',
      cycleDays: 95,
      baseTempC: 7.5,
      maxRootDepthCm: 120,
      notes: 'Shorter thermal cycle for constrained seasons.',
    },
  ],
};

export const SOIL_HYDRAULIC_DEFAULTS: Record<SoilType, Partial<AdvancedScientificParams>> = {
  clay: {
    soilDepthCm: 120,
    fieldCapacityPct: 39,
    wiltingPointPct: 22,
    saturationPct: 50,
    hydraulicConductivityMmDay: 35,
    drainageClass: 'poor',
  },
  loamy: {
    soilDepthCm: 120,
    fieldCapacityPct: 31,
    wiltingPointPct: 15,
    saturationPct: 46,
    hydraulicConductivityMmDay: 180,
    drainageClass: 'well',
  },
  sandy: {
    soilDepthCm: 120,
    fieldCapacityPct: 18,
    wiltingPointPct: 8,
    saturationPct: 41,
    hydraulicConductivityMmDay: 650,
    drainageClass: 'well',
  },
  unknown: {
    soilDepthCm: 120,
    fieldCapacityPct: 30,
    wiltingPointPct: 15,
    saturationPct: 45,
    hydraulicConductivityMmDay: 160,
    drainageClass: 'moderate',
  },
};

export function getClimateSuitabilityNote(
  crop: SupportedCrop,
  latitude: number,
  currentTempC?: number,
): { level: 'suitable' | 'caution'; message: string } {
  const absLat = Math.abs(latitude);
  if (absLat > 60) {
    return {
      level: 'caution',
      message: `High-latitude coordinates (${latitude.toFixed(1)}°) typically fall outside standard outdoor ${crop} thermal growing limits unless short-season varieties or protected environments apply.`,
    };
  }
  if (crop === 'rice' && currentTempC !== undefined && currentTempC < 12) {
    return {
      level: 'caution',
      message: `Current air temperature (${currentTempC.toFixed(1)}°C) is below active rice vegetative thresholds (~15°C+); check seasonal sowing window.`,
    };
  }
  if (crop === 'maize' && currentTempC !== undefined && currentTempC < 10) {
    return {
      level: 'caution',
      message: `Current temperature (${currentTempC.toFixed(1)}°C) is cool for maize germination; verify frost-free sowing dates.`,
    };
  }
  return {
    level: 'suitable',
    message: `Coordinates and thermal band fall within documented reference conditions for ${crop}.`,
  };
}

/**
 * Checks if a 2D polygon has any self-intersecting edges.
 */
export function hasSelfIntersectingPolygon(pts: Array<{ x: number; y: number }>): boolean {
  if (pts.length < 4) return false;
  const ccw = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
    (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
  const intersects = (
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    p3: { x: number; y: number },
    p4: { x: number; y: number },
  ) => ccw(p1, p3, p4) !== ccw(p2, p3, p4) && ccw(p1, p2, p3) !== ccw(p1, p2, p4);

  for (let i = 0; i < pts.length; i++) {
    const a1 = pts[i];
    const a2 = pts[(i + 1) % pts.length];
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue;
      const b1 = pts[j];
      const b2 = pts[(j + 1) % pts.length];
      if (intersects(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

export interface DailyWeatherLookupItem {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationMm: number;
  et0Mm: number;
  source?: 'observed' | 'forecast' | 'historical_archive';
}

export interface DailyWaterSimulationPoint {
  day: number;
  date: string;
  stage: string;
  canopyPct: number;
  rootDepthCm: number;
  biomassKgHa: number;
  soilMoisturePct: number;
  etMm: number;
  rainMm: number;
  irrigationMm: number;
  drainageMm: number;
  runoffMm: number;
  infiltrationMm: number;
  waterStressIndex: number; // 0 (none) -> 1 (severe)
  tempStressIndex: number; // 0 (none) -> 1 (severe)
  gddCumulative: number;
  daysToHarvest: number;
  estimatedHarvestDate: string;
  totalCycleDays: number;
  tMaxC: number;
  tMinC: number;
  weatherSource: 'open_meteo_observed' | 'open_meteo_forecast' | 'seasonal_expectation';
}

export interface EnvironmentalOverrides {
  waterSupplyMm: number;
  irrigationFrequency: IrrigationFrequency;
  initialSoilMoisturePct: number;
  tempOffsetC: number;
  humidityPct: number;
  rainMultiplier: number;
  windSpeedKmh: number;
  solarRadiationWm2: number;
  cloudCoverPct: number;
  fertilityStressPct: number;
  drainageRate: 'well' | 'moderate' | 'poor';
  groundwaterDepthM: number;
}

/**
 * Transparent FAO-style root-zone water balance & GDD simulation series (from sowing to harvest)
 * driven by farm location Open-Meteo observed + forecast data where available, and seasonal
 * climate expectations beyond the 7-day forecast horizon.
 */
export function runDailyWaterBalanceModel(
  farm: FarmProfile,
  overrides: EnvironmentalOverrides,
  baseDailyTempC = 25,
  baseDailyRainMm = 2.5,
  baseDailyEt0Mm = 4.2,
  dailyWeatherByDate?: Record<string, DailyWeatherLookupItem>,
): DailyWaterSimulationPoint[] {
  const variety =
    CROP_VARIETIES[farm.cropType].find((v) => v.label === farm.cropVariety) ??
    CROP_VARIETIES[farm.cropType][0];
  const soil = SOIL_HYDRAULIC_DEFAULTS[farm.soilType] ?? SOIL_HYDRAULIC_DEFAULTS.loamy;
  const fc = farm.scientificParams?.fieldCapacityPct ?? soil.fieldCapacityPct ?? 31;
  const wp = farm.scientificParams?.wiltingPointPct ?? soil.wiltingPointPct ?? 15;
  const sat = farm.scientificParams?.saturationPct ?? soil.saturationPct ?? 46;

  const minDays = Math.max(60, Math.round(variety.cycleDays * 0.72));
  const maxDays = Math.round(variety.cycleDays * 1.45);
  const nominalDailyGdd = Math.max(8, 25 - variety.baseTempC);
  const gddTarget = variety.cycleDays * nominalDailyGdd;
  const sown = new Date(farm.sowingDate || '2026-09-20');
  let moisturePct = overrides.initialSoilMoisturePct;
  let gddSum = 0;
  let biomass = 0;

  const freqInterval =
    overrides.irrigationFrequency === 'daily'
      ? 1
      : overrides.irrigationFrequency === 'every_3_days'
        ? 3
        : overrides.irrigationFrequency === 'weekly'
          ? 7
          : overrides.irrigationFrequency === 'biweekly'
            ? 14
            : overrides.irrigationFrequency === 'stage_based'
              ? 6
              : 999;

  const points: DailyWaterSimulationPoint[] = [];

  for (let d = 0; d <= maxDays; d++) {
    const dt = new Date(sown);
    dt.setDate(dt.getDate() + d);
    const isoDate = dt.toISOString().slice(0, 10);
    const matched = dailyWeatherByDate?.[isoDate];

    const tMaxC = matched ? matched.tempMaxC + overrides.tempOffsetC : baseDailyTempC + 4.5 + overrides.tempOffsetC + Math.sin(d * 0.25) * 1.4;
    const tMinC = matched ? matched.tempMinC + overrides.tempOffsetC : baseDailyTempC - 4.5 + overrides.tempOffsetC + Math.sin(d * 0.25) * 1.1;
    const dailyT = (tMaxC + tMinC) * 0.5;
    const gdd = Math.max(0.5, dailyT - variety.baseTempC);
    if (d > 0) gddSum += gdd;

    const frac = Math.min(1, Math.max((d / maxDays) * 0.35, gddSum / gddTarget));

    const stage =
      frac < 0.08
        ? 'Sowing'
        : frac < 0.18
          ? 'Germination'
          : frac < 0.45
            ? 'Vegetative'
            : frac < 0.72
              ? 'Reproductive'
              : frac < 0.9
                ? 'Grain Filling'
                : frac < 0.98
                  ? 'Maturity'
                  : 'Harvest';

    const canopyPct = Math.round(
      Math.min(
        96,
        Math.max(2, Math.sin(Math.min(1, frac * 1.25) * (Math.PI / 2)) * 95 * (1 - overrides.fertilityStressPct / 200)),
      ),
    );
    const rootDepthCm = Math.round(
      Math.min(variety.maxRootDepthCm, 8 + frac * (variety.maxRootDepthCm - 8)),
    );

    const rainMm = Math.max(
      0,
      Number(
        (
          (matched ? matched.precipitationMm : baseDailyRainMm + (d % 5 === 0 ? 4.2 : 0.4)) *
          overrides.rainMultiplier
        ).toFixed(1),
      ),
    );

    const isRainfed = farm.irrigationMethod === 'rainfed' || overrides.irrigationFrequency === 'rainfed_only';
    const irrigationMm =
      !isRainfed && d > 0 && d % freqInterval === 0 ? overrides.waterSupplyMm : 0;

    // Runoff & infiltration (curve-number simplified)
    const runoffMm = rainMm > 24 ? Number(((rainMm - 24) * 0.38).toFixed(1)) : 0;
    const infiltrationMm = Number((Math.max(0, rainMm - runoffMm) + irrigationMm).toFixed(1));

    // Crop coefficient Kc varies by crop & stage
    const kc =
      farm.cropType === 'rice'
        ? frac < 0.2 ? 1.05 : frac < 0.8 ? 1.2 : 0.9
        : frac < 0.2 ? 0.45 : frac < 0.78 ? 1.15 : 0.55;
    const dayEt0 = matched ? matched.et0Mm : baseDailyEt0Mm;
    const etMm = Number(Math.max(1.0, dayEt0 * kc * (0.4 + 0.6 * (canopyPct / 100))).toFixed(2));

    const rootZoneMm = Math.max(150, rootDepthCm * 8);
    const deltaPct = ((infiltrationMm - etMm) / rootZoneMm) * 100;
    moisturePct = moisturePct + deltaPct;

    let drainageMm = 0;
    const drainScale =
      overrides.drainageRate === 'well' ? 0.65 : overrides.drainageRate === 'moderate' ? 0.4 : 0.15;
    if (moisturePct > fc) {
      const excess = moisturePct - fc;
      drainageMm = Number((((excess * rootZoneMm) / 100) * drainScale).toFixed(1));
      moisturePct -= excess * drainScale;
    }
    moisturePct = Math.max(wp * 0.65, Math.min(sat, moisturePct));

    // Crop-specific stress: rice tolerates saturation while wheat/maize experience waterlogging stress near saturation
    let stress = 0;
    if (moisturePct < wp + 2) {
      stress = Math.min(1, (wp + 4 - moisturePct) / 6);
    } else if (farm.cropType !== 'rice' && moisturePct > sat - 3) {
      stress = Math.min(0.85, (moisturePct - (sat - 4)) / 6);
    }

    const heatThreshold = farm.cropType === 'wheat' ? 32 : farm.cropType === 'rice' ? 36 : 35;
    let tempStress = 0;
    if (tMaxC > heatThreshold) {
      tempStress = Math.min(0.75, (tMaxC - heatThreshold) / 8);
    } else if (tMinC < variety.baseTempC) {
      tempStress = Math.min(0.7, (variety.baseTempC - tMinC) / 7);
    }

    biomass += Math.max(
      0,
      (canopyPct / 100) *
        115 *
        (1 - stress * 0.65) *
        (1 - tempStress * 0.4) *
        (1 - overrides.fertilityStressPct / 150),
    );

    const weatherSource: DailyWaterSimulationPoint['weatherSource'] = matched
      ? matched.source === 'forecast'
        ? 'open_meteo_forecast'
        : 'open_meteo_observed'
      : 'seasonal_expectation';

    points.push({
      day: d,
      date: isoDate,
      stage,
      canopyPct,
      rootDepthCm,
      biomassKgHa: Math.round(biomass),
      soilMoisturePct: Number(moisturePct.toFixed(1)),
      etMm,
      rainMm,
      irrigationMm,
      drainageMm,
      runoffMm,
      infiltrationMm,
      waterStressIndex: Number(stress.toFixed(2)),
      tempStressIndex: Number(tempStress.toFixed(2)),
      gddCumulative: Math.round(gddSum),
      daysToHarvest: 0,
      estimatedHarvestDate: '',
      totalCycleDays: 0,
      tMaxC: Number(tMaxC.toFixed(1)),
      tMinC: Number(tMinC.toFixed(1)),
      weatherSource,
    });

    if (d >= minDays && gddSum >= gddTarget) {
      points[points.length - 1].stage = 'Harvest';
      break;
    }
  }

  const totalCycleDays = Math.max(1, points.length - 1);
  const harvestDate = points[points.length - 1]?.date ?? '';
  for (const pt of points) {
    pt.daysToHarvest = Math.max(0, totalCycleDays - pt.day);
    pt.estimatedHarvestDate = harvestDate;
    pt.totalCycleDays = totalCycleDays;
  }

  return points;
}

export function computeRecommendedIrrigationPerEventMm(
  farm: FarmProfile,
  series: DailyWaterSimulationPoint[],
): number {
  if (farm.irrigationMethod === 'rainfed' || farm.irrigationFrequency === 'rainfed_only') {
    return 0;
  }
  const totalEt = series.reduce((s, p) => s + p.etMm, 0);
  const effRain = series.reduce((s, p) => s + Math.max(0, p.rainMm - p.runoffMm) * 0.85, 0);
  const eff =
    farm.irrigationMethod === 'drip'
      ? 0.9
      : farm.irrigationMethod === 'sprinkler'
        ? 0.78
        : farm.irrigationMethod === 'alternate_wetting_drying'
          ? 0.75
          : farm.irrigationMethod === 'furrow'
            ? 0.65
            : 0.55;
  const netSeasonalNeed = Math.max(0, (totalEt - effRain) / eff);
  const intervalDays =
    farm.irrigationFrequency === 'daily'
      ? 1
      : farm.irrigationFrequency === 'every_3_days'
        ? 3
        : farm.irrigationFrequency === 'weekly'
          ? 7
          : farm.irrigationFrequency === 'biweekly'
            ? 14
            : 6;
  const events = Math.max(1, Math.floor(Math.max(1, series.length - 1) / intervalDays));
  return Math.round(Math.min(180, Math.max(5, netSeasonalNeed / events)));
}

export function irrigationVolumeLiters(mm: number, hectares: number): number {
  // 1 mm over 1 hectare (10,000 m²) = 10,000 litres = 10 m³
  return Math.round(mm * hectares * 10000);
}

export interface AgronomicYieldDriver {
  feature: string;
  impactKgHa: number;
  note: string;
}

export interface AgronomicYieldEstimate {
  crop: SupportedCrop;
  estimatedYieldKgPerHa: number;
  estimatedYieldTonnesPerHa: number;
  estimatedTotalProductionKg: number;
  estimatedTotalProductionTonnes: number;
  quintalsPerAcre: number;
  confidenceLowKgPerHa: number;
  confidenceHighKgPerHa: number;
  harvestIndex: number;
  performanceGrade: 'Optimal' | 'Good' | 'Moderate Stress' | 'High Stress';
  estimatedHarvestDate: string;
  cycleDays: number;
  drivers: AgronomicYieldDriver[];
}

/**
 * Computes seasonal crop yield from FAO-56 Harvest Index (HI0), cumulative biomass,
 * water/heat stress penalties, fertilizer tier, and irrigation efficiency.
 */
export function computeAgronomicYieldEstimate(
  farm: FarmProfile,
  series: DailyWaterSimulationPoint[],
  meanTempC?: number,
): AgronomicYieldEstimate {
  const finalPt = series[series.length - 1];
  const hectares = Math.max(0.01, farm.landArea.hectares || 1);

  const baseHi: Record<SupportedCrop, number> = {
    rice: 0.48,
    wheat: 0.46,
    maize: 0.50,
  };

  // Biological grain ceiling & realistic crop calibration (kg/ha)
  const avgStress =
    series.length > 0
      ? series.reduce((acc, p) => acc + p.waterStressIndex, 0) / series.length
      : 0.1;
  const fertMult: Record<string, number> = {
    none: 0.72,
    organic: 0.90,
    balanced_npk: 1.04,
    urea_split: 1.07,
    custom: 1.0,
    unknown: 0.93,
  };
  const irrigMult: Record<string, number> = {
    drip: 1.08,
    sprinkler: 1.02,
    alternate_wetting_drying: farm.cropType === 'rice' ? 1.05 : 0.96,
    flood: farm.cropType === 'rice' ? 1.02 : 0.88,
    furrow: 0.98,
    rainfed: 0.85,
  };
  const soilMult: Record<string, number> = {
    loamy: 1.05,
    clay: farm.cropType === 'rice' ? 1.04 : 0.95,
    sandy: 0.89,
    unknown: 0.95,
  };

  const hi0 = baseHi[farm.cropType] ?? 0.47;
  const effectiveHi = hi0 * Math.max(0.68, 1 - avgStress * 0.34);
  const rawBiomass = finalPt?.biomassKgHa ?? 9500;

  const fScore = fertMult[farm.fertilizerApplication] ?? 0.96;
  const iScore = irrigMult[farm.irrigationMethod] ?? 1.0;
  const sScore = soilMult[farm.soilType] ?? 0.96;

  // Latitude & temperature fit penalty for extreme heat or sub-threshold chill
  let tempFactor = 1.0;
  if (meanTempC !== undefined) {
    if (farm.cropType === 'wheat' && meanTempC > 30) tempFactor = 0.88;
    else if (farm.cropType === 'rice' && meanTempC < 17) tempFactor = 0.84;
    else if (farm.cropType === 'maize' && meanTempC > 34) tempFactor = 0.89;
  }

  const rawYieldKgHa = Math.round(rawBiomass * effectiveHi * fScore * iScore * sScore * tempFactor);
  // Keep realistic physical crop bounds (e.g. 900 - 11,500 kg/ha)
  const estimatedYieldKgPerHa = Math.max(900, Math.min(11500, rawYieldKgHa));
  const estimatedYieldTonnesPerHa = Number((estimatedYieldKgPerHa / 1000).toFixed(2));
  const estimatedTotalProductionKg = Math.round(estimatedYieldKgPerHa * hectares);
  const estimatedTotalProductionTonnes = Number((estimatedTotalProductionKg / 1000).toFixed(2));
  const quintalsPerAcre = Number(((estimatedYieldKgPerHa * 0.404686) / 100).toFixed(1));

  const uncertaintyPct = farm.soilType === 'unknown' ? 0.14 : 0.09;
  const confidenceLowKgPerHa = Math.round(estimatedYieldKgPerHa * (1 - uncertaintyPct));
  const confidenceHighKgPerHa = Math.round(estimatedYieldKgPerHa * (1 + uncertaintyPct));

  const performanceGrade: AgronomicYieldEstimate['performanceGrade'] =
    avgStress < 0.08 && fScore >= 1.0
      ? 'Optimal'
      : avgStress < 0.18
        ? 'Good'
        : avgStress < 0.32
          ? 'Moderate Stress'
          : 'High Stress';

  const drivers: AgronomicYieldDriver[] = [
    {
      feature: `Irrigation (${farm.irrigationMethod.replace(/_/g, ' ')})`,
      impactKgHa: Math.round((iScore - 1.0) * estimatedYieldKgPerHa),
      note: iScore >= 1 ? 'Supports stable root-zone moisture delivery' : 'Exposed to intermittent deficit',
    },
    {
      feature: `Soil Retention (${farm.soilType})`,
      impactKgHa: Math.round((sScore - 1.0) * estimatedYieldKgPerHa),
      note: `Affects Field Capacity drainage and root penetration`,
    },
    {
      feature: `Nutrient Plan (${farm.fertilizerApplication.replace(/_/g, ' ')})`,
      impactKgHa: Math.round((fScore - 1.0) * estimatedYieldKgPerHa),
      note: 'Drives canopy radiation use efficiency',
    },
    {
      feature: 'Water & Thermal Stress Balance',
      impactKgHa: -Math.round(avgStress * 0.34 * estimatedYieldKgPerHa + (1 - tempFactor) * estimatedYieldKgPerHa),
      note: `Mean seasonal stress ${(avgStress * 100).toFixed(0)}% across ${series.length - 1}d cycle`,
    },
  ].sort((a, b) => Math.abs(b.impactKgHa) - Math.abs(a.impactKgHa));

  return {
    crop: farm.cropType,
    estimatedYieldKgPerHa,
    estimatedYieldTonnesPerHa,
    estimatedTotalProductionKg,
    estimatedTotalProductionTonnes,
    quintalsPerAcre,
    confidenceLowKgPerHa,
    confidenceHighKgPerHa,
    harvestIndex: Number(effectiveHi.toFixed(2)),
    performanceGrade,
    estimatedHarvestDate: finalPt?.estimatedHarvestDate ?? '',
    cycleDays: finalPt?.totalCycleDays ?? 120,
    drivers,
  };
}
