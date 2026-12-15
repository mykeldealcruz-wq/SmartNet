import { Plus } from 'lucide-react';
import type { MonthlyPredictionData } from '../types';
import { MonthlyPredictionChart } from './Charts';

interface MonthlyPredictionViewProps {
  data: MonthlyPredictionData | null;
  loading: boolean;
  onAddRecord: () => void;
}

export function MonthlyPredictionView({
  data,
  loading,
  onAddRecord,
}: MonthlyPredictionViewProps) {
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
          Monthly Random Forest Forecast Needs History
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Add at least one internet usage record to unlock your 30-day data consumption
          projection from the trained Random Forest model.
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

  const weekdayPreds = data.daily_predictions.filter((d) => !d.is_weekend);
  const weekendPreds = data.daily_predictions.filter((d) => d.is_weekend);
  const weekdayAvg =
    weekdayPreds.length > 0
      ? weekdayPreds.reduce((s, d) => s + d.predicted_gb, 0) / weekdayPreds.length
      : 0;
  const weekendAvg =
    weekendPreds.length > 0
      ? weekendPreds.reduce((s, d) => s + d.predicted_gb, 0) / weekendPreds.length
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Total Predicted Monthly Usage
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {data.total_predicted_gb.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Projected total for the next 30 days
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Average Daily Predicted Usage
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data.average_daily_gb.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Mean predicted usage per day
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Weekday vs. Weekend Average
          </p>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {weekdayAvg.toFixed(2)} / {weekendAvg.toFixed(2)} GB
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Daily weekday vs. weekend projection
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Next 30 Days Usage Trajectory
          </h2>
          <p className="text-xs text-slate-500">
            Iterative daily predictions produced by the Random Forest Regressor
          </p>
        </div>
        <MonthlyPredictionChart predictions={data.daily_predictions} />
      </div>

      {data.weekly_blocks.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.weekly_blocks.map((block) => (
            <div
              key={block.label}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <p className="text-xs font-medium text-slate-500">
                {block.label} · {block.days} days
              </p>
              <p className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {block.total_gb.toFixed(2)} GB
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Avg {block.avg_gb.toFixed(2)} GB/day
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            30-Day Forecast Schedule
          </h2>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Day #</th>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Day</th>
                <th className="px-5 py-3 text-right">Est. Hours</th>
                <th className="px-5 py-3 text-right">Predicted Usage (GB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.daily_predictions.map((row, idx) => (
                <tr key={row.date} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5 font-mono text-xs text-slate-500 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                    {row.date}
                  </td>
                  <td className="px-5 py-2.5 text-slate-900 whitespace-nowrap">
                    {row.full_day_name}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {row.estimated_hours.toFixed(1)} hrs
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap">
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
