import type { ModelEvaluationData } from '../types';
import { ActualVsPredictedChart } from './Charts';

interface ModelEvaluationViewProps {
  data: ModelEvaluationData | null;
  loading: boolean;
}

export function ModelEvaluationView({ data, loading }: ModelEvaluationViewProps) {
  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Real MAE, RMSE, R2 Score Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            MAE (Mean Absolute Error)
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-blue-700 tabular-nums">
            {data.mae.toFixed(4)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Average absolute prediction error on the 20% test split
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            RMSE (Root Mean Squared Error)
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
            {data.rmse.toFixed(4)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Penalizes larger prediction deviations on holdout data
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            R² Score (Coefficient of Determination)
          </p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
            {data.r2_score.toFixed(4)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Explains {(data.r2_score * 100).toFixed(2)}% of test-set usage variance
          </p>
        </div>
      </div>

      {/* Dataset & Model Configuration Details */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Training Pipeline &amp; Persistence Summary
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Algorithm</p>
            <p className="mt-1 font-medium text-slate-900">{data.model_name}</p>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Total Dataset Records</p>
            <p className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
              {data.dataset_size.toLocaleString()} rows
            </p>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Train / Test Split</p>
            <p className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
              {data.train_split_pct}% ({data.train_size.toLocaleString()}) / {data.test_split_pct}% ({data.test_size.toLocaleString()})
            </p>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Saved Model Artifact</p>
            <p className="mt-1 font-mono text-xs text-blue-700 truncate" title={data.model_path}>
              {data.model_path}
            </p>
          </div>
        </div>
      </div>

      {/* Actual vs Predicted & Feature Importances */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Actual vs. Predicted Usage (Test Set)
            </h2>
            <p className="text-xs text-slate-500">
              Sample predictions evaluated against unseen holdout records
            </p>
          </div>
          <ActualVsPredictedChart samples={data.test_samples} />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Feature Importance
            </h2>
            <p className="text-xs text-slate-500">
              Relative weight assigned by the Random Forest Regressor
            </p>
          </div>
          <div className="space-y-4">
            {data.feature_importances.map((item) => (
              <div key={item.feature} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{item.feature}</span>
                  <span className="font-mono font-semibold text-blue-700 tabular-nums">
                    {item.importance.toFixed(2)}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-50">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{ width: `${Math.max(1.5, item.importance)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
