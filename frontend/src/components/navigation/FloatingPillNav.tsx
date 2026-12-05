import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, X, ArrowUpRight, LogOut, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AgroTwinLogo } from '@/components/common/AgroTwinLogo';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { authService } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';

/**
 * Signature floating cream pill-shaped navigation bar for the AgroTwin Homepage.
 */
export const FloatingPillNav: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { label: t('nav.home'), href: '#hero' },
    { label: 'Launcher', href: '#workspace-launcher' },
    { label: t('nav.features'), href: '#features' },
    { label: t('nav.solutions'), href: '#crops' },
    { label: t('nav.about'), href: '#about' },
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
    <header className="fixed top-4 left-0 right-0 z-50 px-4 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-[1360px]">
        <nav
          aria-label="Primary navigation"
          className="agro-pill-nav flex items-center justify-between rounded-full px-4 py-2.5 sm:px-6"
        >
          <Link to="/" className="shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#588157] rounded-full">
            <AgroTwinLogo tone="dark" />
          </Link>

          <ul className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#202C24]">
            {navItems.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="transition-colors hover:text-[#2F7A57] focus-visible:outline-none focus-visible:underline"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>

          <div className="hidden md:flex items-center gap-3">
            <LanguageSwitcher variant="cream" />
            {user ? (
              <>
                <Link
                  to="/farm-inputs"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-4 py-2 text-xs font-semibold text-[#FEFAE0] shadow-sm transition-all hover:bg-[#23312C]"
                >
                  <span>Farm Inputs</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#344E41]/20 px-3 py-1.5 text-xs font-semibold text-[#18201C] hover:bg-[#23312C]/10"
                >
                  <User className="h-3.5 w-3.5 text-[#2F7A57]" />
                  <span>{user.name}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign Out"
                  className="inline-flex items-center gap-1 rounded-full border border-red-700/25 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-full px-4 py-2 text-sm font-semibold text-[#344E41] transition-colors hover:bg-[#23312C]/10"
                >
                  {t('nav.signIn')}
                </Link>
                <Link
                  to="/login?mode=signup"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-5 py-2.5 text-sm font-semibold text-[#FEFAE0] shadow-sm transition-all hover:bg-[#23312C] hover:shadow-md"
                >
                  <span>{t('nav.getStarted')}</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="inline-flex lg:hidden items-center justify-center rounded-full p-2 text-[#202C24] hover:bg-[#23312C]/10"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </nav>

        {mobileOpen && (
          <div className="agro-cream-panel mt-2 rounded-3xl p-5 lg:hidden">
            <ul className="flex flex-col gap-3 text-base font-medium text-[#202C24]">
              {navItems.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className="block rounded-xl px-3 py-2 hover:bg-[#23312C]/10"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#344E41]/15 pt-4">
              <LanguageSwitcher variant="cream" />
              {user ? (
                <div className="flex items-center gap-2">
                  <Link
                    to="/farm-inputs"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-4 py-2 text-xs font-semibold text-[#FEFAE0]"
                  >
                    Farm Inputs
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void handleLogout();
                    }}
                    className="rounded-full border border-red-700/30 px-4 py-2 text-xs font-semibold text-red-800"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-full px-4 py-2 text-sm font-semibold text-[#344E41]"
                  >
                    {t('nav.signIn')}
                  </Link>
                  <Link
                    to="/login?mode=signup"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-5 py-2 text-sm font-semibold text-[#FEFAE0]"
                  >
                    <span>{t('nav.getStarted')}</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
