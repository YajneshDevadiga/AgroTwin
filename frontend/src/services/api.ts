import type {
  AuthUser,
  DiseaseAnalysisMode,
  DiseaseCapabilitiesResponse,
  DiseaseDetectionResponse,
  FarmProfile,
  SimulationOutputs,
  SupportedCrop,
  WeatherCurrent,
  YieldPredictionResponse,
} from '@/types/agrotwin';

const rawApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

export const API_BASE_URL =
  rawApiBase && rawApiBase.length > 0
    ? rawApiBase.replace(/\/+$/, '')
    : 'http://localhost:8000/api/v1';

export const IS_LOCALHOST_API_DEFAULT = !rawApiBase;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ApiServiceError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiServiceError';
    this.status = status;
    this.code = code;
  }
}

export function extractErrorMessage(
  input: unknown,
  fallback = 'An unexpected error occurred.',
  depth = 0,
): string {
  if (depth > 4 || input === null || input === undefined) {
    return fallback;
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed === '[object Object]') return fallback;
    return trimmed;
  }
  if (typeof input === 'number' || typeof input === 'boolean') {
    return String(input);
  }
  if (Array.isArray(input)) {
    const items = input
      .map((item) => {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          if (typeof rec.msg === 'string') {
            const loc = Array.isArray(rec.loc)
              ? rec.loc.filter((part) => part !== 'body').join('.')
              : '';
            return loc ? `${loc}: ${rec.msg}` : rec.msg;
          }
        }
        return extractErrorMessage(item, '', depth + 1);
      })
      .filter((s) => s.length > 0 && s !== '[object Object]');
    return items.length > 0 ? items.join('; ') : fallback;
  }
  if (input instanceof Error) {
    const maybeAxios = input as Error & { response?: { data?: unknown } };
    if (maybeAxios.response?.data !== undefined) {
      const fromResp = extractErrorMessage(maybeAxios.response.data, '', depth + 1);
      if (fromResp) return fromResp;
    }
    return extractErrorMessage(input.message, fallback, depth + 1);
  }
  if (typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    if (rec.response && typeof rec.response === 'object') {
      const respRec = rec.response as Record<string, unknown>;
      if (respRec.data !== undefined) {
        const extracted = extractErrorMessage(respRec.data, '', depth + 1);
        if (extracted) return extracted;
      }
    }
    for (const key of ['detail', 'message', 'error', 'msg', 'reason', 'validation_errors']) {
      if (rec[key] !== undefined && rec[key] !== null) {
        const extracted = extractErrorMessage(rec[key], '', depth + 1);
        if (extracted) return extracted;
      }
    }
    try {
      const serialized = JSON.stringify(rec);
      if (serialized && serialized !== '{}') return serialized;
    } catch {
      // Ignore circular reference
    }
  }
  return fallback;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)agrotwin_csrf_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function refreshSessionSilent(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function request<T>(path: string, init?: RequestInit, retryOnAuth = true): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = readCsrfCookie();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    ...init,
    headers,
  });

  if (response.status === 401 && retryOnAuth && !path.startsWith('/auth/')) {
    const refreshed = await refreshSessionSilent();
    if (refreshed) {
      return request<T>(path, init, false);
    }
  }

  if (!response.ok) {
    let message = `Backend request failed (${response.status})`;
    let code: string | undefined;
    try {
      const payload = (await response.json()) as Record<string, unknown>;
      message = extractErrorMessage(payload, message);
      if (typeof payload.code === 'string') code = payload.code;
    } catch {
      // Keep generic HTTP error message when response body is non-JSON.
    }
    throw new ApiServiceError(message, response.status, code);
  }

  return (await response.json()) as T;
}

export const systemService = {
  health: () => request<{ status: string; environment: string }>('/health', undefined, false),
  capabilities: () => request<Record<string, unknown>>('/system/capabilities', undefined, false),
};

export const authService = {
  login: (countryCode: string, mobileNumber: string, password: string, rememberMe: boolean) =>
    request<{ user: AuthUser; access_token: string; verificationRequired: boolean }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        country_code: countryCode,
        mobile_number: mobileNumber,
        password,
        remember_me: rememberMe,
      }),
    }),
  register: (
    username: string,
    countryCode: string,
    mobileNumber: string,
    password: string,
    confirmPassword: string,
    preferredLanguage = 'en',
  ) =>
    request<{ user: AuthUser; access_token: string; verificationRequired: boolean }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          username,
          country_code: countryCode,
          mobile_number: mobileNumber,
          password,
          confirm_password: confirmPassword,
          preferred_language: preferredLanguage,
        }),
      },
    ),
  me: () => request<{ user: AuthUser }>('/auth/me'),
  refresh: () => request<{ user: AuthUser; access_token: string }>('/auth/refresh', { method: 'POST' }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  requestPasswordReset: (countryCode: string, mobileNumber: string) =>
    request<{ ok: boolean; message?: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ country_code: countryCode, mobile_number: mobileNumber }),
    }),
  validateResetToken: (token: string) =>
    request<{ valid: boolean }>(`/auth/reset-password/validate?token=${encodeURIComponent(token)}`),
  confirmPasswordReset: (token: string, newPassword: string, confirmPassword: string) =>
    request<{ ok: boolean; message?: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      }),
    }),
};

export const userService = {
  getMe: () => request<AuthUser>('/users/me'),
  updateProfile: (name: string) =>
    request<AuthUser>('/users/me', { method: 'PATCH', body: JSON.stringify({ name }) }),
  updatePreferences: (prefs: { preferred_language?: string; preferred_land_unit?: string }) =>
    request<AuthUser>('/users/me/preferences', {
      method: 'PATCH',
      body: JSON.stringify(prefs),
    }),
};

export const farmService = {
  list: () => request<FarmProfile[]>('/farms'),
  get: (id: string) => request<FarmProfile>(`/farms/${id}`),
  create: (payload: Omit<FarmProfile, 'id' | 'updatedAt'>) =>
    request<FarmProfile>('/farms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: Partial<FarmProfile>) =>
    request<FarmProfile>(`/farms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    request<{ ok: boolean }>(`/farms/${id}`, { method: 'DELETE' }),
  get3dState: (id: string) => request<Record<string, unknown>>(`/farms/${id}/3d-state`),
  toggleActivityCompletion: (farmId: string, activityId: string, completed: boolean) =>
    request<{ farm_id: string; activity_id: string; completed: boolean; completed_activities: string[] }>(
      `/farms/${farmId}/activities/${encodeURIComponent(activityId)}?completed=${completed ? 'true' : 'false'}`,
      { method: 'POST' },
    ),
};

export const locationService = {
  search: (q: string, limit = 8) =>
    request<{ results: Array<Record<string, unknown>> }>(
      `/locations/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  reverse: (lat: number, lon: number) =>
    request<Record<string, unknown>>(`/locations/reverse?lat=${lat}&lon=${lon}`),
  browse: (params?: { country?: string; state?: string; district?: string }) => {
    const qs = new URLSearchParams();
    if (params?.country) qs.set('country', params.country);
    if (params?.state) qs.set('state', params.state);
    if (params?.district) qs.set('district', params.district);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ level: string; items: Array<Record<string, unknown>> }>(
      `/locations/browse${suffix}`,
    );
  },
  validatePolygon: (coordinates: number[][], declaredAreaValue?: number, declaredAreaUnit = 'hectares') =>
    request<Record<string, unknown>>('/locations/validate-polygon', {
      method: 'POST',
      body: JSON.stringify({
        coordinates,
        declared_area_value: declaredAreaValue,
        declared_area_unit: declaredAreaUnit,
      }),
    }),
};

export const catalogService = {
  crops: () => request<{ supported_crops: string[]; crops: Array<Record<string, unknown>> }>('/crops'),
  cropDetail: (crop: SupportedCrop) => request<Record<string, unknown>>(`/crops/${crop}`),
  soils: () => request<{ soils: Array<Record<string, unknown>> }>('/soils'),
  irrigationMethods: () => request<{ methods: Array<Record<string, unknown>> }>('/irrigation/methods'),
};

export const weatherService = {
  getForLocation: (latitude: number, longitude: number, refresh = false) =>
    request<{ current: WeatherCurrent; forecast_7d?: unknown[]; history_14d?: unknown[]; alerts?: unknown[] }>(
      `/weather?lat=${latitude}&lon=${longitude}${refresh ? '&refresh=true' : ''}`,
    ),
  getSoilInit: (latitude: number, longitude: number, soilType: string, refresh = false) =>
    request<{
      estimatedSoilMoisturePct: number;
      soilMoistureBand: 'dry' | 'moist' | 'saturated';
      volumetricMoistureM3M3: number | null;
      rain14dMm: number;
      et0_14dMm: number | null;
      estimationMethod: string;
      isPhysicalSensor: boolean;
      disclaimer: string;
    }>(
      `/weather/soil-init?lat=${latitude}&lon=${longitude}&soil_type=${encodeURIComponent(soilType)}${refresh ? '&refresh=true' : ''}`,
    ),
  getForFarm: (farmId: string) => request<Record<string, unknown>>(`/weather/farm/${farmId}`),
  getAlerts: (latitude: number, longitude: number) =>
    request<{ alerts: Array<Record<string, unknown>> }>(`/weather/alerts?lat=${latitude}&lon=${longitude}`),
};

export const simulationService = {
  run: (
    farmId: string,
    options?: { waterSupplyMm?: number; effectiveDayIndex?: number; persistWaterSupply?: boolean },
  ) =>
    request<SimulationOutputs>('/simulation/run', {
      method: 'POST',
      body: JSON.stringify({
        farm_id: farmId,
        ...(options?.waterSupplyMm !== undefined
          ? {
              water_supply_mm: options.waterSupplyMm,
              effective_day_index: options.effectiveDayIndex ?? 1,
              persist_water_supply: options.persistWaterSupply ?? false,
            }
          : {}),
      }),
    }),
  createAsync: (farmId: string, runAsync = true, waterSupplyMm?: number) =>
    request<{ id: string; status: string }>('/simulations', {
      method: 'POST',
      body: JSON.stringify({
        farm_id: farmId,
        run_async: runAsync,
        ...(waterSupplyMm !== undefined ? { water_supply_mm: waterSupplyMm } : {}),
      }),
    }),
  status: (simulationId: string) => request<Record<string, unknown>>(`/simulations/${simulationId}`),
  timeline: (simulationId: string) =>
    request<{ daily_states: Array<Record<string, unknown>> }>(`/simulations/${simulationId}/timeline`),
};

export const scenarioService = {
  createAndRun: (farmId: string, name: string, overrides: Record<string, unknown>) =>
    request<Record<string, unknown>>('/scenarios', {
      method: 'POST',
      body: JSON.stringify({ farm_id: farmId, name, overrides }),
    }),
  listByFarm: (farmId: string) => request<Array<Record<string, unknown>>>(`/scenarios/farm/${farmId}`),
};

export const yieldService = {
  predict: (farmId: string, model: 'random_forest' | 'xgboost') =>
    request<YieldPredictionResponse>('/yield/predict', {
      method: 'POST',
      body: JSON.stringify({ farm_id: farmId, model }),
    }),
  predictPreview: (farm: FarmProfile, model: 'random_forest' | 'xgboost') =>
    request<YieldPredictionResponse>('/yield/predict-preview', {
      method: 'POST',
      body: JSON.stringify({
        crop_type: farm.cropType,
        soil_type: farm.soilType,
        irrigation_method: farm.irrigationMethod,
        fertilizer_level: farm.fertilizerApplication,
        latitude: farm.location.latitude,
        longitude: farm.location.longitude,
        land_area_value: farm.landArea.value,
        land_area_unit: farm.landArea.unit,
        water_supply_mm: farm.waterSupplyMm ?? 500,
        sowing_date: farm.sowingDate,
        model,
      }),
    }),
  metrics: () => request<Record<string, unknown>>('/yield/models/metrics'),
  history: (farmId: string) => request<Array<Record<string, unknown>>>(`/yield/history/${farmId}`),
  explanation: (predictionId: string) =>
    request<Record<string, unknown>>(`/yield/${predictionId}/explanation`),
};

export const diseaseService = {
  capabilities: () => request<DiseaseCapabilitiesResponse>('/disease/capabilities'),
  supportedClasses: () => request<Record<string, unknown>>('/disease/supported-classes'),
  knowledge: (query: string, crop?: string) => {
    const params = new URLSearchParams({ q: query });
    if (crop) params.set('crop', crop);
    return request<{ query?: string; count: number; entries: Array<Record<string, unknown>> }>(
      `/disease/knowledge?${params.toString()}`,
    );
  },
  history: () => request<Array<Record<string, unknown>>>('/disease/history'),
  gradcamUrl: (scanId: string) => `${API_BASE_URL}/disease/${scanId}/gradcam`,
  reportUrl: (scanId: string) => `${API_BASE_URL}/disease/${scanId}/report`,
  deleteScan: (scanId: string) =>
    request<{ ok: boolean }>(`/disease/${scanId}`, { method: 'DELETE' }),
  askFollowup: (scanId: string, question: string, language = 'en') =>
    request<{ reply: string; sources: string[]; engine: string }>(`/disease/${scanId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question, language }),
    }),
  analyzePlant: async ({
    files,
    crop = 'auto',
    analysisMode = 'hybrid',
    language = 'en',
    farmId,
  }: {
    files: Array<{ file: File; plantPart: string }>;
    crop?: SupportedCrop | 'auto';
    analysisMode?: DiseaseAnalysisMode;
    language?: string;
    farmId?: string;
  }): Promise<DiseaseDetectionResponse> => {
    const buildFormData = () => {
      const formData = new FormData();
      files.forEach((item) => {
        formData.append('images', item.file);
        formData.append('plant_parts', item.plantPart || 'leaf');
      });
      formData.append('crop', crop);
      formData.append('analysis_mode', analysisMode);
      formData.append('language', language);
      if (farmId && UUID_REGEX.test(farmId)) {
        formData.append('farm_id', farmId);
      }
      return formData;
    };

    const sendRequest = async () => {
      const headers: Record<string, string> = {};
      const csrf = readCsrfCookie();
      if (csrf) headers['X-CSRF-Token'] = csrf;
      return fetch(`${API_BASE_URL}/disease/predict`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: buildFormData(),
      });
    };

    let response = await sendRequest();
    if (response.status === 401) {
      const refreshed = await refreshSessionSilent();
      if (refreshed) {
        response = await sendRequest();
      }
    }

    if (!response.ok) {
      let detail = `Disease analysis failed (HTTP ${response.status}).`;
      let code: string | undefined;
      try {
        const rawText = await response.text();
        if (rawText) {
          try {
            const body = JSON.parse(rawText) as Record<string, unknown>;
            detail = extractErrorMessage(body, detail);
            if (typeof body.code === 'string') code = body.code;
          } catch {
            detail = extractErrorMessage(rawText, detail);
          }
        }
      } catch {
        // Ignore read failures.
      }
      throw new ApiServiceError(detail, response.status, code);
    }
    return (await response.json()) as DiseaseDetectionResponse;
  },
  analyzeLeaf: async (
    file: File,
    crop: SupportedCrop | 'auto' = 'auto',
    farmId?: string,
  ): Promise<DiseaseDetectionResponse> => {
    return diseaseService.analyzePlant({
      files: [{ file, plantPart: 'leaf' }],
      crop,
      farmId,
    });
  },
};

export const assistantService = {
  ask: (
    message: string,
    language: string,
    farmId?: string,
    farmContext?: Record<string, unknown>,
  ) =>
    request<{ reply: string; sources?: string[]; conversation_id?: string }>('/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({
        message,
        language,
        farm_id: farmId && UUID_REGEX.test(farmId) ? farmId : undefined,
        farm_context: farmContext,
      }),
    }),
  history: (farmId?: string) => {
    const validFarm = farmId && UUID_REGEX.test(farmId) ? farmId : undefined;
    return request<{ conversation_id: string | null; messages: Array<Record<string, unknown>> }>(
      `/assistant/history${validFarm ? `?farm_id=${validFarm}` : ''}`,
    );
  },
};

export const reportService = {
  generate: (farmId: string, language = 'en') =>
    request<{ id: string; download_url: string }>('/reports/generate', {
      method: 'POST',
      body: JSON.stringify({ farm_id: farmId, language }),
    }),
  list: () => request<Array<Record<string, unknown>>>('/reports'),
  downloadUrl: (reportId: string) => `${API_BASE_URL}/reports/${reportId}/download`,
};

export const notificationService = {
  list: () => request<Array<Record<string, unknown>>>('/notifications'),
  markRead: (id: string) =>
    request<Record<string, unknown>>(`/notifications/${id}/read`, { method: 'PATCH' }),
};

export const translationService = {
  supported: () => request<Record<string, unknown>>('/translations'),
  pack: (lang: string) => request<{ language: string; rtl: boolean; entries: Record<string, unknown> }>(`/translations/${lang}`),
};

export const contactService = {
  submit: (payload: { name: string; email: string; subject: string; message: string; language?: string }) =>
    request<{ ok: boolean; message: string }>('/contact', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
