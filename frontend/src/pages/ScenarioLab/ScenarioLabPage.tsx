import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlaskConical, Play } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { DashboardFarmScene } from '@/components/three/DashboardFarmScene';
import { useOpenMeteo } from '@/hooks/useOpenMeteo';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type { IrrigationFrequency, IrrigationMethod, SoilType } from '@/types/agrotwin';
import {
  computeAgronomicYieldEstimate,
  CROP_VARIETIES,
  runDailyWaterBalanceModel,
} from '@/utils/cropScience';

export const ScenarioLabPage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);
  const baselineFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const weatherQuery = useOpenMeteo(
    baselineFarm.location.latitude,
    baselineFarm.location.longitude,
  );

  const [tempShiftC, setTempShiftC] = useState(1.5);
  const [rainShiftPct, setRainShiftPct] = useState(-20);
  const [altHumidityPct, setAltHumidityPct] = useState(62);
  const [altWindSpeedKmh, setAltWindSpeedKmh] = useState(14);
  const [altSolarWm2, setAltSolarWm2] = useState(540);
  const [altCloudCoverPct, setAltCloudCoverPct] = useState(25);
  const [altInitialMoisturePct, setAltInitialMoisturePct] = useState(
    baselineFarm.initialSoilMoisturePct ?? 58,
  );
  const [altIrrigation, setAltIrrigation] = useState<IrrigationMethod>('drip');
  const [altIrrigationFrequency, setAltIrrigationFrequency] = useState<IrrigationFrequency>(
    baselineFarm.irrigationFrequency ?? 'every_3_days',
  );
  const [altSoil, setAltSoil] = useState<SoilType>(baselineFarm.soilType);
  const [altVariety, setAltVariety] = useState<string>(
    baselineFarm.cropVariety ?? CROP_VARIETIES[baselineFarm.cropType][0].label,
  );
  const [irrigationQtyMm, setIrrigationQtyMm] = useState(28);
  const [altSowingDate, setAltSowingDate] = useState<string>(baselineFarm.sowingDate);
  const [fertilityStressPct, setFertilityStressPct] = useState(0);
  const [timelineDay, setTimelineDay] = useState(65);
  const [scenarioRan, setScenarioRan] = useState(true);

  const baseTemp = weatherQuery.data?.current.temperatureC ?? 25;
  const baseRain = weatherQuery.data?.daily[0]?.precipitationMm ?? 2.5;
  const baseEt0 = weatherQuery.data?.daily[0]?.et0Mm ?? 4.2;

  const baselineSeries = useMemo(
    () =>
      runDailyWaterBalanceModel(
        baselineFarm,
        {
          waterSupplyMm: baselineFarm.waterSupplyMm ?? 35,
          irrigationFrequency: baselineFarm.irrigationFrequency ?? 'every_3_days',
          initialSoilMoisturePct:
            baselineFarm.initialSoilMoisturePct ??
            weatherQuery.data?.current.soilMoistureEstimatePct ??
            58,
          tempOffsetC: 0,
          humidityPct: weatherQuery.data?.current.humidityPct ?? 65,
          rainMultiplier: 1,
          windSpeedKmh: weatherQuery.data?.current.windSpeedKmh ?? 10,
          solarRadiationWm2: weatherQuery.data?.current.solarRadiationWm2 ?? 520,
          cloudCoverPct: weatherQuery.data?.current.cloudCoverPct ?? 25,
          fertilityStressPct: 0,
          drainageRate: baselineFarm.soilType === 'clay' ? 'poor' : 'well',
          groundwaterDepthM: 3.5,
        },
        baseTemp,
        baseRain,
        baseEt0,
      ),
    [baselineFarm, weatherQuery.data, baseTemp, baseRain, baseEt0],
  );

  const altSeries = useMemo(
    () =>
      runDailyWaterBalanceModel(
        {
          ...baselineFarm,
          sowingDate: altSowingDate || baselineFarm.sowingDate,
          soilType: altSoil,
          irrigationMethod: altIrrigation,
          cropVariety: altVariety,
        },
        {
          waterSupplyMm: irrigationQtyMm,
          irrigationFrequency: altIrrigation === 'rainfed' ? 'rainfed_only' : altIrrigationFrequency,
          initialSoilMoisturePct: altInitialMoisturePct,
          tempOffsetC: tempShiftC,
          humidityPct: altHumidityPct,
          rainMultiplier: Math.max(0.2, 1 + rainShiftPct / 100),
          windSpeedKmh: altWindSpeedKmh,
          solarRadiationWm2: altSolarWm2,
          cloudCoverPct: altCloudCoverPct,
          fertilityStressPct,
          drainageRate: altSoil === 'clay' ? 'poor' : 'well',
          groundwaterDepthM: 3.5,
        },
        baseTemp,
        baseRain,
        baseEt0,
      ),
    [
      baselineFarm,
      altSowingDate,
      altSoil,
      altIrrigation,
      altIrrigationFrequency,
      altVariety,
      irrigationQtyMm,
      altInitialMoisturePct,
      tempShiftC,
      altHumidityPct,
      rainShiftPct,
      altWindSpeedKmh,
      altSolarWm2,
      altCloudCoverPct,
      fertilityStressPct,
      baseTemp,
      baseRain,
      baseEt0,
    ],
  );

  const baseYieldEst = useMemo(
    () => computeAgronomicYieldEstimate(baselineFarm, baselineSeries, baseTemp),
    [baselineFarm, baselineSeries, baseTemp],
  );
  const altYieldEst = useMemo(
    () => computeAgronomicYieldEstimate(
      {
        ...baselineFarm,
        sowingDate: altSowingDate || baselineFarm.sowingDate,
        soilType: altSoil,
        irrigationMethod: altIrrigation,
        cropVariety: altVariety,
      },
      altSeries,
      baseTemp + tempShiftC,
    ),
    [baselineFarm, altSowingDate, altSoil, altIrrigation, altVariety, altSeries, baseTemp, tempShiftC],
  );

  const baseEnd = baselineSeries[baselineSeries.length - 1];
  const altEnd = altSeries[altSeries.length - 1];
  const baseWaterTotal = baselineSeries.reduce((s, d) => s + d.etMm, 0);
  const altWaterTotal = altSeries.reduce((s, d) => s + d.etMm, 0);

  const compareChart = [
    {
      metric: 'Final Biomass (kg/ha)',
      Baseline: baseEnd?.biomassKgHa ?? 0,
      Alternative: altEnd?.biomassKgHa ?? 0,
    },
    {
      metric: 'Total Irrigation (mm)',
      Baseline: baseWaterTotal,
      Alternative: altWaterTotal,
    },
    {
      metric: 'Avg Moisture (%)',
      Baseline: Math.round(baselineSeries.reduce((s, d) => s + d.soilMoisturePct, 0) / baselineSeries.length),
      Alternative: Math.round(altSeries.reduce((s, d) => s + d.soilMoisturePct, 0) / altSeries.length),
    },
  ];

  const applyPreset = (preset: 'shortage' | 'excess' | 'drip') => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    if (preset === 'shortage') {
      setRainShiftPct(-40);
      setIrrigationQtyMm(12);
      setTempShiftC(2.5);
      setAltIrrigation('rainfed');
    } else if (preset === 'excess') {
      setRainShiftPct(40);
      setIrrigationQtyMm(60);
      setTempShiftC(0);
      setAltIrrigation('flood');
    } else {
      setRainShiftPct(0);
      setIrrigationQtyMm(24);
      setTempShiftC(0);
      setAltIrrigation('drip');
    }
    setScenarioRan(true);
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
        alt="Scenario comparison backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.56) 0%, rgba(20, 37, 27, 0.76) 50%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                <FlaskConical className="h-3.5 w-3.5" />
                {t('scenario.eyebrow')}
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('scenario.title')}
              </h1>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => applyPreset('shortage')}
                className="rounded-full border border-[#D4A373]/40 bg-[#161E1B]/88 px-3.5 py-1.5 font-semibold text-[#D4A373] cursor-pointer"
              >
                Water Shortage
              </button>
              <button
                type="button"
                onClick={() => applyPreset('excess')}
                className="rounded-full border border-[#D4A373]/40 bg-[#161E1B]/88 px-3.5 py-1.5 font-semibold text-[#D4A373] cursor-pointer"
              >
                Excess Irrigation
              </button>
              <button
                type="button"
                onClick={() => applyPreset('drip')}
                className="rounded-full border border-[#3E8E63] bg-[#18221E]/70 px-3.5 py-1.5 font-semibold text-[#FEFAE0] cursor-pointer"
              >
                Precision Drip
              </button>
            </div>
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-5">
              <GuestRestrictionPrompt featureName="What-If Scenario Simulation" />
            </div>
          )}

          {/* Scenario Controls */}
          <section className="agro-glass-dark mt-5 rounded-[28px] p-6">
            <fieldset disabled={isGuestUser} className="contents">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <label>
                <span className="font-semibold text-[#D4A373]">
                  Temp Shift ({tempShiftC > 0 ? `+${tempShiftC}` : tempShiftC}°C)
                </span>
                <input
                  type="range"
                  min={-3}
                  max={5}
                  step={0.5}
                  value={tempShiftC}
                  onChange={(e) => setTempShiftC(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Rainfall Shift ({rainShiftPct > 0 ? `+${rainShiftPct}` : rainShiftPct}%)
                </span>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={5}
                  value={rainShiftPct}
                  onChange={(e) => setRainShiftPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">Alternative Irrigation</span>
                <select
                  value={altIrrigation}
                  onChange={(e) => setAltIrrigation(e.target.value as IrrigationMethod)}
                  className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-2 text-xs text-[#FEFAE0]"
                >
                  <option value="drip">Drip</option>
                  <option value="sprinkler">Sprinkler</option>
                  <option value="furrow">Furrow</option>
                  <option value="flood">Flood</option>
                  <option value="rainfed">Rainfed</option>
                  <option value="alternate_wetting_drying">AWD</option>
                </select>
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">Alternative Soil</span>
                <select
                  value={altSoil}
                  onChange={(e) => setAltSoil(e.target.value as SoilType)}
                  className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-2 text-xs text-[#FEFAE0]"
                >
                  <option value="loamy">Loamy</option>
                  <option value="clay">Clay</option>
                  <option value="sandy">Sandy</option>
                </select>
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Water Supply Dose ({irrigationQtyMm} mm)
                </span>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={2}
                  value={irrigationQtyMm}
                  onChange={(e) => setIrrigationQtyMm(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">Irrigation Frequency</span>
                <select
                  value={altIrrigationFrequency}
                  onChange={(e) => setAltIrrigationFrequency(e.target.value as IrrigationFrequency)}
                  className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-2 text-xs text-[#FEFAE0]"
                >
                  <option value="daily">Daily</option>
                  <option value="every_3_days">Every 3 Days</option>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="stage_based">Stage-Based</option>
                  <option value="rainfed_only">Rainfed Only</option>
                </select>
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Initial Soil Moisture ({altInitialMoisturePct}%)
                </span>
                <input
                  type="range"
                  min={15}
                  max={95}
                  value={altInitialMoisturePct}
                  onChange={(e) => setAltInitialMoisturePct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Humidity ({altHumidityPct}%)
                </span>
                <input
                  type="range"
                  min={15}
                  max={98}
                  value={altHumidityPct}
                  onChange={(e) => setAltHumidityPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Wind Speed ({altWindSpeedKmh} km/h)
                </span>
                <input
                  type="range"
                  min={0}
                  max={50}
                  value={altWindSpeedKmh}
                  onChange={(e) => setAltWindSpeedKmh(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Cloud Cover ({altCloudCoverPct}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={altCloudCoverPct}
                  onChange={(e) => setAltCloudCoverPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Solar Radiation ({altSolarWm2} W/m²)
                </span>
                <input
                  type="range"
                  min={100}
                  max={1050}
                  step={20}
                  value={altSolarWm2}
                  onChange={(e) => setAltSolarWm2(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Fertility Stress ({fertilityStressPct}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={5}
                  value={fertilityStressPct}
                  onChange={(e) => setFertilityStressPct(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">Alternative Variety</span>
                <select
                  value={altVariety}
                  onChange={(e) => setAltVariety(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-2 text-xs text-[#FEFAE0]"
                >
                  {CROP_VARIETIES[baselineFarm.cropType].map((v) => (
                    <option key={v.id} value={v.label}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">Alternative Sowing Date</span>
                <input
                  type="date"
                  value={altSowingDate}
                  onChange={(e) => setAltSowingDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#FEFAE0]/20 bg-[#0F1413] px-3 py-2 text-xs text-[#FEFAE0]"
                />
              </label>

              <label>
                <span className="font-semibold text-[#D4A373]">
                  Synchronized Timeline (Day {timelineDay})
                </span>
                <input
                  type="range"
                  min={5}
                  max={Math.min(baselineSeries.length - 1, altSeries.length - 1)}
                  value={timelineDay}
                  onChange={(e) => setTimelineDay(Number(e.target.value))}
                  className="mt-2 w-full accent-[#D4A373]"
                />
              </label>
            </div>
            </fieldset>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#FEFAE0]/75">
                {scenarioRan
                  ? 'Side-by-side 3D scenes and water-balance demo trajectories updated. Connect FastAPI AquaCrop backend for calibrated scientific harvest validation.'
                  : 'Adjust parameters and click Run Scenario.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (isGuestUser) {
                    setGuestPromptVisible(true);
                    return;
                  }
                  setScenarioRan(true);
                }}
                className="agro-gold-glow inline-flex items-center gap-2 rounded-full bg-[#D4A373] px-6 py-2.5 text-xs font-bold text-[#14251B] cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Run Scenario
              </button>
            </div>
          </section>

          {/* Synchronized Side-by-Side 3D Comparison */}
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="agro-glass-dark rounded-[30px] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  Baseline ({baselineFarm.name})
                </h2>
                <span className="rounded-full bg-[#18221E] px-3 py-1 text-[11px] font-semibold capitalize">
                  {baselineFarm.soilType} · {baselineFarm.irrigationMethod.replace(/_/g, ' ')}
                </span>
              </div>
              <DashboardFarmScene
                crop={baselineFarm.cropType}
                soilType={baselineFarm.soilType}
                irrigationMethod={baselineFarm.irrigationMethod}
                landShape={baselineFarm.landShape}
                hectares={baselineFarm.landArea.hectares}
                dimensions={baselineFarm.dimensions}
                polygon={baselineFarm.polygon}
                latitude={baselineFarm.location.latitude}
                longitude={baselineFarm.location.longitude}
                elevationMeters={weatherQuery.data?.elevationMeters ?? baselineFarm.location.elevationMeters}
                humidityPct={weatherQuery.data?.current.humidityPct}
                growthProgress={timelineDay / Math.max(1, baselineSeries.length - 1)}
                soilMoisturePct={baselineSeries[timelineDay]?.soilMoisturePct}
                stressLevel={baselineSeries[timelineDay]?.waterStressIndex}
                showHotspots={false}
                heightClass="h-72"
              />
            </section>

            <section className="agro-glass-forest rounded-[30px] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  Alternative Scenario
                </h2>
                <span className="rounded-full bg-[#D4A373] px-3 py-1 text-[11px] font-bold capitalize text-[#14251B]">
                  {altSoil} · {altIrrigation.replace(/_/g, ' ')}
                </span>
              </div>
              <DashboardFarmScene
                crop={baselineFarm.cropType}
                soilType={altSoil}
                irrigationMethod={altIrrigation}
                landShape={baselineFarm.landShape}
                hectares={baselineFarm.landArea.hectares}
                dimensions={baselineFarm.dimensions}
                polygon={baselineFarm.polygon}
                latitude={baselineFarm.location.latitude}
                longitude={baselineFarm.location.longitude}
                elevationMeters={weatherQuery.data?.elevationMeters ?? baselineFarm.location.elevationMeters}
                humidityPct={altHumidityPct}
                growthProgress={timelineDay / Math.max(1, altSeries.length - 1)}
                soilMoisturePct={altSeries[timelineDay]?.soilMoisturePct}
                stressLevel={altSeries[timelineDay]?.waterStressIndex}
                temperatureC={baseTemp + tempShiftC}
                windSpeedKmh={altWindSpeedKmh}
                cloudCoverPct={altCloudCoverPct}
                weatherCloudy={altCloudCoverPct > 60}
                showHotspots={false}
                weatherRain={rainShiftPct > 15}
                rainIntensityMm={rainShiftPct > 15 ? 8 : 0}
                heightClass="h-72"
              />
            </section>
          </div>

          {/* Baseline vs Alternative Quantitative Yield, Water & Stress Comparison */}
          <section className="agro-glass-dark mt-6 rounded-[28px] p-6">
            <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
              Scenario Impact Comparison (Does Not Modify Actual Weather or Farm Profile)
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              {[
                { label: 'Est. Yield (t/ha)', base: `${baseYieldEst.estimatedYieldTonnesPerHa.toFixed(2)}`, alt: `${altYieldEst.estimatedYieldTonnesPerHa.toFixed(2)}` },
                { label: 'Total Production (t)', base: `${baseYieldEst.estimatedTotalProductionTonnes.toFixed(2)}`, alt: `${altYieldEst.estimatedTotalProductionTonnes.toFixed(2)}` },
                { label: 'Harvest Date', base: baseYieldEst.estimatedHarvestDate || '—', alt: altYieldEst.estimatedHarvestDate || '—' },
                { label: 'Season ET Water (mm)', base: `${Math.round(baseWaterTotal)}`, alt: `${Math.round(altWaterTotal)}` },
                { label: 'Final Biomass (kg/ha)', base: `${baseEnd?.biomassKgHa ?? 0}`, alt: `${altEnd?.biomassKgHa ?? 0}` },
                {
                  label: 'Mean Water Stress',
                  base: `${Math.round((baselineSeries.reduce((s, d) => s + d.waterStressIndex, 0) / Math.max(baselineSeries.length, 1)) * 100)}%`,
                  alt: `${Math.round((altSeries.reduce((s, d) => s + d.waterStressIndex, 0) / Math.max(altSeries.length, 1)) * 100)}%`,
                },
              ].map((row) => (
                <div key={row.label} className="rounded-xl border border-[#FEFAE0]/10 bg-[#151D1A]/85 p-3">
                  <span className="text-[10px] text-[#9EB8AA]">{row.label}</span>
                  <p className="mt-1 text-xs text-[#9EB8AA]">Base: <strong className="text-[#FEFAE0]">{row.base}</strong></p>
                  <p className="text-xs text-[#D4A373]">Alt: <strong>{row.alt}</strong></p>
                </div>
              ))}
            </div>
            <div className="mt-5 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compareChart}>
                  <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                  <XAxis dataKey="metric" stroke="#A3B18A" fontSize={11} />
                  <YAxis stroke="#A3B18A" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#14251B', borderColor: '#D4A373' }} />
                  <Legend />
                  <Bar dataKey="Baseline" fill="#588157" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Alternative" fill="#D4A373" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};
