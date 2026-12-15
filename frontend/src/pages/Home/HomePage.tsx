import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Bot,
  ChevronDown,
  CloudRain,
  Cpu,
  Droplets,
  FileBarChart2,
  FlaskConical,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Leaf,
  Mail,
  MapPin,
  MessageSquare,
  Microscope,
  PenTool,
  ScanLine,
  Send,
  Settings,
  ShieldCheck,
  Sprout,
  TrendingUp,
  User,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FloatingPillNav } from '@/components/navigation/FloatingPillNav';
import { AgroTwinLogo } from '@/components/common/AgroTwinLogo';
import { MiniFarmTerrain } from '@/components/three/MiniFarmTerrain';
import { contactService } from '@/services/api';
import { resolvePublicAsset } from '@/utils/assets';
import type { SupportedCrop } from '@/types/agrotwin';

const CROP_DATA: Array<{
  id: SupportedCrop;
  name: string;
  scientific: string;
  image: string;
  focus: string;
  cycle: string;
}> = [
  {
    id: 'rice',
    name: 'Rice (Paddy)',
    scientific: 'Oryza sativa',
    image: resolvePublicAsset('/assets/photographs/crop-rice.jpg'),
    focus: 'Water-balance modeling, alternate wetting & drying, blast and sheath blight leaf diagnostics.',
    cycle: '110–145 days',
  },
  {
    id: 'wheat',
    name: 'Wheat',
    scientific: 'Triticum aestivum',
    image: resolvePublicAsset('/assets/photographs/crop-wheat.jpg'),
    focus: 'Growing degree days tracking, rust & leaf spot recognition, grain-fill yield estimation.',
    cycle: '120–150 days',
  },
  {
    id: 'maize',
    name: 'Maize',
    scientific: 'Zea mays',
    image: resolvePublicAsset('/assets/photographs/crop-maize.jpg'),
    focus: 'Row-geometry canopy growth, northern corn leaf blight screening, irrigation stress curves.',
    cycle: '95–125 days',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Which crops does AgroTwin currently support?',
    a: 'AgroTwin is calibrated specifically for Rice, Wheat, and Maize across yield prediction (Random Forest / XGBoost), leaf disease identification (MobileNetV2 CNN), and 3D digital twin visualization.',
  },
  {
    q: 'Do I need hardware IoT sensors or satellite subscriptions on my farm?',
    a: 'No. AgroTwin works from seven simple farmer inputs (location, area, shape, crop, sowing date, soil type, and irrigation method) combined with automatic Open-Meteo weather data and uploaded leaf images.',
  },
  {
    q: 'Are the 3D terrain previews live physical sensor measurements?',
    a: 'No. Your Digital Twin farm is a model-based representation derived from your entered land geometry, soil class, crop type, and weather history. Any simulated field values are always clearly labeled as model estimates.',
  },
  {
    q: 'How does leaf disease detection handle unclear or unsupported photos?',
    a: 'Uploaded images are validated and processed by the backend CNN classifier with Grad-CAM visual explanations. When the model is unavailable or confidence is low, AgroTwin displays a clear diagnostic warning rather than guessing.',
  },
  {
    q: 'Which languages can farmers use in AgroTwin?',
    a: 'AgroTwin supports English, Kannada (ಕನ್ನಡ), and Hindi (हिन्दी) across navigation, inputs, and the AI Farm Assistant.',
  },
];

export const HomePage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const [previewCrop, setPreviewCrop] = useState<SupportedCrop>('wheat');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactState, setContactState] = useState<'idle' | 'submitted'>('idle');
  const [contactSavedRemotely, setContactSavedRemotely] = useState(false);
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    topic: 'Platform Inquiry',
    message: '',
  });

  const fadeUp = prefersReducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 20 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, amount: 0.2 },
        transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] as const },
      };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm.name.trim() || !contactForm.email.trim() || !contactForm.message.trim()) {
      return;
    }
    try {
      await contactService.submit({
        name: contactForm.name.trim(),
        email: contactForm.email.trim(),
        subject: contactForm.topic.trim() || 'Platform Inquiry',
        message: contactForm.message.trim(),
        language: i18n.language || 'en',
      });
      setContactSavedRemotely(true);
    } catch {
      setContactSavedRemotely(false);
    }
    setContactState('submitted');
  };

  return (
    <div className="min-h-screen bg-[#0F1413] text-[#FAF9F6]">
      <FloatingPillNav />

      {/* =====================================================================
          HERO SECTION — Golden Wheat Field + Oversized AGROTWIN + 3 Editorial Panels
          ===================================================================== */}
      <section
        id="hero"
        className="relative min-h-screen w-full overflow-hidden pt-24 pb-14 sm:pt-28 lg:pt-32"
      >
        {/* Full-screen golden wheat field photography */}
        <img
          src={resolvePublicAsset('/assets/photographs/hero-golden-wheat.jpg')}
          alt="Sunlit golden wheat field stretching across rolling agricultural hills"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        {/* Cinematic sunlight & readability scrim */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(20, 37, 27, 0.42) 0%, rgba(20, 37, 27, 0.14) 34%, rgba(20, 37, 27, 0.58) 78%, rgba(20, 37, 27, 0.94) 100%)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto flex max-w-[1360px] flex-col px-4 sm:px-6 lg:px-10">
          {/* Oversized White Editorial AGROTWIN Typography */}
          <div className="mt-2 sm:mt-4 text-center">
            <p className="font-manrope text-[11px] sm:text-xs font-semibold uppercase tracking-[0.32em] text-[#FEFAE0]/90">
              {t('hero.eyebrow')}
            </p>
            <h1
              className="font-serif-editorial mt-2 select-none text-[clamp(3.6rem,13.2vw,11.2rem)] leading-[0.88] tracking-[0.04em] text-[#FAF9F6] drop-shadow-[0_10px_34px_rgba(20,37,27,0.42)]"
            >
              {t('brand.name')}
            </h1>
            <p className="font-manrope mt-3 text-sm sm:text-base font-medium tracking-[0.06em] text-[#FEFAE0]/90">
              {t('brand.tagline')}
            </p>
          </div>

          {/* Three Main Hero Editorial Panels */}
          <div className="mt-8 sm:mt-10 grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* PANEL 1: Warm Cream Sustainable Agriculture Card */}
            <motion.article
              {...fadeUp}
              className="agro-cream-panel flex flex-col justify-between rounded-[28px] p-6 sm:p-7 lg:col-span-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#18221E]/10 px-3 py-1 text-xs font-semibold text-[#344E41]">
                    <Sprout className="h-3.5 w-3.5 text-[#588157]" aria-hidden="true" />
                    {t('hero.panel1.badge')}
                  </span>
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#344E41]/70">
                    Rice · Wheat · Maize
                  </span>
                </div>

                <h2 className="font-serif-editorial mt-4 text-2xl sm:text-[1.85rem] leading-[1.15] text-[#14251B]">
                  {t('hero.panel1.title')}
                </h2>

                <div className="mt-4 overflow-hidden rounded-2xl border border-[#344E41]/10">
                  <img
                    src={resolvePublicAsset('/assets/photographs/editorial-sustainable-field.jpg')}
                    alt="Lush sustainable crop rows in warm morning sunlight"
                    className="h-44 w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                  />
                </div>

                <p className="mt-4 text-sm leading-relaxed text-[#202C24]/85">
                  {t('hero.panel1.description')}
                </p>
              </div>

              <div className="mt-6 flex items-center justify-between gap-3">
                <Link
                  to="/farm-inputs"
                  className="inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3 text-sm font-semibold text-[#FEFAE0] shadow-sm transition-all hover:bg-[#23312C] hover:shadow-md"
                >
                  <span>{t('hero.panel1.cta')}</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/dashboard"
                  className="text-xs font-semibold text-[#344E41] underline-offset-4 hover:underline"
                >
                  Open Dashboard
                </Link>
              </div>
            </motion.article>

            {/* PANEL 2: Farmer Portrait + Translucent Intelligence Overlay */}
            <motion.article
              {...fadeUp}
              className="relative min-h-[460px] overflow-hidden rounded-[28px] border border-[#FEFAE0]/25 shadow-2xl lg:col-span-4"
            >
              <img
                src={resolvePublicAsset('/assets/photographs/farmer-portrait.jpg')}
                alt="Farmer smiling while inspecting healthy crop stalks in sunlight"
                className="absolute inset-0 h-full w-full object-cover object-top"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(20, 37, 27, 0.12) 0%, rgba(20, 37, 27, 0.35) 45%, rgba(20, 37, 27, 0.9) 100%)',
                }}
                aria-hidden="true"
              />

              <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#17201D]/82 px-3 py-1 text-xs font-medium text-[#FEFAE0] backdrop-blur-md border border-[#FEFAE0]/20">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#D4A373]" aria-hidden="true" />
                    {t('hero.panel2.badge')}
                  </span>
                  <Link
                    to="/assistant"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-3 py-1 text-xs font-semibold text-[#14251B] shadow transition-transform hover:scale-[1.03]"
                  >
                    <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('hero.panel2.aiAssistant')}
                  </Link>
                </div>

                <div className="agro-glass-dark rounded-2xl p-4 sm:p-5">
                  <p className="font-manrope text-xs font-semibold uppercase tracking-[0.14em] text-[#D4A373]">
                    {t('hero.panel2.title')}
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Link
                      to="/digital-twin"
                      className="group flex items-center justify-between rounded-xl bg-[#FEFAE0]/10 px-3.5 py-2.5 text-xs font-semibold text-[#FEFAE0] transition-colors hover:bg-[#2F7A57]"
                    >
                      <span className="flex items-center gap-2">
                        <Layers className="h-3.5 w-3.5 text-[#D4A373] group-hover:text-[#FEFAE0]" />
                        {t('hero.panel2.digitalTwin')}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                    </Link>

                    <Link
                      to="/yield"
                      className="group flex items-center justify-between rounded-xl bg-[#FEFAE0]/10 px-3.5 py-2.5 text-xs font-semibold text-[#FEFAE0] transition-colors hover:bg-[#2F7A57]"
                    >
                      <span className="flex items-center gap-2">
                        <TrendingUp className="h-3.5 w-3.5 text-[#D4A373] group-hover:text-[#FEFAE0]" />
                        {t('hero.panel2.yieldPrediction')}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                    </Link>

                    <Link
                      to="/disease-detection"
                      className="group flex items-center justify-between rounded-xl bg-[#FEFAE0]/10 px-3.5 py-2.5 text-xs font-semibold text-[#FEFAE0] transition-colors hover:bg-[#2F7A57]"
                    >
                      <span className="flex items-center gap-2">
                        <ScanLine className="h-3.5 w-3.5 text-[#D4A373] group-hover:text-[#FEFAE0]" />
                        {t('hero.panel2.diseaseDetection')}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                    </Link>

                    <Link
                      to="/assistant"
                      className="group flex items-center justify-between rounded-xl bg-[#D4A373]/20 border border-[#D4A373]/40 px-3.5 py-2.5 text-xs font-semibold text-[#FEFAE0] transition-colors hover:bg-[#D4A373] hover:text-[#14251B]"
                    >
                      <span className="flex items-center gap-2">
                        <MessageSquare className="h-3.5 w-3.5" />
                        {t('hero.panel2.aiAssistant')}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 opacity-80" />
                    </Link>
                  </div>
                </div>
              </div>
            </motion.article>

            {/* PANEL 3: Realistic Miniature 3D Agricultural Terrain + Visible Soil Layers */}
            <motion.article
              {...fadeUp}
              className="agro-cream-panel flex flex-col justify-between rounded-[28px] p-6 sm:p-7 lg:col-span-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#18221E]/10 px-3 py-1 text-xs font-semibold text-[#344E41]">
                    <Layers className="h-3.5 w-3.5 text-[#588157]" aria-hidden="true" />
                    {t('hero.panel3.badge')}
                  </span>
                  <span className="rounded-full bg-[#D4A373]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#7A5124]">
                    {t('hero.panel3.demoLabel')}
                  </span>
                </div>

                {/* Interactive Three.js miniature 3D agricultural terrain */}
                <div className="mt-4 rounded-2xl bg-gradient-to-b from-[#EDE0D4] to-[#E2D2C0] p-2 border border-[#344E41]/10">
                  <MiniFarmTerrain crop="wheat" heightClass="h-56" interactive showRoots />
                </div>
                <p className="mt-2 text-center text-[11px] font-medium text-[#344E41]/75">
                  {t('hero.panel3.hint')}
                </p>
              </div>

              <div className="mt-4 border-t border-[#344E41]/12 pt-4">
                <h2 className="font-serif-editorial text-2xl sm:text-[1.75rem] leading-tight text-[#14251B]">
                  {t('hero.panel3.title')}
                </h2>
                <p className="font-manrope mt-1 text-sm font-bold tracking-[0.04em] text-[#588157]">
                  {t('hero.panel3.subtitle')}
                </p>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <Link
                    to="/digital-twin"
                    className="inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-5 py-2.5 text-sm font-semibold text-[#FEFAE0] shadow-sm transition-all hover:bg-[#23312C]"
                  >
                    <span>{t('hero.panel1.cta')}</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/weather"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#344E41] hover:underline"
                  >
                    <CloudRain className="h-3.5 w-3.5 text-[#588157]" />
                    Open-Meteo Sync
                  </Link>
                </div>
              </div>
            </motion.article>
          </div>

          {/* INTERACTIVE WORKSPACE LAUNCHER: Click where you want to go */}
          <div
            id="workspace-launcher"
            className="agro-glass-dark mt-7 rounded-[28px] border border-[#D4A373]/30 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-manrope text-[11px] font-bold uppercase tracking-[0.2em] text-[#D4A373]">
                  AgroTwin Workspace Launcher
                </p>
                <h2 className="font-serif-editorial mt-0.5 text-2xl text-[#FEFAE0]">
                  Choose Where You Want to Go
                </h2>
              </div>
              <span className="rounded-full border border-[#FEFAE0]/15 bg-[#151D1A] px-3 py-1 text-[11px] text-[#9EB8AA]">
                All 14 AgroTwin Modules Unlocked
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  to: '/farm-inputs',
                  icon: PenTool,
                  title: '1. Farm Inputs & Map',
                  desc: 'Enter 12 farm inputs, draw land boundaries & pick any global location.',
                  highlight: true,
                },
                {
                  to: '/disease-detection',
                  icon: ScanLine,
                  title: '2. Disease Detection',
                  desc: 'Upload Rice, Wheat or Maize leaf photos for MobileNetV2 + Grad-CAM.',
                  highlight: true,
                },
                {
                  to: '/yield',
                  icon: TrendingUp,
                  title: '3. Yield Prediction',
                  desc: 'Highlighted kg/ha & tonnes yield forecast with SHAP & ML models.',
                  highlight: true,
                },
                {
                  to: '/digital-twin',
                  icon: Layers,
                  title: '4. 3D Simulation Studio',
                  desc: 'Interactive 3D farm, daily growth timeline & stage-by-stage time to harvest.',
                },
                {
                  to: '/weather',
                  icon: CloudRain,
                  title: '5. Weather Forecast Map',
                  desc: 'Live radar map, ET₀, 7-day forecast & crop-synced field advisories.',
                },
                {
                  to: '/dashboard',
                  icon: LayoutDashboard,
                  title: '6. Farmer Dashboard',
                  desc: 'Unified yield spotlight, 3D terrain overview & quick input tuning.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`group flex items-start justify-between gap-3 rounded-2xl border p-4 transition-all hover:-translate-y-0.5 ${
                      item.highlight
                        ? 'border-[#D4A373]/45 bg-[#17211D]/90 hover:border-[#D4A373] hover:bg-[#1D2B25]'
                        : 'border-[#FEFAE0]/12 bg-[#141B18]/85 hover:border-[#D4A373]/50 hover:bg-[#1A2420]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4A373]/18 text-[#D4A373] group-hover:bg-[#D4A373] group-hover:text-[#14251B] transition-colors">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="font-manrope text-sm font-bold text-[#FEFAE0]">{item.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#9EB8AA]">{item.desc}</p>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-[#D4A373] opacity-70 group-hover:opacity-100" />
                  </Link>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#FEFAE0]/10 pt-3.5 text-xs">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[#9EB8AA]">
                All Other Pages:
              </span>
              {[
                { to: '/my-farms', label: 'My Farms', icon: MapPin },
                { to: '/scenario-lab', label: 'Scenario Lab', icon: FlaskConical },
                { to: '/assistant', label: 'AI Assistant', icon: Bot },
                { to: '/reports', label: 'PDF Reports', icon: FileBarChart2 },
                { to: '/crop-library', label: 'Crop Library', icon: BookOpen },
                { to: '/notifications', label: 'Notifications', icon: Bell },
                { to: '/profile', label: 'Profile', icon: User },
                { to: '/settings', label: 'Settings', icon: Settings },
                { to: '/help', label: 'Help', icon: HelpCircle },
              ].map((pg) => {
                const PgIcon = pg.icon;
                return (
                  <Link
                    key={pg.to}
                    to={pg.to}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/15 bg-[#111715]/80 px-3 py-1.5 font-medium text-[#FEFAE0]/90 hover:border-[#D4A373] hover:text-[#D4A373] transition-colors"
                  >
                    <PgIcon className="h-3.5 w-3.5 text-[#D4A373]" />
                    <span>{pg.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          ABOUT AGROTWIN
          ===================================================================== */}
      <section id="about" className="bg-[#FEFAE0] py-20 text-[#202C24]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
            <motion.div {...fadeUp} className="lg:col-span-6">
              <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#588157]">
                {t('sections.about.eyebrow')}
              </p>
              <h2 className="font-serif-editorial mt-3 text-3xl sm:text-5xl leading-[1.1] text-[#14251B]">
                {t('sections.about.title')}
              </h2>
              <p className="mt-5 text-base leading-relaxed text-[#202C24]/85">
                {t('sections.about.body1')}
              </p>
              <p className="mt-3 text-base leading-relaxed text-[#202C24]/80">
                {t('sections.about.body2')}
              </p>
            </motion.div>

            <motion.div {...fadeUp} className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-6">
              {[
                { label: t('sections.about.stat1Label'), value: t('sections.about.stat1Value') },
                { label: t('sections.about.stat2Label'), value: t('sections.about.stat2Value') },
                { label: t('sections.about.stat3Label'), value: t('sections.about.stat3Value') },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-3xl border border-[#344E41]/15 bg-[#EDE0D4]/65 p-6 shadow-sm"
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#588157]">
                    {stat.label}
                  </p>
                  <p className="font-manrope mt-3 text-lg font-bold text-[#14251B]">
                    {stat.value}
                  </p>
                </div>
              ))}
            </motion.div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTERACTIVE 3D FARM PREVIEW (Crop Switcher)
          ===================================================================== */}
      <section className="bg-[#0F1413] py-20 text-[#FAF9F6]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
            <motion.div {...fadeUp} className="lg:col-span-5">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3.5 py-1 text-xs font-semibold text-[#D4A373]">
                {t('sections.preview3d.demoBadge')}
              </span>
              <p className="font-manrope mt-5 text-xs font-bold uppercase tracking-[0.2em] text-[#9EB8AA]">
                {t('sections.preview3d.eyebrow')}
              </p>
              <h2 className="font-serif-editorial mt-2 text-3xl sm:text-4xl leading-[1.12] text-[#FEFAE0]">
                {t('sections.preview3d.title')}
              </h2>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#FEFAE0]/80">
                {t('sections.preview3d.subtitle')}
              </p>

              <div className="mt-6 flex flex-wrap gap-2.5" role="group" aria-label="Select 3D crop preview">
                {(['wheat', 'rice', 'maize'] as SupportedCrop[]).map((crop) => {
                  const active = previewCrop === crop;
                  return (
                    <button
                      key={crop}
                      type="button"
                      onClick={() => setPreviewCrop(crop)}
                      className={`rounded-full px-5 py-2.5 text-sm font-semibold capitalize transition-all cursor-pointer ${
                        active
                          ? 'bg-[#D4A373] text-[#14251B] shadow-md'
                          : 'border border-[#FEFAE0]/25 bg-[#1E2A25]/60 text-[#FEFAE0] hover:bg-[#23312C]'
                      }`}
                    >
                      {crop}
                    </button>
                  );
                })}
              </div>

              <div className="mt-7">
                <Link
                  to="/digital-twin"
                  className="inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3 text-sm font-semibold text-[#FEFAE0] transition-colors hover:bg-[#A3B18A] hover:text-[#14251B]"
                >
                  <span>{t('sections.preview3d.openStudio')}</span>
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </div>
            </motion.div>

            <motion.div
              {...fadeUp}
              className="agro-glass-forest rounded-[32px] p-4 sm:p-6 lg:col-span-7"
            >
              <MiniFarmTerrain crop={previewCrop} heightClass="h-80 sm:h-96" interactive showRoots allowZoom />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-[#FEFAE0]/75">
                <span>Active model: <strong className="capitalize text-[#D4A373]">{previewCrop}</strong> canopy & stratified soil profile</span>
                <span>Topsoil · Clay Subsoil · Moisture Horizon · Bedrock</span>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          PLATFORM FEATURES
          ===================================================================== */}
      <section id="features" className="bg-[#EDE0D4] py-20 text-[#202C24]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <motion.div {...fadeUp} className="max-w-2xl">
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#588157]">
              {t('sections.features.eyebrow')}
            </p>
            <h2 className="font-serif-editorial mt-2 text-3xl sm:text-5xl leading-[1.1] text-[#14251B]">
              {t('sections.features.title')}
            </h2>
          </motion.div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Layers,
                title: 'Digital Twin Studio',
                desc: 'Interactive 3D farm block generated from your field dimensions, soil class, root depth, and irrigation method.',
                to: '/digital-twin',
              },
              {
                icon: TrendingUp,
                title: 'ML Yield Prediction',
                desc: 'Random Forest and XGBoost regression pipelines with SHAP factor attributions and transparent uncertainty reporting.',
                to: '/yield',
              },
              {
                icon: Microscope,
                title: 'Leaf Disease Detection',
                desc: 'MobileNetV2 CNN image classification with Grad-CAM visual heatmaps for rice, wheat, and maize leaves.',
                to: '/disease-detection',
              },
              {
                icon: CloudRain,
                title: 'Open-Meteo Weather Center',
                desc: '7-day forecast, rainfall tracking, and solar radiation clearly separated from estimated soil moisture models.',
                to: '/weather',
              },
              {
                icon: Droplets,
                title: 'Scenario Lab',
                desc: 'Side-by-side comparison of sowing dates, rainfall shifts, and irrigation schedules without altering your farm record.',
                to: '/scenario-lab',
              },
              {
                icon: Bot,
                title: 'Multilingual AI Assistant',
                desc: 'Farm-aware guidance in English, Kannada, and Hindi connected to configured AI services.',
                to: '/assistant',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  {...fadeUp}
                  className="agro-cream-panel flex flex-col justify-between rounded-[26px] p-7 transition-transform hover:-translate-y-1"
                >
                  <div>
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#18221E] text-[#D4A373]">
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h3 className="font-manrope mt-5 text-xl font-bold text-[#14251B]">
                      {item.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#202C24]/80">
                      {item.desc}
                    </p>
                  </div>
                  <Link
                    to={item.to}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#588157] hover:text-[#14251B]"
                  >
                    <span>Explore module</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SUPPORTED CROPS
          ===================================================================== */}
      <section id="crops" className="bg-[#FAF9F6] py-20 text-[#202C24]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <motion.div {...fadeUp} className="max-w-2xl">
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#588157]">
              {t('sections.crops.eyebrow')}
            </p>
            <h2 className="font-serif-editorial mt-2 text-3xl sm:text-5xl leading-[1.1] text-[#14251B]">
              {t('sections.crops.title')}
            </h2>
          </motion.div>

          <div className="mt-12 grid grid-cols-1 gap-7 md:grid-cols-3">
            {CROP_DATA.map((crop) => (
              <motion.article
                key={crop.id}
                {...fadeUp}
                className="overflow-hidden rounded-[28px] border border-[#344E41]/12 bg-[#FEFAE0] shadow-md"
              >
                <div className="h-60 overflow-hidden">
                  <img
                    src={crop.image}
                    alt={`${crop.name} agricultural field`}
                    className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                </div>
                <div className="p-6">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-serif-editorial text-2xl text-[#14251B]">{crop.name}</h3>
                    <span className="text-xs italic text-[#344E41]/75">{crop.scientific}</span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-[#202C24]/80">{crop.focus}</p>
                  <div className="mt-4 flex items-center justify-between border-t border-[#344E41]/12 pt-3 text-xs font-semibold text-[#588157]">
                    <span>Typical cycle: {crop.cycle}</span>
                    <Link to="/farm-inputs" className="hover:underline">
                      Configure Field →
                    </Link>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          HOW AGROTWIN WORKS + SCIENTIFIC TECHNOLOGY
          ===================================================================== */}
      <section id="technology" className="bg-[#0F1413] py-20 text-[#FAF9F6]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <motion.div {...fadeUp} className="max-w-2xl">
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#D4A373]">
              {t('sections.howItWorks.eyebrow')}
            </p>
            <h2 className="font-serif-editorial mt-2 text-3xl sm:text-4xl leading-[1.12] text-[#FEFAE0]">
              {t('sections.howItWorks.title')}
            </h2>
          </motion.div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              { step: '01', title: 'Describe Your Land', text: 'Enter location, area, boundary shape, crop, sowing date, soil type, and irrigation method.' },
              { step: '02', title: 'Sync Climate & Twin', text: 'Fetch Open-Meteo weather data and generate your interactive 3D farm model.' },
              { step: '03', title: 'Run Yield & Leaf AI', text: 'Estimate harvest output via Random Forest / XGBoost and screen leaf photos with MobileNetV2.' },
              { step: '04', title: 'Compare & Plan', text: 'Test irrigation or sowing-date adjustments in Scenario Lab and export PDF reports.' },
            ].map((item) => (
              <motion.div
                key={item.step}
                {...fadeUp}
                className="agro-glass-dark rounded-3xl p-6"
              >
                <span className="font-serif-editorial text-3xl text-[#D4A373]">{item.step}</span>
                <h3 className="font-manrope mt-3 text-lg font-bold text-[#FEFAE0]">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#FEFAE0]/75">{item.text}</p>
              </motion.div>
            ))}
          </div>

          <div className="mt-16 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {[
              {
                icon: Cpu,
                title: 'Random Forest & XGBoost',
                detail: 'Trained on historical production, weather, soil, and geographic features with MAE, RMSE, and R² validation metrics.',
              },
              {
                icon: Leaf,
                title: 'MobileNetV2 + Grad-CAM',
                detail: 'Lightweight CNN architecture built for fast leaf image resizing, normalization, classification, and visual attention heatmaps.',
              },
              {
                icon: CloudRain,
                title: 'Strict Data Provenance',
                detail: 'Observed Open-Meteo weather is separated from modeled soil water balance so farmers never confuse estimates with sensor measurements.',
              },
            ].map((tech) => {
              const Icon = tech.icon;
              return (
                <motion.div
                  key={tech.title}
                  {...fadeUp}
                  className="rounded-3xl border border-[#D4A373]/25 bg-[#1E2A25]/60 p-7"
                >
                  <Icon className="h-6 w-6 text-[#D4A373]" aria-hidden="true" />
                  <h3 className="font-manrope mt-4 text-lg font-bold text-[#FEFAE0]">{tech.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#FEFAE0]/80">{tech.detail}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          BENEFITS FOR FARMERS & FAQ
          ===================================================================== */}
      <section className="bg-[#FEFAE0] py-20 text-[#202C24]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 gap-14 lg:grid-cols-12">
            <motion.div {...fadeUp} className="lg:col-span-5">
              <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#588157]">
                {t('sections.benefits.eyebrow')}
              </p>
              <h2 className="font-serif-editorial mt-2 text-3xl sm:text-4xl leading-[1.12] text-[#14251B]">
                {t('sections.benefits.title')}
              </h2>
              <ul className="mt-6 space-y-4 text-sm sm:text-base text-[#202C24]/85">
                <li className="rounded-2xl bg-[#EDE0D4]/65 p-4">
                  <strong className="text-[#14251B]">Early disease triage:</strong> Upload smartphone leaf photos instead of waiting for visible field spread.
                </li>
                <li className="rounded-2xl bg-[#EDE0D4]/65 p-4">
                  <strong className="text-[#14251B]">Water-conscious planning:</strong> Explore flood, drip, sprinkler, rainfed, and AWD regimes before irrigating.
                </li>
                <li className="rounded-2xl bg-[#EDE0D4]/65 p-4">
                  <strong className="text-[#14251B]">Accessible everywhere:</strong> Clean, readable typography in English, Kannada, and Hindi.
                </li>
              </ul>
            </motion.div>

            <motion.div {...fadeUp} className="lg:col-span-7">
              <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#588157]">
                {t('sections.faq.eyebrow')}
              </p>
              <h2 className="font-serif-editorial mt-2 text-3xl sm:text-4xl leading-[1.12] text-[#14251B]">
                {t('sections.faq.title')}
              </h2>

              <div className="mt-6 space-y-3">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div
                      key={item.q}
                      className="rounded-2xl border border-[#344E41]/15 bg-[#FAF9F6] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-manrope text-sm sm:text-base font-bold text-[#14251B] cursor-pointer"
                      >
                        <span>{item.q}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-[#588157] transition-transform ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="border-t border-[#344E41]/10 px-5 py-4 text-sm leading-relaxed text-[#202C24]/80">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          CONTACT SECTION
          ===================================================================== */}
      <section id="contact" className="bg-[#18221E] py-20 text-[#FEFAE0]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
            <motion.div {...fadeUp} className="lg:col-span-5">
              <p className="font-manrope text-xs font-bold uppercase tracking-[0.2em] text-[#D4A373]">
                {t('sections.contact.eyebrow')}
              </p>
              <h2 className="font-serif-editorial mt-2 text-3xl sm:text-4xl leading-[1.12]">
                {t('sections.contact.title')}
              </h2>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#FEFAE0]/80">
                {t('sections.contact.subtitle')}
              </p>
              <div className="mt-6 flex items-center gap-3 text-sm text-[#FEFAE0]/90">
                <Mail className="h-4 w-4 text-[#D4A373]" />
                <span>support@agrotwin.ai</span>
              </div>
            </motion.div>

            <motion.div {...fadeUp} className="lg:col-span-7">
              <form
                onSubmit={handleContactSubmit}
                className="agro-cream-panel rounded-[28px] p-6 sm:p-8"
              >
                {contactState === 'submitted' ? (
                  <div className="py-6 text-center">
                    <p className="font-serif-editorial text-2xl text-[#14251B]">
                      Thank you, {contactForm.name}.
                    </p>
                    <p className="mt-2 text-sm text-[#202C24]/80">
                      {contactSavedRemotely
                        ? 'Your inquiry has been submitted and recorded in the AgroTwin backend database.'
                        : 'Your inquiry has been recorded locally for demonstration. Backend contact delivery activates once the FastAPI endpoint is connected.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setContactState('idle');
                        setContactForm({ name: '', email: '', topic: 'Platform Inquiry', message: '' });
                      }}
                      className="mt-5 rounded-full bg-[#2F7A57] px-5 py-2.5 text-sm font-semibold text-[#FEFAE0] cursor-pointer"
                    >
                      Send another message
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#344E41]">
                        {t('sections.contact.name')}
                      </span>
                      <input
                        type="text"
                        required
                        value={contactForm.name}
                        onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="Aarav Patel"
                        className="mt-1.5 w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-2.5 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-[#344E41]">
                        {t('sections.contact.email')}
                      </span>
                      <input
                        type="email"
                        required
                        value={contactForm.email}
                        onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="farmer@example.com"
                        className="mt-1.5 w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-2.5 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold text-[#344E41]">
                        {t('sections.contact.message')}
                      </span>
                      <textarea
                        rows={3}
                        required
                        value={contactForm.message}
                        onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                        placeholder="Tell us about your crop or research needs..."
                        className="mt-1.5 w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-2.5 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                      />
                    </label>
                    <div className="sm:col-span-2 flex justify-end">
                      <button
                        type="submit"
                        className="inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3 text-sm font-semibold text-[#FEFAE0] transition-colors hover:bg-[#23312C] cursor-pointer"
                      >
                        <Send className="h-4 w-4" />
                        <span>{t('sections.contact.submit')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </motion.div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          FOOTER
          ===================================================================== */}
      <footer className="border-t border-[#FEFAE0]/10 bg-[#0F1413] py-12 text-[#FEFAE0]/80">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-8 px-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-10">
          <div>
            <AgroTwinLogo tone="light" />
            <p className="mt-3 max-w-md text-xs leading-relaxed text-[#FEFAE0]/65">
              AgroTwin — Multi-crop yield prediction, leaf disease detection, and digital twin agricultural decision support for Rice, Wheat, and Maize.
            </p>
          </div>

          <div className="flex flex-wrap gap-6 text-xs font-medium">
            <Link to="/login" className="hover:text-[#D4A373]">Sign In</Link>
            <Link to="/dashboard" className="hover:text-[#D4A373]">Dashboard</Link>
            <Link to="/farm-inputs" className="hover:text-[#D4A373]">Farm Inputs</Link>
            <Link to="/weather" className="hover:text-[#D4A373]">Weather Center</Link>
            <Link to="/disease-detection" className="hover:text-[#D4A373]">Disease Detection</Link>
            <Link to="/privacy" className="hover:text-[#D4A373]">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-[#D4A373]">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
