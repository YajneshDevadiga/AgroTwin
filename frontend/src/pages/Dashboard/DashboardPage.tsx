import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CloudSun,
  Droplets,
  FlaskConical,
  Layers,
  MapPin,
  Play,
  ScanLine,
  Sprout,
  Thermometer,
  TrendingUp,
  Wind,
} from 'lucide-react';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { GlobalLocationPicker } from '@/components/forms/GlobalLocationPicker';
import { DashboardFarmScene } from '@/components/three/DashboardFarmScene';
import { YieldSpotlightCard } from '@/components/common/YieldSpotlightCard';
import { describeWmoCode, useOpenMeteo } from '@/hooks/useOpenMeteo';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type {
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
  LAND_UNIT_SQM,
  computeAgronomicYieldEstimate,
  runDailyWaterBalanceModel,
} from '@/utils/cropScience';

function computeStageFromSowing(sowingDate: string): {
  ageDays: number;
  stageName: string;
  progress: number;
} {
  const sown = new Date(sowingDate);
  const now = new Date();
  const diffDays = Math.max(
    1,
    Math.floor((now.getTime() - sown.getTime()) / (1000 * 60 * 60 * 24)),
  );
  if (diffDays < 14) return { ageDays: diffDays, stageName: 'Germination', progress: 0.28 };
  if (diffDays < 45) return { ageDays: diffDays, stageName: 'Vegetative Growth', progress: 0.54 };
  if (diffDays < 85) return { ageDays: diffDays, stageName: 'Reproductive Phase', progress: 0.78 };
  if (diffDays < 120) return { ageDays: diffDays, stageName: 'Grain Maturity', progress: 0.94 };
  return { ageDays: diffDays, stageName: 'Harvest Ready', progress: 1.0 };
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const DashboardPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user,
    farms,
    activeFarmId,
    setActiveFarmLocation,
    addOrUpdateFarm,
    diseaseHistory,
    yieldHistory,
    notifications,
    language,
  } = useAppStore();

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  // 12 core farmer inputs synced to active farm
  const [location, setLocation] = useState<GlobalLocation>(activeFarm.location);
  const [areaValue, setAreaValue] = useState(String(activeFarm.landArea.value));
  const [areaUnit, setAreaUnit] = useState<LandUnit>(activeFarm.landArea.unit);
  const [landShape, setLandShape] = useState<LandShape>(activeFarm.landShape);
  const [cropType, setCropType] = useState<SupportedCrop>(activeFarm.cropType);
  const [cropVariety, setCropVariety] = useState(
    activeFarm.cropVariety ?? CROP_VARIETIES[activeFarm.cropType][0].label,
  );
  const [sowingDate, setSowingDate] = useState(activeFarm.sowingDate);
  const [soilType, setSoilType] = useState<SoilType>(activeFarm.soilType);
  const [irrigationMethod, setIrrigationMethod] = useState<IrrigationMethod>(
    activeFarm.irrigationMethod,
  );
  const [waterSupplyMm, setWaterSupplyMm] = useState(String(activeFarm.waterSupplyMm ?? 35));
  const [irrigationFrequency, setIrrigationFrequency] = useState<IrrigationFrequency>(
    activeFarm.irrigationFrequency ?? 'every_3_days',
  );
  const [initialMoisture, setInitialMoisture] = useState<InitialMoistureState>(
    activeFarm.initialSoilMoisture ?? 'moist',
  );
  const [fertilizerApp, setFertilizerApp] = useState<FertilizerApplication>(
    activeFarm.fertilizerApplication ?? 'balanced_npk',
  );

  useEffect(() => {
    setLocation(activeFarm.location);
    setAreaValue(String(activeFarm.landArea.value));
    setAreaUnit(activeFarm.landArea.unit);
    setLandShape(activeFarm.landShape);
    setCropType(activeFarm.cropType);
    setCropVariety(activeFarm.cropVariety ?? CROP_VARIETIES[activeFarm.cropType][0].label);
    setSowingDate(activeFarm.sowingDate);
    setSoilType(activeFarm.soilType);
    setIrrigationMethod(activeFarm.irrigationMethod);
    setWaterSupplyMm(String(activeFarm.waterSupplyMm ?? 35));
    setIrrigationFrequency(activeFarm.irrigationFrequency ?? 'every_3_days');
    setInitialMoisture(activeFarm.initialSoilMoisture ?? 'moist');
    setFertilizerApp(activeFarm.fertilizerApplication ?? 'balanced_npk');
  }, [activeFarm]);

  const [panelTab, setPanelTab] = useState<'field' | 'water'>('field');
  const [simStatus, setSimStatus] = useState<'idle' | 'demo_updated'>('idle');
  const [showSoilLayers, setShowSoilLayers] = useState(false);
  const [showRoots, setShowRoots] = useState(true);
  const [showIrrigation, setShowIrrigation] = useState(true);
  const [showWeatherFx, setShowWeatherFx] = useState(true);

  const weatherQuery = useOpenMeteo(location.latitude, location.longitude);
  const stage = useMemo(() => computeStageFromSowing(sowingDate), [sowingDate]);
  const latestYield = yieldHistory[0];
  const latestScan = diseaseHistory[0];
  const unreadAlerts = notifications.filter((n) => !n.read);

  const agronomicYield = useMemo(() => {
    const tempBase = weatherQuery.data?.current.temperatureC ?? 25;
    const rainBase = weatherQuery.data?.daily[0]?.precipitationMm ?? 2.2;
    const et0Base = weatherQuery.data?.daily[0]?.et0Mm ?? 4.2;
    const series = runDailyWaterBalanceModel(
      activeFarm,
      {
        waterSupplyMm: Number(waterSupplyMm) || 35,
        irrigationFrequency,
        initialSoilMoisturePct:
          initialMoisture === 'dry' ? 28 : initialMoisture === 'saturated' ? 90 : 58,
        tempOffsetC: 0,
        humidityPct: weatherQuery.data?.current.humidityPct ?? 65,
        rainMultiplier: 1,
        windSpeedKmh: weatherQuery.data?.current.windSpeedKmh ?? 10,
        solarRadiationWm2: weatherQuery.data?.current.solarRadiationWm2 ?? 520,
        cloudCoverPct: weatherQuery.data?.current.cloudCoverPct ?? 25,
        fertilityStressPct: 0,
        drainageRate: soilType === 'clay' ? 'poor' : 'well',
        groundwaterDepthM: activeFarm.scientificParams?.groundwaterDepthM ?? 3.5,
      },
      tempBase,
      rainBase,
      et0Base,
    );
    return computeAgronomicYieldEstimate(activeFarm, series, tempBase);
  }, [activeFarm, waterSupplyMm, irrigationFrequency, initialMoisture, soilType, weatherQuery.data]);

  const handleRunSimulation = (e: React.FormEvent) => {
    e.preventDefault();
    const numericArea = Math.max(0.01, Number(areaValue) || 1);
    const sqm = numericArea * LAND_UNIT_SQM[areaUnit].sqmPerUnit;
    const hectares = sqm / 10000;

    addOrUpdateFarm({
      ...activeFarm,
      location: {
        ...location,
        elevationMeters: weatherQuery.data?.elevationMeters ?? location.elevationMeters,
        timezone: weatherQuery.data?.timezone ?? location.timezone,
      },
      landArea: {
        value: numericArea,
        unit: areaUnit,
        hectares: Number(hectares.toFixed(3)),
      },
      landShape,
      cropType,
      cropVariety,
      sowingDate,
      soilType,
      irrigationMethod,
      waterSupplyMm: Number(waterSupplyMm) || 35,
      irrigationFrequency,
      initialSoilMoisture: initialMoisture,
      fertilizerApplication: fertilizerApp,
      updatedAt: new Date().toISOString(),
    });
    setSimStatus('demo_updated');
  };

  const bottomPanels = [
    {
      title: t('dashboard.cardDigitalTwinTitle'),
      subtitle: t('dashboard.cardDigitalTwinSub'),
      image: resolvePublicAsset(`/assets/crop-blocks/${cropType}-farm.webp`),
      to: '/digital-twin',
      icon: Layers,
    },
    {
      title: t('dashboard.cardYieldTitle'),
      subtitle: t('dashboard.cardYieldSub'),
      image: resolvePublicAsset('/assets/photographs/crop-wheat.jpg'),
      to: '/yield',
      icon: TrendingUp,
    },
    {
      title: t('dashboard.cardDiseaseTitle'),
      subtitle: t('dashboard.cardDiseaseSub'),
      image: resolvePublicAsset('/assets/photographs/crop-maize.jpg'),
      to: '/disease-detection',
      icon: ScanLine,
    },
    {
      title: t('dashboard.cardScenarioTitle'),
      subtitle: t('dashboard.cardScenarioSub'),
      image: resolvePublicAsset('/assets/photographs/crop-rice.jpg'),
      to: '/scenario-lab',
      icon: FlaskConical,
    },
  ];

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
        alt="Golden sunset over rolling agricultural fields and distant mountains"
        className="fixed inset-0 h-full w-full object-cover object-center"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(14, 19, 17, 0.46) 0%, rgba(20, 37, 27, 0.42) 44%, rgba(20, 37, 27, 0.88) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-5 pb-12 sm:px-6 lg:pl-20 lg:pr-8">
          {/* Top Overview Row */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="agro-glass-dark flex flex-wrap items-center justify-between gap-4 rounded-3xl px-6 py-4 lg:col-span-7"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#D4A373]">
                    {getGreeting()}, {user?.name ?? 'Grower'}
                  </span>
                  {activeFarm.isDemonstration && (
                    <span className="rounded-full bg-[#D4A373]/20 border border-[#D4A373]/40 px-2.5 py-0.5 text-[10px] font-semibold text-[#D4A373]">
                      {t('dashboard.demoProfile')}
                    </span>
                  )}
                </div>
                <h1 className="font-serif-editorial mt-1 text-2xl sm:text-3xl text-[#FEFAE0]">
                  {activeFarm.name}
                </h1>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#FEFAE0]/75">
                  <MapPin className="h-3.5 w-3.5 text-[#D4A373]" />
                  <span>{location.label}</span>
                  <span>·</span>
                  <span className="capitalize">{cropType}</span>
                  <span>·</span>
                  <span>{stage.stageName} (Day {stage.ageDays})</span>
                  {weatherQuery.data && (
                    <>
                      <span>·</span>
                      <span className="text-[#9EB8AA]">
                        {weatherQuery.data.localTimeFormatted} ({weatherQuery.data.timezoneAbbreviation})
                      </span>
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <div className="rounded-2xl bg-[#1B2622]/90 border border-[#D4A373]/45 px-3.5 py-2 text-right">
                  <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                    {t('dashboard.yieldEstimate')}
                  </p>
                  <p className="font-manrope text-sm font-bold text-[#E2B377]">
                    {(latestYield?.estimatedYieldKgPerHa ?? agronomicYield.estimatedYieldKgPerHa).toLocaleString()} kg/ha
                  </p>
                </div>
                <div className="rounded-2xl bg-[#1B2622]/78 border border-[#FEFAE0]/15 px-3.5 py-2 text-right">
                  <p className="text-[10px] uppercase tracking-wider text-[#FEFAE0]/70">
                    {t('dashboard.leafHealth')}
                  </p>
                  <p className="font-manrope text-sm font-bold text-[#FEFAE0]">
                    {latestScan ? latestScan.predictedClass : t('dashboard.noScanYet')}
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Open-Meteo Measured Weather Card */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06 }}
              className="agro-glass-dark flex items-center justify-between gap-4 rounded-3xl px-6 py-4 lg:col-span-5"
            >
              {weatherQuery.isLoading ? (
                <p className="text-xs text-[#FEFAE0]/75">Syncing Open-Meteo weather for {location.label}...</p>
              ) : weatherQuery.isError || !weatherQuery.data ? (
                <div className="flex items-center justify-between w-full gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#D4A373]">Weather Sync Unavailable</p>
                    <p className="text-[11px] text-[#FEFAE0]/70">Open-Meteo could not be reached right now.</p>
                  </div>
                  <Link
                    to="/weather"
                    className="rounded-full border border-[#D4A373]/40 px-3 py-1.5 text-xs font-semibold text-[#D4A373]"
                  >
                    Weather Center
                  </Link>
                </div>
              ) : (
                <>
                  <div>
                    <div className="flex items-center gap-2">
                      <CloudSun className="h-4 w-4 text-[#D4A373]" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9EB8AA]">
                        {t('dashboard.liveWeather')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="font-manrope text-2xl font-extrabold text-[#FEFAE0]">
                        {weatherQuery.data.current.temperatureC.toFixed(1)}°C
                      </span>
                      <span className="text-xs text-[#FEFAE0]/80">
                        {describeWmoCode(weatherQuery.data.current.weatherCode)}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="text-center">
                      <Droplets className="mx-auto h-3.5 w-3.5 text-[#D4A373]" />
                      <p className="mt-0.5 font-semibold">{weatherQuery.data.current.humidityPct}%</p>
                      <p className="text-[10px] text-[#FEFAE0]/60">Humid</p>
                    </div>
                    <div className="text-center">
                      <Wind className="mx-auto h-3.5 w-3.5 text-[#D4A373]" />
                      <p className="mt-0.5 font-semibold">
                        {weatherQuery.data.current.windSpeedKmh.toFixed(0)} km/h
                      </p>
                      <p className="text-[10px] text-[#FEFAE0]/60">Wind</p>
                    </div>
                    <div className="text-center">
                      <Thermometer className="mx-auto h-3.5 w-3.5 text-[#D4A373]" />
                      <p className="mt-0.5 font-semibold">
                        {(weatherQuery.data.daily[0]?.et0Mm ?? 0).toFixed(1)} mm
                      </p>
                      <p className="text-[10px] text-[#FEFAE0]/60">ET₀</p>
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </div>

          {/* Primary Crop Yield Prediction Spotlight */}
          <div className="mt-5">
            <YieldSpotlightCard
              farm={activeFarm}
              estimate={agronomicYield}
              mlResult={latestYield}
              actionTo="/yield"
              actionLabel="Run ML & SHAP Analysis"
              compact
            />
          </div>

          {/* Central 3D Farm + Right-Side 12-Input Panel */}
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="agro-glass-dark flex flex-col rounded-[30px] p-4 sm:p-5 lg:col-span-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#18221E] px-3 py-1 text-xs font-semibold text-[#FEFAE0]">
                    <Sprout className="h-3.5 w-3.5 text-[#D4A373]" />
                    {t('dashboard.interactiveTwin')}
                  </span>
                  <span className="rounded-full border border-[#D4A373]/35 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                    {t('dashboard.hotspotHint')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowSoilLayers((p) => !p)}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer ${
                      showSoilLayers ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#FEFAE0]/10 text-[#FEFAE0]/70'
                    }`}
                  >
                    {t('dashboard.soilStrata')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRoots((p) => !p)}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer ${
                      showRoots ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#FEFAE0]/10 text-[#FEFAE0]/70'
                    }`}
                  >
                    {t('dashboard.roots')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowIrrigation((p) => !p)}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer ${
                      showIrrigation ? 'bg-[#2F7A57] text-[#FEFAE0]' : 'bg-[#FEFAE0]/10 text-[#FEFAE0]/70'
                    }`}
                  >
                    {t('dashboard.irrigation')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWeatherFx((p) => !p)}
                    className={`rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer ${
                      showWeatherFx ? 'bg-[#D4A373] text-[#14251B]' : 'bg-[#FEFAE0]/10 text-[#FEFAE0]/70'
                    }`}
                  >
                    {t('dashboard.weather')}
                  </button>
                </div>
              </div>

              <DashboardFarmScene
                crop={cropType}
                soilType={soilType}
                irrigationMethod={irrigationMethod}
                landShape={landShape}
                hectares={activeFarm.landArea.hectares}
                dimensions={activeFarm.dimensions}
                polygon={activeFarm.polygon}
                growthProgress={stage.progress}
                soilMoisturePct={
                  initialMoisture === 'dry' ? 24 : initialMoisture === 'saturated' ? 88 : 58
                }
                showSoilSection={showSoilLayers}
                onSoilSectionChange={setShowSoilLayers}
                showRoots={showRoots}
                showWater={showIrrigation}
                weatherRain={showWeatherFx && (weatherQuery.data?.current.precipitationMm ?? 0) > 0.2}
                weatherCloudy={showWeatherFx && (weatherQuery.data?.current.cloudCoverPct ?? 0) > 65}
                windSpeedKmh={showWeatherFx ? (weatherQuery.data?.current.windSpeedKmh ?? 11) : 6}
                heightClass="h-[400px] sm:h-[470px]"
              />

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
                <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                    Simulation Status
                  </p>
                  <p className="mt-0.5 font-semibold text-[#FEFAE0]">
                    {simStatus === 'demo_updated'
                      ? 'Scene synced with 12 inputs'
                      : 'Interactive Preview Active'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                    Recent Disease Scans
                  </p>
                  <p className="mt-0.5 font-semibold text-[#FEFAE0]">
                    {diseaseHistory.length > 0
                      ? `${diseaseHistory.length} scan(s) recorded`
                      : 'No scans yet — Upload leaf'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#17201D]/82 border border-[#FEFAE0]/10 px-4 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#9EB8AA]">
                      Farm Alerts
                    </p>
                    <p className="mt-0.5 font-semibold text-[#FEFAE0]">
                      {unreadAlerts.length} active notice(s)
                    </p>
                  </div>
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#D4A373]" />
                </div>
              </div>
            </section>

            {/* RIGHT SIDE: 12 Main Farmer Inputs */}
            <aside className="agro-glass-dark rounded-[30px] p-5 sm:p-6 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4A373]">
                    {t('dashboard.mainInputsBadge')}
                  </p>
                  <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                    {t('dashboard.configureField')}
                  </h2>
                </div>
                <Link
                  to="/farm-inputs"
                  className="rounded-full border border-[#FEFAE0]/20 px-3 py-1 text-[11px] font-semibold text-[#FEFAE0] hover:bg-[#23312C]"
                >
                  {t('dashboard.wizardLink')}
                </Link>
              </div>

              <div className="mt-3 grid grid-cols-2 rounded-full bg-[#0F1413] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setPanelTab('field')}
                  className={`rounded-full py-1.5 font-semibold cursor-pointer ${
                    panelTab === 'field' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/75'
                  }`}
                >
                  {t('dashboard.tabField')}
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('water')}
                  className={`rounded-full py-1.5 font-semibold cursor-pointer ${
                    panelTab === 'water' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/75'
                  }`}
                >
                  {t('dashboard.tabWater')}
                </button>
              </div>

              <form onSubmit={handleRunSimulation} className="mt-3.5 space-y-3 text-xs">
                {panelTab === 'field' ? (
                  <>
                    {/* 1. Worldwide Location Picker */}
                    <GlobalLocationPicker
                      value={location}
                      language={language}
                      compact
                      onChange={(loc) => {
                        setLocation(loc);
                        setActiveFarmLocation(loc);
                      }}
                    />

                    {/* 2. Land Area + Unit */}
                    <div className="grid grid-cols-5 gap-2">
                      <label className="col-span-3 block">
                        <span className="font-semibold text-[#FEFAE0]/85">2. Land Area</span>
                        <input
                          type="number"
                          min="0.05"
                          step="0.1"
                          value={areaValue}
                          onChange={(e) => setAreaValue(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-3 py-2 text-xs text-[#FEFAE0]"
                        />
                      </label>
                      <label className="col-span-2 block">
                        <span className="font-semibold text-[#FEFAE0]/85">Unit</span>
                        <select
                          value={areaUnit}
                          onChange={(e) => setAreaUnit(e.target.value as LandUnit)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2 py-2 text-xs text-[#FEFAE0]"
                        >
                          {(Object.keys(LAND_UNIT_SQM) as LandUnit[]).map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* 3. Land Shape */}
                    <div>
                      <span className="font-semibold text-[#FEFAE0]/85">3. Land Shape</span>
                      <div className="mt-1 grid grid-cols-3 gap-1.5">
                        {(['rectangular', 'square', 'irregular'] as LandShape[]).map((shape) => (
                          <button
                            key={shape}
                            type="button"
                            onClick={() => setLandShape(shape)}
                            className={`rounded-xl py-1.5 text-[11px] font-semibold capitalize cursor-pointer ${
                              landShape === shape
                                ? 'bg-[#D4A373] text-[#14251B]'
                                : 'border border-[#FEFAE0]/15 bg-[#17201D]/72 text-[#FEFAE0]/80'
                            }`}
                          >
                            {shape}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4. Crop Type */}
                    <div>
                      <span className="font-semibold text-[#FEFAE0]/85">4. Crop Type</span>
                      <div className="mt-1 grid grid-cols-3 gap-1.5">
                        {(['rice', 'wheat', 'maize'] as SupportedCrop[]).map((crop) => (
                          <button
                            key={crop}
                            type="button"
                            onClick={() => {
                              setCropType(crop);
                              setCropVariety(CROP_VARIETIES[crop][0].label);
                            }}
                            className={`rounded-xl py-1.5 text-[11px] font-semibold capitalize cursor-pointer ${
                              cropType === crop
                                ? 'bg-[#2F7A57] text-[#FEFAE0] border border-[#D4A373]/60'
                                : 'border border-[#FEFAE0]/15 bg-[#17201D]/72 text-[#FEFAE0]/80'
                            }`}
                          >
                            {crop}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 5. Sowing Date & 12. Crop Variety */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="flex items-center gap-1 font-semibold text-[#FEFAE0]/85">
                          <Calendar className="h-3 w-3 text-[#D4A373]" />
                          5. Sowing Date
                        </span>
                        <input
                          type="date"
                          value={sowingDate}
                          onChange={(e) => setSowingDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">12. Crop Variety</span>
                        <select
                          value={cropVariety}
                          onChange={(e) => setCropVariety(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2 py-2 text-xs text-[#FEFAE0]"
                        >
                          {CROP_VARIETIES[cropType].map((v) => (
                            <option key={v.id} value={v.label}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    {/* 6. Soil Type & 7. Irrigation Method */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">6. Soil Type</span>
                        <select
                          value={soilType}
                          onChange={(e) => setSoilType(e.target.value as SoilType)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        >
                          <option value="loamy">Loamy</option>
                          <option value="clay">Clay</option>
                          <option value="sandy">Sandy</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">7. Irrigation</span>
                        <select
                          value={irrigationMethod}
                          onChange={(e) => setIrrigationMethod(e.target.value as IrrigationMethod)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        >
                          <option value="flood">Flood</option>
                          <option value="drip">Drip</option>
                          <option value="sprinkler">Sprinkler</option>
                          <option value="furrow">Furrow</option>
                          <option value="rainfed">Rainfed</option>
                          <option value="alternate_wetting_drying">AWD (Rice)</option>
                        </select>
                      </label>
                    </div>

                    {/* 8. Water Supply & 9. Frequency */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">8. Supply (mm)</span>
                        <input
                          type="number"
                          min="0"
                          value={waterSupplyMm}
                          onChange={(e) => setWaterSupplyMm(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-3 py-2 text-xs text-[#FEFAE0]"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">9. Frequency</span>
                        <select
                          value={irrigationFrequency}
                          onChange={(e) => setIrrigationFrequency(e.target.value as IrrigationFrequency)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        >
                          <option value="daily">Daily</option>
                          <option value="every_3_days">Every 3 Days</option>
                          <option value="weekly">Weekly</option>
                          <option value="biweekly">Biweekly</option>
                          <option value="stage_based">Stage-based</option>
                          <option value="rainfed_only">Rainfed Only</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                    </div>

                    {/* 10. Initial Soil Moisture & 11. Fertilizer */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">10. Initial Moisture</span>
                        <select
                          value={initialMoisture}
                          onChange={(e) => setInitialMoisture(e.target.value as InitialMoistureState)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        >
                          <option value="dry">Dry</option>
                          <option value="moist">Moist</option>
                          <option value="saturated">Saturated</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#FEFAE0]/85">11. Fertilizer</span>
                        <select
                          value={fertilizerApp}
                          onChange={(e) => setFertilizerApp(e.target.value as FertilizerApplication)}
                          className="mt-1 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#141B18]/92 px-2.5 py-2 text-xs text-[#FEFAE0]"
                        >
                          <option value="balanced_npk">Balanced NPK</option>
                          <option value="urea_split">Urea Split</option>
                          <option value="organic">Organic</option>
                          <option value="none">None</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  className="agro-gold-glow mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[#D4A373] px-5 py-3 text-sm font-bold text-[#14251B] transition-transform hover:scale-[1.01] hover:bg-[#E2B587] cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{t('common.runSimulation')}</span>
                </button>
              </form>
            </aside>
          </div>

          {/* BOTTOM FOUR FEATURE PANELS */}
          <section aria-label="Core AgroTwin modules" className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {bottomPanels.map((panel) => {
              const Icon = panel.icon;
              return (
                <Link
                  key={panel.title}
                  to={panel.to}
                  className="group relative h-44 overflow-hidden rounded-[26px] border border-[#FEFAE0]/20 shadow-xl transition-transform hover:-translate-y-1"
                >
                  <img
                    src={panel.image}
                    alt={panel.title}
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(14, 19, 17, 0.20) 0%, rgba(20, 37, 27, 0.92) 100%)',
                    }}
                  />
                  <div className="relative z-10 flex h-full flex-col justify-between p-5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#161E1B]/85 text-[#D4A373] border border-[#D4A373]/30">
                        <Icon className="h-4 w-4" />
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-[#FEFAE0]/80 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </div>
                    <div>
                      <h3 className="font-serif-editorial text-xl text-[#FEFAE0]">
                        {panel.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#FEFAE0]/75">{panel.subtitle}</p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </section>
        </main>
      </div>
    </div>
  );
};
