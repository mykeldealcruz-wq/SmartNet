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
    const fallbackMsg =
      response.status === 404
        ? 'API endpoint not found (404). Make sure the FastAPI backend is deployed and running.'
        : `Request failed with status ${response.status}`;
    throw new ApiError(parseFastApiError(payload, fallbackMsg), response.status);
  }

  return payload as T;
}

export const api = {
  register(full_name: string, email: string, password: string): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ full_name, email, password }),
    });
  },

  login(email: string, password: string): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  logout(token: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(
      '/api/auth/logout',
      { method: 'POST' },
      token,
    );
  },

  getMe(token: string): Promise<{ user: User }> {
    return apiRequest<{ user: User }>('/api/auth/me', {}, token);
  },

  getDashboard(token: string): Promise<DashboardData> {
    return apiRequest<DashboardData>('/api/dashboard', {}, token);
  },

  getRecords(
    token: string,
    search = '',
    activity = 'All',
  ): Promise<{ records: UsageRecord[] }> {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (activity && activity !== 'All') params.set('activity', activity);
    const qs = params.toString();
    return apiRequest<{ records: UsageRecord[] }>(
      `/api/records${qs ? `?${qs}` : ''}`,
      {},
      token,
    );
  },

  createRecord(
    token: string,
    payload: UsageRecordInput,
  ): Promise<{ record: UsageRecord }> {
    return apiRequest<{ record: UsageRecord }>(
      '/api/records',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    );
  },

  updateRecord(
    token: string,
    id: number,
    payload: UsageRecordInput,
  ): Promise<{ record: UsageRecord }> {
    return apiRequest<{ record: UsageRecord }>(
      `/api/records/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token,
    );
  },

  deleteRecord(token: string, id: number): Promise<{ deleted_id: number }> {
    return apiRequest<{ deleted_id: number }>(
      `/api/records/${id}`,
      {
        method: 'DELETE',
      },
      token,
    );
  },

  getWeeklyPrediction(token: string): Promise<WeeklyPredictionData> {
    return apiRequest<WeeklyPredictionData>('/api/predictions/weekly', {}, token);
  },

  getMonthlyPrediction(token: string): Promise<MonthlyPredictionData> {
    return apiRequest<MonthlyPredictionData>('/api/predictions/monthly', {}, token);
  },

  getModelEvaluation(): Promise<ModelEvaluationData> {
    return apiRequest<ModelEvaluationData>('/api/model/evaluation');
  },
};
