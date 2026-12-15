import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Eye, FileBarChart2, Filter, Printer, X } from 'lucide-react';
import { AgroTwinLogo } from '@/components/common/AgroTwinLogo';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { describeWmoCode, useOpenMeteo } from '@/hooks/useOpenMeteo';
import { reportService } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';
import {
  getClimateSuitabilityNote,
  irrigationVolumeLiters,
  runDailyWaterBalanceModel,
} from '@/utils/cropScience';

type ReportCategory = 'all' | 'farm' | 'yield' | 'disease' | 'weather' | 'simulation';

interface ReportEntry {
  id: string;
  category: Exclude<ReportCategory, 'all'>;
  title: string;
  date: string;
  summary: string;
  details: Array<{ label: string; value: string }>;
}

export const ReportsPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { farms, activeFarmId, setActiveFarmId, diseaseHistory, yieldHistory, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);
  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const [filter, setFilter] = useState<ReportCategory>('all');
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<ReportEntry | null>(null);

  const weatherQuery = useOpenMeteo(
    activeFarm.location.latitude,
    activeFarm.location.longitude,
  );

  const simulationSeries = useMemo(
    () =>
      runDailyWaterBalanceModel(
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
        weatherQuery.data?.current.temperatureC ?? 25,
        (weatherQuery.data?.daily.reduce((s, d) => s + d.precipitationMm, 0) ?? 14) / 7,
        (weatherQuery.data?.daily.reduce((s, d) => s + d.et0Mm, 0) ?? 28) / 7,
      ),
    [activeFarm, weatherQuery.data],
  );

  const reports = useMemo<ReportEntry[]>(() => {
    const today = new Date().toISOString().slice(0, 10);
    const forecastRain =
      weatherQuery.data?.daily.reduce((s, d) => s + d.precipitationMm, 0) ?? 0;
    const forecastEt0 =
      weatherQuery.data?.daily.reduce((s, d) => s + d.et0Mm, 0) ?? 0;
    const climateSuit = getClimateSuitabilityNote(
      activeFarm.cropType,
      activeFarm.location.latitude,
      weatherQuery.data?.current.temperatureC,
    );

    const endSim = simulationSeries[simulationSeries.length - 1];
    const totalIrrMm = simulationSeries.reduce((s, d) => s + d.irrigationMm, 0);
    const totalIrrVol = irrigationVolumeLiters(totalIrrMm, activeFarm.landArea.hectares);
    const avgMoisture =
      simulationSeries.reduce((s, d) => s + d.soilMoisturePct, 0) /
      Math.max(1, simulationSeries.length);

    return [
      {
        id: `farm-${activeFarm.id}`,
        category: 'farm',
        title: `12-Input Farm Configuration — ${activeFarm.name}`,
        date: activeFarm.updatedAt.slice(0, 10),
        summary: `${activeFarm.landArea.value} ${activeFarm.landArea.unit} (${activeFarm.landArea.hectares} ha) · ${activeFarm.cropType} (${activeFarm.cropVariety}) · ${activeFarm.soilType} soil · ${activeFarm.irrigationMethod.replace(/_/g, ' ')}.`,
        details: [
          { label: 'Location', value: `${activeFarm.location.label} (${activeFarm.location.latitude.toFixed(4)}°, ${activeFarm.location.longitude.toFixed(4)}°)` },
          { label: 'Land Area & Shape', value: `${activeFarm.landArea.value} ${activeFarm.landArea.unit} (${activeFarm.landArea.hectares} ha) · ${activeFarm.landShape}` },
          { label: 'Crop & Variety', value: `${activeFarm.cropType.toUpperCase()} — ${activeFarm.cropVariety}` },
          { label: 'Sowing Date', value: activeFarm.sowingDate },
          { label: 'Soil & Initial Moisture', value: `${activeFarm.soilType} (${activeFarm.initialSoilMoisture})` },
          { label: 'Irrigation & Supply', value: `${activeFarm.irrigationMethod.replace(/_/g, ' ')} · ${activeFarm.waterSupplyMm ?? 'Default'} mm (${activeFarm.irrigationFrequency.replace(/_/g, ' ')})` },
          { label: 'Fertilizer Application', value: activeFarm.fertilizerApplication.replace(/_/g, ' ') },
        ],
      },
      {
        id: `weather-${activeFarm.id}`,
        category: 'weather',
        title: `Open-Meteo Weather & Climate Report — ${activeFarm.location.label}`,
        date: today,
        summary: weatherQuery.data
          ? `Observed ${weatherQuery.data.current.temperatureC.toFixed(1)}°C (${describeWmoCode(weatherQuery.data.current.weatherCode)}), ${weatherQuery.data.current.humidityPct}% RH, 7-day rain ${forecastRain.toFixed(1)} mm, ET₀ ${forecastEt0.toFixed(1)} mm.`
          : 'Connecting Open-Meteo for your selected farm coordinates...',
        details: weatherQuery.data
          ? [
              { label: 'Current Temp & Condition', value: `${weatherQuery.data.current.temperatureC.toFixed(1)}°C · ${describeWmoCode(weatherQuery.data.current.weatherCode)}` },
              { label: 'Humidity & Wind', value: `${weatherQuery.data.current.humidityPct}% RH · ${weatherQuery.data.current.windSpeedKmh.toFixed(1)} km/h (${Math.round(weatherQuery.data.current.windDirectionDeg)}°)` },
              { label: 'Solar & Pressure', value: `${Math.round(weatherQuery.data.current.solarRadiationWm2)} W/m² · ${Math.round(weatherQuery.data.current.surfacePressureHpa)} hPa` },
              { label: '7-Day Forecast Rain / ET₀', value: `${forecastRain.toFixed(1)} mm rain / ${forecastEt0.toFixed(1)} mm ET₀` },
              { label: 'Timezone & Elevation', value: `${weatherQuery.data.timezone} (${Math.round(weatherQuery.data.elevationMeters)} m)` },
              { label: 'Crop Climate Check', value: climateSuit.message },
            ]
          : [{ label: 'Status', value: 'Awaiting Open-Meteo API response' }],
      },
      {
        id: `sim-${activeFarm.id}`,
        category: 'simulation',
        title: `Root-Zone Water Balance & Growth Simulation — ${activeFarm.cropType.toUpperCase()}`,
        date: today,
        summary: `Modeled ${simulationSeries.length - 1}-day season (${activeFarm.sowingDate} → ${endSim?.date ?? '-'}): cumulative ${endSim?.gddCumulative ?? 0} GDD, seasonal irrigation ${totalIrrMm} mm (${(totalIrrVol / 1000).toFixed(1)} m³), avg soil moisture ${avgMoisture.toFixed(1)}% (Demo Model).`,
        details: [
          { label: 'Simulated Season Length', value: `${simulationSeries.length - 1} days (${activeFarm.sowingDate} → ${endSim?.date ?? '-'})` },
          { label: 'Cumulative GDD', value: `${endSim?.gddCumulative ?? 0} °C·d` },
          { label: 'Final Biomass (Demo Model)', value: `${endSim?.biomassKgHa ?? 0} kg/ha` },
          { label: 'Seasonal Irrigation Applied', value: `${totalIrrMm} mm (${totalIrrVol.toLocaleString()} L / ${(totalIrrVol / 1000).toFixed(1)} m³)` },
          { label: 'Average Root-Zone Moisture', value: `${avgMoisture.toFixed(1)}% (Simulated)` },
          { label: 'Provenance Note', value: 'FAO-style demo model from your 12 inputs + Open-Meteo weather; connect FastAPI AquaCrop for calibrated scientific output.' },
        ],
      },
      ...yieldHistory.map((y, idx) => ({
        id: `yield-${idx}`,
        category: 'yield' as const,
        title: `ML Yield Report (${y.modelName}) — ${y.crop}`,
        date: y.generatedAt.slice(0, 10),
        summary: `Estimated ${y.estimatedYieldKgPerHa.toLocaleString()} kg/ha (${y.estimatedTotalProductionKg.toLocaleString()} kg total).`,
        details: [
          { label: 'Model', value: `${y.modelName} v${y.modelVersion}` },
          { label: 'Yield / ha', value: `${y.estimatedYieldKgPerHa.toLocaleString()} kg/ha` },
          { label: 'Total Production', value: `${y.estimatedTotalProductionKg.toLocaleString()} kg` },
        ],
      })),
      ...diseaseHistory.map((d, idx) => ({
        id: `disease-${idx}`,
        category: 'disease' as const,
        title: `Leaf Disease Diagnostic — ${d.predictedClass}`,
        date: d.analyzedAt.slice(0, 10),
        summary: `Crop: ${d.crop} · Confidence: ${(d.confidence * 100).toFixed(1)}% (${d.modelArchitecture}).`,
        details: [
          { label: 'Classification', value: d.predictedClass },
          { label: 'Confidence', value: `${(d.confidence * 100).toFixed(1)}%` },
          { label: 'Model', value: d.modelArchitecture },
        ],
      })),
    ];
  }, [activeFarm, weatherQuery.data, simulationSeries, yieldHistory, diseaseHistory]);

  const visibleReports = reports.filter((r) => filter === 'all' || r.category === filter);

  const handleDownloadJson = (rep: ReportEntry) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const blob = new Blob([JSON.stringify(rep, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrotwin-${rep.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBackendPdf = async (reportId: string) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const isPersistedUuid =
      !activeFarm.id.startsWith('demo-') && !activeFarm.id.startsWith('farm-');
    if (useAppStore.getState().user && isPersistedUuid) {
      try {
        setPdfNotice('Generating formatted PDF report via FastAPI ReportLab backend...');
        const created = await reportService.generate(activeFarm.id, i18n.language || 'en');
        const downloadHref = reportService.downloadUrl(created.id);
        setPdfNotice(`PDF ready (${created.id}). Opening download...`);
        window.open(downloadHref, '_blank', 'noopener,noreferrer');
        return;
      } catch {
        // Fall back to client print notice if request fails.
      }
    }
    setPdfNotice(
      `FastAPI PDF endpoint target: ${reportService.downloadUrl(reportId)}. Sign in and save your farm profile to generate persistent server PDFs, or use "Print / Save PDF".`,
    );
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/editorial-sustainable-field.jpg')}
        alt="Reports backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.58) 0%, rgba(20, 37, 27, 0.78) 50%, rgba(9, 12, 11, 0.90) 100%)',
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
                <FileBarChart2 className="h-3.5 w-3.5" />
                Live Input-Driven Agricultural Reports · {activeFarm.name}
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('reports.title')}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select active farm for reports"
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

              <div className="flex flex-wrap items-center gap-1.5 rounded-full agro-glass-dark p-1.5 text-xs">
                <Filter className="ml-2 h-3.5 w-3.5 text-[#D4A373]" />
                {(['all', 'farm', 'weather', 'simulation', 'yield', 'disease'] as ReportCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilter(cat)}
                    className={`rounded-full px-3 py-1 font-semibold capitalize cursor-pointer ${
                      filter === cat ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/80'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-5">
              <GuestRestrictionPrompt featureName="Generate & Download Reports" />
            </div>
          )}

          {pdfNotice && (
            <div className="mt-4 rounded-2xl border border-[#D4A373]/40 bg-[#141B18]/92 px-4 py-3 text-xs text-[#FEFAE0]">
              {pdfNotice}
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {visibleReports.map((rep) => (
              <article key={rep.id} className="agro-cream-panel flex flex-col justify-between rounded-[26px] p-6">
                <div>
                  <div className="mb-3 flex items-center justify-between border-b border-[#344E41]/12 pb-2.5">
                    <AgroTwinLogo tone="dark" size="sm" />
                    <span className="text-[11px] text-[#344E41]/70">{rep.date}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="rounded-full bg-[#18221E]/10 px-3 py-1 font-bold uppercase tracking-wider text-[#344E41]">
                      {rep.category}
                    </span>
                  </div>
                  <h2 className="font-serif-editorial mt-3 text-2xl text-[#14251B]">
                    {rep.title}
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-[#202C24]/85">{rep.summary}</p>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewReport(rep)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#18221E] px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#0F1413] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#D4A373]" />
                    {t('reports.inspect')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadJson(rep)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('reports.downloadJson')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isGuestUser) {
                        setGuestPromptVisible(true);
                        return;
                      }
                      void handleBackendPdf(rep.id);
                      window.print();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#344E41]/25 px-4 py-2 text-xs font-semibold text-[#344E41] hover:bg-[#EDE0D4] cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {t('reports.printPdf')}
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Detailed Report Preview Modal */}
          {previewReport && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
              onClick={() => setPreviewReport(null)}
            >
              <div
                className="agro-cream-panel max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-[28px] p-6 sm:p-8"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-[#344E41]/15 pb-4">
                  <AgroTwinLogo tone="dark" size="sm" />
                  <button
                    type="button"
                    onClick={() => setPreviewReport(null)}
                    aria-label="Close report preview"
                    className="rounded-full p-1.5 text-[#344E41] hover:bg-[#23312C]/10 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <h2 className="font-serif-editorial mt-4 text-2xl sm:text-3xl text-[#14251B]">
                  {previewReport.title}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#202C24]/80">
                  {previewReport.summary}
                </p>
                <dl className="mt-5 space-y-2.5 text-xs">
                  {previewReport.details.map((row) => (
                    <div
                      key={row.label}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-xl bg-[#EDE0D4]/65 px-4 py-2.5"
                    >
                      <dt className="font-semibold text-[#344E41]">{row.label}</dt>
                      <dd className="font-medium text-[#14251B] sm:text-right">{row.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadJson(previewReport)}
                    className="rounded-full bg-[#2F7A57] px-5 py-2 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
                  >
                    Download JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-full bg-[#18221E] px-5 py-2 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
                  >
                    Print / Save PDF
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
