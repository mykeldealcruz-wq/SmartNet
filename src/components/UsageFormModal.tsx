import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  USAGE_ACTIVITIES,
  type UsageActivity,
  type UsageRecord,
  type UsageRecordInput,
} from '../types';

interface UsageFormModalProps {
  isOpen: boolean;
  editingRecord: UsageRecord | null;
  onClose: () => void;
  onSubmit: (payload: UsageRecordInput, editingId?: number) => Promise<void>;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function UsageFormModal({
  isOpen,
  editingRecord,
  onClose,
  onSubmit,
}: UsageFormModalProps) {
  const [date, setDate] = useState(getTodayDateString());
  const [dataUsageGb, setDataUsageGb] = useState('');
  const [hoursOnline, setHoursOnline] = useState('');
  const [activity, setActivity] = useState<UsageActivity>('YouTube');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingRecord) {
      setDate(editingRecord.date);
      setDataUsageGb(String(editingRecord.data_usage_gb));
      setHoursOnline(String(editingRecord.hours_online));
      setActivity(editingRecord.activity);
      setNotes(editingRecord.notes || '');
    } else {
      setDate(getTodayDateString());
      setDataUsageGb('');
      setHoursOnline('');
      setActivity('YouTube');
      setNotes('');
    }
  }, [isOpen, editingRecord]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Please select a valid date.');
      return;
    }

    const parsedGb = Number(dataUsageGb);
    if (!Number.isFinite(parsedGb) || parsedGb <= 0 || parsedGb > 1000) {
      setError('Data Usage (GB) must be greater than 0 and at most 1,000 GB.');
      return;
    }

    const parsedHours = Number(hoursOnline);
    if (!Number.isFinite(parsedHours) || parsedHours <= 0 || parsedHours > 24) {
      setError('Hours Online must be greater than 0 and at most 24 hours.');
      return;
    }

    if (!USAGE_ACTIVITIES.includes(activity)) {
      setError('Please choose a valid internet activity.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(
        {
          date,
          data_usage_gb: parsedGb,
          hours_online: parsedHours,
          activity,
          notes: notes.trim(),
        },
        editingRecord?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save usage record.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="usage-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 id="usage-modal-title" className="text-lg font-semibold text-slate-900">
            {editingRecord ? 'Edit Usage Record' : 'Add Internet Usage Record'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="modal-date" className="mb-1.5 block text-sm font-medium text-slate-700">
              Date
            </label>
            <input
              id="modal-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="modal-gb"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Data Usage (GB)
              </label>
              <input
                id="modal-gb"
                type="number"
                step="0.01"
                min="0.01"
                max="1000"
                placeholder="e.g. 3.50"
                value={dataUsageGb}
                onChange={(e) => setDataUsageGb(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="modal-hours"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Hours Online
              </label>
              <input
                id="modal-hours"
                type="number"
                step="0.1"
                min="0.1"
                max="24"
                placeholder="e.g. 2.5"
                value={hoursOnline}
                onChange={(e) => setHoursOnline(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="modal-activity"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Internet Activity
            </label>
            <select
              id="modal-activity"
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
            <label
              htmlFor="modal-notes"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Notes (Optional)
            </label>
            <input
              id="modal-notes"
              type="text"
              maxLength={200}
              placeholder="e.g. Evening lecture stream"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting
                ? 'Saving...'
                : editingRecord
                  ? 'Save Changes'
                  : 'Save Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
