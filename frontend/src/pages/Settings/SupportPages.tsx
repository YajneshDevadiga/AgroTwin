import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  HelpCircle,
  Settings,
  Shield,
  User,
} from 'lucide-react';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { API_BASE_URL, IS_LOCALHOST_API_DEFAULT } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';

const BackdropShell: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  children,
}) => (
  <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
    <img
      src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
      alt="AgroTwin agricultural landscape"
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
      <main className="mx-auto max-w-[1280px] px-4 pt-6 pb-16 sm:px-6 lg:pl-20 lg:pr-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D4A373]">{subtitle}</p>
        <h1 className="font-serif-editorial mt-1 text-3xl sm:text-4xl text-[#FEFAE0]">{title}</h1>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  </div>
);

export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationRead } = useAppStore();
  return (
    <BackdropShell title="Notifications & Advisories" subtitle="Workspace Updates">
      <div className="space-y-3">
        {notifications.map((n) => (
          <div
            key={n.id}
            className="agro-glass-dark flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5"
          >
            <div className="flex items-start gap-3">
              <Bell className="mt-0.5 h-5 w-5 text-[#D4A373]" />
              <div>
                <p className="font-manrope text-sm font-bold text-[#FEFAE0]">{n.title}</p>
                <p className="mt-1 text-xs text-[#FEFAE0]/75">{n.body}</p>
              </div>
            </div>
            {!n.read && (
              <button
                type="button"
                onClick={() => markNotificationRead(n.id)}
                className="inline-flex items-center gap-1 rounded-full bg-[#2F7A57] px-3.5 py-1.5 text-xs font-semibold text-[#FEFAE0] cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                Mark Read
              </button>
            )}
          </div>
        ))}
      </div>
    </BackdropShell>
  );
};

export const ProfilePage: React.FC = () => {
  const { user, farms } = useAppStore();
  return (
    <BackdropShell title="Grower Profile" subtitle="Account & Workspace">
      <div className="agro-cream-panel max-w-2xl rounded-[28px] p-7">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#18221E] text-[#D4A373]">
            <User className="h-7 w-7" />
          </div>
          <div>
            <h2 className="font-serif-editorial text-2xl text-[#14251B]">
              {user?.name ?? 'Guest Explorer (Read-Only Session)'}
            </h2>
            <p className="text-xs text-[#344E41]/80">
              {user?.mobileNumber ?? user?.email ?? 'Please sign in or create an account to unlock full AgroTwin tools.'}
            </p>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl bg-[#EDE0D4]/65 p-4">
            <p className="font-semibold text-[#344E41]">Saved Farms</p>
            <p className="mt-1 text-lg font-bold text-[#14251B]">{farms.length}</p>
          </div>
          <div className="rounded-2xl bg-[#EDE0D4]/65 p-4">
            <p className="font-semibold text-[#344E41]">Account Status</p>
            <p className="mt-1 text-lg font-bold text-[#14251B]">
              {user ? 'Authenticated' : 'Local Preview'}
            </p>
          </div>
        </div>
        {!user && (
          <Link
            to="/login"
            className="mt-6 inline-flex rounded-full bg-[#2F7A57] px-6 py-2.5 text-xs font-semibold text-[#FEFAE0]"
          >
            Go to Login / Sign Up
          </Link>
        )}
      </div>
    </BackdropShell>
  );
};

export const SettingsPage: React.FC = () => (
  <BackdropShell title="Platform Settings" subtitle="Preferences & API">
    <div className="agro-glass-dark max-w-2xl space-y-5 rounded-[28px] p-6 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <p className="flex items-center gap-2 font-manrope text-sm font-bold text-[#FEFAE0]">
            <Settings className="h-4 w-4 text-[#D4A373]" />
            Display Language
          </p>
          <p className="mt-1 text-[#FEFAE0]/70">Switch between English, Kannada, and Hindi.</p>
        </div>
        <LanguageSwitcher variant="dark" />
      </div>
      <div className="border-t border-[#FEFAE0]/15 pt-4">
        <p className="font-bold text-[#D4A373]">Configured FastAPI Endpoint</p>
        <p className="mt-1 font-mono text-[11px] text-[#FEFAE0]/80">{API_BASE_URL}</p>
        {IS_LOCALHOST_API_DEFAULT && (
          <p className="mt-1.5 text-[11px] text-[#FEFAE0]/65">
            Set the <code className="font-mono text-[#D4A373]">VITE_API_BASE_URL</code> repository
            variable in GitHub Actions to connect this hosted frontend to your deployed FastAPI
            backend.
          </p>
        )}
      </div>
    </div>
  </BackdropShell>
);

export const CropLibraryPage: React.FC = () => (
  <BackdropShell title="Supported Crop Library" subtitle="Agronomic Reference">
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
      {[
        {
          name: 'Rice (Oryza sativa)',
          img: resolvePublicAsset('/assets/photographs/crop-rice.jpg'),
          info: 'Optimal pH 5.5–7.0 · Flooded or AWD water management · Blast & Brown Spot screening.',
        },
        {
          name: 'Wheat (Triticum aestivum)',
          img: resolvePublicAsset('/assets/photographs/crop-wheat.jpg'),
          info: 'Cool vegetative phase · Loamy soil preference · Yellow/Leaf Rust diagnostics.',
        },
        {
          name: 'Maize (Zea mays)',
          img: resolvePublicAsset('/assets/photographs/crop-maize.jpg'),
          info: 'High solar demand · Drip or furrow irrigation · Northern Corn Leaf Blight screening.',
        },
      ].map((c) => (
        <article key={c.name} className="agro-cream-panel overflow-hidden rounded-[26px]">
          <img src={c.img} alt={c.name} className="h-44 w-full object-cover" />
          <div className="p-5">
            <h2 className="font-serif-editorial text-2xl text-[#14251B]">{c.name}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#202C24]/80">{c.info}</p>
          </div>
        </article>
      ))}
    </div>
  </BackdropShell>
);

export const HelpCenterPage: React.FC = () => (
  <BackdropShell title="Help Center" subtitle="Guides & Support">
    <div className="agro-glass-dark grid grid-cols-1 gap-4 md:grid-cols-2 rounded-[28px] p-6 text-xs">
      <div className="rounded-2xl bg-[#161E1B]/85 p-4">
        <BookOpen className="h-5 w-5 text-[#D4A373]" />
        <h2 className="mt-2 font-bold text-sm text-[#FEFAE0]">Getting Started</h2>
        <p className="mt-1 text-[#FEFAE0]/75">
          Visit Farm Inputs to enter your 7 field attributes and generate your 3D field model.
        </p>
      </div>
      <div className="rounded-2xl bg-[#161E1B]/85 p-4">
        <HelpCircle className="h-5 w-5 text-[#D4A373]" />
        <h2 className="mt-2 font-bold text-sm text-[#FEFAE0]">AI & Model Scope</h2>
        <p className="mt-1 text-[#FEFAE0]/75">
          AgroTwin supports Rice, Wheat, and Maize yield prediction and leaf disease classification.
        </p>
      </div>
    </div>
  </BackdropShell>
);

export const LegalPage: React.FC<{ kind: 'privacy' | 'terms' }> = ({ kind }) => (
  <BackdropShell
    title={kind === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
    subtitle="AgroTwin Governance"
  >
    <div className="agro-cream-panel max-w-3xl space-y-3 rounded-[28px] p-7 text-sm leading-relaxed text-[#202C24]/85">
      <div className="flex items-center gap-2 font-bold text-[#344E41]">
        <Shield className="h-4 w-4 text-[#588157]" />
        <span>Decision-Support Transparency</span>
      </div>
      <p>
        AgroTwin provides agricultural decision-support estimates for Rice, Wheat, and Maize based on user-supplied field inputs, Open-Meteo meteorological data, and trained ML/CNN models.
      </p>
      <p>
        Model outputs and 3D digital twin simulations are guidance tools and do not substitute certified agronomic or laboratory diagnosis.
      </p>
    </div>
  </BackdropShell>
);

export const ErrorStatePage: React.FC<{ code: '404' | '500' }> = ({ code }) => (
  <BackdropShell
    title={code === '404' ? 'Page Not Found' : 'Server Error'}
    subtitle={`HTTP ${code}`}
  >
    <div className="agro-glass-dark max-w-lg rounded-[28px] p-8 text-center">
      <AlertTriangle className="mx-auto h-10 w-10 text-[#D4A373]" />
      <p className="mt-3 text-sm text-[#FEFAE0]/80">
        {code === '404'
          ? 'The requested AgroTwin page could not be located.'
          : 'An unexpected server error occurred while loading AgroTwin.'}
      </p>
      <Link
        to="/dashboard"
        className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-5 py-2.5 text-xs font-semibold text-[#FEFAE0]"
      >
        <ArrowLeft className="h-4 w-4" />
        Return to Dashboard
      </Link>
    </div>
  </BackdropShell>
);
