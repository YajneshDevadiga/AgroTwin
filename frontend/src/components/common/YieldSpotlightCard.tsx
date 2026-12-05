import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Award, CalendarClock, Sparkles, Sprout, TrendingUp } from 'lucide-react';
import type { FarmProfile, YieldPredictionResponse } from '@/types/agrotwin';
import type { AgronomicYieldEstimate } from '@/utils/cropScience';

interface YieldSpotlightCardProps {
  farm: FarmProfile;
  estimate: AgronomicYieldEstimate;
  mlResult?: YieldPredictionResponse | null;
  actionTo?: string;
  actionLabel?: string;
  compact?: boolean;
}

/**
 * High-visibility Yield Forecast Banner highlighting predicted yield (kg/ha, t/ha, total harvest),
 * confidence range, harvest timing, and primary limiting/boosting factors.
 */
export const YieldSpotlightCard: React.FC<YieldSpotlightCardProps> = ({
  farm,
  estimate,
  mlResult,
  actionTo,
  actionLabel = 'Open Full Yield Intelligence',
  compact = false,
}) => {
  const isMl = Boolean(mlResult);
  const headlineKgHa = mlResult
    ? mlResult.estimatedYieldKgPerHa
    : estimate.estimatedYieldKgPerHa;
  const headlineTHa = Number((headlineKgHa / 1000).toFixed(2));
  const totalKg = mlResult
    ? mlResult.estimatedTotalProductionKg
    : estimate.estimatedTotalProductionKg;
  const totalTonnes = Number((totalKg / 1000).toFixed(2));
  const lowKgHa = mlResult?.uncertaintyRangeKgPerHa?.[0] ?? estimate.confidenceLowKgPerHa;
  const highKgHa = mlResult?.uncertaintyRangeKgPerHa?.[1] ?? estimate.confidenceHighKgPerHa;
  const quintalsPerAcre = Number(((headlineKgHa * 0.404686) / 100).toFixed(1));

  const gradeBadgeColor =
    estimate.performanceGrade === 'Optimal'
      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
      : estimate.performanceGrade === 'Good'
        ? 'bg-[#2F7A57]/30 text-[#FEFAE0] border-[#3E8E63]/50'
        : 'bg-amber-500/20 text-amber-200 border-amber-400/45';

  return (
    <section
      aria-label="Primary Crop Yield Prediction"
      className="relative overflow-hidden rounded-[30px] border border-[#E2B377]/55 bg-gradient-to-br from-[#19231F]/95 via-[#131B18]/96 to-[#0E1412]/98 p-5 sm:p-6 shadow-[0_24px_65px_-14px_rgba(212,163,115,0.28)]"
    >
      {/* Warm Golden Accent Strip */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#3E8E63] via-[#E2B377] to-[#D4A373]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-24 -right-20 h-60 w-60 rounded-full bg-[#D4A373]/12 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#14251B] shadow-sm">
              <Sparkles className="h-3.5 w-3.5" />
              {isMl ? `ML Yield Forecast · ${mlResult?.modelName.toUpperCase()}` : 'Primary Yield Prediction Output'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${gradeBadgeColor}`}>
              <Award className="h-3 w-3" />
              {estimate.performanceGrade}
            </span>
            <span className="rounded-full border border-[#FEFAE0]/15 bg-[#1B2622]/70 px-2.5 py-0.5 text-[11px] font-medium text-[#9EB8AA] capitalize">
              {farm.cropType} · {farm.landArea.value} {farm.landArea.unit}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9EB8AA]">
                Predicted Yield / Hectare
              </p>
              <div className="mt-0.5 flex items-baseline gap-2.5">
                <span className="font-serif-editorial text-4xl sm:text-5xl font-bold tracking-tight text-[#E2B377] drop-shadow-[0_4px_18px_rgba(226,179,119,0.28)]">
                  {headlineKgHa.toLocaleString()}
                </span>
                <span className="font-manrope text-base sm:text-lg font-bold text-[#FEFAE0]">
                  kg/ha
                </span>
                <span className="rounded-lg bg-[#D4A373]/18 border border-[#D4A373]/35 px-2.5 py-0.5 text-xs font-bold text-[#E2B377]">
                  {headlineTHa} t/ha
                </span>
              </div>
            </div>

            <div className="h-10 w-px bg-[#FEFAE0]/15 hidden sm:block" />

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9EB8AA]">
                Total Expected Field Harvest
              </p>
              <p className="font-serif-editorial mt-0.5 text-3xl sm:text-4xl text-[#FEFAE0]">
                {totalTonnes.toLocaleString()} <span className="font-manrope text-base font-semibold text-[#9EB8AA]">Tonnes</span>
              </p>
              <p className="text-[11px] text-[#9EB8AA]">
                {totalKg.toLocaleString()} kg total · {quintalsPerAcre} q/acre
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start sm:items-end justify-between gap-2.5">
          <div className="rounded-2xl border border-[#FEFAE0]/15 bg-[#161E1B]/90 px-4 py-2.5 text-left sm:text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9EB8AA]">
              Confidence Interval (90%)
            </p>
            <p className="font-manrope mt-0.5 text-sm font-bold text-[#FEFAE0]">
              {lowKgHa.toLocaleString()} – {highKgHa.toLocaleString()} kg/ha
            </p>
            <p className="mt-0.5 flex items-center sm:justify-end gap-1 text-[11px] text-[#D4A373]">
              <CalendarClock className="h-3 w-3" />
              Est. Harvest: {estimate.estimatedHarvestDate || `${estimate.cycleDays}d cycle`}
            </p>
          </div>

          {actionTo && (
            <Link
              to={actionTo}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-2 text-xs font-bold text-[#14251B] shadow-md hover:bg-[#E2B587] transition-colors"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span>{actionLabel}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {!compact && (
        <div className="relative z-10 mt-5 border-t border-[#FEFAE0]/12 pt-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[#9EB8AA]">
              <Sprout className="h-3.5 w-3.5 text-[#3E8E63]" />
              {isMl
                ? 'Model Validation & Top Drivers'
                : 'FAO-56 Physics-Based Yield Estimate (Harvest Index HI₀ + Water/Thermal Balance)'}
            </span>
            <span className="text-[#9EB8AA]">
              Harvest Index: <strong className="text-[#FEFAE0]">{estimate.harvestIndex}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {(mlResult
              ? mlResult.shapFactors.slice(0, 4).map((f) => ({
                  feature: f.feature,
                  impactKgHa: Math.round(f.impact * 1000),
                  note: 'SHAP ML contribution',
                }))
              : estimate.drivers
            ).map((d) => {
              const positive = d.impactKgHa >= 0;
              return (
                <div
                  key={d.feature}
                  className="rounded-2xl border border-[#FEFAE0]/10 bg-[#151D1A]/85 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-semibold text-[#FEFAE0]">
                      {d.feature}
                    </span>
                    <span
                      className={`shrink-0 text-xs font-bold ${
                        positive ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {d.impactKgHa} kg/ha
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[10px] text-[#9EB8AA]">{d.note}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
