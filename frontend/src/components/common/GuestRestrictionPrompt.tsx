import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import { useAppStore } from '@/stores/useAppStore';

interface GuestRestrictionPromptProps {
  featureName?: string;
  compact?: boolean;
  onDismiss?: () => void;
}

export const GUEST_RESTRICTED_MESSAGE =
  'Please sign in or create an account to access this feature.';

export const GuestRestrictionPrompt: React.FC<GuestRestrictionPromptProps> = ({
  featureName,
  compact = false,
  onDismiss,
}) => {
  const navigate = useNavigate();
  const setGuestMode = useAppStore((s) => s.setGuestMode);

  const goAuth = (mode: 'login' | 'signup') => {
    setGuestMode(false);
    navigate(mode === 'signup' ? '/login?mode=signup' : '/login');
  };

  return (
    <div
      role="alert"
      className={`rounded-2xl border border-[#D4A373]/45 bg-[#161E1B]/92 text-[#FEFAE0] shadow-lg backdrop-blur-md ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4A373]/20 text-[#D4A373]">
            <Lock className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            {featureName && (
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D4A373]">
                {featureName} · Read-Only Guest Preview
              </p>
            )}
            <p className="mt-0.5 text-sm font-semibold text-[#FEFAE0]">
              {GUEST_RESTRICTED_MESSAGE}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => goAuth('login')}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/25 bg-[#1E2A25] px-4 py-2 text-xs font-semibold text-[#FEFAE0] transition-colors hover:bg-[#2A3B34] cursor-pointer"
          >
            <LogIn className="h-3.5 w-3.5 text-[#D4A373]" />
            <span>Login</span>
          </button>
          <button
            type="button"
            onClick={() => goAuth('signup')}
            className="agro-gold-glow inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-2 text-xs font-bold text-[#14251B] transition-opacity hover:opacity-95 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Create Account</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-full px-2.5 py-1.5 text-xs text-[#9EB8AA] hover:text-[#FEFAE0] cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
