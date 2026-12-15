import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  History,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  MapPin,
  MessageSquare,
  Microscope,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { resolvePublicAsset } from '@/utils/assets';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { ApiServiceError, diseaseService, extractErrorMessage } from '@/services/api';
import { DEFAULT_DEMO_FARM, useAppStore } from '@/stores/useAppStore';
import type {
  DiseaseAnalysisMode,
  DiseaseCapabilitiesResponse,
  DiseaseDetectionResponse,
  SupportedCrop,
} from '@/types/agrotwin';

interface StagedPlantImage {
  id: string;
  file: File;
  previewUrl: string;
  plantPart: string;
}

interface FollowUpMessage {
  role: 'user' | 'assistant';
  text: string;
  sources?: string[];
}

interface KnowledgeEntryItem {
  id: string;
  crop: string;
  name: string;
  pathogen?: string | null;
  category: string;
  symptoms: string;
  immediate_actions?: string;
  prevention?: string;
  references?: Array<{ name: string; url: string; retrieved_at?: string }>;
}

interface ServerHistoryItem {
  scan_id: string;
  farm_id?: string | null;
  crop: string;
  predicted_class: string;
  predictedClass?: string;
  confidence: number | null;
  qualitative_uncertainty?: string | null;
  analysis_engine?: string;
  gradcam_url?: string | null;
  report_url?: string | null;
  analyzedAt: string;
  full_result?: Partial<DiseaseDetectionResponse>;
}

const PLANT_PART_OPTIONS = [
  { value: 'leaf', label: 'Leaf Close-Up' },
  { value: 'full_plant', label: 'Full Plant' },
  { value: 'leaf_back', label: 'Leaf Underside' },
  { value: 'stem', label: 'Stem / Sheath' },
  { value: 'root', label: 'Root / Collar' },
  { value: 'panicle_or_ear', label: 'Panicle / Ear / Cob' },
];

const UNCERTAINTY_BADGES: Record<string, { label: string; style: string }> = {
  likely_condition: {
    label: 'Likely Condition',
    style: 'border-[#3E8E63]/50 bg-[#2F7A57]/30 text-[#D8F3E5]',
  },
  multiple_possible_conditions: {
    label: 'Multiple Possible Conditions',
    style: 'border-[#D4A373]/60 bg-[#D4A373]/20 text-[#FEFAE0]',
  },
  insufficient_visual_evidence: {
    label: 'Insufficient Visual Evidence',
    style: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
  },
  additional_photographs_required: {
    label: 'More Photos Needed',
    style: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
  },
  unsupported_crop: {
    label: 'Unsupported Crop',
    style: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
  },
  unknown_condition: {
    label: 'Unknown / Specialist Review',
    style: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
  },
};

export const DiseaseDetectionPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { farms, activeFarmId, language, diseaseHistory, addDiseaseScan, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);
  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeFarmId) ?? farms[0] ?? DEFAULT_DEMO_FARM,
    [farms, activeFarmId],
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [capabilities, setCapabilities] = useState<DiseaseCapabilitiesResponse | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const [selectedCrop, setSelectedCrop] = useState<SupportedCrop | 'auto'>('auto');
  const [analysisMode, setAnalysisMode] = useState<DiseaseAnalysisMode>('hybrid');
  const [stagedImages, setStagedImages] = useState<StagedPlantImage[]>([]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [result, setResult] = useState<DiseaseDetectionResponse | null>(null);

  const [viewMode, setViewMode] = useState<'original' | 'heatmap' | 'overlay'>('original');
  const [gradcamOpacity, setGradcamOpacity] = useState(55);
  const [activeTab, setActiveTab] = useState<'symptoms' | 'management' | 'differential' | 'qa'>(
    'symptoms',
  );

  // Follow-up AI Q&A
  const [qaQuestion, setQaQuestion] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaMessages, setQaMessages] = useState<FollowUpMessage[]>([]);

  // Knowledge base explorer
  const [knowledgeQuery, setKnowledgeQuery] = useState('blast rust spot nitrogen');
  const [knowledgeCrop, setKnowledgeCrop] = useState<string>('');
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeEntryItem[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [showKnowledge, setShowKnowledge] = useState(false);

  // Server persisted history
  const [serverHistory, setServerHistory] = useState<ServerHistoryItem[]>([]);

  const activePreviewUrl = stagedImages[activeImageIdx]?.previewUrl ?? stagedImages[0]?.previewUrl ?? null;

  useEffect(() => {
    let cancelled = false;
    const loadCapabilitiesAndHistory = async () => {
      try {
        const cap = await diseaseService.capabilities();
        if (!cancelled) {
          setCapabilities(cap);
          if (!cap.online_vision.configured_and_ready && !cap.local_cnn.trained_weights_available) {
            setShowSetupGuide(true);
          }
          if (cap.online_vision.configured_and_ready && !cap.local_cnn.trained_weights_available) {
            setAnalysisMode('online_ai');
          } else if (!cap.online_vision.configured_and_ready && cap.local_cnn.trained_weights_available) {
            setAnalysisMode('local_cnn');
          }
        }
      } catch {
        // Backend capabilities endpoint unreachable
      }
      try {
        const hist = (await diseaseService.history()) as unknown as ServerHistoryItem[];
        if (!cancelled && Array.isArray(hist)) {
          setServerHistory(hist);
        }
      } catch {
        // User may not be authenticated or offline; ignore silently
      }
    };
    loadCapabilitiesAndHistory();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      stagedImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, [stagedImages]);

  const appendFiles = (fileList: FileList | null | undefined) => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    setErrorBanner(null);
    setResult(null);
    setQaMessages([]);
    if (!fileList || fileList.length === 0) return;

    const validTypes = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp']);
    const validExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
    const added: StagedPlantImage[] = [];

    for (let i = 0; i < fileList.length; i += 1) {
      const file = fileList[i];
      const lowerName = file.name.toLowerCase();
      const hasValidMime = file.type ? validTypes.has(file.type.toLowerCase()) : false;
      const hasValidExt = validExtensions.some((ext) => lowerName.endsWith(ext));
      if (!hasValidMime && !hasValidExt) {
        setErrorBanner(`Invalid format (${file.name}). Please upload JPEG, JPG, PNG, or WebP images.`);
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        setErrorBanner(`"${file.name}" exceeds the 10 MB size limit.`);
        continue;
      }
      if (stagedImages.length + added.length >= 5) {
        setErrorBanner('Up to 5 plant images can be inspected in a single diagnosis.');
        break;
      }
      added.push({
        id: `${file.name}-${Date.now()}-${i}`,
        file,
        previewUrl: URL.createObjectURL(file),
        plantPart: stagedImages.length + added.length === 0 ? 'leaf' : 'full_plant',
      });
    }

    if (added.length > 0) {
      setStagedImages((prev) => [...prev, ...added]);
    }
  };

  const removeStagedImage = (id: string) => {
    setStagedImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((p) => p.id !== id);
      setActiveImageIdx((idx) => Math.max(0, Math.min(idx, next.length - 1)));
      return next;
    });
  };

  const updateStagedPlantPart = (id: string, plantPart: string) => {
    setStagedImages((prev) =>
      prev.map((item) => (item.id === id ? { ...item, plantPart } : item)),
    );
  };

  const runAnalysis = async (cropOverride?: SupportedCrop | 'auto') => {
    if (isGuestUser) {
      setGuestPromptVisible(true);
      return;
    }
    if (stagedImages.length === 0) {
      setErrorBanner('Please upload or capture at least one crop plant photo before analyzing.');
      return;
    }
    const targetCrop = cropOverride ?? selectedCrop;
    setIsAnalyzing(true);
    setErrorBanner(null);
    setQaMessages([]);
    try {
      const response = await diseaseService.analyzePlant({
        files: stagedImages.map((img) => ({ file: img.file, plantPart: img.plantPart })),
        crop: targetCrop,
        analysisMode,
        language: i18n.language || language || 'en',
        farmId: activeFarm.id,
      });
      setResult(response);
      setViewMode(response.gradcam_url || response.gradCamHeatmapUrl ? 'overlay' : 'original');
      setActiveTab('symptoms');
      addDiseaseScan(response);
      try {
        const hist = (await diseaseService.history()) as unknown as ServerHistoryItem[];
        if (Array.isArray(hist)) setServerHistory(hist);
      } catch {
        // Optional refresh
      }
    } catch (err) {
      const readableMsg = extractErrorMessage(
        err,
        'Disease analysis backend is currently unreachable. AgroTwin never fabricates disease predictions or confidence scores.',
      );
      setErrorBanner(readableMsg);
      if (err instanceof ApiServiceError && err.code === 'DISEASE_ENGINE_UNAVAILABLE') {
        setShowSetupGuide(true);
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReset = () => {
    stagedImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setStagedImages([]);
    setActiveImageIdx(0);
    setResult(null);
    setErrorBanner(null);
    setViewMode('original');
    setQaMessages([]);
  };

  const handleDownloadJsonReport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrotwin-pathology-${result.crop_name || result.crop}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAskFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result?.scan_id || !qaQuestion.trim()) return;
    const questionText = qaQuestion.trim();
    setQaQuestion('');
    setQaMessages((prev) => [...prev, { role: 'user', text: questionText }]);
    setQaLoading(true);
    try {
      const res = await diseaseService.askFollowup(
        result.scan_id,
        questionText,
        i18n.language || language || 'en',
      );
      setQaMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res.reply, sources: res.sources },
      ]);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Could not reach the AI advisor for this scan.');
      setQaMessages((prev) => [...prev, { role: 'assistant', text: msg }]);
    } finally {
      setQaLoading(false);
    }
  };

  const handleSearchKnowledge = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setKnowledgeLoading(true);
    try {
      const res = await diseaseService.knowledge(
        knowledgeQuery.trim() || 'rice wheat maize',
        knowledgeCrop || undefined,
      );
      setKnowledgeItems((res.entries ?? []) as unknown as KnowledgeEntryItem[]);
    } catch {
      setKnowledgeItems([]);
    } finally {
      setKnowledgeLoading(false);
    }
  };

  const handleDeleteHistory = async (scanId: string) => {
    try {
      await diseaseService.deleteScan(scanId);
      setServerHistory((prev) => prev.filter((item) => item.scan_id !== scanId));
      if (result?.scan_id === scanId) {
        setResult(null);
      }
    } catch (err) {
      setErrorBanner(extractErrorMessage(err, 'Failed to delete disease scan record.'));
    }
  };

  const uncertaintyMeta =
    UNCERTAINTY_BADGES[result?.qualitative_uncertainty ?? ''] ??
    UNCERTAINTY_BADGES.multiple_possible_conditions;

  const gradcamSrc = result?.gradcam_url || result?.gradCamHeatmapUrl || null;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/editorial-sustainable-field.jpg')}
        alt="Crop field background"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.62) 0%, rgba(16, 26, 22, 0.80) 50%, rgba(9, 12, 11, 0.94) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          {/* Header & Crop / Mode Controls */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#18221E]/80 px-3 py-1 text-[11px] font-semibold text-[#D4A373]">
                <Microscope className="h-3.5 w-3.5" />
                {t('disease.eyebrow')} · Hybrid Vision AI & MobileNetV2
              </span>
              <h1 className="font-serif-editorial mt-2 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('disease.title')}
              </h1>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#9EB8AA]">
                <MapPin className="h-3.5 w-3.5 text-[#D4A373]" />
                Synced Field: <strong className="text-[#FEFAE0]">{activeFarm.name}</strong> ·{' '}
                {activeFarm.location.label} ({activeFarm.cropType})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-full agro-glass-dark p-1.5 text-xs">
                {(
                  [
                    { id: 'auto', label: 'Auto-Detect' },
                    { id: 'rice', label: 'Rice' },
                    { id: 'wheat', label: 'Wheat' },
                    { id: 'maize', label: 'Maize' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedCrop(item.id)}
                    className={`rounded-full px-3.5 py-1.5 font-semibold transition-colors cursor-pointer ${
                      selectedCrop === item.id
                        ? 'bg-[#D4A373] text-[#14251B]'
                        : 'text-[#FEFAE0]/80 hover:bg-[#23312C]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !showKnowledge;
                  setShowKnowledge(next);
                  if (next && knowledgeItems.length === 0) {
                    void handleSearchKnowledge();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 bg-[#18221E]/85 px-4 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Disease Reference Library
              </button>
            </div>
          </div>

          {/* Engine Readiness Status Strip */}
          {capabilities && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FEFAE0]/12 bg-[#141C19]/88 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles
                    className={`h-3.5 w-3.5 ${
                      capabilities.online_vision.configured_and_ready
                        ? 'text-[#3E8E63]'
                        : 'text-amber-300'
                    }`}
                  />
                  Online Vision AI:{' '}
                  <strong className="text-[#FEFAE0]">
                    {capabilities.online_vision.configured_and_ready
                      ? `${capabilities.online_vision.provider?.toUpperCase()} (${capabilities.online_vision.model})`
                      : 'API key missing'}
                  </strong>
                </span>
                <span className="text-[#FEFAE0]/30">|</span>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu
                    className={`h-3.5 w-3.5 ${
                      capabilities.local_cnn.trained_weights_available
                        ? 'text-[#3E8E63]'
                        : 'text-amber-300'
                    }`}
                  />
                  Local MobileNetV2:{' '}
                  <strong className="text-[#FEFAE0]">
                    {capabilities.local_cnn.trained_weights_available
                      ? 'Weights Loaded'
                      : 'Weights Not Trained'}
                  </strong>
                </span>
                <span className="text-[#FEFAE0]/30">|</span>
                <span className="text-[#9EB8AA]">
                  Knowledge RAG: <strong>{capabilities.knowledge_base.documented_conditions}</strong>{' '}
                  verified entries
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-full bg-[#0F1413] p-1">
                  {(
                    [
                      { id: 'hybrid', label: 'Hybrid' },
                      { id: 'online_ai', label: 'Online AI' },
                      { id: 'local_cnn', label: 'Local CNN' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setAnalysisMode(mode.id)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                        analysisMode === mode.id
                          ? 'bg-[#2F7A57] text-[#FEFAE0]'
                          : 'text-[#FEFAE0]/70 hover:text-[#FEFAE0]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowSetupGuide((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/15 px-3 py-1 text-[11px] text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                >
                  <Info className="h-3 w-3" />
                  {showSetupGuide ? 'Hide Setup' : 'Engine Setup'}
                </button>
              </div>
            </div>
          )}

          {/* Setup Instructions when engine credentials or weights are missing */}
          {showSetupGuide && capabilities && (
            <div className="mt-3 rounded-2xl border border-[#D4A373]/40 bg-[#18221D]/92 p-4 text-xs text-[#FEFAE0]/85">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-[#D4A373]">
                    AI Disease Engine Configuration Guide
                  </p>
                  {capabilities.setup_instructions && (
                    <p className="mt-1 leading-relaxed">{capabilities.setup_instructions}</p>
                  )}
                  {!capabilities.local_cnn.trained_weights_available && (
                    <p className="mt-1 text-[#9EB8AA]">
                      Optional Local MobileNetV2 Training:{' '}
                      <code className="rounded bg-[#0F1413] px-1.5 py-0.5 text-[#D4A373]">
                        python -m app.ml.disease_model.trainer --data-dir ./datasets/disease
                      </code>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowSetupGuide(false)}
                  aria-label="Close setup guide"
                  className="rounded-full p-1 text-[#FEFAE0]/60 hover:bg-[#23312C] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Optional Disease Knowledge Reference Drawer */}
          {showKnowledge && (
            <section className="agro-glass-dark mt-4 rounded-[26px] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-editorial text-xl text-[#FEFAE0]">
                    Verified Plant Pathology Reference Library (IRRI · CIMMYT · ICAR · FAO)
                  </h2>
                  <p className="text-xs text-[#9EB8AA]">
                    Search Rice, Wheat, Maize diseases, nutrient deficiencies, and environmental stresses.
                  </p>
                </div>
                <form onSubmit={handleSearchKnowledge} className="flex flex-wrap items-center gap-2">
                  <select
                    value={knowledgeCrop}
                    onChange={(e) => setKnowledgeCrop(e.target.value)}
                    className="rounded-full border border-[#FEFAE0]/20 bg-[#141C19] px-3 py-1.5 text-xs text-[#FEFAE0]"
                  >
                    <option value="">All Crops & Disorders</option>
                    <option value="rice">Rice</option>
                    <option value="wheat">Wheat</option>
                    <option value="maize">Maize</option>
                    <option value="all">Nutrient / Stress</option>
                  </select>
                  <input
                    type="text"
                    value={knowledgeQuery}
                    onChange={(e) => setKnowledgeQuery(e.target.value)}
                    placeholder="e.g. blast, stripe rust, zinc, blight..."
                    className="w-56 rounded-full border border-[#FEFAE0]/20 bg-[#141C19] px-3.5 py-1.5 text-xs text-[#FEFAE0] outline-none focus:border-[#D4A373]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-full bg-[#D4A373] px-4 py-1.5 text-xs font-bold text-[#14251B] cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Search
                  </button>
                </form>
              </div>

              {knowledgeLoading ? (
                <p className="mt-3 text-xs text-[#9EB8AA]">Searching knowledge base...</p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {knowledgeItems.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-2xl border border-[#FEFAE0]/12 bg-[#151E1B]/90 p-4 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-[#D4A373]">{entry.name}</span>
                        <span className="rounded-full bg-[#23312C] px-2 py-0.5 text-[10px] capitalize text-[#9EB8AA]">
                          {entry.crop.replace('_', ' ')}
                        </span>
                      </div>
                      {entry.pathogen && (
                        <p className="mt-0.5 italic text-[#FEFAE0]/60">{entry.pathogen}</p>
                      )}
                      <p className="mt-2 leading-relaxed text-[#FEFAE0]/80">{entry.symptoms}</p>
                      {entry.references && entry.references[0] && (
                        <a
                          href={entry.references[0].url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4A373] hover:underline"
                        >
                          {entry.references[0].name} <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Main 2-Column Workspace */}
          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-5">
              <GuestRestrictionPrompt featureName="Plant Disease Image Upload & Diagnosis" />
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* LEFT: Multi-Image Upload & Plant-Part Controls */}
            <section className="agro-glass-dark rounded-[30px] p-6 sm:p-7 lg:col-span-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-manrope text-lg font-bold text-[#FEFAE0]">
                    Upload Crop Photos ({stagedImages.length}/5)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#FEFAE0]/70">
                    Supports Rice, Wheat, and Maize. Upload leaf close-ups plus whole-plant or stem shots for deeper accuracy.
                  </p>
                </div>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isGuestUser) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (isGuestUser) {
                    setGuestPromptVisible(true);
                    return;
                  }
                  appendFiles(e.dataTransfer.files);
                }}
                onClick={() => {
                  if (isGuestUser) {
                    setGuestPromptVisible(true);
                    return;
                  }
                  fileInputRef.current?.click();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    if (isGuestUser) {
                      setGuestPromptVisible(true);
                      return;
                    }
                    fileInputRef.current?.click();
                  }
                }}
                className={`mt-4 flex min-h-[250px] cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-5 text-center transition-colors ${
                  isDragging
                    ? 'border-[#D4A373] bg-[#1B2622]/78'
                    : 'border-[#FEFAE0]/25 bg-[#17201D]/78 hover:border-[#D4A373]/70'
                }`}
              >
                {activePreviewUrl ? (
                  <img
                    src={activePreviewUrl}
                    alt="Selected plant specimen"
                    className="max-h-60 rounded-2xl object-contain shadow-lg"
                  />
                ) : (
                  <>
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#18221E] text-[#D4A373]">
                      <UploadCloud className="h-7 w-7" />
                    </div>
                    <p className="mt-4 font-manrope text-sm font-semibold text-[#FEFAE0]">
                      {t('disease.dropzoneText')}
                    </p>
                    <p className="mt-1 text-xs text-[#FEFAE0]/60">
                      JPEG, JPG, PNG, WebP · Up to 5 angles (10 MB max each)
                    </p>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => appendFiles(e.target.files)}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => appendFiles(e.target.files)}
                />
              </div>

              {/* Staged Multi-Image Thumbnails & Plant Part Tags */}
              {stagedImages.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#9EB8AA]">
                    <span>Label each photo&apos;s plant part for stronger symptom matching:</span>
                    {stagedImages.length < 5 && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 text-[#D4A373] hover:underline cursor-pointer"
                      >
                        <ImagePlus className="h-3.5 w-3.5" /> Add angle
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {stagedImages.map((img, idx) => (
                      <div
                        key={img.id}
                        className={`flex items-center gap-3 rounded-2xl border p-2 text-xs ${
                          idx === activeImageIdx
                            ? 'border-[#D4A373]/70 bg-[#1B2622]'
                            : 'border-[#FEFAE0]/12 bg-[#141C19]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveImageIdx(idx)}
                          className="h-11 w-11 shrink-0 overflow-hidden rounded-xl cursor-pointer"
                        >
                          <img
                            src={img.previewUrl}
                            alt={img.file.name}
                            className="h-full w-full object-cover"
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[#FEFAE0]">{img.file.name}</p>
                          <select
                            value={img.plantPart}
                            onChange={(e) => updateStagedPlantPart(img.id, e.target.value)}
                            className="mt-1 rounded-lg border border-[#FEFAE0]/15 bg-[#0F1413] px-2 py-0.5 text-[11px] text-[#D4A373]"
                          >
                            {PLANT_PART_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStagedImage(img.id)}
                          aria-label={`Remove ${img.file.name}`}
                          className="rounded-full p-1.5 text-[#FEFAE0]/60 hover:bg-[#23312C] hover:text-rose-300 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Upload Action Buttons */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isGuestUser) {
                        setGuestPromptVisible(true);
                        return;
                      }
                      cameraInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#D4A373]" />
                    {t('disease.cameraCapture')}
                  </button>
                  {stagedImages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/15 px-4 py-2 text-xs font-semibold text-[#FEFAE0]/80 hover:bg-[#23312C] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('disease.scanAnother')}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={stagedImages.length === 0 || isAnalyzing}
                  onClick={() => void runAnalysis()}
                  className="agro-gold-glow inline-flex items-center gap-2 rounded-full bg-[#D4A373] px-6 py-2.5 text-xs font-bold text-[#14251B] transition-opacity disabled:opacity-45 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t('disease.analyzing')}
                    </>
                  ) : (
                    <>
                      <Microscope className="h-4 w-4" />
                      Diagnose Crop
                    </>
                  )}
                </button>
              </div>

              {errorBanner && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#D4A373]/50 bg-[#141B18]/95 px-4 py-3 text-xs text-[#FEFAE0]"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A373]" />
                  <span>{errorBanner}</span>
                </div>
              )}

              {/* Image Quality Feedback */}
              {result && result.image_quality_reports?.length > 0 && (
                <div className="mt-4 rounded-2xl border border-[#FEFAE0]/12 bg-[#141C19]/85 p-3 text-[11px]">
                  <p className="font-semibold text-[#D4A373]">Image Inspection Summary</p>
                  <div className="mt-1.5 space-y-1 text-[#FEFAE0]/80">
                    {result.image_quality_reports.map((rep) => (
                      <div key={rep.image_index} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          #{rep.image_index + 1} ({rep.plant_part_hint}) · {rep.width}×{rep.height} · Sharpness{' '}
                          {rep.sharpness_score}
                        </span>
                        <span className={rep.is_blurry ? 'text-amber-300' : 'text-[#3E8E63]'}>
                          {rep.is_blurry ? 'Low sharpness' : 'Clear'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* RIGHT: Hybrid Plant Pathology Diagnosis & Grad-CAM & Follow-up Chat */}
            <section className="agro-glass-dark flex flex-col justify-between rounded-[30px] p-6 sm:p-7 lg:col-span-7">
              {!result ? (
                <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1B2622]/78 text-[#D4A373]">
                    <Microscope className="h-6 w-6" />
                  </div>
                  <h2 className="font-serif-editorial mt-4 text-2xl text-[#FEFAE0]">
                    Hybrid Plant Pathology Workspace
                  </h2>
                  <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#FEFAE0]/75">
                    Upload clear field photos of <strong>Rice</strong>, <strong>Wheat</strong>, or{' '}
                    <strong>Maize</strong>. AgroTwin detects visible lesions, pustules, wilting, nutrient deficiencies,
                    and environmental stresses using verified Vision AI + MobileNetV2 + IRRI/CIMMYT/ICAR agronomic references.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                          result.isHealthy
                            ? 'bg-[#2F7A57] text-[#FEFAE0]'
                            : 'bg-[#D4A373] text-[#14251B]'
                        }`}
                      >
                        {result.isHealthy ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {result.isHealthy
                          ? 'Healthy Plant'
                          : result.disease_category.replace(/_/g, ' ').toUpperCase()}
                      </span>

                      <span
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${uncertaintyMeta.style}`}
                      >
                        {uncertaintyMeta.label}
                      </span>

                      <span className="rounded-full border border-[#FEFAE0]/15 bg-[#141C19] px-3 py-1 text-[11px] text-[#9EB8AA]">
                        {result.analysis_engine}
                      </span>
                    </div>

                    <span className="text-[11px] text-[#FEFAE0]/60">
                      {new Date(result.analyzed_at || result.analyzedAt).toLocaleString()}
                    </span>
                  </div>

                  {/* Crop Mismatch Confirmation Banner */}
                  {result.crop_mismatch_requires_confirmation && (
                    <div className="rounded-2xl border border-amber-400/50 bg-amber-500/15 p-3.5 text-xs text-amber-100">
                      <p className="font-bold">Crop Selection Mismatch Detected</p>
                      <p className="mt-1">
                        You selected <strong className="capitalize">{result.manual_crop_selected}</strong>, while
                        visual inspection recognized{' '}
                        <strong className="capitalize">{result.recognized_crop}</strong>. Would you like to
                        re-analyze using the recognized crop?
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {(['rice', 'wheat', 'maize'] as string[]).includes(result.recognized_crop) && (
                          <button
                            type="button"
                            onClick={() => {
                              const rec = result.recognized_crop as SupportedCrop;
                              setSelectedCrop(rec);
                              void runAnalysis(rec);
                            }}
                            className="rounded-full bg-[#D4A373] px-3.5 py-1 text-[11px] font-bold text-[#14251B] cursor-pointer"
                          >
                            Switch to {result.recognized_crop} & Re-Analyze
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCrop('auto');
                            void runAnalysis('auto');
                          }}
                          className="rounded-full border border-amber-300/40 px-3.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/20 cursor-pointer"
                        >
                          Use Auto-Detect
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Engine Disagreement Notice */}
                  {result.engine_disagreement && (
                    <div className="rounded-2xl border border-[#D4A373]/40 bg-[#1B241F] px-3.5 py-2.5 text-xs text-[#FEFAE0]/85">
                      <strong className="text-[#D4A373]">Hybrid Disagreement: </strong>
                      {result.engine_disagreement}
                    </div>
                  )}

                  {/* Primary Diagnosis Summary */}
                  <div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-serif-editorial text-3xl text-[#FEFAE0]">
                        {result.suspected_disease || result.predictedClass}
                      </h2>
                      <span className="text-xs capitalize text-[#9EB8AA]">
                        Crop: <strong className="text-[#FEFAE0]">{result.crop_name}</strong> · Part:{' '}
                        <strong className="text-[#FEFAE0]">{result.plant_part.replace(/_/g, ' ')}</strong>
                      </span>
                    </div>
                    {result.scientific_pathogen && (
                      <p className="mt-0.5 text-xs italic text-[#D4A373]">{result.scientific_pathogen}</p>
                    )}

                    <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-[#FEFAE0]/80">
                      <span>
                        Severity: <strong className="text-[#FEFAE0]">{result.severity_estimate}</strong>
                      </span>
                      {result.machine_translated_notice && (
                        <span className="text-[#9EB8AA]">· {result.machine_translated_notice}</span>
                      )}
                    </div>

                    {/* Calibrated CNN Confidence Bar ONLY when numeric CNN score exists */}
                    {typeof result.confidence_score === 'number' && (
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-xs">
                          <span>Calibrated MobileNetV2 Softmax Score</span>
                          <span className="font-bold text-[#D4A373]">
                            {(result.confidence_score * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#0F1413]">
                          <div
                            className="h-full rounded-full bg-[#D4A373]"
                            style={{ width: `${Math.min(100, result.confidence_score * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Original vs Grad-CAM Overlay Viewer */}
                  {(activePreviewUrl || gradcamSrc) && (
                    <div className="rounded-2xl border border-[#FEFAE0]/15 bg-[#17201D]/85 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#D4A373]">
                          <Layers className="h-3.5 w-3.5" />
                          Visual Evidence {gradcamSrc ? '& Grad-CAM Heatmap' : ''}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewMode('original')}
                            className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                              viewMode === 'original' ? 'bg-[#2F7A57]' : 'bg-[#1E2A25]/70'
                            }`}
                          >
                            Original
                          </button>
                          {gradcamSrc && (
                            <>
                              <button
                                type="button"
                                onClick={() => setViewMode('overlay')}
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                                  viewMode === 'overlay'
                                    ? 'bg-[#D4A373] text-[#14251B]'
                                    : 'bg-[#1E2A25]/70'
                                }`}
                              >
                                Blend Overlay
                              </button>
                              <button
                                type="button"
                                onClick={() => setViewMode('heatmap')}
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                                  viewMode === 'heatmap'
                                    ? 'bg-[#D4A373] text-[#14251B]'
                                    : 'bg-[#1E2A25]/70'
                                }`}
                              >
                                Heatmap Only
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="relative flex h-48 w-full items-center justify-center overflow-hidden rounded-xl bg-[#0F1413]">
                        {viewMode === 'heatmap' && gradcamSrc ? (
                          <img
                            src={gradcamSrc}
                            alt="Grad-CAM activation heatmap"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <>
                            {activePreviewUrl && (
                              <img
                                src={activePreviewUrl}
                                alt="Leaf analysis view"
                                className="h-full w-full object-contain"
                              />
                            )}
                            {viewMode === 'overlay' && gradcamSrc && (
                              <img
                                src={gradcamSrc}
                                alt="Grad-CAM overlay"
                                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                                style={{ opacity: gradcamOpacity / 100 }}
                              />
                            )}
                          </>
                        )}
                      </div>

                      {viewMode === 'overlay' && gradcamSrc && (
                        <div className="mt-2 flex items-center gap-3 text-[11px] text-[#9EB8AA]">
                          <span>Heatmap Opacity: {gradcamOpacity}%</span>
                          <input
                            type="range"
                            min={10}
                            max={100}
                            value={gradcamOpacity}
                            onChange={(e) => setGradcamOpacity(Number(e.target.value))}
                            className="flex-1 accent-[#D4A373]"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Section Tabs */}
                  <div className="flex flex-wrap gap-1.5 border-b border-[#FEFAE0]/12 pb-2 text-xs">
                    {(
                      [
                        { id: 'symptoms', label: 'Symptoms & Causes' },
                        { id: 'management', label: 'Agronomic Guidance' },
                        { id: 'differential', label: 'Differential & Sources' },
                        { id: 'qa', label: 'Ask AI Advisor' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`rounded-full px-3.5 py-1.5 font-semibold cursor-pointer ${
                          activeTab === tab.id
                            ? 'bg-[#D4A373] text-[#14251B]'
                            : 'bg-[#161E1B] text-[#FEFAE0]/80 hover:bg-[#23312C]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* TAB 1: SYMPTOMS & CAUSES */}
                  {activeTab === 'symptoms' && (
                    <div className="space-y-3 text-xs">
                      <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                        <p className="font-bold text-[#D4A373]">Visual Evidence Explanation</p>
                        <p className="mt-1.5 leading-relaxed text-[#FEFAE0]/85">
                          {result.visual_evidence_explanation}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                          <p className="font-bold text-[#D4A373]">Observed Symptoms</p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                            {(result.visible_symptoms || result.symptoms).map((s) => (
                              <li key={s}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                          <p className="font-bold text-[#D4A373]">Causes & Farm Environment Risks</p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                            {result.possible_causes.map((c) => (
                              <li key={c}>{c}</li>
                            ))}
                            {result.environmental_risk_factors.map((env) => (
                              <li key={env} className="text-[#9EB8AA]">
                                {env}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: MANAGEMENT GUIDANCE */}
                  {activeTab === 'management' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                      <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                        <p className="font-bold text-[#D4A373]">Immediate Field Action</p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                          {result.immediate_management_guidance.map((g) => (
                            <li key={g}>{g}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                        <p className="font-bold text-[#D4A373]">Integrated Pest Management (IPM)</p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                          {(result.ipm_guidance.length > 0
                            ? result.ipm_guidance
                            : result.cultural_management_practices
                          ).map((g) => (
                            <li key={g}>{g}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-2xl bg-[#161E1B]/90 p-4 sm:col-span-2">
                        <p className="font-bold text-[#D4A373]">Cultural Practices & Long-Term Prevention</p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                          {[...result.cultural_management_practices, ...result.long_term_prevention].map(
                            (item) => (
                              <li key={item}>{item}</li>
                            ),
                          )}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: DIFFERENTIAL & SCIENTIFIC REFERENCES */}
                  {activeTab === 'differential' && (
                    <div className="space-y-3 text-xs">
                      {result.alternative_possible_diseases.length > 0 && (
                        <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                          <p className="font-bold text-[#D4A373]">Differential Possibilities</p>
                          <div className="mt-2 space-y-2">
                            {result.alternative_possible_diseases.map((alt) => (
                              <div key={alt.name} className="rounded-xl bg-[#111715] p-2.5">
                                <span className="font-semibold text-[#FEFAE0]">{alt.name}</span>
                                {alt.scientific_name && (
                                  <span className="ml-1.5 italic text-[#9EB8AA]">
                                    ({alt.scientific_name})
                                  </span>
                                )}
                                <p className="mt-1 text-[#FEFAE0]/75">{alt.rationale}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {result.additional_photographs_required.length > 0 && (
                        <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                          <p className="font-bold text-[#D4A373]">Additional Photos Recommended</p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#FEFAE0]/85">
                            {result.additional_photographs_required.map((p) => (
                              <li key={p}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="rounded-2xl bg-[#161E1B]/90 p-4">
                        <p className="font-bold text-[#D4A373]">Verified Scientific References</p>
                        <ul className="mt-2 space-y-1.5">
                          {result.scientific_references.map((ref) => (
                            <li key={ref.url} className="flex flex-wrap items-center justify-between gap-2">
                              <a
                                href={ref.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#FEFAE0] hover:text-[#D4A373] hover:underline"
                              >
                                {ref.name} <ExternalLink className="h-3 w-3" />
                              </a>
                              <span className="text-[10px] text-[#9EB8AA]">
                                Retrieved {ref.retrieved_at}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-3 border-t border-[#FEFAE0]/10 pt-2 text-[11px] text-[#9EB8AA]">
                          <strong>Limitations:</strong> {result.limitations}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: FOLLOW-UP AI Q&A */}
                  {activeTab === 'qa' && (
                    <div className="space-y-3 text-xs">
                      <div className="max-h-56 space-y-2 overflow-y-auto rounded-2xl bg-[#141C19] p-3">
                        {qaMessages.length === 0 ? (
                          <p className="text-[#9EB8AA]">
                            Ask about field verification, spread prevention, chemical rotation safety, or fertilizer balance for this scan.
                          </p>
                        ) : (
                          qaMessages.map((m, idx) => (
                            <div
                              key={idx}
                              className={`rounded-xl p-2.5 ${
                                m.role === 'user'
                                  ? 'ml-8 bg-[#23312C] text-[#FEFAE0]'
                                  : 'mr-8 bg-[#18221E] text-[#FEFAE0]/90'
                              }`}
                            >
                              <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
                              {m.sources && m.sources.length > 0 && (
                                <p className="mt-1.5 text-[10px] text-[#D4A373]">
                                  Sources: {m.sources.join(' · ')}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                      <form onSubmit={handleAskFollowup} className="flex gap-2">
                        <input
                          type="text"
                          value={qaQuestion}
                          onChange={(e) => setQaQuestion(e.target.value)}
                          disabled={!result.scan_id || qaLoading}
                          placeholder={
                            result.scan_id
                              ? 'Ask a follow-up question about this diagnosis...'
                              : 'Save/authenticate scan to ask follow-up questions'
                          }
                          className="flex-1 rounded-full border border-[#FEFAE0]/20 bg-[#141C19] px-4 py-2 text-xs text-[#FEFAE0] outline-none focus:border-[#D4A373]"
                        />
                        <button
                          type="submit"
                          disabled={!result.scan_id || !qaQuestion.trim() || qaLoading}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#D4A373] px-4 py-2 text-xs font-bold text-[#14251B] disabled:opacity-45 cursor-pointer"
                        >
                          {qaLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          Ask
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Always-Visible Diagnosis Limitations Notice */}
                  {result.limitations && (
                    <div className="rounded-2xl border border-[#FEFAE0]/12 bg-[#141C19]/85 px-4 py-3 text-[11px] text-[#9EB8AA]">
                      <strong className="text-[#D4A373]">Diagnosis Limitations: </strong>
                      {result.limitations}
                    </div>
                  )}

                  {/* Downloads Row */}
                  <div className="flex flex-wrap justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('qa')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/20 px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-[#D4A373]" />
                      Follow-Up AI Q&amp;A
                    </button>

                    <div className="flex flex-wrap gap-2">
                      {result.scan_id && (
                        <a
                          href={diseaseService.reportUrl(result.scan_id)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#388E66]"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Download PDF Report
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={handleDownloadJsonReport}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#D4A373]/40 px-4 py-2 text-xs font-semibold text-[#D4A373] hover:bg-[#23312C] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export JSON
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Scan History */}
          <section className="agro-glass-dark mt-6 rounded-[28px] p-6">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#D4A373]" />
              <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                Plant Pathology Scan History
              </h2>
            </div>
            {serverHistory.length === 0 && diseaseHistory.length === 0 ? (
              <p className="mt-2 text-xs text-[#FEFAE0]/70">
                No verified plant disease scans recorded yet.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {serverHistory.length > 0
                  ? serverHistory.map((item) => {
                      const cnnConf = item.full_result?.confidence_score;
                      return (
                        <div
                          key={item.scan_id}
                          className="flex flex-col justify-between rounded-2xl border border-[#FEFAE0]/12 bg-[#17201D]/85 p-4 text-xs"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold text-[#D4A373]">
                                {item.predictedClass || item.predicted_class}
                              </p>
                              <button
                                type="button"
                                onClick={() => void handleDeleteHistory(item.scan_id)}
                                aria-label="Delete scan"
                                className="rounded-full p-1 text-[#FEFAE0]/50 hover:bg-[#23312C] hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <p className="mt-1 capitalize text-[#FEFAE0]/80">
                              Crop: {item.crop}
                              {typeof cnnConf === 'number'
                                ? ` · CNN ${(cnnConf * 100).toFixed(1)}%`
                                : item.qualitative_uncertainty
                                  ? ` · ${item.qualitative_uncertainty.replace(/_/g, ' ')}`
                                  : ''}
                            </p>
                            {item.analysis_engine && (
                              <p className="mt-0.5 text-[11px] text-[#9EB8AA]">{item.analysis_engine}</p>
                            )}
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#FEFAE0]/10 pt-2">
                            <span className="text-[10px] text-[#FEFAE0]/50">
                              {new Date(item.analyzedAt).toLocaleDateString()}
                            </span>
                            <div className="flex items-center gap-3">
                              {item.full_result && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResult(item.full_result as DiseaseDetectionResponse);
                                    setErrorBanner(null);
                                  }}
                                  className="text-[11px] font-semibold text-[#9EB8AA] hover:text-[#FEFAE0] cursor-pointer"
                                >
                                  View Details
                                </button>
                              )}
                              <a
                                href={diseaseService.reportUrl(item.scan_id)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4A373] hover:underline"
                              >
                                <FileText className="h-3 w-3" /> PDF
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  : diseaseHistory.map((item, idx) => (
                      <div
                        key={`${item.analyzedAt}-${idx}`}
                        className="rounded-2xl border border-[#FEFAE0]/12 bg-[#17201D]/82 p-4 text-xs"
                      >
                        <p className="font-bold text-[#D4A373]">
                          {item.suspected_disease || item.predictedClass}
                        </p>
                        <p className="mt-1 capitalize text-[#FEFAE0]/80">
                          Crop: {item.crop_name || item.crop}
                          {typeof item.confidence_score === 'number'
                            ? ` · ${(item.confidence_score * 100).toFixed(1)}%`
                            : ''}
                        </p>
                      </div>
                    ))}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};
