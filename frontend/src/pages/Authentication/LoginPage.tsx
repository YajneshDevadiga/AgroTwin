import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  ScanLine,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AgroTwinLogo } from '@/components/common/AgroTwinLogo';
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher';
import { WORLDWIDE_COUNTRY_CODES } from '@/data/countryCodes';
import { authService, extractErrorMessage, farmService } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';

type AuthView = 'login' | 'signup' | 'forgot' | 'reset_confirm';

const mobilePattern = /^[0-9()\-\s]{5,20}$/;

const loginSchema = z.object({
  countryCode: z.string().min(2, 'Select country code.'),
  mobileNumber: z
    .string()
    .regex(mobilePattern, 'Please enter a valid mobile number (digits only).'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  rememberMe: z.boolean().optional(),
});

const signupSchema = z
  .object({
    username: z.string().min(2, 'Username must be at least 2 characters.').max(80),
    countryCode: z.string().min(2, 'Select country code.'),
    mobileNumber: z
      .string()
      .regex(mobilePattern, 'Please enter a valid mobile number (digits only).'),
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    confirmPassword: z.string().min(8, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const forgotSchema = z.object({
  countryCode: z.string().min(2, 'Select country code.'),
  mobileNumber: z
    .string()
    .regex(mobilePattern, 'Please enter your registered mobile number.'),
});

const newPasswordSchema = z
  .object({
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
    confirmNewPassword: z.string().min(8, 'Please confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'Passwords do not match.',
    path: ['confirmNewPassword'],
  });

type LoginFormValues = z.infer<typeof loginSchema>;
type SignupFormValues = z.infer<typeof signupSchema>;
type ForgotFormValues = z.infer<typeof forgotSchema>;
type NewPasswordFormValues = z.infer<typeof newPasswordSchema>;

export const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const authChecked = useAppStore((s) => s.authChecked);
  const language = useAppStore((s) => s.language);
  const setUser = useAppStore((s) => s.setUser);
  const setGuestMode = useAppStore((s) => s.setGuestMode);
  const addOrUpdateFarm = useAppStore((s) => s.addOrUpdateFarm);

  useEffect(() => {
    if (authChecked && user) {
      navigate('/', { replace: true });
    }
  }, [authChecked, user, navigate]);

  const syncUserFarms = async () => {
    try {
      const serverFarms = await farmService.list();
      for (const farm of serverFarms) {
        addOrUpdateFarm({ ...farm, isDemonstration: false });
      }
    } catch {
      // Ignore if farm list is empty or offline.
    }
  };

  const resetTokenFromUrl = searchParams.get('reset_token') ?? '';
  const initialMode: AuthView = resetTokenFromUrl
    ? 'reset_confirm'
    : searchParams.get('mode') === 'signup'
      ? 'signup'
      : 'login';

  const [view, setView] = useState<AuthView>(initialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [resetTokenValid, setResetTokenValid] = useState<boolean | null>(null);

  useEffect(() => {
    const rt = searchParams.get('reset_token');
    if (rt) {
      setView('reset_confirm');
      setResetTokenValid(null);
      authService
        .validateResetToken(rt)
        .then((res) => {
          setResetTokenValid(res.valid);
          if (!res.valid) {
            setAuthError('This SMS password reset link is invalid or has expired. Please request a new link.');
          }
        })
        .catch(() => {
          setResetTokenValid(false);
          setAuthError('Could not validate the password reset link. Please request a new SMS reset link.');
        });
      return;
    }
    const mode = searchParams.get('mode');
    if (mode === 'signup') setView('signup');
    else if (mode === 'login') setView('login');
  }, [searchParams]);

  const switchTab = (next: 'login' | 'signup') => {
    setAuthError(null);
    setInfoNotice(null);
    setView(next);
    setSearchParams(next === 'signup' ? { mode: 'signup' } : {});
  };

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { countryCode: '+91', mobileNumber: '', password: '', rememberMe: true },
  });

  const signupForm = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      username: '',
      countryCode: '+91',
      mobileNumber: '',
      password: '',
      confirmPassword: '',
    },
  });

  const forgotForm = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { countryCode: '+91', mobileNumber: '' },
  });

  const newPasswordForm = useForm<NewPasswordFormValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { newPassword: '', confirmNewPassword: '' },
  });

  const redirectAfterLogin = () => {
    navigate('/', { replace: true });
  };

  const handleExploreAsGuest = () => {
    setGuestMode(true);
    navigate('/', { replace: true });
  };

  const onLoginSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    setInfoNotice(null);
    try {
      const result = await authService.login(
        values.countryCode,
        values.mobileNumber,
        values.password,
        Boolean(values.rememberMe),
      );
      setGuestMode(false);
      setUser(result.user);
      await syncUserFarms();
      redirectAfterLogin();
    } catch (err) {
      setAuthError(
        extractErrorMessage(
          err,
          'Authentication service is unreachable. Connect the FastAPI backend to sign in.',
        ),
      );
    }
  };

  const onSignupSubmit = async (values: SignupFormValues) => {
    setAuthError(null);
    setInfoNotice(null);
    try {
      const result = await authService.register(
        values.username,
        values.countryCode,
        values.mobileNumber,
        values.password,
        values.confirmPassword,
        language || 'en',
      );
      setGuestMode(false);
      setUser(result.user);
      await syncUserFarms();
      redirectAfterLogin();
    } catch (err) {
      setAuthError(
        extractErrorMessage(
          err,
          'Registration service is unreachable. Connect the FastAPI backend to create an account.',
        ),
      );
    }
  };

  const onForgotSubmit = async (values: ForgotFormValues) => {
    setAuthError(null);
    setInfoNotice(null);
    try {
      const res = await authService.requestPasswordReset(
        values.countryCode,
        values.mobileNumber,
      );
      setInfoNotice(
        res.message ??
          `If an account matches ${values.countryCode} ${values.mobileNumber}, a single-use password reset link has been sent via SMS.`,
      );
    } catch (err) {
      setAuthError(
        extractErrorMessage(
          err,
          'SMS password recovery service is currently unavailable.',
        ),
      );
    }
  };

  const onNewPasswordSubmit = async (values: NewPasswordFormValues) => {
    setAuthError(null);
    setInfoNotice(null);
    try {
      const res = await authService.confirmPasswordReset(
        resetTokenFromUrl,
        values.newPassword,
        values.confirmNewPassword,
      );
      setSearchParams({});
      setView('login');
      setInfoNotice(res.message ?? 'Password updated successfully. Please sign in.');
    } catch (err) {
      setAuthError(
        extractErrorMessage(err, 'Could not update password. Please request a fresh SMS link.'),
      );
    }
  };

  const features = [
    {
      icon: Layers,
      title: t('auth.feature1Title'),
      desc: t('auth.feature1Desc'),
    },
    {
      icon: TrendingUp,
      title: t('auth.feature2Title'),
      desc: t('auth.feature2Desc'),
    },
    {
      icon: ScanLine,
      title: t('auth.feature3Title'),
      desc: t('auth.feature3Desc'),
    },
  ];

  const renderCountryCodeSelect = (
    registration: ReturnType<typeof loginForm.register>,
    compact = false,
  ) => (
    <select
      aria-label="Country code"
      {...registration}
      className={`rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] text-xs font-semibold text-[#202C24] focus:border-[#3E8E63] focus:outline-none ${
        compact ? 'w-[122px] px-2.5 py-2.5' : 'w-[132px] px-2.5 py-3'
      }`}
    >
      {WORLDWIDE_COUNTRY_CODES.map((c) => (
        <option key={`${c.iso}-${c.dialCode}`} value={c.dialCode}>
          {c.iso} ({c.dialCode}) — {c.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      {/* Full-screen sunrise agricultural terraced landscape */}
      <img
        src={resolvePublicAsset('/assets/photographs/sunrise-terraced-fields.jpg')}
        alt="Sunrise over lush green terraced agricultural fields"
        className="absolute inset-0 h-full w-full object-cover object-center"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(112deg, rgba(11, 15, 14, 0.58) 0%, rgba(20, 37, 27, 0.64) 48%, rgba(212, 163, 115, 0.25) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Top utility header */}
      <header className="relative z-10 mx-auto flex max-w-[1360px] items-center justify-between px-4 py-5 sm:px-6 lg:px-10">
        <div className="flex items-center gap-4">
          <Link
            to="/login"
            className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A373] rounded-full"
          >
            <AgroTwinLogo tone="light" />
          </Link>
        </div>

        <LanguageSwitcher variant="dark" />
      </header>

      {/* Main Split Editorial Layout */}
      <main className="relative z-10 mx-auto grid max-w-[1360px] grid-cols-1 gap-10 px-4 pt-4 pb-12 sm:px-6 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-10 lg:py-8">
        {/* LEFT: Serif Headline + 3 Translucent Feature Panels */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="lg:col-span-6 xl:col-span-7"
        >
          <span className="inline-flex items-center rounded-full border border-[#D4A373]/40 bg-[#17201D]/72 px-3.5 py-1 text-xs font-semibold tracking-[0.14em] uppercase text-[#D4A373] backdrop-blur-md">
            AgroTwin Decision Support
          </span>

          <h1 className="font-serif-editorial mt-4 text-4xl sm:text-5xl xl:text-[3.85rem] leading-[1.06] text-[#FEFAE0] drop-shadow-md">
            {t('auth.headline')}
          </h1>

          <p className="font-manrope mt-4 text-base sm:text-lg font-semibold tracking-[0.06em] text-[#D4A373]">
            {t('auth.subheadline')}
          </p>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {features.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="agro-glass-dark rounded-2xl p-5 transition-transform hover:-translate-y-0.5"
                >
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#D4A373]/20 text-[#D4A373]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="font-manrope mt-3.5 text-sm font-bold text-[#FEFAE0]">
                    {feat.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#FEFAE0]/75">
                    {feat.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </motion.section>

        {/* RIGHT: Large Rounded Cream Authentication Panel */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.08 }}
          className="lg:col-span-6 xl:col-span-5"
        >
          <div className="agro-cream-panel relative overflow-hidden rounded-[32px] p-6 sm:p-9">
            {/* Subtle Botanical Decorative SVG Accent */}
            <svg
              aria-hidden="true"
              viewBox="0 0 140 140"
              className="pointer-events-none absolute -top-6 -right-6 h-32 w-32 text-[#588157]/12"
              fill="currentColor"
            >
              <path d="M110 18C74 22 44 50 38 90c26-6 52-24 64-52-10 28-34 50-66 60 8 16 24 26 44 26 30 0 54-24 54-54 0-20-10-38-24-52Z" />
            </svg>

            {/* Login / Sign Up Tabs */}
            {(view === 'login' || view === 'signup') && (
              <div
                className="relative z-10 inline-grid w-full grid-cols-2 rounded-full bg-[#EDE0D4] p-1"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'login'}
                  onClick={() => switchTab('login')}
                  className={`rounded-full py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                    view === 'login'
                      ? 'bg-[#18221E] text-[#FEFAE0] shadow-sm'
                      : 'text-[#344E41]/80 hover:text-[#14251B]'
                  }`}
                >
                  {t('auth.loginTab')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'signup'}
                  onClick={() => switchTab('signup')}
                  className={`rounded-full py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                    view === 'signup'
                      ? 'bg-[#18221E] text-[#FEFAE0] shadow-sm'
                      : 'text-[#344E41]/80 hover:text-[#14251B]'
                  }`}
                >
                  {t('auth.signupTab')}
                </button>
              </div>
            )}

            {/* Alerts */}
            {authError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-2xl border border-red-800/20 bg-red-50 px-4 py-3 text-xs text-red-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{authError}</span>
              </div>
            )}

            {infoNotice && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#3E8E63]/30 bg-[#2F7A57]/10 px-4 py-3 text-xs text-[#14251B]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#588157]" />
                <span>{infoNotice}</span>
              </div>
            )}

            {/* LOGIN FORM */}
            {view === 'login' && (
              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="mt-6 space-y-4">
                <div>
                  <h2 className="font-serif-editorial text-2xl sm:text-3xl text-[#14251B]">
                    {t('auth.welcomeBack')}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#202C24]/75">
                    {t('auth.loginSubtitle')}
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.mobileNumber')}
                  </span>
                  <div className="mt-1.5 flex gap-2">
                    {renderCountryCodeSelect(loginForm.register('countryCode'))}
                    <input
                      type="tel"
                      autoComplete="tel-national"
                      aria-label="Mobile number"
                      {...loginForm.register('mobileNumber')}
                      placeholder="9876543210"
                      className="min-w-0 flex-1 rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-3 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                    />
                  </div>
                  {(loginForm.formState.errors.countryCode || loginForm.formState.errors.mobileNumber) && (
                    <p className="mt-1 text-xs text-red-700">
                      {loginForm.formState.errors.countryCode?.message ??
                        loginForm.formState.errors.mobileNumber?.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.password')}
                    <div className="relative mt-1.5">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        {...loginForm.register('password')}
                        placeholder="••••••••"
                        className="w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-3 pr-11 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-[#344E41]/70 hover:text-[#14251B] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-red-700">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 text-[#202C24]/85 cursor-pointer">
                    <input
                      type="checkbox"
                      {...loginForm.register('rememberMe')}
                      className="h-4 w-4 rounded border-[#344E41]/30 accent-[#588157]"
                    />
                    <span>{t('auth.rememberMe')}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setInfoNotice(null);
                      setView('forgot');
                    }}
                    className="font-semibold text-[#588157] hover:underline cursor-pointer"
                  >
                    {t('auth.forgotPassword')}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3.5 text-sm font-semibold text-[#FEFAE0] shadow-sm transition-colors hover:bg-[#23312C] disabled:opacity-60 cursor-pointer"
                >
                  {loginForm.formState.isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>{t('auth.signInButton')}</span>
                </button>
              </form>
            )}

            {/* SIGN UP FORM */}
            {view === 'signup' && (
              <form onSubmit={signupForm.handleSubmit(onSignupSubmit)} className="mt-6 space-y-3.5">
                <div>
                  <h2 className="font-serif-editorial text-2xl sm:text-3xl text-[#14251B]">
                    {t('auth.createAccount')}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#202C24]/75">
                    {t('auth.signupSubtitle')}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.username')}
                    <input
                      type="text"
                      autoComplete="username"
                      {...signupForm.register('username')}
                      placeholder="Aarav Patel"
                      className="mt-1 w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-2.5 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                    />
                  </label>
                  {signupForm.formState.errors.username && (
                    <p className="mt-1 text-xs text-red-700">
                      {signupForm.formState.errors.username.message}
                    </p>
                  )}
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.mobileNumber')}
                  </span>
                  <div className="mt-1 flex gap-2">
                    {renderCountryCodeSelect(signupForm.register('countryCode'), true)}
                    <input
                      type="tel"
                      autoComplete="tel-national"
                      aria-label="Mobile number"
                      {...signupForm.register('mobileNumber')}
                      placeholder="9876543210"
                      className="min-w-0 flex-1 rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-2.5 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                    />
                  </div>
                  {(signupForm.formState.errors.countryCode || signupForm.formState.errors.mobileNumber) && (
                    <p className="mt-1 text-xs text-red-700">
                      {signupForm.formState.errors.countryCode?.message ??
                        signupForm.formState.errors.mobileNumber?.message}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#344E41]">
                      {t('auth.password')}
                      <div className="relative mt-1">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          {...signupForm.register('password')}
                          placeholder="Min 8 chars"
                          className="w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-3.5 py-2.5 pr-9 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#344E41]/70 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </label>
                    {signupForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-red-700">
                        {signupForm.formState.errors.password.message}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#344E41]">
                      {t('auth.confirmPassword')}
                      <div className="relative mt-1">
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          {...signupForm.register('confirmPassword')}
                          placeholder="Repeat password"
                          className="w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-3.5 py-2.5 pr-9 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((p) => !p)}
                          aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#344E41]/70 cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </label>
                    {signupForm.formState.errors.confirmPassword && (
                      <p className="mt-1 text-xs text-red-700">
                        {signupForm.formState.errors.confirmPassword.message}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signupForm.formState.isSubmitting}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3.5 text-sm font-semibold text-[#FEFAE0] shadow-sm transition-colors hover:bg-[#23312C] disabled:opacity-60 cursor-pointer"
                >
                  {signupForm.formState.isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>{t('auth.createAccountButton')}</span>
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD VIEW (SMS Single-Use Expiring Reset Link) */}
            {view === 'forgot' && (
              <form onSubmit={forgotForm.handleSubmit(onForgotSubmit)} className="mt-2 space-y-4">
                <div>
                  <h2 className="font-serif-editorial text-2xl sm:text-3xl text-[#14251B]">
                    {t('auth.resetTitle')}
                  </h2>
                  <p className="mt-1.5 text-xs sm:text-sm text-[#202C24]/75">
                    {t('auth.resetSubtitle')}
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.registeredMobile')}
                  </span>
                  <div className="mt-1.5 flex gap-2">
                    {renderCountryCodeSelect(forgotForm.register('countryCode'))}
                    <input
                      type="tel"
                      aria-label="Registered mobile number"
                      {...forgotForm.register('mobileNumber')}
                      placeholder="9876543210"
                      className="min-w-0 flex-1 rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-3 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none"
                    />
                  </div>
                  {(forgotForm.formState.errors.countryCode || forgotForm.formState.errors.mobileNumber) && (
                    <p className="mt-1 text-xs text-red-700">
                      {forgotForm.formState.errors.countryCode?.message ??
                        forgotForm.formState.errors.mobileNumber?.message}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={forgotForm.formState.isSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3.5 text-sm font-semibold text-[#FEFAE0] transition-colors hover:bg-[#23312C] disabled:opacity-60 cursor-pointer"
                >
                  {forgotForm.formState.isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>{t('auth.sendResetButton')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="w-full text-center text-xs font-semibold text-[#344E41] hover:underline cursor-pointer"
                >
                  ← {t('auth.backToLogin')}
                </button>
              </form>
            )}

            {/* CREATE NEW PASSWORD FROM SMS LINK */}
            {view === 'reset_confirm' && (
              <form
                onSubmit={newPasswordForm.handleSubmit(onNewPasswordSubmit)}
                className="mt-2 space-y-4"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2F7A57]/15 text-[#2F7A57]">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-serif-editorial text-2xl text-[#14251B]">
                      {t('auth.newPasswordTitle')}
                    </h2>
                    <p className="text-xs text-[#202C24]/75">
                      {t('auth.newPasswordSubtitle')}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.newPasswordLabel')}
                    <div className="relative mt-1.5">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        disabled={resetTokenValid === false}
                        {...newPasswordForm.register('newPassword')}
                        placeholder="Min 8 characters"
                        className="w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-3 pr-11 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-[#344E41]/70 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>
                  {newPasswordForm.formState.errors.newPassword && (
                    <p className="mt-1 text-xs text-red-700">
                      {newPasswordForm.formState.errors.newPassword.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#344E41]">
                    {t('auth.confirmNewPasswordLabel')}
                    <div className="relative mt-1.5">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        disabled={resetTokenValid === false}
                        {...newPasswordForm.register('confirmNewPassword')}
                        placeholder="Repeat new password"
                        className="w-full rounded-xl border border-[#344E41]/20 bg-[#FAF9F6] px-4 py-3 pr-11 text-sm text-[#202C24] focus:border-[#3E8E63] focus:outline-none disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                        className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-[#344E41]/70 cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </label>
                  {newPasswordForm.formState.errors.confirmNewPassword && (
                    <p className="mt-1 text-xs text-red-700">
                      {newPasswordForm.formState.errors.confirmNewPassword.message}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={newPasswordForm.formState.isSubmitting || resetTokenValid === false}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3.5 text-sm font-semibold text-[#FEFAE0] transition-colors hover:bg-[#23312C] disabled:opacity-60 cursor-pointer"
                >
                  {newPasswordForm.formState.isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>{t('auth.updatePasswordButton')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSearchParams({});
                    switchTab('login');
                  }}
                  className="w-full text-center text-xs font-semibold text-[#344E41] hover:underline cursor-pointer"
                >
                  ← {t('auth.backToLogin')}
                </button>
              </form>
            )}

            {/* Explore as Guest on BOTH Login and Sign Up */}
            {(view === 'login' || view === 'signup') && (
              <div className="mt-5 border-t border-[#344E41]/12 pt-4">
                <button
                  type="button"
                  onClick={handleExploreAsGuest}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-[#344E41]/25 bg-[#FAF9F6] px-5 py-3 text-xs font-semibold text-[#14251B] transition-colors hover:bg-[#EDE0D4] cursor-pointer"
                >
                  <Compass className="h-4 w-4 text-[#2F7A57]" />
                  <span>{t('auth.exploreAsGuest')}</span>
                </button>
                <p className="mt-2 text-center text-[11px] text-[#344E41]/70">
                  {t('auth.guestHint')}
                </p>
              </div>
            )}
          </div>
        </motion.section>
      </main>
    </div>
  );
};
