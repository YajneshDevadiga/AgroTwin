import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Bot, Loader2, Send, Sparkles } from 'lucide-react';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { assistantService, extractErrorMessage } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_notice';
  text: string;
  sources?: string[];
}

const SUGGESTED_QUESTIONS: Record<'en' | 'kn' | 'hi', string[]> = {
  en: [
    'How does my current irrigation method affect soil moisture for this crop?',
    'What weather risks should I watch for in the next 7 days?',
    'How can I capture a clear leaf photo for disease detection?',
    'Explain the difference between ML yield prediction and 3D simulation.',
  ],
  kn: [
    'ನನ್ನ ಬೆಳೆಗೆ ಪ್ರಸ್ತುತ ನೀರಾವರಿ ವಿಧಾನವು ಮಣ್ಣಿನ ತೇವಾಂಶದ ಮೇಲೆ ಹೇಗೆ ಪರಿಣಾಮ ಬೀರುತ್ತದೆ?',
    'ಮುಂದಿನ 7 ದಿನಗಳಲ್ಲಿ ಯಾವ ಹವಾಮಾನ ಅಪಾಯಗಳನ್ನು ಗಮನಿಸಬೇಕು?',
  ],
  hi: [
    'मेरी वर्तमान सिंचाई विधि इस फसल की मिट्टी की नमी को कैसे प्रभावित करती है?',
    'अगले 7 दिनों में मुझे किन मौसम जोखिमों पर ध्यान देना चाहिए?',
  ],
};

export const AssistantPage: React.FC = () => {
  const { t } = useTranslation();
  const { farms, activeFarmId, language, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);
  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'system_notice',
      text: `Farm context linked: ${activeFarm.name} (${activeFarm.cropType}, ${activeFarm.soilType} soil, ${activeFarm.location.label}). Ask a question below to query the configured backend AI provider.`,
    },
  ]);

  const sendQuestion = async (question: string) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
    ]);
    setInput('');
    setLoading(true);

    try {
      const res = await assistantService.ask(trimmed, language, activeFarm.id, {
        farm_name: activeFarm.name,
        crop_type: activeFarm.cropType,
        soil_type: activeFarm.soilType,
        irrigation_method: activeFarm.irrigationMethod,
        irrigation_frequency: activeFarm.irrigationFrequency,
        fertilizer_type: activeFarm.fertilizerApplication,
        area_hectares: activeFarm.landArea.hectares,
        water_supply_mm: activeFarm.waterSupplyMm,
        initial_soil_moisture_pct: activeFarm.initialSoilMoisturePct,
        sowing_date: activeFarm.sowingDate,
        location_label: activeFarm.location.label,
      });
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: res.reply, sources: res.sources },
      ]);
    } catch (err) {
      const msg = extractErrorMessage(
        err,
        'AI Assistant backend provider is currently unavailable. AgroTwin never fabricates agronomy answers or field measurements when offline.',
      );
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'system_notice', text: msg },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/sunset-mountain-farm.jpg')}
        alt="AgroTwin AI assistant backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.56) 0%, rgba(20, 37, 27, 0.78) 50%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1280px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#D4A373]/15 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                <Sparkles className="h-3.5 w-3.5" />
                Farm-Aware Multilingual Assistant (EN · ಕನ್ನಡ · हिन्दी)
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('assistant.title')}
              </h1>
            </div>
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-5">
              <GuestRestrictionPrompt featureName="Agronomic AI Assistant" />
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Suggested Questions */}
            <aside className="agro-glass-dark rounded-[28px] p-5 lg:col-span-4">
              <h2 className="font-manrope text-sm font-bold uppercase tracking-wider text-[#D4A373]">
                {t('assistant.suggested')}
              </h2>
              <div className="mt-3 space-y-2.5">
                {(SUGGESTED_QUESTIONS[language as keyof typeof SUGGESTED_QUESTIONS] ?? SUGGESTED_QUESTIONS.en).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendQuestion(q)}
                    className="w-full rounded-2xl border border-[#FEFAE0]/15 bg-[#161E1B]/85 p-3.5 text-left text-xs leading-relaxed text-[#FEFAE0]/90 transition-colors hover:border-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </aside>

            {/* Chat Thread */}
            <section className="agro-glass-dark flex h-[540px] flex-col rounded-[28px] p-5 lg:col-span-8">
              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[#2F7A57] text-[#FEFAE0]'
                          : m.role === 'assistant'
                            ? 'bg-[#FEFAE0] text-[#14251B]'
                            : 'flex items-start gap-2 border border-[#D4A373]/35 bg-[#151D1A]/90 text-[#FEFAE0]/85'
                      }`}
                    >
                      {m.role === 'system_notice' && (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A373]" />
                      )}
                      {m.role === 'assistant' && (
                        <span className="mb-1 flex items-center gap-1 font-bold text-[#344E41]">
                          <Bot className="h-3.5 w-3.5" /> AgroTwin AI
                        </span>
                      )}
                      <span className="whitespace-pre-line">
                        {m.text.replace(/\*\*(.*?)\*\*/g, '$1')}
                      </span>
                      {m.role === 'assistant' && m.sources && m.sources.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#14251B]/12 pt-2">
                          {m.sources.map((src) => (
                            <span
                              key={src}
                              className="rounded-full bg-[#344E41]/10 px-2 py-0.5 text-[10px] font-medium text-[#2F483B]"
                            >
                              {src}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuestion(input);
                }}
                className="mt-4 flex items-center gap-2 border-t border-[#FEFAE0]/15 pt-4"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={isGuestUser}
                  placeholder={
                    isGuestUser
                      ? 'Please sign in or create an account to use the AI Assistant.'
                      : t('assistant.placeholder')
                  }
                  className="flex-1 rounded-full border border-[#FEFAE0]/20 bg-[#151D1A]/90 px-5 py-3 text-xs text-[#FEFAE0] placeholder:text-[#FEFAE0]/45 focus:border-[#D4A373] focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={loading || (!isGuestUser && !input.trim())}
                  className="agro-gold-glow inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-5 py-3 text-xs font-bold text-[#14251B] disabled:opacity-45 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {t('assistant.send')}
                </button>
              </form>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
};
