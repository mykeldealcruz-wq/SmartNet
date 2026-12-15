import { useState } from 'react';
import type {
  ActivityBreakdownItem,
  DailyPredictionPoint,
  DailyTrendPoint,
  TestSamplePoint,
} from '../types';

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}/${parts[2]}`;
}

interface CombinedChartProps {
  actualTrend: DailyTrendPoint[];
  weeklyPreview: DailyPredictionPoint[];
}

export function UsageAndForecastChart({
  actualTrend,
  weeklyPreview,
}: CombinedChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const items = [
    ...actualTrend.slice(-7).map((d) => ({
      label: formatShortDate(d.date),
      fullDate: d.date,
      value: d.data_usage_gb,
      kind: 'Actual' as const,
    })),
    ...weeklyPreview.map((p) => ({
      label: p.day_name,
      fullDate: p.date,
      value: p.predicted_gb,
      kind: 'Predicted' as const,
    })),
  ];

  if (items.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 text-sm text-slate-500">
        No usage data recorded yet.
      </div>
    );
  }

  const maxVal = Math.max(...items.map((i) => i.value), 1) * 1.18;
  const width = 680;
  const height = 240;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const stepX = plotW / items.length;
  const barW = Math.min(28, Math.max(12, stepX * 0.56));

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    y: padTop + plotH * (1 - ratio),
    val: (maxVal * ratio).toFixed(1),
  }));

  const hoveredItem = hoveredIdx !== null ? items[hoveredIdx] : null;

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
            Actual Usage (GB)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-sky-400" />
            Random Forest Forecast (GB)
          </span>
        </div>
        {hoveredItem && (
          <span className="font-mono text-xs font-medium text-blue-700 tabular-nums">
            {hoveredItem.fullDate} · {hoveredItem.kind}: {hoveredItem.value.toFixed(2)} GB
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-60 w-full overflow-visible"
        role="img"
        aria-label="Recent internet usage and 7-day Random Forest forecast bar chart"
      >
        {ticks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={t.y}
              x2={width - padRight}
              y2={t.y}
              stroke="#e2e8f0"
              strokeDasharray={idx === 0 ? undefined : '3 3'}
            />
            <text
              x={padLeft - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {t.val}
            </text>
          </g>
        ))}

        {items.map((item, idx) => {
          const barH = Math.max(2, (item.value / maxVal) * plotH);
          const x = padLeft + idx * stepX + (stepX - barW) / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoveredIdx === idx;
          const fill =
            item.kind === 'Actual'
              ? isHovered
                ? '#1d4ed8'
                : '#2563eb'
              : isHovered
                ? '#0284c7'
                : '#38bdf8';

          return (
            <g
              key={`${item.fullDate}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={4}
                fill={fill}
              />
              <text
                x={x + barW / 2}
                y={height - 12}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ActivityBreakdownChart({
  items,
}: {
  items: ActivityBreakdownItem[];
}) {
  const maxGb = Math.max(...items.map((i) => i.data_usage_gb), 1);

  return (
    <div className="space-y-3.5">
      {items.map((item) => {
        const pctWidth = Math.max(2, (item.data_usage_gb / maxGb) * 100);
        return (
          <div key={item.activity} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">{item.activity}</span>
              <span className="font-mono text-slate-600 tabular-nums">
                {item.data_usage_gb.toFixed(2)} GB ({item.share_pct.toFixed(1)}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-50">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${item.data_usage_gb > 0 ? pctWidth : 0}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function WeeklyPredictionChart({
  predictions,
}: {
  predictions: DailyPredictionPoint[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(...predictions.map((p) => p.predicted_gb), 1) * 1.2;

  const width = 660;
  const height = 240;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 24;
  const padBottom = 36;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const stepX = plotW / Math.max(predictions.length, 1);
  const barW = Math.min(44, stepX * 0.56);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    y: padTop + plotH * (1 - ratio),
    val: (maxVal * ratio).toFixed(1),
  }));

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full overflow-visible"
        role="img"
        aria-label="Weekly 7-day predicted data usage bar chart"
      >
        {ticks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={t.y}
              x2={width - padRight}
              y2={t.y}
              stroke="#e2e8f0"
              strokeDasharray={idx === 0 ? undefined : '3 3'}
            />
            <text
              x={padLeft - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {t.val}
            </text>
          </g>
        ))}

        {predictions.map((item, idx) => {
          const barH = Math.max(3, (item.predicted_gb / maxVal) * plotH);
          const x = padLeft + idx * stepX + (stepX - barW) / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={item.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={5}
                fill={isHovered ? '#1e40af' : item.is_weekend ? '#0ea5e9' : '#2563eb'}
              />
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                className="fill-slate-700 text-[10px] font-mono font-medium tabular-nums"
              >
                {item.predicted_gb.toFixed(1)}
              </text>
              <text
                x={x + barW / 2}
                y={height - 14}
                textAnchor="middle"
                className="fill-slate-600 text-[11px] font-medium"
              >
                {item.day_name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function MonthlyPredictionChart({
  predictions,
}: {
  predictions: DailyPredictionPoint[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  if (predictions.length === 0) return null;

  const maxVal = Math.max(...predictions.map((p) => p.predicted_gb), 1) * 1.18;
  const minVal = 0;

  const width = 760;
  const height = 250;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 36;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = predictions.map((p, idx) => {
    const x =
      padLeft +
      (predictions.length > 1
        ? (idx / (predictions.length - 1)) * plotW
        : plotW / 2);
    const y =
      padTop +
      plotH -
      ((p.predicted_gb - minVal) / (maxVal - minVal)) * plotH;
    return { x, y, ...p };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padTop + plotH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    y: padTop + plotH * (1 - ratio),
    val: (maxVal * ratio).toFixed(1),
  }));

  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
        <span>30-Day Daily Forecast Curve (GB/day)</span>
        {hovered ? (
          <span className="font-mono font-medium text-blue-700 tabular-nums">
            {hovered.date} ({hovered.day_name}) · {hovered.predicted_gb.toFixed(2)} GB
          </span>
        ) : (
          <span className="text-slate-400">Hover any point for daily details</span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full overflow-visible"
        role="img"
        aria-label="30-day predicted internet usage line chart"
      >
        <defs>
          <linearGradient id="smartnetAreaBlue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {ticks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={t.y}
              x2={width - padRight}
              y2={t.y}
              stroke="#e2e8f0"
              strokeDasharray={idx === 0 ? undefined : '3 3'}
            />
            <text
              x={padLeft - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {t.val}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#smartnetAreaBlue)" />
        <path
          d={linePath}
          fill="none"
          stroke="#2563eb"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />

        {points.map((pt, idx) => {
          const showLabel = idx % 5 === 0 || idx === points.length - 1;
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={pt.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 5.5 : 3.2}
                fill={isHovered ? '#1d4ed8' : '#ffffff'}
                stroke="#2563eb"
                strokeWidth={2}
              />
              {showLabel && (
                <text
                  x={pt.x}
                  y={height - 12}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {formatShortDate(pt.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ActualVsPredictedChart({
  samples,
}: {
  samples: TestSamplePoint[];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  if (samples.length === 0) return null;

  const maxCoord =
    Math.max(
      ...samples.flatMap((s) => [s.actual, s.predicted]),
      5,
    ) * 1.1;

  const width = 520;
  const height = 270;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 40;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const toX = (val: number) => padLeft + (val / maxCoord) * plotW;
  const toY = (val: number) => padTop + plotH - (val / maxCoord) * plotH;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => +(maxCoord * r).toFixed(1));
  const hovered = hoveredIdx !== null ? samples[hoveredIdx] : null;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
        <span>Test Split Sample Points (20% Holdout Set)</span>
        {hovered ? (
          <span className="font-mono font-medium text-blue-700 tabular-nums">
            Actual: {hovered.actual.toFixed(2)} GB · Predicted:{' '}
            {hovered.predicted.toFixed(2)} GB
          </span>
        ) : (
          <span className="text-slate-400">Dashed line indicates ideal fit</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full overflow-visible"
        role="img"
        aria-label="Actual versus predicted GB scatter plot on 20% test split"
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={toY(t)}
              x2={width - padRight}
              y2={toY(t)}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
            />
            <text
              x={padLeft - 8}
              y={toY(t) + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {t}
            </text>
            <text
              x={toX(t)}
              y={height - 16}
              textAnchor="middle"
              className="fill-slate-400 text-[10px] font-mono tabular-nums"
            >
              {t}
            </text>
          </g>
        ))}

        {/* Ideal y = x diagonal */}
        <line
          x1={toX(0)}
          y1={toY(0)}
          x2={toX(maxCoord)}
          y2={toY(maxCoord)}
          stroke="#94a3b8"
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />

        {samples.map((s, idx) => (
          <circle
            key={idx}
            cx={toX(s.actual)}
            cy={toY(s.predicted)}
            r={hoveredIdx === idx ? 5.5 : 3.8}
            fill={hoveredIdx === idx ? '#1d4ed8' : '#2563eb'}
            fillOpacity={0.78}
            stroke="#ffffff"
            strokeWidth={1}
            className="cursor-pointer"
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
          />
        ))}

        <text
          x={padLeft + plotW / 2}
          y={height - 2}
          textAnchor="middle"
          className="fill-slate-500 text-[11px]"
        >
          Actual Data Usage (GB)
        </text>
        <text
          x={14}
          y={padTop + plotH / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${padTop + plotH / 2})`}
          className="fill-slate-500 text-[11px]"
        >
          Predicted (GB)
        </text>
      </svg>
    </div>
  );
}
