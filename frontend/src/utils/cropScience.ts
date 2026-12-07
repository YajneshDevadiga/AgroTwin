import type {
  AdvancedScientificParams,
  CultivationActivityItem,
  FarmProfile,
  IrrigationFrequency,
  LandUnit,
  SoilType,
  SupportedCrop,
  YieldRecommendationItem,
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
  developmentPct: number;
  canopyPct: number;
  lai: number;
  plantHeightM: number;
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
  heatStressIndex: number;
  coldStressIndex: number;
  aerationStressIndex: number;
  senescencePct: number;
  cropFailed: boolean;
  failureReason?: string | null;
  dailyYieldEstimateTHa: number;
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
  effectiveDayIndex?: number;
  baselineWaterSupplyMm?: number;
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
  let liveCanopyPct = 2.5;
  let senescencePct = 0;
  let germStallDays = 0;
  let severeDroughtStreak = 0;
  let cropFailed = false;
  let failureReason: string | null = null;
  let rootCm = 12;
  let heightM = 0.04;
  const maxHeightM = farm.cropType === 'maize' ? 2.3 : farm.cropType === 'rice' ? 1.15 : 1.05;
  const heatThresh = farm.cropType === 'wheat' ? 31 : 35;
  const coldThresh = farm.cropType === 'rice' ? 12 : farm.cropType === 'wheat' ? -4 : 6;
  const germMinTemp = farm.cropType === 'rice' ? 14 : farm.cropType === 'wheat' ? 4 : 10;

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

  const effDay = overrides.effectiveDayIndex ?? 0;
  const baseWs = overrides.baselineWaterSupplyMm ?? overrides.waterSupplyMm;
  const points: DailyWaterSimulationPoint[] = [];

  for (let d = 0; d <= maxDays; d++) {
    const dt = new Date(sown);
    dt.setDate(dt.getDate() + d);
    const isoDate = dt.toISOString().slice(0, 10);
    const matched = dailyWeatherByDate?.[isoDate];

    const tMaxC = matched
      ? matched.tempMaxC + overrides.tempOffsetC
      : baseDailyTempC + 4.5 + overrides.tempOffsetC + Math.sin(d * 0.25) * 1.4;
    const tMinC = matched
      ? matched.tempMinC + overrides.tempOffsetC
      : baseDailyTempC - 4.5 + overrides.tempOffsetC + Math.sin(d * 0.25) * 1.1;
    const dailyT = (tMaxC + tMinC) * 0.5;

    const availFrac = Math.max(0, (moisturePct - wp) / Math.max(fc - wp, 5));
    const earlyGerm = d <= 18 && gddSum < gddTarget * 0.14;
    const germOk = availFrac >= 0.24 && dailyT >= germMinTemp - 1.5;

    if (!cropFailed) {
      if (earlyGerm && !germOk) {
        germStallDays += 1;
        gddSum += Math.max(0.2, dailyT - variety.baseTempC) * 0.15;
        if (germStallDays >= 13) {
          cropFailed = true;
          failureReason =
            availFrac < 0.24
              ? 'Failed crop establishment due to insufficient germination moisture'
              : `Failed germination due to cold (${dailyT.toFixed(1)}°C)`;
        }
      } else {
        gddSum += Math.max(0.5, dailyT - variety.baseTempC);
      }
    }

    const frac = Math.min(1, Math.max(0.01, gddSum / gddTarget));

    const stage = cropFailed
      ? 'Crop Failed'
      : frac < 0.04
        ? 'Sowing'
        : frac < 0.11
          ? 'Germination'
          : frac < 0.17
            ? 'Emergence'
            : frac < 0.32
              ? farm.cropType === 'rice' || farm.cropType === 'wheat'
                ? 'Tillering'
                : 'Vegetative'
              : frac < 0.5
                ? 'Stem Elongation'
                : frac < 0.64
                  ? 'Flowering'
                  : frac < 0.76
                    ? 'Grain Formation'
                    : frac < 0.88
                      ? 'Grain Filling'
                      : frac < 0.96
                        ? 'Maturity'
                        : 'Harvest';

    const rainMm = Math.max(
      0,
      Number(
        (
          (matched ? matched.precipitationMm : baseDailyRainMm + (d % 5 === 0 ? 4.2 : 0.4)) *
          overrides.rainMultiplier
        ).toFixed(1),
      ),
    );

    const activeWs = d >= effDay ? overrides.waterSupplyMm : baseWs;
    const isRainfed =
      farm.irrigationMethod === 'rainfed' || overrides.irrigationFrequency === 'rainfed_only';
    const irrigationMm = !isRainfed && d > 0 && d % freqInterval === 0 ? activeWs : 0;

    const runoffMm = rainMm > 24 ? Number(((rainMm - 24) * 0.38).toFixed(1)) : 0;
    const infiltrationMm = Number((Math.max(0, rainMm - runoffMm) + irrigationMm).toFixed(1));

    const kc =
      farm.cropType === 'rice'
        ? frac < 0.2 ? 1.05 : frac < 0.8 ? 1.2 : 0.9
        : frac < 0.2 ? 0.45 : frac < 0.78 ? 1.15 : 0.55;
    const dayEt0 = matched ? matched.et0Mm : baseDailyEt0Mm;
    const etMm = Number(
      Math.max(0.8, dayEt0 * kc * (0.35 + 0.65 * (liveCanopyPct / 100))).toFixed(2),
    );

    const rootZoneMm = Math.max(150, rootCm * 8);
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
    moisturePct = Math.max(wp * 0.6, Math.min(sat, moisturePct));

    let droughtStress = 0;
    let aerationStress = 0;
    if (moisturePct < wp + 4) {
      droughtStress = Math.min(1, (wp + 6 - moisturePct) / 8);
    }
    if (farm.cropType !== 'rice' && moisturePct > fc + 0.55 * (sat - fc)) {
      aerationStress = Math.min(
        0.85,
        (moisturePct - (fc + 0.55 * (sat - fc))) / Math.max(sat - fc, 3),
      );
    }
    const stress = Math.max(droughtStress, aerationStress);

    let heatStress = 0;
    let coldStress = 0;
    if (tMaxC > heatThresh) heatStress = Math.min(0.85, (tMaxC - heatThresh) / 8);
    if (tMinC < coldThresh) coldStress = Math.min(0.85, (coldThresh - tMinC) / 7);
    const tempStress = Math.max(heatStress, coldStress);

    if (droughtStress > 0.68) severeDroughtStreak += 1;
    else severeDroughtStreak = 0;
    if (!cropFailed && severeDroughtStreak >= 26 && frac > 0.14) {
      cropFailed = true;
      failureReason = 'Crop desiccation failure after prolonged severe moisture deficit';
    }

    if (!cropFailed) {
      if (frac < 0.7) {
        rootCm = Math.min(
          variety.maxRootDepthCm,
          rootCm + ((variety.maxRootDepthCm - 12) / (variety.cycleDays * 0.6)) * (1 - aerationStress * 0.6) * (0.4 + 0.6 * (1 - droughtStress)),
        );
        heightM = Math.min(
          maxHeightM,
          heightM + (maxHeightM / (variety.cycleDays * 0.55)) * (1 - droughtStress * 0.7) * (1 - tempStress * 0.4) * (1 - overrides.fertilityStressPct / 150),
        );
        liveCanopyPct = Math.min(
          96 * (1 - overrides.fertilityStressPct / 200),
          liveCanopyPct + 2.4 * (1 - droughtStress * 0.85) * (1 - aerationStress * 0.6) * (1 - coldStress * 0.5),
        );
      }
      const senRate = (frac > 0.8 ? 1.15 : 0) + Math.max(0, droughtStress - 0.55) * 2.4 + Math.max(0, heatStress - 0.5) * 1.5;
      if (senRate > 0) {
        const drop = Math.min(liveCanopyPct - 2, senRate);
        if (drop > 0) {
          liveCanopyPct -= drop;
          senescencePct = Math.min(100, senescencePct + drop);
        }
      }
      biomass += Math.max(
        0,
        (liveCanopyPct / 100) *
          122 *
          (1 - stress * 0.68) *
          (1 - tempStress * 0.35) *
          (1 - overrides.fertilityStressPct / 150),
      );
    } else {
      liveCanopyPct = Math.max(1, liveCanopyPct * 0.85);
      senescencePct = Math.min(100, senescencePct + 8);
    }

    const grainProg = cropFailed ? 0 : Math.max(0, Math.min(1, (frac - 0.56) / 0.38));
    const estYieldTHa = Number(((biomass / 1000) * 0.48 * grainProg * (1 - stress * 0.25)).toFixed(2));

    const weatherSource: DailyWaterSimulationPoint['weatherSource'] = matched
      ? matched.source === 'forecast'
        ? 'open_meteo_forecast'
        : 'open_meteo_observed'
      : 'seasonal_expectation';

    points.push({
      day: d,
      date: isoDate,
      stage,
      developmentPct: Number((frac * 100).toFixed(1)),
      canopyPct: Math.round(liveCanopyPct),
      lai: Number(((liveCanopyPct / 100) * (farm.cropType === 'maize' ? 4.6 : 5.2)).toFixed(2)),
      plantHeightM: Number(heightM.toFixed(2)),
      rootDepthCm: Math.round(rootCm),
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
      heatStressIndex: Number(heatStress.toFixed(2)),
      coldStressIndex: Number(coldStress.toFixed(2)),
      aerationStressIndex: Number(aerationStress.toFixed(2)),
      senescencePct: Number(senescencePct.toFixed(1)),
      cropFailed,
      failureReason,
      dailyYieldEstimateTHa: estYieldTHa,
      gddCumulative: Math.round(gddSum),
      daysToHarvest: 0,
      estimatedHarvestDate: '',
      totalCycleDays: 0,
      tMaxC: Number(tMaxC.toFixed(1)),
      tMinC: Number(tMinC.toFixed(1)),
      weatherSource,
    });

    if ((d >= minDays && gddSum >= gddTarget) || (cropFailed && d >= 45)) {
      if (!cropFailed) points[points.length - 1].stage = 'Harvest';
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

  const isFailed = Boolean(finalPt?.cropFailed);
  const flwPts = series.filter((p) => p.stage === 'Flowering' || p.stage === 'Grain Formation');
  const flwStress =
    flwPts.length > 0
      ? flwPts.reduce((s, p) => s + Math.max(p.waterStressIndex, p.heatStressIndex), 0) / flwPts.length
      : avgStress;

  const hi0 = baseHi[farm.cropType] ?? 0.47;
  const effectiveHi = isFailed ? 0 : hi0 * Math.max(0.12, 1 - flwStress * 0.55);
  const rawBiomass = finalPt?.biomassKgHa ?? 0;

  const fScore = fertMult[farm.fertilizerApplication] ?? 0.96;
  const iScore = irrigMult[farm.irrigationMethod] ?? 1.0;
  const sScore = soilMult[farm.soilType] ?? 0.96;

  // Temperature fit penalty for severe heat or sub-threshold chill
  let tempFactor = 1.0;
  if (meanTempC !== undefined) {
    if (farm.cropType === 'wheat' && meanTempC > 30) tempFactor = 0.85;
    else if (farm.cropType === 'rice' && meanTempC < 17) tempFactor = 0.8;
    else if (farm.cropType === 'maize' && meanTempC > 34) tempFactor = 0.86;
  }

  const rawYieldKgHa = isFailed
    ? 0
    : Math.round(rawBiomass * effectiveHi * fScore * iScore * sScore * tempFactor);
  const estimatedYieldKgPerHa = Math.max(0, Math.min(12500, rawYieldKgHa));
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

export function buildPreviewCultivationRoadmap(
  farm: FarmProfile,
  series: DailyWaterSimulationPoint[],
  completedIds: string[] = [],
): CultivationActivityItem[] {
  const sown = new Date(farm.sowingDate || '2026-09-20');
  const todayIso = new Date().toISOString().slice(0, 10);
  const completedSet = new Set(completedIds);
  const stageDay = (target: string, fallback: number) =>
    series.find((p) => p.stage === target)?.day ?? fallback;
  const maxDay = Math.max(series.length - 1, 90);
  const waterDays = series.filter((p) => p.waterStressIndex > 0.25).length;

  const makeItem = (
    id: string,
    phase: string,
    activity_name: string,
    d0: number,
    d1: number,
    growth_stage: string,
    what_to_do: string,
    why_important: string,
    recommended_method: string,
    required_conditions: string,
    expected_benefit: string,
    warnings: string | null = null,
  ): CultivationActivityItem => {
    const dt0 = new Date(sown);
    dt0.setDate(dt0.getDate() + d0);
    const dt1 = new Date(sown);
    dt1.setDate(dt1.getDate() + d1);
    const sIso = dt0.toISOString().slice(0, 10);
    const eIso = dt1.toISOString().slice(0, 10);
    const status: CultivationActivityItem['status'] = completedSet.has(id)
      ? 'Completed'
      : sIso <= todayIso && todayIso <= eIso
        ? warnings
          ? 'Attention required'
          : 'Due today'
        : todayIso > eIso
          ? 'Delayed'
          : 'Upcoming';
    return {
      id,
      phase,
      activity_name,
      recommended_start_date: sIso,
      recommended_end_date: eIso,
      days_from_sowing: d1 < 0 ? `${Math.abs(d0)}–${Math.abs(d1)}d before sowing` : `DAS ${d0}–${d1}`,
      day_offset_start: d0,
      day_offset_end: d1,
      growth_stage,
      what_to_do,
      why_important,
      recommended_method,
      required_conditions,
      expected_benefit,
      warnings,
      status,
      completed: completedSet.has(id),
      source_reference:
        farm.cropType === 'rice'
          ? 'IRRI Rice Production Manual & FAO-56'
          : 'CIMMYT Agronomy Guide & FAO-56',
    };
  };

  const dGerm = stageDay('Germination', 5);
  const dVeg = stageDay(farm.cropType === 'maize' ? 'Vegetative' : 'Tillering', 18);
  const dFlw = stageDay('Flowering', Math.round(maxDay * 0.54));
  const dGrn = stageDay('Grain Formation', Math.round(maxDay * 0.68));
  const dMat = stageDay('Maturity', Math.round(maxDay * 0.9));

  return [
    makeItem(
      'pre_land_prep',
      'Before Sowing',
      'Land Preparation, Soil Test & Field Levelling',
      -20,
      -8,
      'Pre-sowing',
      `Prepare seedbed on ${farm.soilType} soil and test topsoil NPK/pH ahead of ${farm.cropType} establishment.`,
      'Ensures uniform seed-to-soil contact, root aeration, and drainage uniformity.',
      'Contour ploughing, perimeter drainage channels & field levelling',
      'Friable, non-waterlogged topsoil',
      'Uniform emergence and reduced runoff',
    ),
    makeItem(
      'sow_planting',
      'Sowing & Establishment',
      farm.cropType === 'rice' ? 'Transplanting / Rice Seeding' : 'Precision Seed Sowing',
      0,
      Math.max(3, dGerm),
      'Sowing / Germination',
      `Sow ${farm.cropVariety} using crop-specific spacing and check topsoil moisture.`,
      'Rapid germination secures optimal stand density.',
      `Light establishment moisture via ${farm.irrigationMethod.replace(/_/g, ' ')}`,
      'Moist seedbed above base germination temperature',
      'Synchronized emergence',
      waterDays > 6 ? 'Moisture deficit risk detected early — verify topsoil wetting.' : null,
    ),
    makeItem(
      'veg_irrig_sched',
      'Vegetative Development',
      'Vegetative Irrigation, Weed Control & Pest Scouting',
      dVeg,
      Math.max(dVeg + 14, dFlw - 6),
      farm.cropType === 'maize' ? 'Vegetative / Stem Elongation' : 'Tillering / Stem Elongation',
      'Deliver scheduled water supply, weed early before canopy closure, and scout foliage.',
      'Supports deep rooting and high leaf area before flowering.',
      `Scheduled ${farm.irrigationFrequency.replace(/_/g, ' ')} irrigation + inter-row weeding`,
      'Pause irrigation ahead of rain forecast',
      'Optimal tiller count and healthy green LAI',
    ),
    makeItem(
      'flw_critical_irrig',
      'Flowering & Reproductive',
      'Critical Flowering-Stage Water & Thermal Protection',
      dFlw,
      Math.max(dFlw + 7, dGrn - 1),
      'Flowering',
      'Prevent soil moisture stress during pollination/silking/anthesis and monitor heat waves.',
      'Flowering stress permanently cuts grain set.',
      'Maintain root-zone moisture at 60–80% available water capacity',
      'Cool/moderate canopy conditions',
      'Protects spikelet fertility and cob fill',
      waterDays > 10 ? 'Elevated moisture stress during season — prioritize flowering water.' : null,
    ),
    makeItem(
      'grn_filling_check',
      'Grain Development',
      'Grain Formation, Filling & Drainage Inspection',
      dGrn,
      Math.max(dGrn + 10, dMat - 3),
      'Grain Filling',
      'Sustain steady root-zone hydration while keeping surface drains open against heavy storms.',
      'Maximizes kernel weight and prevents late-season lodging.',
      'Moderate irrigation + perimeter drainage check',
      'Avoid waterlogging saturation in wheat/maize',
      'Full plump grain development',
    ),
    makeItem(
      'hrv_harvest_storage',
      'Harvest & Post-Harvest',
      'Irrigation Cessation, Harvest & Safe Grain Storage',
      dMat,
      maxDay,
      'Maturity / Harvest',
      'Withdraw irrigation 7–14 days pre-harvest, harvest at physiological maturity, and dry grain to safe storage moisture.',
      'Minimizes shattering, sprouting, and storage mold.',
      'Dry solar/clean-tarp drying prior to sealed storage',
      'Clear dry harvest window',
      'Preserves final harvest yield and grain grade',
    ),
  ];
}

export function buildPreviewRecommendations(
  farm: FarmProfile,
  series: DailyWaterSimulationPoint[],
  yieldEst: AgronomicYieldEstimate,
): YieldRecommendationItem[] {
  const recs: YieldRecommendationItem[] = [];
  const waterDays = series.filter((p) => p.waterStressIndex > 0.25).length;
  const aerDays = series.filter((p) => p.aerationStressIndex > 0.2).length;
  const heatDays = series.filter((p) => p.heatStressIndex > 0.2).length;
  const coldDays = series.filter((p) => p.coldStressIndex > 0.2).length;
  const recMm = computeRecommendedIrrigationPerEventMm(farm, series);
  const curMm = farm.waterSupplyMm ?? 0;

  if (waterDays >= 5 || (farm.irrigationMethod !== 'rainfed' && recMm > curMm * 1.15)) {
    recs.push({
      id: 'preview_water',
      problem: `Moisture deficit stress (${waterDays} stressed days; current dose ${curMm} mm vs modeled ~${recMm} mm)`,
      action: `Adjust Water Supply toward ~${recMm} mm per irrigation event, focusing on germination and flowering.`,
      timing: 'Apply across active vegetative through grain-filling stages',
      reason: 'Insufficient root-zone moisture reduces stomatal conductance and canopy expansion.',
      priority: 'High',
      expected_benefit: 'Supports stomatal cooling, biomass gain, and flowering fertility.',
      potential_gain_t_ha: null,
      source_reference: 'FAO-56 Water Balance Diagnostics',
    });
  }
  if (aerDays >= 4) {
    recs.push({
      id: 'preview_drain',
      problem: `Root-zone waterlogging / aeration stress (${aerDays} hypoxic days)`,
      action: 'Clear perimeter drains and avoid over-saturating soil above Field Capacity.',
      timing: 'Before forecasted rainfall events',
      reason: `${farm.cropType} roots suffer oxygen depletion during prolonged saturation.`,
      priority: 'High',
      expected_benefit: 'Protects active root elongation and nutrient uptake.',
      potential_gain_t_ha: null,
      source_reference: 'FAO-56 / USDA Soil Drainage Guidelines',
    });
  }
  if (heatDays >= 4) {
    recs.push({
      id: 'preview_heat',
      problem: `High-temperature stress (${heatDays} hot days)`,
      action: 'Schedule evening or early-morning irrigation ahead of peak warmth during flowering.',
      timing: 'Pre-flowering heat events',
      reason: 'High canopy heat triggers pollen sterility when soil is dry.',
      priority: 'Medium',
      expected_benefit: 'Reduces thermal spikelet damage.',
      potential_gain_t_ha: null,
      source_reference: 'CIMMYT / IRRI Thermal Agronomy',
    });
  }
  if (coldDays >= 4) {
    recs.push({
      id: 'preview_cold',
      problem: `Low-temperature delay / chill stress (${coldDays} cold days)`,
      action: 'Review planting window alignment and avoid cold-water inundation during germination.',
      timing: 'Seedling establishment & next-season sowing window',
      reason: 'Sub-base temperatures slow GDD accumulation and delay emergence.',
      priority: 'Medium',
      expected_benefit: 'Improves uniform emergence.',
      potential_gain_t_ha: null,
      source_reference: 'FAO AquaCrop Thermal Response',
    });
  }
  if (recs.length === 0) {
    recs.push({
      id: 'preview_optimal',
      problem: `Minimal abiotic stress modeled (${yieldEst.performanceGrade})`,
      action: 'Continue current irrigation schedule and track 7-day Open-Meteo rainfall forecasts.',
      timing: 'Weekly field inspection',
      reason: 'Current moisture and thermal trends support steady grain filling.',
      priority: 'Low',
      expected_benefit: 'Sustains projected yield potential.',
      potential_gain_t_ha: null,
      source_reference: 'FAO-56 Good Agricultural Practices',
    });
  }
  return recs;
}
