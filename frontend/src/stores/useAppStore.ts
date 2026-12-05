import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AuthUser,
  DiseaseDetectionResponse,
  FarmProfile,
  GlobalLocation,
  SupportedLanguage,
  YieldPredictionResponse,
} from '@/types/agrotwin';

export interface StoredFarm extends FarmProfile {
  isDemonstration?: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning';
  createdAt: string;
  read: boolean;
}

export const DEFAULT_DEMO_FARM: StoredFarm = {
  id: 'demo-farm-1',
  name: 'Global Reference Field (Demo)',
  location: {
    label: 'Mandya, Karnataka, India',
    country: 'India',
    countryCode: 'IN',
    region: 'Karnataka',
    locality: 'Mandya',
    latitude: 12.5218,
    longitude: 76.8951,
    elevationMeters: 678,
    timezone: 'Asia/Kolkata',
    source: 'default_demo',
  },
  landArea: {
    value: 4.5,
    unit: 'acres',
    hectares: 1.82,
  },
  landShape: 'rectangular',
  dimensions: {
    lengthMeters: 150,
    widthMeters: 121.3,
  },
  cropType: 'rice',
  sowingDate: '2026-09-20',
  soilType: 'loamy',
  irrigationMethod: 'alternate_wetting_drying',
  waterSupplyMm: 35,
  irrigationFrequency: 'every_3_days',
  initialSoilMoisture: 'moist',
  initialSoilMoisturePct: 62,
  fertilizerApplication: 'balanced_npk',
  optionalFertilizer: '',
  cropVariety: 'Generic Documented Rice Set',
  updatedAt: '2026-12-03T10:00:00Z',
  isDemonstration: true,
};

interface AppState {
  language: SupportedLanguage;
  recentLanguages: SupportedLanguage[];
  setLanguage: (lang: SupportedLanguage) => void;
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
  isGuest: boolean;
  setGuestMode: (isGuest: boolean) => void;
  authChecked: boolean;
  setAuthChecked: (checked: boolean) => void;
  farms: StoredFarm[];
  activeFarmId: string;
  setActiveFarmId: (id: string) => void;
  setActiveFarmLocation: (loc: GlobalLocation) => void;
  addOrUpdateFarm: (farm: StoredFarm) => void;
  deleteFarm: (id: string) => void;
  draftFarm: Partial<StoredFarm>;
  setDraftFarm: (patch: Partial<StoredFarm>) => void;
  resetDraftFarm: () => void;
  diseaseHistory: DiseaseDetectionResponse[];
  addDiseaseScan: (scan: DiseaseDetectionResponse) => void;
  yieldHistory: YieldPredictionResponse[];
  addYieldPrediction: (pred: YieldPredictionResponse) => void;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      language: 'en',
      recentLanguages: ['en', 'kn', 'hi'],
      setLanguage: (language) =>
        set((state) => ({
          language,
          recentLanguages: [
            language,
            ...state.recentLanguages.filter((l) => l !== language),
          ].slice(0, 6),
        })),
      user: null,
      setUser: (user) => set((state) => ({ user, isGuest: user ? false : state.isGuest })),
      isGuest: false,
      setGuestMode: (isGuest) =>
        set((state) => ({ isGuest, user: isGuest ? null : state.user })),
      authChecked: false,
      setAuthChecked: (authChecked) => set({ authChecked }),
      farms: [DEFAULT_DEMO_FARM],
      activeFarmId: DEFAULT_DEMO_FARM.id,
      setActiveFarmId: (activeFarmId) => set({ activeFarmId }),
      setActiveFarmLocation: (loc) =>
        set((state) => ({
          farms: state.farms.map((f) =>
            f.id === state.activeFarmId
              ? { ...f, location: loc, updatedAt: new Date().toISOString() }
              : f,
          ),
          draftFarm:
            Object.keys(state.draftFarm).length > 0
              ? { ...state.draftFarm, location: loc }
              : state.draftFarm,
        })),
      addOrUpdateFarm: (farm) =>
        set((state) => {
          const exists = state.farms.some((f) => f.id === farm.id);
          const farms = exists
            ? state.farms.map((f) => (f.id === farm.id ? farm : f))
            : [farm, ...state.farms];
          return { farms, activeFarmId: farm.id };
        }),
      deleteFarm: (id) =>
        set((state) => {
          const remaining = state.farms.filter((f) => f.id !== id);
          const nextActive =
            state.activeFarmId === id ? remaining[0]?.id ?? '' : state.activeFarmId;
          return { farms: remaining, activeFarmId: nextActive };
        }),
      draftFarm: {},
      setDraftFarm: (patch) =>
        set((state) => ({ draftFarm: { ...state.draftFarm, ...patch } })),
      resetDraftFarm: () => set({ draftFarm: {} }),
      diseaseHistory: [],
      addDiseaseScan: (scan) =>
        set((state) => ({ diseaseHistory: [scan, ...state.diseaseHistory] })),
      yieldHistory: [],
      addYieldPrediction: (pred) =>
        set((state) => ({ yieldHistory: [pred, ...state.yieldHistory] })),
      notifications: [
        {
          id: 'notif-1',
          title: 'Global Open-Meteo Weather Connected',
          body: 'Live 7-day forecast, historical rainfall, ET0, and timezone sync automatically for any global coordinates.',
          severity: 'info',
          createdAt: '2026-12-03T08:00:00Z',
          read: false,
        },
        {
          id: 'notif-2',
          title: 'Demonstration Workspace Active',
          body: 'Default farm parameters are marked as demonstration data until saved with your own global field configuration.',
          severity: 'warning',
          createdAt: '2026-12-03T08:05:00Z',
          read: false,
        },
      ],
      markNotificationRead: (id) =>
        set((state) => ({
          notifications: state.notifications.map((n) =>
            n.id === id ? { ...n, read: true } : n,
          ),
        })),
    }),
    {
      name: 'agrotwin-app-storage',
      partialize: (state) => ({
        language: state.language,
        recentLanguages: state.recentLanguages,
        isGuest: state.isGuest,
        farms: state.farms,
        activeFarmId: state.activeFarmId,
        draftFarm: state.draftFarm,
      }),
    },
  ),
);
