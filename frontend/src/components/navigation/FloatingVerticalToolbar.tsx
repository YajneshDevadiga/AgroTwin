import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bot,
  CloudSun,
  FlaskConical,
  Layers,
  LayoutDashboard,
  PenTool,
  ScanLine,
  Settings,
  TrendingUp,
} from 'lucide-react';

export const FloatingVerticalToolbar: React.FC = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();

  const TOOLBAR_ITEMS = [
    { label: t('toolbar.farmOverview'), to: '/dashboard', icon: LayoutDashboard },
    { label: t('toolbar.farmInputs'), to: '/farm-inputs', icon: PenTool },
    { label: t('toolbar.digitalTwin'), to: '/digital-twin', icon: Layers },
    { label: t('toolbar.yieldPrediction'), to: '/yield', icon: TrendingUp },
    { label: t('toolbar.diseaseDetection'), to: '/disease-detection', icon: ScanLine },
    { label: t('toolbar.weatherCenter'), to: '/weather', icon: CloudSun },
    { label: t('toolbar.scenarioLab'), to: '/scenario-lab', icon: FlaskConical },
    { label: t('toolbar.aiAssistant'), to: '/assistant', icon: Bot },
    { label: t('toolbar.settings'), to: '/settings', icon: Settings },
  ];

  return (
    <aside
      aria-label="Quick module toolbar"
      className="fixed left-4 top-1/2 z-30 hidden -translate-y-1/2 lg:flex flex-col gap-1.5 rounded-full agro-glass-dark p-2"
    >
      {TOOLBAR_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            title={item.label}
            aria-label={item.label}
            className={`group relative flex h-10 w-10 items-center justify-center rounded-full transition-all ${
              active
                ? 'bg-[#D4A373] text-[#14251B] shadow-md'
                : 'text-[#FEFAE0]/80 hover:bg-[#2E7D5B]/80 hover:text-[#FEFAE0]'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="pointer-events-none absolute left-13 whitespace-nowrap rounded-lg bg-[#0F1413] px-2.5 py-1 text-[11px] font-semibold text-[#FEFAE0] opacity-0 shadow-lg border border-[#D4A373]/30 transition-opacity group-hover:opacity-100">
              {item.label}
            </span>
          </Link>
        );
      })}
    </aside>
  );
};
