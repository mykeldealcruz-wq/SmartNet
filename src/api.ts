import {
  getCachedRecordsForUser,
  loadModelMetricsLocal,
  loadPersistedSession,
  localEngine,
  rememberLocalCredential,
  setCachedRecordsForUser,
  verifyLocalCredential,
} from './localEngine';
import type {
  AuthResponse,
  DashboardData,
  ModelEvaluationData,
  MonthlyPredictionData,
  UsageRecord,
  UsageRecordInput,
  User,
  WeeklyPredictionData,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function parseFastApiError(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') {
    return fallback;
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === 'string') {
    return obj.detail;
  }
  if (Array.isArray(obj.detail) && obj.detail.length > 0) {
    const first = obj.detail[0] as Record<string, unknown>;
    if (typeof first?.msg === 'string') {
      return first.msg.replace(/^Value error,\s*/i, '');
    }
  }
  return fallback;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

let backendUnavailable = false;
let backendServerless: boolean | null = null;

function isUnreachableError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 404 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  return err instanceof TypeError;
}

async function checkServerlessMode(): Promise<boolean> {
  if (backendServerless !== null) return backendServerless;
  try {
    const res = await fetch(`${API_BASE_URL}/api/health`);
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as { serverless?: boolean };
      backendServerless = Boolean(data.serverless);
      return backendServerless;
    }
  } catch {
    // Ignore
  }
  backendServerless = false;
  return false;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const fallbackMsg = `Request failed with status ${response.status}`;
    throw new ApiError(parseFastApiError(payload, fallbackMsg), response.status);
  }

  return payload as T;
}

async function withFallback<T>(
  remoteFn: () => Promise<T>,
  localFn: () => Promise<T> | T,
  token?: string | null,
): Promise<T> {
  if (backendUnavailable || (token && token.startsWith('local.'))) {
    return localFn();
  }
  try {
    return await remoteFn();
  } catch (err) {
    if (isUnreachableError(err)) {
      backendUnavailable = true;
      return localFn();
    }
    throw err;
  }
}

async function syncServerlessRecordsIfNeeded(
  token: string,
  email: string,
): Promise<void> {
  if (token.startsWith('local.') || backendUnavailable) return;
  const cached = getCachedRecordsForUser(email);
  if (cached.length === 0) return;
  try {
    await apiRequest(
      '/api/records/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          records: cached.map((r) => ({
            date: r.date,
            data_usage_gb: r.data_usage_gb,
            hours_online: r.hours_online,
            activity: r.activity,
            notes: r.notes,
          })),
        }),
      },
      token,
    );
  } catch {
    // Non-critical if backend already has records or is offline
  }
}

export const api = {
  async register(
    full_name: string,
    email: string,
    password: string,
  ): Promise<AuthResponse> {
    if (backendUnavailable) {
      return localEngine.register(full_name, email, password);
    }
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ full_name, email, password }),
      });
      await rememberLocalCredential(res.user, password);
      return res;
    } catch (err) {
      if (isUnreachableError(err)) {
        backendUnavailable = true;
        return localEngine.register(full_name, email, password);
      }
      throw err;
    }
  },

  async login(email: string, password: string): Promise<AuthResponse> {
    if (backendUnavailable) {
      return localEngine.login(email, password);
    }
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await rememberLocalCredential(res.user, password);
      await syncServerlessRecordsIfNeeded(res.token, res.user.email);
      return res;
    } catch (err) {
      if (isUnreachableError(err)) {
        backendUnavailable = true;
        return localEngine.login(email, password);
      }
      // On serverless (/tmp SQLite), recover account if cold start wiped /tmp DB
      if (err instanceof ApiError && err.status === 401) {
        const isServerless = await checkServerlessMode();
        if (isServerless) {
          const verifiedLocal = await verifyLocalCredential(email, password);
          if (verifiedLocal) {
            try {
              const recreated = await apiRequest<AuthResponse>('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({
                  full_name: verifiedLocal.full_name,
                  email: verifiedLocal.email,
                  password,
                }),
              });
              await syncServerlessRecordsIfNeeded(
                recreated.token,
                recreated.user.email,
              );
              return recreated;
            } catch {
              // Fall through to real error if re-registration fails
            }
          }
        }
      }
      throw err;
    }
  },

  async logout(token: string): Promise<{ message: string }> {
    if (backendUnavailable || token.startsWith('local.')) {
      return { message: 'Logged out securely.' };
    }
    try {
      return await apiRequest<{ message: string }>(
        '/api/auth/logout',
        { method: 'POST' },
        token,
      );
    } catch {
      return { message: 'Logged out securely.' };
    }
  },

  async getMe(token: string): Promise<{ user: User }> {
    return withFallback(
      () => apiRequest<{ user: User }>('/api/auth/me', {}, token),
      () => localEngine.getMe(token),
      token,
    );
  },

  async getDashboard(token: string): Promise<DashboardData> {
    return withFallback(
      async () => {
        const dash = await apiRequest<DashboardData>('/api/dashboard', {}, token);
        const session = loadPersistedSession();
        if (
          session &&
          dash.summary.total_records === 0 &&
          session.user.email !== 'demo@smartnet.app' &&
          getCachedRecordsForUser(session.user.email).length > 0
        ) {
          const isServerless = await checkServerlessMode();
          if (isServerless) {
            await syncServerlessRecordsIfNeeded(token, session.user.email);
            return apiRequest<DashboardData>('/api/dashboard', {}, token);
          }
        }
        return dash;
      },
      () => localEngine.getDashboard(token),
      token,
    );
  },

  async getRecords(
    token: string,
    search = '',
    activity = 'All',
  ): Promise<{ records: UsageRecord[] }> {
    return withFallback(
      async () => {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (activity && activity !== 'All') params.set('activity', activity);
        const qs = params.toString();
        const res = await apiRequest<{ records: UsageRecord[] }>(
          `/api/records${qs ? `?${qs}` : ''}`,
          {},
          token,
        );
        if (!search.trim() && activity === 'All') {
          const session = loadPersistedSession();
          if (session?.user?.email) {
            setCachedRecordsForUser(session.user.email, res.records);
          }
        }
        return res;
      },
      () => localEngine.getRecords(token, search, activity),
      token,
    );
  },

  async createRecord(
    token: string,
    payload: UsageRecordInput,
  ): Promise<{ record: UsageRecord }> {
    return withFallback(
      () =>
        apiRequest<{ record: UsageRecord }>(
          '/api/records',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
          token,
        ),
      () => localEngine.createRecord(token, payload),
      token,
    );
  },

  async updateRecord(
    token: string,
    id: number,
    payload: UsageRecordInput,
  ): Promise<{ record: UsageRecord }> {
    return withFallback(
      () =>
        apiRequest<{ record: UsageRecord }>(
          `/api/records/${id}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
          token,
        ),
      () => localEngine.updateRecord(token, id, payload),
      token,
    );
  },

  async deleteRecord(token: string, id: number): Promise<{ deleted_id: number }> {
    return withFallback(
      () =>
        apiRequest<{ deleted_id: number }>(
          `/api/records/${id}`,
          {
            method: 'DELETE',
          },
          token,
        ),
      () => localEngine.deleteRecord(token, id),
      token,
    );
  },

  async getWeeklyPrediction(token: string): Promise<WeeklyPredictionData> {
    return withFallback(
      () => apiRequest<WeeklyPredictionData>('/api/predictions/weekly', {}, token),
      () => localEngine.getWeeklyPrediction(token),
      token,
    );
  },

  async getMonthlyPrediction(token: string): Promise<MonthlyPredictionData> {
    return withFallback(
      () => apiRequest<MonthlyPredictionData>('/api/predictions/monthly', {}, token),
      () => localEngine.getMonthlyPrediction(token),
      token,
    );
  },

  async getModelEvaluation(): Promise<ModelEvaluationData> {
    return withFallback(
      () => apiRequest<ModelEvaluationData>('/api/model/evaluation'),
      () => loadModelMetricsLocal(),
    );
  },
};
