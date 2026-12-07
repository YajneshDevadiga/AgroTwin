import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, ChevronDown } from 'lucide-react';
import type { CultivationActivityItem, FarmProfile } from '@/types/agrotwin';

interface CultivationRoadmapSectionProps {
  activities: CultivationActivityItem[];
  farm: FarmProfile;
  onToggleComplete: (item: CultivationActivityItem) => void;
}

type StatusTone = 'done' | 'active' | 'warn' | 'soon' | 'scheduled' | 'past';

const TONE_CLASSES: Record<StatusTone, string> = {
  done: 'border-[#52B788]/45 bg-[#1B3A2C]/80 text-[#95D5B2]',
  active: 'border-[#74C69D]/60 bg-[#183326] text-[#B7E4C7]',
  warn: 'border-amber-400/55 bg-amber-950/55 text-amber-200',
  soon: 'border-[#D4A373]/55 bg-[#2E2414]/80 text-[#F3D5A5]',
  scheduled: 'border-[#FEFAE0]/15 bg-[#151D1A] text-[#9EB8AA]',
  past: 'border-[#FEFAE0]/20 bg-[#1A201E] text-[#CBD5CE]',
};

function resolveStatusInfo(
  act: CultivationActivityItem,
  todayIso: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
): { label: string; tone: StatusTone } {
  if (act.completed) {
    return { label: t('roadmap.statuses.completed'), tone: 'done' };
  }
  const hasWarn = Boolean(act.warnings);
  if (act.recommended_start_date <= todayIso && todayIso <= act.recommended_end_date) {
    return hasWarn
      ? { label: t('roadmap.statuses.activeCheck'), tone: 'warn' }
      : { label: t('roadmap.statuses.activeNow'), tone: 'active' };
  }
  if (todayIso > act.recommended_end_date) {
    return { label: t('roadmap.statuses.pastWindow'), tone: 'past' };
  }
  const startMs = Date.parse(act.recommended_start_date);
  const todayMs = Date.parse(todayIso);
  const daysUntil = Number.isFinite(startMs) && Number.isFinite(todayMs)
    ? Math.max(1, Math.round((startMs - todayMs) / 86400000))
    : 0;

  if (daysUntil > 0 && daysUntil <= 7) {
    return {
      label: hasWarn
        ? t('roadmap.statuses.upcomingSoonCheck', { days: daysUntil })
        : t('roadmap.statuses.upcomingSoon', { days: daysUntil }),
      tone: hasWarn ? 'warn' : 'soon',
    };
  }
  if (daysUntil > 7) {
    return {
      label: t('roadmap.statuses.scheduled', { days: daysUntil }),
      tone: 'scheduled',
    };
  }
  return { label: t('roadmap.statuses.scheduledFuture'), tone: 'scheduled' };
}

function resolveWarningText(
  rawWarning: string | null | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string | null {
  if (!rawWarning) return null;
  const daysMatch = rawWarning.match(/(\d+)\s*(?:d\b|days?)/i);
  const days = daysMatch ? Number(daysMatch[1]) : undefined;

  if (/moisture deficit|water deficit/i.test(rawWarning) && days !== undefined) {
    return t('roadmap.warnings.waterDeficit', { days });
  }
  if (/heat threshold|heat stress/i.test(rawWarning) && days !== undefined) {
    return t('roadmap.warnings.heatStress', { days });
  }
  if (/low-temperature|cold/i.test(rawWarning) && days !== undefined) {
    return t('roadmap.warnings.coldStress', { days });
  }
  if (/excess soil moisture|aeration risk/i.test(rawWarning) && days !== undefined) {
    return t('roadmap.warnings.aerationRisk', { days });
  }
  if (/sandy soils? drain/i.test(rawWarning)) {
    return t('roadmap.warnings.sandySoil');
  }
  if (/low nutrient/i.test(rawWarning)) {
    return t('roadmap.warnings.lowFertility');
  }
  if (/crop failure|poor establishment/i.test(rawWarning)) {
    return t('roadmap.warnings.cropFailed');
  }
  return rawWarning;
}

function formatDateShort(isoDate: string, lang: string): string {
  const parsed = Date.parse(`${isoDate}T00:00:00`);
  if (!Number.isFinite(parsed)) return isoDate;
  try {
    return new Intl.DateTimeFormat(lang || 'en', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(parsed));
  } catch {
    return isoDate;
  }
}

export const CultivationRoadmapSection: React.FC<CultivationRoadmapSectionProps> = ({
  activities,
  farm,
  onToggleComplete,
}) => {
  const { t, i18n } = useTranslation();
  const [phaseFilter, setPhaseFilter] = useState<string>('All');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const todayIso = new Date().toISOString().slice(0, 10);
  const activeLang = (i18n.language || 'en').split('-')[0].toLowerCase();

  const phases = useMemo(
    () => ['All', ...Array.from(new Set(activities.map((a) => a.phase)))],
    [activities],
  );

  const effectiveFilter = phases.includes(phaseFilter) ? phaseFilter : 'All';
  const filteredActivities = useMemo(
    () =>
      effectiveFilter === 'All'
        ? activities
        : activities.filter((a) => a.phase === effectiveFilter),
    [activities, effectiveFilter],
  );

  const completedCount = useMemo(
    () => activities.filter((a) => a.completed).length,
    [activities],
  );
  const completionPct =
    activities.length > 0 ? Math.round((completedCount / activities.length) * 100) : 0;

  const interpVars = useMemo(() => {
    const cropLabel = t(`common.${farm.cropType}`, { defaultValue: farm.cropType });
    const soilLabel = t(`common.${farm.soilType}`, { defaultValue: farm.soilType });
    const irrigLabel = t(`common.${farm.irrigationMethod}`, {
      defaultValue: farm.irrigationMethod.replace(/_/g, ' '),
    });
    const freqLabel = t(`roadmap.frequencies.${farm.irrigationFrequency}`, {
      defaultValue: farm.irrigationFrequency.replace(/_/g, ' '),
    });
    const fertLabel = t(`roadmap.fertilizers.${farm.fertilizerApplication}`, {
      defaultValue: farm.fertilizerApplication.replace(/_/g, ' '),
    });
    return {
      crop: cropLabel.toLowerCase(),
      soil: soilLabel.toLowerCase(),
      irrigation: irrigLabel,
      frequency: freqLabel,
      fertilizer: fertLabel,
      variety: farm.cropVariety || cropLabel,
    };
  }, [farm, t]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="agro-glass-dark mt-6 rounded-[28px] p-5 sm:p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4A373]">
            {t('roadmap.eyebrow')}
          </p>
          <h2 className="font-serif-editorial mt-1 text-2xl sm:text-3xl text-[#FEFAE0]">
            {t('roadmap.title')}
          </h2>
          <p className="mt-1 text-xs text-[#9EB8AA]">{t('roadmap.subtitle')}</p>
        </div>

        <div className="flex items-center gap-3 self-start md:self-auto rounded-2xl border border-[#FEFAE0]/12 bg-[#131B18]/80 px-3.5 py-2">
          <div className="text-right">
            <p className="text-xs font-semibold text-[#FEFAE0]">
              {t('roadmap.progress', { done: completedCount, total: activities.length })}
            </p>
          </div>
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#FEFAE0]/10">
            <div
              className="h-full rounded-full bg-[#52B788] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {phases.map((ph) => (
          <button
            key={ph}
            type="button"
            onClick={() => setPhaseFilter(ph)}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
              effectiveFilter === ph
                ? 'bg-[#D4A373] text-[#14251B]'
                : 'border border-[#FEFAE0]/15 bg-[#151D1A] text-[#9EB8AA] hover:border-[#FEFAE0]/30 hover:text-[#FEFAE0]'
            }`}
          >
            {t(`roadmap.phases.${ph}`, { defaultValue: ph })}
          </button>
        ))}
      </div>

      <div className="mt-4 divide-y divide-[#FEFAE0]/10 rounded-2xl border border-[#FEFAE0]/12 bg-[#111815]/85">
        {filteredActivities.map((act) => {
          const isExpanded = Boolean(expandedIds[act.id]);
          const statusInfo = resolveStatusInfo(act, todayIso, t);
          const warningMsg = act.completed ? null : resolveWarningText(act.warnings, t);

          const title = t(`roadmap.activities.${act.id}.title`, {
            defaultValue: act.activity_name,
          });
          const action = t(`roadmap.activities.${act.id}.action`, {
            ...interpVars,
            defaultValue: act.what_to_do,
          });
          const stageLabel = t(`roadmap.activities.${act.id}.stage`, {
            defaultValue: act.growth_stage,
          });
          const why = t(`roadmap.activities.${act.id}.why`, {
            ...interpVars,
            defaultValue: act.why_important,
          });
          const method = t(`roadmap.activities.${act.id}.method`, {
            ...interpVars,
            defaultValue: act.recommended_method,
          });
          const conditions = t(`roadmap.activities.${act.id}.conditions`, {
            ...interpVars,
            defaultValue: act.required_conditions,
          });
          const benefit = t(`roadmap.activities.${act.id}.benefit`, {
            ...interpVars,
            defaultValue: act.expected_benefit,
          });

          const relTiming =
            act.day_offset_end < 0
              ? t('roadmap.daysBeforeSowing', {
                  start: Math.abs(act.day_offset_start),
                  end: Math.abs(act.day_offset_end),
                })
              : t('roadmap.daysAfterSowing', {
                  start: act.day_offset_start,
                  end: act.day_offset_end,
                });

          const dateRange = `${formatDateShort(act.recommended_start_date, activeLang)} – ${formatDateShort(act.recommended_end_date, activeLang)}`;

          return (
            <div key={act.id} className="px-4 py-3.5 transition hover:bg-[#16201C]/70">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => onToggleComplete(act)}
                  aria-label={act.completed ? t('roadmap.done') : t('roadmap.markDone')}
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition cursor-pointer ${
                    act.completed
                      ? 'border-[#52B788] bg-[#2F7A57] text-[#FEFAE0]'
                      : 'border-[#FEFAE0]/30 bg-transparent text-transparent hover:border-[#D4A373]'
                  }`}
                >
                  <Check className="h-3 w-3" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3
                        className={`font-manrope text-sm font-semibold ${
                          act.completed ? 'text-[#9EB8AA] line-through' : 'text-[#FEFAE0]'
                        }`}
                      >
                        {title}
                      </h3>
                      <span className="text-[11px] text-[#9EB8AA]">
                        {stageLabel} · {relTiming} · {dateRange}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${TONE_CLASSES[statusInfo.tone]}`}
                      >
                        {statusInfo.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpand(act.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/15 bg-[#151D1A] px-2.5 py-0.5 text-[10px] font-medium text-[#9EB8AA] hover:border-[#FEFAE0]/30 hover:text-[#FEFAE0] cursor-pointer"
                      >
                        <span>{isExpanded ? t('roadmap.hideDetails') : t('roadmap.showDetails')}</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <p className="mt-1 text-xs text-[#D5E3DB]/90">{action}</p>

                  {warningMsg && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-950/35 px-2.5 py-1 text-[11px] text-amber-200">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>{warningMsg}</span>
                    </p>
                  )}

                  {isExpanded && (
                    <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 rounded-xl border border-[#FEFAE0]/10 bg-[#0D1311]/75 p-3 text-[11px] text-[#FEFAE0]/85 sm:grid-cols-2">
                      <p>
                        <strong className="text-[#9EB8AA]">{t('roadmap.labels.why')}:</strong> {why}
                      </p>
                      <p>
                        <strong className="text-[#9EB8AA]">{t('roadmap.labels.method')}:</strong> {method}
                      </p>
                      <p>
                        <strong className="text-[#9EB8AA]">{t('roadmap.labels.conditions')}:</strong>{' '}
                        {conditions}
                      </p>
                      <p>
                        <strong className="text-[#9EB8AA]">{t('roadmap.labels.benefit')}:</strong> {benefit}
                      </p>
                      <p className="sm:col-span-2 text-[10px] text-[#9EB8AA]/80 pt-0.5">
                        {t('roadmap.labels.source')}: {act.source_reference}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
