import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Cpu,
  Download,
  Loader2,
  Sprout,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { YieldSpotlightCard } from '@/components/common/YieldSpotlightCard';
import { useOpenMeteo } from '@/hooks/useOpenMeteo';
import { extractErrorMessage, yieldService } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import type { YieldPredictionResponse } from '@/types/agrotwin';
import { computeAgronomicYieldEstimate, runDailyWaterBalanceModel } from '@/utils/cropScience';

export const YieldIntelligencePage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, setActiveFarmId, yieldHistory, addYieldPrediction, user } =
    useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const [model, setModel] = useState<'random_forest' | 'xgboost'>('xgboost');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mlTrained, setMlTrained] = useState<boolean | null>(null);
  const [latestResult, setLatestResult] = useState<YieldPredictionResponse | null>(
    yieldHistory[0] ?? null,
  );

  const weatherQuery = useOpenMeteo(
    activeFarm.location.latitude,
    activeFarm.location.longitude,
  );

  useEffect(() => {
    let active = true;
    yieldService
      .metrics()
      .then((res) => {
        if (active) setMlTrained(Boolean(res.trained));
      })
      .catch(() => {
        if (active) setMlTrained(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Immediate physics-based FAO-56 agronomic yield estimate derived from active farm inputs + Open-Meteo weather
  const { yieldSeries, agronomicEstimate } = useMemo(() => {
    const tempBase = weatherQuery.data?.current.temperatureC ?? 25;
    const rainBase = weatherQuery.data?.daily[0]?.precipitationMm ?? 2.2;
    const et0Base = weatherQuery.data?.daily[0]?.et0Mm ?? 4.2;
    const series = runDailyWaterBalanceModel(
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
      tempBase,
      rainBase,
      et0Base,
    );
    return {
      yieldSeries: series,
      agronomicEstimate: computeAgronomicYieldEstimate(activeFarm, series, tempBase),
    };
  }, [activeFarm, weatherQuery.data]);

  const yieldBenchmarkData = useMemo(() => {
    const rows = [
      {
        label: 'Low Bound',
        yieldTHa: Number((agronomicEstimate.confidenceLowKgPerHa / 1000).toFixed(2)),
        fill: '#64748B',
      },
      {
        label: 'FAO-56 Est.',
        yieldTHa: agronomicEstimate.estimatedYieldTonnesPerHa,
        fill: '#52B788',
      },
      {
        label: 'High Bound',
        yieldTHa: Number((agronomicEstimate.confidenceHighKgPerHa / 1000).toFixed(2)),
        fill: '#95D5B2',
      },
    ];
    if (latestResult) {
      rows.splice(2, 0, {
        label: latestResult.modelName === 'xgboost' ? 'XGBoost ML' : 'RF ML',
        yieldTHa: Number((latestResult.estimatedYieldKgPerHa / 1000).toFixed(2)),
        fill: '#D4A373',
      });
    }
    return rows;
  }, [agronomicEstimate, latestResult]);

  const handlePredict = async () => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const isPersistedUuid =
        !activeFarm.id.startsWith('demo-') &&
        !activeFarm.id.startsWith('farm-') &&
        Boolean(useAppStore.getState().user);
      const res = isPersistedUuid
        ? await yieldService.predict(activeFarm.id, model)
        : await yieldService.predictPreview(activeFarm, model);
      setLatestResult(res);
      addYieldPrediction(res);
    } catch (err) {
      setErrorMsg(
        extractErrorMessage(
          err,
          `Trained ${model === 'xgboost' ? 'XGBoost' : 'Random Forest'} backend service is unreachable. FAO-56 physics-based yield forecast above remains active.`,
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const chartFactors = latestResult
    ? latestResult.shapFactors.map((f) => ({
        feature: f.feature,
        impactKgHa: Math.round(f.impact * 1000),
      }))
    : agronomicEstimate.drivers.map((d) => ({
        feature: d.feature,
        impactKgHa: d.impactKgHa,
      }));

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/hero-golden-wheat.jpg')}
        alt="Golden wheat yield intelligence backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.56) 0%, rgba(14, 19, 17, 0.48) 48%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#18221E]/80 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                <Cpu className="h-3.5 w-3.5" />
                {t('yield.eyebrow')}
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('yield.title')}
              </h1>
              <p className="mt-1 text-xs text-[#9EB8AA]">
                Location: <strong className="text-[#FEFAE0]">{activeFarm.location.label}</strong> ({activeFarm.location.latitude.toFixed(4)}°, {activeFarm.location.longitude.toFixed(4)}°)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select farm for yield prediction"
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

              <div className="inline-flex rounded-full agro-glass-dark p-1 text-xs">
                {(['xgboost', 'random_forest'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModel(m)}
                    className={`rounded-full px-3.5 py-1.5 font-semibold cursor-pointer ${
                      model === m ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/75'
                    }`}
                  >
                    {m === 'xgboost' ? 'XGBoost' : 'Random Forest'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* HERO YIELD PREDICTION SPOTLIGHT */}
          <YieldSpotlightCard
            farm={activeFarm}
            estimate={agronomicEstimate}
            mlResult={latestResult}
          />

          {(isGuestUser || guestPromptVisible) && (
            <div className="mb-6">
              <GuestRestrictionPrompt featureName="ML Crop Yield Prediction" />
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* LEFT: ML Trigger & Model Registry Context */}
            <section className="agro-glass-dark rounded-[30px] p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                  ML Yield Engine ({model === 'xgboost' ? 'XGBoost' : 'Random Forest'})
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    mlTrained
                      ? 'bg-[#2F7A57] text-[#FEFAE0]'
                      : 'border border-[#D4A373]/40 bg-[#151D1A] text-[#D4A373]'
                  }`}
                >
                  {mlTrained ? 'Weights Loaded' : 'Awaiting CSV Training'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#FEFAE0]/75">
                Run trained Random Forest or XGBoost inference with SHAP attributions over your active field profile and Open-Meteo meteorological conditions.
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-[#161E1B]/85 p-3">
                  <dt className="text-[#9EB8AA]">Crop & Variety</dt>
                  <dd className="mt-1 font-bold capitalize">
                    {activeFarm.cropType} ({activeFarm.cropVariety})
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#161E1B]/85 p-3">
                  <dt className="text-[#9EB8AA]">Land Area</dt>
                  <dd className="mt-1 font-bold">
                    {activeFarm.landArea.value} {activeFarm.landArea.unit} ({activeFarm.landArea.hectares} ha)
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#161E1B]/85 p-3">
                  <dt className="text-[#9EB8AA]">Soil & Irrigation</dt>
                  <dd className="mt-1 font-bold capitalize">
                    {activeFarm.soilType} · {activeFarm.irrigationMethod.replace(/_/g, ' ')}
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#161E1B]/85 p-3">
                  <dt className="text-[#9EB8AA]">Live Temperature</dt>
                  <dd className="mt-1 font-bold">
                    {weatherQuery.data
                      ? `${weatherQuery.data.current.temperatureC.toFixed(1)}°C`
                      : 'Syncing...'}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                disabled={loading}
                onClick={handlePredict}
                className="agro-gold-glow mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#D4A373] px-6 py-3.5 text-sm font-bold text-[#14251B] hover:bg-[#E2B587] cursor-pointer"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <TrendingUp className="h-4 w-4" />}
                <span>{t('yield.predictButton')} ({model === 'xgboost' ? 'XGBoost' : 'Random Forest'})</span>
              </button>

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#D4A373]/40 bg-[#141B18]/92 px-4 py-3 text-xs text-[#FEFAE0]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A373]" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </section>

            {/* RIGHT: Impact Factors & Downloadable Output */}
            <section className="agro-glass-dark rounded-[30px] p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#D4A373]">
                    <Sprout className="h-3.5 w-3.5" />
                    {latestResult
                      ? `SHAP Feature Contributions (${latestResult.modelName})`
                      : 'Agronomic Factor Impacts (kg/ha)'}
                  </span>
                  <h2 className="font-serif-editorial mt-0.5 text-2xl text-[#FEFAE0]">
                    Yield Sensitivity & Factor Breakdown
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const payload = latestResult ?? agronomicEstimate;
                    const blob = new Blob([JSON.stringify(payload, null, 2)], {
                      type: 'application/json',
                    });
                    const u = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = u;
                    a.download = `agrotwin-yield-${activeFarm.cropType}.json`;
                    a.click();
                    URL.revokeObjectURL(u);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/45 px-4 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#1E2A25] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Yield Data
                </button>
              </div>

              <div className="mt-5 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartFactors} layout="vertical" margin={{ left: 20, right: 24 }}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis type="number" stroke="#9EB8AA" fontSize={11} unit=" kg" />
                    <YAxis dataKey="feature" type="category" stroke="#FEFAE0" fontSize={11} width={155} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#131917',
                        borderColor: '#D4A373',
                        borderRadius: '12px',
                      }}
                    />
                    <Bar dataKey="impactKgHa" name="Impact (kg/ha)" radius={[0, 6, 6, 0]}>
                      {chartFactors.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={entry.impactKgHa >= 0 ? '#3E8E63' : '#D4A373'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="agro-glass-dark rounded-[30px] p-6">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4A373]">
                Yield Range &amp; Benchmark (t/ha)
              </span>
              <h2 className="font-serif-editorial mt-0.5 text-2xl text-[#FEFAE0]">
                Estimated Yield Confidence Band
              </h2>
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={yieldBenchmarkData} margin={{ left: 4, right: 16 }}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" vertical={false} />
                    <XAxis dataKey="label" stroke="#9EB8AA" fontSize={11} />
                    <YAxis stroke="#9EB8AA" fontSize={11} unit=" t/ha" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#131917',
                        borderColor: '#D4A373',
                        borderRadius: '12px',
                      }}
                    />
                    <Bar dataKey="yieldTHa" name="Yield (t/ha)" radius={[8, 8, 0, 0]}>
                      {yieldBenchmarkData.map((item) => (
                        <Cell key={item.label} fill={item.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="agro-glass-dark rounded-[30px] p-6">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#74C69D]">
                Sowing-to-Harvest Trajectory
              </span>
              <h2 className="font-serif-editorial mt-0.5 text-2xl text-[#FEFAE0]">
                Seasonal Yield Accumulation (t/ha)
              </h2>
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={yieldSeries} margin={{ left: 4, right: 16 }}>
                    <CartesianGrid stroke="rgba(254,250,224,0.08)" />
                    <XAxis dataKey="date" stroke="#9EB8AA" fontSize={10} />
                    <YAxis stroke="#9EB8AA" fontSize={11} unit=" t/ha" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#131917',
                        borderColor: '#D4A373',
                        borderRadius: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="dailyYieldEstimateTHa"
                      name="Projected Yield (t/ha)"
                      stroke="#D4A373"
                      fill="#D4A373"
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
};
