export type SupportedCrop = 'rice' | 'wheat' | 'maize';
export type SoilType = 'clay' | 'loamy' | 'sandy' | 'unknown';
export type LandUnit = 'acres' | 'hectares' | 'sqm' | 'sqft' | 'bigha' | 'guntha';
export type LandShape = 'rectangular' | 'square' | 'irregular';
export type IrrigationMethod =
  | 'flood'
  | 'drip'
  | 'sprinkler'
  | 'furrow'
  | 'rainfed'
  | 'alternate_wetting_drying';

export type IrrigationFrequency =
  | 'daily'
  | 'every_3_days'
  | 'weekly'
  | 'biweekly'
  | 'stage_based'
  | 'rainfed_only'
  | 'unknown';

export type InitialMoistureState = 'dry' | 'moist' | 'saturated' | 'unknown';

export type FertilizerApplication =
  | 'none'
  | 'organic'
  | 'balanced_npk'
  | 'urea_split'
  | 'custom'
  | 'unknown';

export type SupportedLanguage = string; // Standardized BCP 47 identifiers

export interface AuthUser {
  id: string;
  name: string;
  username?: string;
  mobileNumber?: string | null;
  countryCode?: string | null;
  email?: string | null;
  emailVerified: boolean;
  avatarUrl?: string;
}

export interface GlobalLocation {
  label: string;
  country?: string;
  countryCode?: string;
  region?: string;
  locality?: string;
  latitude: number;
  longitude: number;
  elevationMeters?: number;
  timezone?: string;
  source: 'search' | 'map_pin' | 'geolocation' | 'manual_coords' | 'default_demo';
}

export interface AdvancedScientificParams {
  soilDepthCm: number;
  fieldCapacityPct: number;
  wiltingPointPct: number;
  saturationPct: number;
  hydraulicConductivityMmDay: number;
  organicMatterPct: number;
  soilPh: number;
  nitrogenKgHa: number;
  phosphorusKgHa: number;
  potassiumKgHa: number;
  plantingDensityPerSqm: number;
  rowSpacingCm: number;
  plantSpacingCm: number;
  sowingDepthCm: number;
  groundwaterDepthM: number;
  landSlopePct: number;
  drainageClass: 'well' | 'moderate' | 'poor';
  irrigationEfficiencyPct: number;
}

export interface FarmProfile {
  id: string;
  name: string;
  // 1. Farm location
  location: GlobalLocation;
  // 2. Land area
  landArea: {
    value: number;
    unit: LandUnit;
    hectares: number;
  };
  // 3. Land shape & geometry
  landShape: LandShape;
  dimensions?: {
    lengthMeters: number;
    widthMeters: number;
  };
  polygon?: Array<{ x: number; y: number }>;
  geoPolygon?: Array<[number, number]>; // [lat, lon] when drawn on world map
  // 4. Crop type
  cropType: SupportedCrop;
  // 5. Sowing date
  sowingDate: string;
  // 6. Soil type
  soilType: SoilType;
  // 7. Irrigation method
  irrigationMethod: IrrigationMethod;
  // 8. Water supply quantity (mm per event, null when unknown)
  waterSupplyMm: number | null;
  // 9. Irrigation frequency
  irrigationFrequency: IrrigationFrequency;
  // 10. Initial soil moisture
  initialSoilMoisture: InitialMoistureState;
  initialSoilMoisturePct?: number | null;
  // 11. Fertilizer application
  fertilizerApplication: FertilizerApplication;
  optionalFertilizer?: string;
  // 12. Crop variety
  cropVariety: string;
  // Expandable Advanced Scientific Settings
  scientificParams?: Partial<AdvancedScientificParams>;
  updatedAt: string;
}

export interface WeatherCurrent {
  temperatureC: number;
  humidityPct: number;
  windSpeedKmh: number;
  rainfallMm: number;
  rainfallProbabilityPct: number;
  solarRadiationWm2: number;
  conditionLabel: string;
  observedAt: string;
  source: 'open-meteo';
}

export interface YieldPredictionResponse {
  modelName: 'random_forest' | 'xgboost';
  modelVersion: string;
  crop: SupportedCrop;
  estimatedYieldKgPerHa: number;
  estimatedTotalProductionKg: number;
  uncertaintyRangeKgPerHa?: [number, number];
  shapFactors: Array<{
    feature: string;
    impact: number;
  }>;
  generatedAt: string;
  source: 'ml_backend';
}

export type QualitativeUncertainty =
  | 'likely_condition'
  | 'multiple_possible_conditions'
  | 'insufficient_visual_evidence'
  | 'unsupported_crop'
  | 'unknown_condition'
  | 'additional_photographs_required';

export type DiseaseAnalysisMode = 'hybrid' | 'online_ai' | 'local_cnn';

export interface AlternativeDiseaseCondition {
  name: string;
  scientific_name?: string | null;
  category: string;
  rationale: string;
}

export interface ScientificDiseaseReference {
  name: string;
  url: string;
  retrieved_at: string;
}

export interface ImageQualityReportItem {
  image_index: number;
  filename: string;
  plant_part_hint: string;
  width: number;
  height: number;
  sharpness_score: number;
  mean_brightness: number;
  is_blurry: boolean;
  is_low_detail_or_blank: boolean;
  warnings: string[];
}

export interface DiseaseDetectionResponse {
  // Primary structured hybrid AI fields
  scan_id?: string | null;
  crop_name: SupportedCrop | 'uncertain';
  recognized_crop: string;
  manual_crop_selected?: string | null;
  crop_mismatch_requires_confirmation: boolean;
  plant_part: string;
  plant_condition: string;
  suspected_disease: string;
  scientific_pathogen?: string | null;
  disease_category: string;
  visible_symptoms: string[];
  visual_evidence_explanation: string;
  alternative_possible_diseases: AlternativeDiseaseCondition[];
  possible_causes: string[];
  environmental_risk_factors: string[];
  confidence_score?: number | null;
  qualitative_uncertainty: QualitativeUncertainty;
  severity_estimate: string;
  immediate_management_guidance: string[];
  long_term_prevention: string[];
  cultural_management_practices: string[];
  ipm_guidance: string[];
  additional_photographs_required: string[];
  recommended_next_steps: string[];
  scientific_references: ScientificDiseaseReference[];
  analysis_engine: string;
  analysis_mode: DiseaseAnalysisMode | string;
  model_version: string;
  analyzed_at: string;
  uncertainty_status: boolean;
  engine_disagreement?: string | null;
  limitations: string;
  language: string;
  machine_translated_notice?: string | null;
  image_quality_reports: ImageQualityReportItem[];
  gradcam_url?: string | null;

  // Backward-compatible compact aliases
  crop: SupportedCrop;
  predictedClass: string;
  isHealthy: boolean;
  confidence: number;
  gradCamHeatmapUrl?: string;
  symptoms: string[];
  managementGuidance: string[];
  modelArchitecture: string;
  analyzedAt: string;
  source: string;
  top_probabilities?: Record<string, number>;
}

export interface DiseaseCapabilitiesResponse {
  supported_crops: SupportedCrop[];
  analysis_modes: string[];
  default_mode: DiseaseAnalysisMode | string;
  online_vision: {
    enabled: boolean;
    provider: string | null;
    model: string | null;
    configured_and_ready: boolean;
  };
  local_cnn: {
    enabled: boolean;
    trained_weights_available: boolean;
    architecture: string;
    registry: Record<string, unknown> | null;
  };
  knowledge_base: {
    enabled: boolean;
    documented_conditions: number;
    verified_sources: Array<{ name: string; url: string }>;
  };
  setup_instructions?: string | null;
}

export interface CultivationActivityItem {
  id: string;
  phase: string;
  activity_name: string;
  recommended_start_date: string;
  recommended_end_date: string;
  days_from_sowing: string;
  day_offset_start: number;
  day_offset_end: number;
  growth_stage: string;
  what_to_do: string;
  why_important: string;
  recommended_method: string;
  required_conditions: string;
  expected_benefit: string;
  warnings?: string | null;
  status: 'Upcoming' | 'Due today' | 'Completed' | 'Delayed' | 'Attention required';
  completed: boolean;
  source_reference: string;
}

export interface YieldRecommendationItem {
  id: string;
  problem: string;
  action: string;
  timing: string;
  reason: string;
  priority: 'High' | 'Medium' | 'Low';
  expected_benefit: string;
  potential_gain_t_ha?: number | null;
  source_reference: string;
}

export interface SimulationTimelineRow {
  day: number;
  date: string;
  stage: string;
  detailedStage?: string;
  developmentPct?: number;
  daysToHarvest: number;
  estimatedHarvestDate: string;
  gddCum: number;
  canopyCoverPct: number;
  lai: number;
  plantHeightM: number;
  rootDepthM: number;
  soilMoisturePct: number;
  soilMoistureTopPct?: number;
  pondedDepthMm: number;
  et0Mm: number;
  etcMm: number;
  irrigationMm: number;
  rainMm: number;
  waterStressIdx: number;
  tempStressIdx?: number;
  droughtStressIdx?: number;
  heatStressIdx?: number;
  coldStressIdx?: number;
  aerationStressIdx?: number;
  fertilityStressIdx?: number;
  wiltingIdx?: number;
  senescencePct?: number;
  dailyYieldEstimateTHa?: number;
  biomassTHa: number;
  runoffMm?: number;
  infiltrationMm?: number;
  drainageMm?: number;
  soilTempC?: number | null;
  tMaxC?: number | null;
  tMinC?: number | null;
  availableWaterMm?: number | null;
  weatherSource?: string;
  cropFailed?: boolean;
}

export interface SimulationOutputs {
  id?: string;
  cropAgeDays: number;
  growthStage: 'sowing' | 'germination' | 'vegetative' | 'reproductive' | 'maturity' | 'harvest' | 'crop_failed';
  growingDegreeDays: number;
  canopyCoverPct: number;
  biomassKgPerHa: number;
  soilWaterBalanceMm: number;
  evapotranspirationMmDay: number;
  waterStressIndex: number;
  irrigationDemandMm: number;
  recommendedIrrigationMm?: number;
  waterSupplyMm?: number;
  effectiveDayIndex?: number;
  totalDrainageMm?: number;
  totalRunoffMm?: number;
  totalInfiltrationMm?: number;
  totalRainMm?: number;
  totalEtcMm?: number;
  totalEt0Mm?: number;
  totalEffectiveIrrigationMm?: number;
  totalGrossIrrigationMm?: number;
  waterProductivityKgM3?: number;
  estimatedHarvestDate: string;
  cycleDays?: number;
  simulatedYieldKgPerHa: number;
  estimatedYieldTonnesPerHa?: number;
  estimatedYieldPerAcre?: number;
  estimatedTotalTonnes?: number;
  referencePotentialYieldTHa?: number | null;
  yieldReductionTHa?: number | null;
  yieldLossPct?: number | null;
  cropCondition?: string;
  cropFailed?: boolean;
  failureReason?: string | null;
  failureRisk?: string;
  limitingFactors?: string[];
  finalBiomassTHa?: number;
  harvestIndex?: number;
  waterStressDays?: number;
  heatStressDays?: number;
  coldStressDays?: number;
  aerationStressDays?: number;
  meanWaterStressIdx?: number;
  meanHeatStressIdx?: number;
  meanColdStressIdx?: number;
  meanAerationStressIdx?: number;
  fertilityStressIdx?: number;
  referenceBiomassSeries?: number[];
  roadmap?: CultivationActivityItem[];
  recommendations?: YieldRecommendationItem[];
  isDemonstration: boolean;
  timeline?: SimulationTimelineRow[];
}
