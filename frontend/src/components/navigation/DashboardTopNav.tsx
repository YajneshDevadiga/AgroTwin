import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  FileBarChart2,
  FlaskConical,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Play,
  User,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AgroTwinLogo } from '@/components/common/AgroTwinLogo';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { authService } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';

export const DashboardTopNav: React.FC = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const setGuestMode = useAppStore((s) => s.setGuestMode);
  const [mobileOpen, setMobileOpen] = useState(false);

  const TOP_NAV_ITEMS = [
    { label: t('nav.home'), to: '/', icon: Home },
    { label: t('topNav.dashboard'), to: '/dashboard', icon: LayoutDashboard },
    { label: t('topNav.myFarms'), to: '/my-farms', icon: MapPin },
    { label: t('topNav.simulation'), to: '/digital-twin', icon: Play },
    { label: t('topNav.scenarioLab'), to: '/scenario-lab', icon: FlaskConical },
    { label: t('topNav.reports'), to: '/reports', icon: FileBarChart2 },
  ];

  const handleLogout = async () => {
    try {
      await authService.logout();
    } catch {
      // Clear local session regardless of network outcome.
    }
    setUser(null);
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1480px]">
        <nav
          aria-label="Workspace navigation"
          className="agro-glass-dark flex items-center justify-between rounded-full px-4 py-2 sm:px-5"
        >
          <div className="flex items-center gap-3">
            <Link to="/" className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A373]">
              <AgroTwinLogo tone="light" />
            </Link>
          </div>

          <ul className="hidden xl:flex items-center gap-1.5">
            {TOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                      active
                        ? 'bg-[#D4A373] text-[#14251B] shadow-sm'
                        : 'text-[#FEFAE0]/85 hover:bg-[#FEFAE0]/10 hover:text-[#FEFAE0]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden sm:block">
              <LanguageSwitcher variant="dark" />
            </div>

            <Link
              to="/notifications"
              aria-label={t('topNav.notifications')}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                pathname === '/notifications'
                  ? 'border-[#D4A373] bg-[#D4A373] text-[#14251B]'
                  : 'border-[#FEFAE0]/15 bg-[#FEFAE0]/5 text-[#FEFAE0] hover:bg-[#FEFAE0]/15'
              }`}
            >
              <Bell className="h-4 w-4" />
            </Link>

            {user ? (
              <>
                <Link
                  to="/profile"
                  aria-label={t('topNav.profile')}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    pathname === '/profile'
                      ? 'border-[#D4A373] bg-[#D4A373] text-[#14251B]'
                      : 'border-[#FEFAE0]/15 bg-[#FEFAE0]/5 text-[#FEFAE0] hover:bg-[#FEFAE0]/15'
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{user.name}</span>
                </Link>

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#FEFAE0]/15 bg-[#FEFAE0]/5 text-[#FEFAE0] hover:border-red-400/50 hover:bg-red-950/60 hover:text-red-200 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="hidden md:inline-flex items-center rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                  Guest Preview
                </span>
                <Link
                  to="/login"
                  onClick={() => setGuestMode(false)}
                  className="rounded-full border border-[#FEFAE0]/25 bg-[#161E1B] px-3.5 py-1.5 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C]"
                >
                  Login
                </Link>
                <Link
                  to="/login?mode=signup"
                  onClick={() => setGuestMode(false)}
                  className="rounded-full bg-[#D4A373] px-3.5 py-1.5 text-xs font-bold text-[#14251B] hover:opacity-95"
                >
                  Create Account
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((p) => !p)}
              aria-label={mobileOpen ? 'Close workspace menu' : 'Open workspace menu'}
              className="inline-flex xl:hidden h-9 w-9 items-center justify-center rounded-full border border-[#FEFAE0]/15 bg-[#FEFAE0]/5 text-[#FEFAE0]"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </nav>

        {mobileOpen && (
          <div className="agro-glass-dark mt-2 rounded-3xl p-4 xl:hidden">
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TOP_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.to;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-semibold ${
                        active
                          ? 'bg-[#D4A373] text-[#14251B]'
                          : 'bg-[#FEFAE0]/5 text-[#FEFAE0] hover:bg-[#FEFAE0]/15'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex justify-end sm:hidden">
              <LanguageSwitcher variant="dark" />
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
