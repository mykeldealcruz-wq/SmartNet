import { Plus, ArrowRight } from 'lucide-react';
import type { ActiveTab, DashboardData } from '../types';
import { ActivityBreakdownChart, UsageAndForecastChart } from './Charts';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  onAddRecord: () => void;
  onNavigate: (tab: ActiveTab) => void;
}

export function DashboardView({
  data,
  loading,
  onAddRecord,
  onNavigate,
}: DashboardViewProps) {
  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-2" />
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  const { summary, daily_trend, weekly_preview, activity_breakdown, recent_records } = data;

  const kpiCards = [
    {
      label: 'Total Internet Usage',
      value: `${summary.total_usage_gb.toFixed(2)} GB`,
      sub: `${summary.total_records} logged sessions · ${summary.total_hours_online.toFixed(1)} hrs`,
    },
    {
      label: "Today's Usage",
      value: `${summary.todays_usage_gb.toFixed(2)} GB`,
      sub: 'Logged for today',
    },
    {
      label: 'Average Daily Usage',
      value: `${summary.average_daily_usage_gb.toFixed(2)} GB`,
      sub: `Across ${summary.active_days} active ${summary.active_days === 1 ? 'day' : 'days'}`,
    },
    {
      label: 'Weekly Predicted Usage',
      value: summary.has_sufficient_data
        ? `${summary.weekly_predicted_gb.toFixed(2)} GB`
        : '—',
      sub: summary.has_sufficient_data
        ? 'Next 7 days · Random Forest'
        : 'Add 1+ record to forecast',
    },
    {
      label: 'Monthly Predicted Usage',
      value: summary.has_sufficient_data
        ? `${summary.monthly_predicted_gb.toFixed(2)} GB`
        : '—',
      sub: summary.has_sufficient_data
        ? 'Next 30 days · Random Forest'
        : 'Add 1+ record to forecast',
    },
  ];

  return (
    <div className="space-y-6">
      {!summary.has_sufficient_data && (
        <div className="flex flex-col gap-4 rounded-xl border border-blue-200 bg-blue-50/80 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Start tracking your internet consumption
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              You have no saved records yet. Add your first usage log to populate your charts
              and activate Random Forest weekly and monthly predictions.
            </p>
          </div>
          <button
            type="button"
            onClick={onAddRecord}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Log First Entry
          </button>
        </div>
      )}

      {/* 5 Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {card.value}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Daily Usage &amp; 7-Day Forecast
              </h2>
              <p className="text-xs text-slate-500">
                Recent daily consumption alongside Random Forest predictions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weekly')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              Weekly Forecast
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <UsageAndForecastChart
            actualTrend={daily_trend}
            weeklyPreview={weekly_preview}
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Usage by Activity
            </h2>
            <p className="text-xs text-slate-500">
              Consumption share across the 6 tracked categories
            </p>
          </div>
          <ActivityBreakdownChart items={activity_breakdown} />
        </div>
      </div>

      {/* Recent Records Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Recent Usage Records
            </h2>
            <p className="text-xs text-slate-500">
              Latest entries saved in your SQLite history
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('records')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            View All History
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recent_records.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            No internet usage records saved yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Activity</th>
                  <th className="px-5 py-3 text-right">Hours Online</th>
                  <th className="px-5 py-3 text-right">Data Usage</th>
                  <th className="px-5 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent_records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {rec.date}
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">
                      {rec.activity}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {rec.hours_online.toFixed(1)} hrs
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                      {rec.data_usage_gb.toFixed(2)} GB
                    </td>
                    <td className="px-5 py-3 text-slate-500 max-w-xs truncate">
                      {rec.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
