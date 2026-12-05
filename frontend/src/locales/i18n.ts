import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';
import kn from './kn.json';

export interface LanguageOption {
  code: string; // Standardized BCP 47 identifier
  name: string;
  nativeName: string;
  rtl?: boolean;
  isPrimary?: boolean;
  translationStatus: 'full' | 'auto_pack';
}

export const GLOBAL_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English', isPrimary: true, translationStatus: 'full' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', isPrimary: true, translationStatus: 'full' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', isPrimary: true, translationStatus: 'full' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', translationStatus: 'auto_pack' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', translationStatus: 'auto_pack' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', translationStatus: 'auto_pack' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', translationStatus: 'auto_pack' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', translationStatus: 'auto_pack' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', translationStatus: 'auto_pack' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', translationStatus: 'auto_pack' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', translationStatus: 'auto_pack' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', translationStatus: 'auto_pack' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true, translationStatus: 'auto_pack' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', translationStatus: 'auto_pack' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', translationStatus: 'auto_pack' },
  { code: 'fr', name: 'French', nativeName: 'Français', translationStatus: 'auto_pack' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', translationStatus: 'auto_pack' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', translationStatus: 'auto_pack' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true, translationStatus: 'auto_pack' },
  { code: 'zh', name: 'Chinese', nativeName: '中文', translationStatus: 'auto_pack' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', translationStatus: 'auto_pack' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', translationStatus: 'auto_pack' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', translationStatus: 'auto_pack' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', translationStatus: 'auto_pack' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', translationStatus: 'auto_pack' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', translationStatus: 'auto_pack' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย', translationStatus: 'auto_pack' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', translationStatus: 'auto_pack' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی', rtl: true, translationStatus: 'auto_pack' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', translationStatus: 'auto_pack' },
  { code: 'fil', name: 'Filipino', nativeName: 'Filipino', translationStatus: 'auto_pack' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', translationStatus: 'auto_pack' },
  { code: 'si', name: 'Sinhala', nativeName: 'සිංහල', translationStatus: 'auto_pack' },
];

const lazyPacks = import.meta.glob('./packs/*.json');

export async function ensureLanguageLoadedAndSwitch(code: string): Promise<void> {
  const normalized = code.split('-')[0].toLowerCase();
  if (!i18n.hasResourceBundle(normalized, 'translation')) {
    const loader = lazyPacks[`./packs/${normalized}.json`];
    if (loader) {
      const mod = (await loader()) as { default: Record<string, unknown> };
      i18n.addResourceBundle(normalized, 'translation', mod.default, true, true);
    }
  }
  await i18n.changeLanguage(normalized);
  applyDocumentLanguageAttributes(normalized);
}

export function applyDocumentLanguageAttributes(code: string) {
  const entry = GLOBAL_LANGUAGES.find((l) => l.code === code);
  document.documentElement.lang = code;
  document.documentElement.dir = entry?.rtl ? 'rtl' : 'ltr';
}

const savedLang = (() => {
  try {
    const raw = localStorage.getItem('agrotwin-app-storage');
    if (raw) {
      const parsed = JSON.parse(raw) as { state?: { language?: string } };
      if (parsed?.state?.language) return parsed.state.language;
    }
  } catch {
    // Ignore storage parse error
  }
  return undefined;
})();

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      hi: { translation: hi },
      kn: { translation: kn },
    },
    lng: savedLang ?? 'en',
    fallbackLng: 'en',
    supportedLngs: GLOBAL_LANGUAGES.map((l) => l.code),
    nonExplicitSupportedLngs: true,
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
    interpolation: {
      escapeValue: false,
    },
  })
  .then(async () => {
    const initial = (savedLang ?? i18n.language ?? 'en').split('-')[0].toLowerCase();
    await ensureLanguageLoadedAndSwitch(initial);
  });

export default i18n;
