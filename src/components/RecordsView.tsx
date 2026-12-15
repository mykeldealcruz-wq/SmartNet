import { useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  USAGE_ACTIVITIES,
  type UsageActivity,
  type UsageRecord,
  type UsageRecordInput,
} from '../types';

interface RecordsViewProps {
  records: UsageRecord[];
  loading: boolean;
  searchQuery: string;
  activityFilter: string;
  onSearchChange: (q: string) => void;
  onActivityFilterChange: (act: string) => void;
  onCreateRecord: (payload: UsageRecordInput) => Promise<void>;
  onEditClick: (record: UsageRecord) => void;
  onDeleteRecord: (id: number) => Promise<void>;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function RecordsView({
  records,
  loading,
  searchQuery,
  activityFilter,
  onSearchChange,
  onActivityFilterChange,
  onCreateRecord,
  onEditClick,
  onDeleteRecord,
}: RecordsViewProps) {
  const [date, setDate] = useState(getTodayDateString());
  const [dataUsageGb, setDataUsageGb] = useState('');
  const [hoursOnline, setHoursOnline] = useState('');
  const [activity, setActivity] = useState<UsageActivity>('YouTube');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Please select a valid date.');
      return;
    }

    const parsedGb = Number(dataUsageGb);
    if (!Number.isFinite(parsedGb) || parsedGb <= 0 || parsedGb > 1000) {
      setFormError('Data Usage (GB) must be between 0.01 and 1,000 GB.');
      return;
    }

    const parsedHours = Number(hoursOnline);
    if (!Number.isFinite(parsedHours) || parsedHours <= 0 || parsedHours > 24) {
      setFormError('Hours Online must be between 0.1 and 24 hours.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateRecord({
        date,
        data_usage_gb: parsedGb,
        hours_online: parsedHours,
        activity,
        notes: notes.trim(),
      });
      setDataUsageGb('');
      setHoursOnline('');
      setNotes('');
      setFormSuccess('Usage record saved and dashboard predictions updated.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save record.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(id: number) {
    setDeletingId(id);
    try {
      await onDeleteRecord(id);
      setConfirmDeleteId(null);
    } catch {
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  const totalFilteredGb = records.reduce((sum, r) => sum + r.data_usage_gb, 0);
  const totalFilteredHours = records.reduce((sum, r) => sum + r.hours_online, 0);

  return (
    <div className="space-y-6">
      {/* Add Internet Usage Record Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Add Internet Usage Record
          </h2>
          <p className="text-xs text-slate-500">
            Enter daily data consumption, hours online, and primary internet activity.
          </p>
        </div>

        {formError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {formError}
          </div>
        )}

        {formSuccess && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800"
          >
            {formSuccess}
          </div>
        )}

        <form onSubmit={handleAddSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="rec-date" className="mb-1.5 block text-xs font-medium text-slate-700">
              Date
            </label>
            <input
              id="rec-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label htmlFor="rec-gb" className="mb-1.5 block text-xs font-medium text-slate-700">
              Data Usage (GB)
            </label>
            <input
              id="rec-gb"
              type="number"
              step="0.01"
              min="0.01"
              max="1000"
              placeholder="e.g. 2.50"
              value={dataUsageGb}
              onChange={(e) => setDataUsageGb(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label htmlFor="rec-hours" className="mb-1.5 block text-xs font-medium text-slate-700">
              Hours Online
            </label>
            <input
              id="rec-hours"
              type="number"
              step="0.1"
              min="0.1"
              max="24"
              placeholder="e.g. 3.0"
              value={hoursOnline}
              onChange={(e) => setHoursOnline(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="rec-activity"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Internet Activity
            </label>
            <select
              id="rec-activity"
              value={activity}
              onChange={(e) => setActivity(e.target.value as UsageActivity)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {USAGE_ACTIVITIES.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rec-notes" className="mb-1.5 block text-xs font-medium text-slate-700">
              Notes (Optional)
            </label>
            <input
              id="rec-notes"
              type="text"
              maxLength={200}
              placeholder="Session details"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Adding...' : 'Add Record'}
            </button>
          </div>
        </form>
      </div>

      {/* Usage History Table + Search & Filter */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Usage History</h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Showing {records.length} {records.length === 1 ? 'record' : 'records'} ·{' '}
              {totalFilteredGb.toFixed(2)} GB · {totalFilteredHours.toFixed(1)} hours
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search date, activity, or notes..."
                aria-label="Search usage history"
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:w-64"
              />
            </div>

            <select
              value={activityFilter}
              onChange={(e) => onActivityFilterChange(e.target.value)}
              aria-label="Filter by activity"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="All">All Activities</option>
              {USAGE_ACTIVITIES.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              {searchQuery || activityFilter !== 'All'
                ? 'No records match your search or activity filter.'
                : 'No usage records saved yet.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery || activityFilter !== 'All'
                ? 'Try clearing your filters to view all saved history.'
                : 'Use the form above to add your first internet usage entry.'}
            </p>
            {(searchQuery || activityFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onActivityFilterChange('All');
                }}
                className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Internet Activity</th>
                  <th className="px-5 py-3 text-right">Hours Online</th>
                  <th className="px-5 py-3 text-right">Data Usage (GB)</th>
                  <th className="px-5 py-3">Notes</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => (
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
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {confirmDeleteId === rec.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingId === rec.id}
                            onClick={() => handleConfirmDelete(rec.id)}
                            className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            {deletingId === rec.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditClick(rec)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      )}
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
