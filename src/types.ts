export type UsageActivity =
  | 'YouTube'
  | 'Facebook'
  | 'Gaming'
  | 'Browsing'
  | 'Online Classes'
  | 'Others';

export const USAGE_ACTIVITIES: UsageActivity[] = [
  'YouTube',
  'Facebook',
  'Gaming',
  'Browsing',
  'Online Classes',
  'Others',
];

export interface User {
  id: number;
  full_name: string;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface UsageRecord {
  id: number;
  user_id: number;
  date: string;
  data_usage_gb: number;
  hours_online: number;
  activity: UsageActivity;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface UsageRecordInput {
  date: string;
  data_usage_gb: number;
  hours_online: number;
  activity: UsageActivity;
  notes: string;
}

export interface DailyTrendPoint {
  date: string;
  data_usage_gb: number;
  hours_online: number;
}

export interface DailyPredictionPoint {
  date: string;
  day_name: string;
  full_day_name: string;
  is_weekend: boolean;
  estimated_hours: number;
  primary_activity: UsageActivity;
  predicted_gb: number;
}

export interface ActivityBreakdownItem {
  activity: UsageActivity;
  data_usage_gb: number;
  hours_online: number;
  count: number;
  share_pct: number;
}

export interface DashboardSummary {
  total_usage_gb: number;
  todays_usage_gb: number;
  average_daily_usage_gb: number;
  weekly_predicted_gb: number;
  monthly_predicted_gb: number;
  total_hours_online: number;
  total_records: number;
  active_days: number;
  has_sufficient_data: boolean;
}

export interface DashboardData {
  summary: DashboardSummary;
  daily_trend: DailyTrendPoint[];
  weekly_preview: DailyPredictionPoint[];
  activity_breakdown: ActivityBreakdownItem[];
  recent_records: UsageRecord[];
}

export interface WeeklyPredictionData {
  has_sufficient_data: boolean;
  horizon_days: number;
  total_predicted_gb: number;
  average_daily_gb: number;
  daily_predictions: DailyPredictionPoint[];
}

export interface WeeklyBlockSummary {
  label: string;
  days: number;
  total_gb: number;
  avg_gb: number;
}

export interface MonthlyPredictionData {
  has_sufficient_data: boolean;
  horizon_days: number;
  total_predicted_gb: number;
  average_daily_gb: number;
  daily_predictions: DailyPredictionPoint[];
  weekly_blocks: WeeklyBlockSummary[];
}

export interface FeatureImportanceItem {
  feature: string;
  importance: number;
}

export interface TestSamplePoint {
  actual: number;
  predicted: number;
}

export interface ModelEvaluationData {
  model_name: string;
  trained_at: string;
  dataset_size: number;
  train_size: number;
  test_size: number;
  train_split_pct: number;
  test_split_pct: number;
  mae: number;
  rmse: number;
  r2_score: number;
  feature_importances: FeatureImportanceItem[];
  test_samples: TestSamplePoint[];
  model_path: string;
  dataset_path: string;
}

export type ActiveTab =
  | 'dashboard'
  | 'records'
  | 'weekly'
  | 'monthly'
  | 'evaluation';
