import {
  USAGE_ACTIVITIES,
  type AuthResponse,
  type DailyPredictionPoint,
  type DashboardData,
  type ModelEvaluationData,
  type MonthlyPredictionData,
  type UsageActivity,
  type UsageRecord,
  type UsageRecordInput,
  type User,
  type WeeklyPredictionData,
} from './types';

const USERS_KEY = 'smartnet_local_users_v1';
const RECORDS_PREFIX = 'smartnet_local_records_v1_';
const SESSION_KEY = 'smartnet_session_v1';

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

interface StoredLocalUser {
  id: number;
  full_name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

interface TreeData {
  left: number[];
  right: number[];
  feature: number[];
  threshold: number[];
  value: number[];
}

interface RandomForestBundle {
  categories: string[];
  trees: TreeData[];
}

let cachedTrees: RandomForestBundle | null = null;
let cachedMetrics: ModelEvaluationData | null = null;

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function hashLocalPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(saltBytes);
  }
  const salt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const hash = await sha256Hex(`${salt}:${password}`);
  return `${salt}:${hash}`;
}

async function verifyLocalPassword(password: string, stored: string): Promise<boolean> {
  const idx = stored.indexOf(':');
  if (idx <= 0) return false;
  const salt = stored.slice(0, idx);
  const expected = stored.slice(idx + 1);
  const actual = await sha256Hex(`${salt}:${password}`);
  return actual === expected;
}

function readUsers(): StoredLocalUser[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeUsers(users: StoredLocalUser[]): void {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function recordsKey(email: string): string {
  return `${RECORDS_PREFIX}${email.trim().toLowerCase()}`;
}

export function getCachedRecordsForUser(email: string): UsageRecord[] {
  try {
    const raw = localStorage.getItem(recordsKey(email));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setCachedRecordsForUser(email: string, records: UsageRecord[]): void {
  try {
    localStorage.setItem(recordsKey(email), JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function savePersistedSession(auth: AuthResponse): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(auth));
  } catch {
    // Ignore storage errors
  }
}

export function loadPersistedSession(): AuthResponse | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthResponse;
    if (parsed && typeof parsed.token === 'string' && parsed.user?.email) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPersistedSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function ensureDemoSeeded(): Promise<StoredLocalUser[]> {
  const users = readUsers();
  const demoEmail = 'demo@smartnet.app';
  if (!users.some((u) => u.email === demoEmail)) {
    const nowIso = new Date().toISOString();
    const demoUser: StoredLocalUser = {
      id: 1,
      full_name: 'Alex Rivera',
      email: demoEmail,
      password_hash: await hashLocalPassword('Smartnet123!'),
      created_at: nowIso,
    };
    users.push(demoUser);
    writeUsers(users);

    if (getCachedRecordsForUser(demoEmail).length === 0) {
      const today = new Date();
      const pattern: [number, UsageActivity, number, number, string][] = [
        [13, 'Online Classes', 3.5, 4.1, 'Morning lectures and lab stream'],
        [12, 'YouTube', 2.5, 4.25, 'Documentary and tutorials'],
        [11, 'Browsing', 2.0, 0.78, 'Research and email'],
        [10, 'Online Classes', 4.0, 4.65, 'Live workshop session'],
        [9, 'Gaming', 3.0, 2.3, 'Co-op match night'],
        [8, 'YouTube', 3.2, 5.4, 'Weekend 1080p playlist'],
        [7, 'Facebook', 1.8, 1.22, 'Community groups and reels'],
        [6, 'Online Classes', 3.5, 3.95, 'Weekly seminar'],
        [5, 'Browsing', 2.5, 0.92, 'Documentation reading'],
        [4, 'YouTube', 2.0, 3.35, 'Tech reviews'],
        [3, 'Gaming', 2.5, 1.95, 'Ranked matches'],
        [2, 'Others', 1.5, 1.45, 'OS & cloud backup sync'],
        [1, 'YouTube', 3.0, 5.1, 'Weekend streaming'],
        [0, 'Online Classes', 2.5, 2.9, 'Study session'],
        [0, 'Browsing', 1.5, 0.58, 'Afternoon reading'],
      ];
      const seeded: UsageRecord[] = pattern.map(
        ([daysAgo, activity, hoursOnline, dataGb, notes], idx) => ({
          id: idx + 1,
          user_id: demoUser.id,
          date: formatLocalDate(addDays(today, -daysAgo)),
          data_usage_gb: dataGb,
          hours_online: hoursOnline,
          activity,
          notes,
          created_at: nowIso,
          updated_at: nowIso,
        }),
      );
      seeded.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
      setCachedRecordsForUser(demoEmail, seeded);
    }
  }
  return users;
}

export async function rememberLocalCredential(
  user: User,
  password: string,
): Promise<void> {
  const users = await ensureDemoSeeded();
  const cleanEmail = user.email.trim().toLowerCase();
  const passwordHash = await hashLocalPassword(password);
  const existingIdx = users.findIndex((u) => u.email === cleanEmail);
  const entry: StoredLocalUser = {
    id: user.id,
    full_name: user.full_name,
    email: cleanEmail,
    password_hash: passwordHash,
    created_at: user.created_at,
  };
  if (existingIdx >= 0) {
    users[existingIdx] = entry;
  } else {
    users.push(entry);
  }
  writeUsers(users);
}

export async function verifyLocalCredential(
  email: string,
  password: string,
): Promise<StoredLocalUser | null> {
  const users = await ensureDemoSeeded();
  const cleanEmail = email.trim().toLowerCase();
  const found = users.find((u) => u.email === cleanEmail);
  if (!found) return null;
  const ok = await verifyLocalPassword(password, found.password_hash);
  return ok ? found : null;
}

async function loadTreeBundle(): Promise<RandomForestBundle> {
  if (cachedTrees) return cachedTrees;
  const res = await fetch('/artifacts/smartnet_rf_trees.json');
  if (!res.ok) {
    throw new Error('Unable to load Random Forest model weights.');
  }
  cachedTrees = (await res.json()) as RandomForestBundle;
  return cachedTrees;
}

export async function loadModelMetricsLocal(): Promise<ModelEvaluationData> {
  if (cachedMetrics) return cachedMetrics;
  const res = await fetch('/artifacts/model_metrics.json');
  if (!res.ok) {
    throw new Error('Unable to load Random Forest evaluation metrics.');
  }
  cachedMetrics = (await res.json()) as ModelEvaluationData;
  return cachedMetrics;
}

function predictSingleWithTrees(
  bundle: RandomForestBundle,
  activity: string,
  dayOfWeek: number,
  isWeekend: number,
  month: number,
  hoursOnline: number,
  rolling7dAvgGb: number,
  rolling7dAvgHours: number,
): number {
  const catVec = bundle.categories.map((c) => (c === activity ? 1.0 : 0.0));
  const x = [
    ...catVec,
    dayOfWeek,
    isWeekend,
    month,
    hoursOnline,
    rolling7dAvgGb,
    rolling7dAvgHours,
  ];

  let total = 0;
  for (const tree of bundle.trees) {
    let node = 0;
    while (tree.left[node] !== -1) {
      node = x[tree.feature[node]] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
    }
    total += tree.value[node];
  }
  return total / bundle.trees.length;
}

function toPythonWeekday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FULL_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

async function predictUsageHorizonLocal(
  records: UsageRecord[],
  horizonDays: number,
): Promise<WeeklyPredictionData> {
  if (records.length === 0) {
    return {
      has_sufficient_data: false,
      horizon_days: horizonDays,
      total_predicted_gb: 0,
      average_daily_gb: 0,
      daily_predictions: [],
    };
  }

  const bundle = await loadTreeBundle();
  const dailyTotals = new Map<string, { gb: number; hours: number }>();
  const activityHours = new Map<string, number>();

  for (const rec of records) {
    const prev = dailyTotals.get(rec.date) || { gb: 0, hours: 0 };
    prev.gb += Number(rec.data_usage_gb);
    prev.hours += Number(rec.hours_online);
    dailyTotals.set(rec.date, prev);
    activityHours.set(rec.activity, (activityHours.get(rec.activity) || 0) + Number(rec.hours_online));
  }

  const sortedDays = Array.from(dailyTotals.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const dailyList = sortedDays.map(([dStr, vals]) => {
    const [y, m, d] = dStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dow = toPythonWeekday(dt);
    return {
      date: dStr,
      dow,
      isWeekend: dow >= 5,
      gb: vals.gb,
      hours: vals.hours,
    };
  });

  const totalHours = Array.from(activityHours.values()).reduce((s, v) => s + v, 0);
  const activityWeights: [string, number][] =
    totalHours <= 0
      ? [['Browsing', 1.0]]
      : Array.from(activityHours.entries())
          .filter(([, hrs]) => hrs > 0)
          .map(([act, hrs]) => [act, hrs / totalHours]);

  const clampHours = (h: number) => Math.max(0.5, Math.min(16.0, h));

  const overallAvgHours = clampHours(
    dailyList.reduce((s, d) => s + d.hours, 0) / dailyList.length,
  );
  const weekdayHours = dailyList.filter((d) => !d.isWeekend).map((d) => d.hours);
  const weekendHours = dailyList.filter((d) => d.isWeekend).map((d) => d.hours);

  const weekdayAvgHours =
    weekdayHours.length > 0
      ? clampHours(weekdayHours.reduce((s, v) => s + v, 0) / weekdayHours.length)
      : overallAvgHours;
  const weekendAvgHours =
    weekendHours.length > 0
      ? clampHours(weekendHours.reduce((s, v) => s + v, 0) / weekendHours.length)
      : clampHours(overallAvgHours * 1.12);

  const dowHours = new Map<number, number[]>();
  for (const d of dailyList) {
    const arr = dowHours.get(d.dow) || [];
    arr.push(d.hours);
    dowHours.set(d.dow, arr);
  }

  const rollingGbWindow = dailyList.slice(-7).map((d) => d.gb);
  const rollingHrWindow = dailyList.slice(-7).map((d) => d.hours);
  const dominantActivity = activityWeights.reduce((best, cur) =>
    cur[1] > best[1] ? cur : best,
  )[0] as UsageActivity;

  const today = new Date();
  const dailyPredictions: DailyPredictionPoint[] = [];

  for (let step = 1; step <= horizonDays; step += 1) {
    const targetDate = addDays(today, step);
    const dow = toPythonWeekday(targetDate);
    const isWknd = dow >= 5 ? 1 : 0;
    const month = targetDate.getMonth() + 1;

    const matchingDow = dowHours.get(dow);
    const estHours =
      matchingDow && matchingDow.length > 0
        ? clampHours(matchingDow.reduce((s, v) => s + v, 0) / matchingDow.length)
        : isWknd
          ? weekendAvgHours
          : weekdayAvgHours;

    const recentGb = rollingGbWindow.slice(-7);
    const recentHr = rollingHrWindow.slice(-7);
    const rolling7dAvgGb = recentGb.reduce((s, v) => s + v, 0) / recentGb.length;
    const rolling7dAvgHours = recentHr.reduce((s, v) => s + v, 0) / recentHr.length;

    let predictedGb = 0;
    for (const [act, weight] of activityWeights) {
      const predVal = predictSingleWithTrees(
        bundle,
        act,
        dow,
        isWknd,
        month,
        Math.round(estHours * 100) / 100,
        Math.round(rolling7dAvgGb * 1000) / 1000,
        Math.round(rolling7dAvgHours * 1000) / 1000,
      );
      predictedGb += weight * predVal;
    }

    predictedGb = Math.round(Math.max(0.1, predictedGb) * 100) / 100;

    dailyPredictions.push({
      date: formatLocalDate(targetDate),
      day_name: SHORT_DAYS[dow],
      full_day_name: FULL_DAYS[dow],
      is_weekend: Boolean(isWknd),
      estimated_hours: Math.round(estHours * 100) / 100,
      primary_activity: dominantActivity,
      predicted_gb: predictedGb,
    });

    rollingGbWindow.push(predictedGb);
    rollingHrWindow.push(estHours);
  }

  const totalPredictedGb =
    Math.round(dailyPredictions.reduce((s, d) => s + d.predicted_gb, 0) * 100) / 100;
  const averageDailyGb = Math.round((totalPredictedGb / horizonDays) * 100) / 100;

  return {
    has_sufficient_data: true,
    horizon_days: horizonDays,
    total_predicted_gb: totalPredictedGb,
    average_daily_gb: averageDailyGb,
    daily_predictions: dailyPredictions,
  };
}

function makeLocalToken(user: User): string {
  const payload = btoa(
    JSON.stringify({
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      created_at: user.created_at,
    }),
  );
  return `local.${payload}`;
}

function resolveUserFromLocalToken(token: string): User | null {
  if (token.startsWith('local.')) {
    try {
      const parsed = JSON.parse(atob(token.slice(6))) as User;
      if (parsed && parsed.email) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  const saved = loadPersistedSession();
  if (saved && saved.token === token) {
    return saved.user;
  }
  return null;
}

export const localEngine = {
  async register(fullName: string, email: string, password: string): Promise<AuthResponse> {
    const cleanedName = fullName.trim().replace(/\s+/g, ' ');
    const cleanedEmail = email.trim().toLowerCase();

    if (cleanedName.length < 2) {
      throw new Error('Full name must be at least 2 characters.');
    }
    if (!EMAIL_REGEX.test(cleanedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    const users = await ensureDemoSeeded();
    if (users.some((u) => u.email === cleanedEmail)) {
      throw new Error('An account with this email already exists.');
    }

    const nowIso = new Date().toISOString();
    const newId = users.reduce((max, u) => Math.max(max, u.id), 0) + 1;
    const newUser: StoredLocalUser = {
      id: newId,
      full_name: cleanedName,
      email: cleanedEmail,
      password_hash: await hashLocalPassword(password),
      created_at: nowIso,
    };
    users.push(newUser);
    writeUsers(users);
    if (!localStorage.getItem(recordsKey(cleanedEmail))) {
      setCachedRecordsForUser(cleanedEmail, []);
    }

    const user: User = {
      id: newUser.id,
      full_name: newUser.full_name,
      email: newUser.email,
      created_at: newUser.created_at,
    };
    return { token: makeLocalToken(user), user };
  },

  async login(email: string, password: string): Promise<AuthResponse> {
    const cleanedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanedEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!password) {
      throw new Error('Please enter your password.');
    }

    const found = await verifyLocalCredential(cleanedEmail, password);
    if (!found) {
      throw new Error('Invalid email or password.');
    }
    const user: User = {
      id: found.id,
      full_name: found.full_name,
      email: found.email,
      created_at: found.created_at,
    };
    return { token: makeLocalToken(user), user };
  },

  getMe(token: string): { user: User } {
    const user = resolveUserFromLocalToken(token);
    if (!user) {
      throw new Error('Session expired or invalid. Please log in again.');
    }
    return { user };
  },

  getRecords(token: string, search = '', activity = 'All'): { records: UsageRecord[] } {
    const { user } = this.getMe(token);
    let list = getCachedRecordsForUser(user.email);
    if (activity && activity !== 'All') {
      list = list.filter((r) => r.activity === activity);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.date.toLowerCase().includes(q) ||
          r.activity.toLowerCase().includes(q) ||
          r.notes.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
    return { records: list };
  },

  createRecord(token: string, payload: UsageRecordInput): { record: UsageRecord } {
    const { user } = this.getMe(token);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
      throw new Error('Date must be in YYYY-MM-DD format.');
    }
    if (!Number.isFinite(payload.data_usage_gb) || payload.data_usage_gb <= 0 || payload.data_usage_gb > 1000) {
      throw new Error('Data Usage (GB) must be between 0.01 and 1,000 GB.');
    }
    if (!Number.isFinite(payload.hours_online) || payload.hours_online <= 0 || payload.hours_online > 24) {
      throw new Error('Hours Online must be between 0.1 and 24 hours.');
    }
    if (!USAGE_ACTIVITIES.includes(payload.activity)) {
      throw new Error('Invalid internet activity.');
    }

    const list = getCachedRecordsForUser(user.email);
    const nowIso = new Date().toISOString();
    const nextId = list.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    const record: UsageRecord = {
      id: nextId,
      user_id: user.id,
      date: payload.date.trim(),
      data_usage_gb: Math.round(payload.data_usage_gb * 100) / 100,
      hours_online: Math.round(payload.hours_online * 100) / 100,
      activity: payload.activity,
      notes: payload.notes.trim(),
      created_at: nowIso,
      updated_at: nowIso,
    };
    list.unshift(record);
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
    setCachedRecordsForUser(user.email, list);
    return { record };
  },

  updateRecord(
    token: string,
    id: number,
    payload: UsageRecordInput,
  ): { record: UsageRecord } {
    const { user } = this.getMe(token);
    const list = getCachedRecordsForUser(user.email);
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) {
      throw new Error('Usage record not found.');
    }

    const updated: UsageRecord = {
      ...list[idx],
      date: payload.date.trim(),
      data_usage_gb: Math.round(payload.data_usage_gb * 100) / 100,
      hours_online: Math.round(payload.hours_online * 100) / 100,
      activity: payload.activity,
      notes: payload.notes.trim(),
      updated_at: new Date().toISOString(),
    };
    list[idx] = updated;
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
    setCachedRecordsForUser(user.email, list);
    return { record: updated };
  },

  deleteRecord(token: string, id: number): { deleted_id: number } {
    const { user } = this.getMe(token);
    const list = getCachedRecordsForUser(user.email);
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) {
      throw new Error('Usage record not found.');
    }
    setCachedRecordsForUser(user.email, next);
    return { deleted_id: id };
  },

  async getWeeklyPrediction(token: string): Promise<WeeklyPredictionData> {
    const { user } = this.getMe(token);
    const records = getCachedRecordsForUser(user.email);
    return predictUsageHorizonLocal(records, 7);
  },

  async getMonthlyPrediction(token: string): Promise<MonthlyPredictionData> {
    const { user } = this.getMe(token);
    const records = getCachedRecordsForUser(user.email);
    const forecast = await predictUsageHorizonLocal(records, 30);
    const daily = forecast.daily_predictions;
    const weeklyBlocks = [];
    if (daily.length > 0) {
      const ranges: [number, number, string][] = [
        [0, 7, 'Days 1-7'],
        [7, 14, 'Days 8-14'],
        [14, 21, 'Days 15-21'],
        [21, 30, 'Days 22-30'],
      ];
      for (const [startIdx, endIdx, label] of ranges) {
        const chunk = daily.slice(startIdx, endIdx);
        if (chunk.length > 0) {
          const total =
            Math.round(chunk.reduce((s, d) => s + d.predicted_gb, 0) * 100) / 100;
          weeklyBlocks.push({
            label,
            days: chunk.length,
            total_gb: total,
            avg_gb: Math.round((total / chunk.length) * 100) / 100,
          });
        }
      }
    }
    return {
      ...forecast,
      weekly_blocks: weeklyBlocks,
    };
  },

  async getDashboard(token: string): Promise<DashboardData> {
    const { user } = this.getMe(token);
    const records = [...getCachedRecordsForUser(user.email)].sort((a, b) =>
      a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id,
    );
    const todayStr = formatLocalDate(new Date());

    const totalUsageGb =
      Math.round(records.reduce((s, r) => s + Number(r.data_usage_gb), 0) * 100) / 100;
    const totalHoursOnline =
      Math.round(records.reduce((s, r) => s + Number(r.hours_online), 0) * 100) / 100;
    const todaysUsageGb =
      Math.round(
        records
          .filter((r) => r.date === todayStr)
          .reduce((s, r) => s + Number(r.data_usage_gb), 0) * 100,
      ) / 100;

    const dailyMap = new Map<string, { gb: number; hours: number }>();
    const activityMap = new Map<
      UsageActivity,
      { gb: number; hours: number; count: number }
    >();
    for (const act of USAGE_ACTIVITIES) {
      activityMap.set(act, { gb: 0, hours: 0, count: 0 });
    }

    for (const rec of records) {
      const gb = Number(rec.data_usage_gb);
      const hrs = Number(rec.hours_online);
      const d = dailyMap.get(rec.date) || { gb: 0, hours: 0 };
      d.gb += gb;
      d.hours += hrs;
      dailyMap.set(rec.date, d);

      const actEntry = activityMap.get(rec.activity);
      if (actEntry) {
        actEntry.gb += gb;
        actEntry.hours += hrs;
        actEntry.count += 1;
      }
    }

    const activeDaysCount = dailyMap.size;
    const averageDailyUsageGb =
      activeDaysCount > 0
        ? Math.round((totalUsageGb / activeDaysCount) * 100) / 100
        : 0;

    const dailyTrend = Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([d, vals]) => ({
        date: d,
        data_usage_gb: Math.round(vals.gb * 100) / 100,
        hours_online: Math.round(vals.hours * 100) / 100,
      }))
      .slice(-14);

    const activityBreakdown = Array.from(activityMap.entries())
      .map(([act, vals]) => ({
        activity: act,
        data_usage_gb: Math.round(vals.gb * 100) / 100,
        hours_online: Math.round(vals.hours * 100) / 100,
        count: vals.count,
        share_pct:
          totalUsageGb > 0
            ? Math.round((vals.gb / totalUsageGb) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.data_usage_gb - a.data_usage_gb);

    const [weeklyForecast, monthlyForecast] = await Promise.all([
      predictUsageHorizonLocal(records, 7),
      predictUsageHorizonLocal(records, 30),
    ]);

    return {
      summary: {
        total_usage_gb: totalUsageGb,
        todays_usage_gb: todaysUsageGb,
        average_daily_usage_gb: averageDailyUsageGb,
        weekly_predicted_gb: weeklyForecast.total_predicted_gb,
        monthly_predicted_gb: monthlyForecast.total_predicted_gb,
        total_hours_online: totalHoursOnline,
        total_records: records.length,
        active_days: activeDaysCount,
        has_sufficient_data: weeklyForecast.has_sufficient_data,
      },
      daily_trend: dailyTrend,
      weekly_preview: weeklyForecast.daily_predictions,
      activity_breakdown: activityBreakdown,
      recent_records: records.slice(0, 5),
    };
  },
};
