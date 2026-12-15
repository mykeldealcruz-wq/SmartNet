import { Plus } from 'lucide-react';
import type { WeeklyPredictionData } from '../types';
import { WeeklyPredictionChart } from './Charts';

interface WeeklyPredictionViewProps {
  data: WeeklyPredictionData | null;
  loading: boolean;
  onAddRecord: () => void;
}

export function WeeklyPredictionView({
  data,
  loading,
  onAddRecord,
}: WeeklyPredictionViewProps) {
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

  if (!data.has_sufficient_data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900">
          Weekly Random Forest Forecast Needs History
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Add at least one internet usage record so the trained Random Forest Regressor can
          generate your 7-day forecast based on your consumption habits.
        </p>
        <button
          type="button"
          onClick={onAddRecord}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Add Usage Record
        </button>
      </div>
    );
  }

  const peakDay = data.daily_predictions.reduce((best, cur) =>
    cur.predicted_gb > best.predicted_gb ? cur : best,
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Total Predicted Weekly Usage
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {data.total_predicted_gb.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Sum of next 7 calendar days
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Predicted Daily Average
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data.average_daily_gb.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Estimated average per day
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Peak Predicted Day</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {peakDay.predicted_gb.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {peakDay.full_day_name} · {peakDay.date}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Next 7 Days Daily Forecast (GB)
            </h2>
            <p className="text-xs text-slate-500">
              Generated using the saved Scikit-learn Random Forest Regressor
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
              Weekday
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-sky-500" />
              Weekend
            </span>
          </div>
        </div>
        <WeeklyPredictionChart predictions={data.daily_predictions} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            7-Day Prediction Breakdown
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Day</th>
                <th className="px-5 py-3">Primary Activity Pattern</th>
                <th className="px-5 py-3 text-right">Est. Hours</th>
                <th className="px-5 py-3 text-right">Predicted Usage (GB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.daily_predictions.map((row) => (
                <tr key={row.date} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                    {row.date}
                  </td>
                  <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">
                    {row.full_day_name}
                  </td>
                  <td className="px-5 py-3 text-slate-600 whitespace-nowrap">
                    {row.primary_activity}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {row.estimated_hours.toFixed(1)} hrs
                  </td>
                  <td className="px-5 py-3 text-right font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                    {row.predicted_gb.toFixed(2)} GB
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
