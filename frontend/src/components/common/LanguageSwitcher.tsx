import React, { useMemo, useState } from 'react';
import { Check, Globe, Loader2, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ensureLanguageLoadedAndSwitch,
  GLOBAL_LANGUAGES,
} from '@/locales/i18n';
import { useAppStore } from '@/stores/useAppStore';

interface LanguageSwitcherProps {
  variant?: 'cream' | 'dark';
}

/**
 * Global Language Selector prioritizing English, Hindi & Kannada while supporting dynamic
 * on-demand loading of all 33 BCP 47 Indian and international language packs.
 */
export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ variant = 'cream' }) => {
  const { t } = useTranslation();
  const { language, recentLanguages, setLanguage } = useAppStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [switchingCode, setSwitchingCode] = useState<string | null>(null);

  const currentLang =
    GLOBAL_LANGUAGES.find((l) => l.code === language) ?? GLOBAL_LANGUAGES[0];

  const browserHint = useMemo(() => {
    const nav = (navigator.language || 'en').split('-')[0].toLowerCase();
    return GLOBAL_LANGUAGES.find((l) => l.code === nav);
  }, []);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GLOBAL_LANGUAGES;
    return GLOBAL_LANGUAGES.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q),
    );
  }, [query]);

  const handleSelect = async (code: string) => {
    setSwitchingCode(code);
    try {
      await ensureLanguageLoadedAndSwitch(code);
      setLanguage(code);
      setOpen(false);
    } finally {
      setSwitchingCode(null);
    }
  };

  const pillContainerCls =
    variant === 'cream'
      ? 'bg-[#EDE0D4]/90 text-[#202C24] border-[#344E41]/20'
      : 'bg-[#161E1B]/88 text-[#FEFAE0] border-[#FEFAE0]/25';

  return (
    <>
      <div
        className={`inline-flex items-center gap-1 rounded-full border p-1 text-xs font-semibold ${pillContainerCls}`}
      >
        {/* Main Quick Toggle: English, Hindi & Kannada */}
        {(['en', 'hi', 'kn'] as const).map((mainCode) => {
          const active = language === mainCode;
          const label = mainCode === 'en' ? 'EN' : mainCode === 'hi' ? 'हिन्दी' : 'ಕನ್ನಡ';
          return (
            <button
              key={mainCode}
              type="button"
              onClick={() => void handleSelect(mainCode)}
              className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                active
                  ? variant === 'cream'
                    ? 'bg-[#18221E] text-[#FEFAE0]'
                    : 'bg-[#D4A373] text-[#14251B]'
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              {label}
            </button>
          );
        })}

        {/* Global Searchable All-Languages Globe Trigger */}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open all languages selector"
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
            !['en', 'hi', 'kn'].includes(language)
              ? variant === 'cream'
                ? 'bg-[#18221E] text-[#FEFAE0]'
                : 'bg-[#D4A373] text-[#14251B]'
              : 'hover:bg-[#2F7A57]/20'
          }`}
        >
          <Globe className="h-3.5 w-3.5 text-[#D4A373]" aria-hidden="true" />
          {!['en', 'hi', 'kn'].includes(language) && (
            <span className="max-w-[70px] truncate">{currentLang.nativeName}</span>
          )}
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="agro-glass-dark flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-[#D4A373]/35 p-5 text-[#FEFAE0]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t('common.languageModalTitle')}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-[#D4A373]" />
                <div>
                  <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                    {t('common.languageModalTitle')}
                  </h2>
                  <p className="text-[11px] text-[#9EB8AA]">
                    English, हिन्दी &amp; ಕನ್ನಡ (Primary) · 33 BCP 47 Languages Available
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close language modal"
                className="rounded-full border border-[#FEFAE0]/20 p-1.5 hover:bg-[#23312C] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#D4A373]" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('common.languageSearchPlaceholder')}
                className="w-full rounded-full border border-[#FEFAE0]/20 bg-[#141B18]/92 py-2.5 pr-4 pl-9 text-xs text-[#FEFAE0] placeholder:text-[#FEFAE0]/45 focus:border-[#D4A373] focus:outline-none"
              />
            </div>

            {/* Primary Languages + Browser Detected + Recent */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-[#D4A373] mr-1">{t('common.mainLanguages')}:</span>
              {(['en', 'hi', 'kn'] as const).map((code) => {
                const entry = GLOBAL_LANGUAGES.find((l) => l.code === code)!;
                return (
                  <button
                    key={`main-${code}`}
                    type="button"
                    onClick={() => void handleSelect(code)}
                    className={`rounded-full px-3 py-1 font-semibold cursor-pointer ${
                      language === code
                        ? 'bg-[#D4A373] text-[#14251B]'
                        : 'border border-[#D4A373]/40 bg-[#1B2622]/78 text-[#FEFAE0]'
                    }`}
                  >
                    {entry.nativeName}
                  </button>
                );
              })}
              {browserHint && !['en', 'hi', 'kn'].includes(browserHint.code) && (
                <button
                  type="button"
                  onClick={() => void handleSelect(browserHint.code)}
                  className="rounded-full border border-[#A3B18A]/40 bg-[#0F1413] px-3 py-1 text-[#9EB8AA] cursor-pointer"
                >
                  Browser: {browserHint.nativeName}
                </button>
              )}
              {recentLanguages
                .filter((c) => !['en', 'hi', 'kn'].includes(c))
                .map((code) => {
                  const entry = GLOBAL_LANGUAGES.find((l) => l.code === code);
                  if (!entry) return null;
                  return (
                    <button
                      key={`rec-${code}`}
                      type="button"
                      onClick={() => void handleSelect(code)}
                      className="rounded-full bg-[#FEFAE0]/10 px-3 py-1 text-[#FEFAE0]/85 cursor-pointer"
                    >
                      {entry.nativeName}
                    </button>
                  );
                })}
            </div>

            {/* Full Language Grid */}
            <ul className="mt-4 grid flex-1 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredLanguages.map((item) => {
                const active = language === item.code;
                const isLoading = switchingCode === item.code;
                return (
                  <li key={item.code}>
                    <button
                      type="button"
                      onClick={() => void handleSelect(item.code)}
                      className={`flex w-full items-center justify-between rounded-2xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-[#D4A373] bg-[#18221E] text-[#FEFAE0]'
                          : 'border-[#FEFAE0]/10 bg-[#161E1B]/85 text-[#FEFAE0]/90 hover:border-[#FEFAE0]/30 hover:bg-[#1B2622]/78'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{item.nativeName}</p>
                        <p className="truncate text-[10px] text-[#9EB8AA]">
                          {item.name} ({item.code})
                        </p>
                      </div>
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A373]" />
                      ) : active ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#D4A373]" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </>
  );
};
