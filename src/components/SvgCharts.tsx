import { useState } from 'react';
import { formatMoney } from '../utils/exportHelpers';

interface RevenueMonthPoint {
  month: string;
  revenue: number;
  expenses: number;
}

export function RevenueVsExpensesChart({
  data,
  currency,
}: {
  data: RevenueMonthPoint[];
  currency: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maxVal = Math.max(1000, ...data.map((d) => Math.max(d.revenue, d.expenses)));

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-3 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2 rounded-xs bg-[#173D5A] dark:bg-[#4DB7BD]" />
            <span>الإيرادات المحصلة</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2 rounded-xs bg-[#E6A23C]" />
            <span>المصروفات التشغيلية</span>
          </span>
        </div>
        {hoveredIndex !== null && data[hoveredIndex] && (
          <div className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200">
            {data[hoveredIndex].month}: إيراد {formatMoney(data[hoveredIndex].revenue, currency)} · مصروف{' '}
            {formatMoney(data[hoveredIndex].expenses, currency)}
          </div>
        )}
      </div>

      <div
        dir="ltr"
        className="h-52 flex items-end gap-1 sm:gap-2 pt-4 pb-1 border-b border-slate-200 dark:border-slate-800 w-full min-w-0"
      >
        {data.map((item, idx) => {
          const revPct = Math.max(3, Math.round((item.revenue / maxVal) * 100));
          const expPct = Math.max(2, Math.round((item.expenses / maxVal) * 100));
          const isHovered = hoveredIndex === idx;
          return (
            <button
              key={`${item.month}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              onFocus={() => setHoveredIndex(idx)}
              aria-label={`${item.month}: الإيرادات ${item.revenue} والمصروفات ${item.expenses}`}
              className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5 group focus:outline-none"
            >
              <div className="w-full h-40 flex items-end justify-center gap-0.5 sm:gap-1">
                <div
                  style={{ height: `${revPct}%` }}
                  className={`w-1.5 sm:w-3.5 rounded-t-xs transition-opacity ${
                    isHovered ? 'opacity-100' : 'opacity-90'
                  } bg-[#173D5A] dark:bg-[#4DB7BD]`}
                />
                <div
                  style={{ height: `${expPct}%` }}
                  className={`w-1.5 sm:w-3 rounded-t-xs transition-opacity ${
                    isHovered ? 'opacity-100' : 'opacity-80'
                  } bg-[#E6A23C]`}
                />
              </div>
              <span className="text-[9px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate w-full text-center">
                {item.month}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PatientsTrendLineChart({
  data,
}: {
  data: Array<{ month: string; count: number }>;
}) {
  const maxVal = Math.max(5, ...data.map((d) => d.count));
  const width = 520;
  const height = 150;
  const padX = 20;
  const padY = 18;

  const points = data.map((d, idx) => {
    const x = padX + (idx / Math.max(1, data.length - 1)) * (width - padX * 2);
    const y = height - padY - (d.count / maxVal) * (height - padY * 2);
    return { x, y, ...d };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    points.length > 0
      ? `M ${points[0].x},${height - padY} L ${points.map((p) => `${p.x},${p.y}`).join(' L ')} L ${
          points[points.length - 1].x
        },${height - padY} Z`
      : '';

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 overflow-visible"
        role="img"
        aria-label="مخطط نمو المرضى الجدد خلال 12 شهراً"
      >
        <defs>
          <linearGradient id="hakeemTealArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4DB7BD" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#4DB7BD" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
          strokeWidth="1"
        />
        {areaPath && <path d={areaPath} fill="url(#hakeemTealArea)" />}
        {polyline && (
          <polyline
            fill="none"
            stroke="#4DB7BD"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polyline}
          />
        )}
        {points.map((pt, i) => (
          <g key={i}>
            <circle cx={pt.x} cy={pt.y} r="3.5" fill="#173D5A" stroke="#4DB7BD" strokeWidth="2" />
            {pt.count > 0 && (
              <text
                x={pt.x}
                y={pt.y - 8}
                textAnchor="middle"
                className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono"
              >
                {pt.count}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div dir="ltr" className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 px-2">
        <span>{data[0]?.month}</span>
        <span>{data[Math.floor(data.length / 2)]?.month}</span>
        <span>{data[data.length - 1]?.month}</span>
      </div>
    </div>
  );
}

export function HorizontalDistributionBars({
  items,
}: {
  items: Array<{ label: string; value: number; subValue?: string }>;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
        لا توجد بيانات مسجلة لعرض التوزيع بعد.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {items.map((item, i) => {
        const pct = Math.max(4, Math.round((item.value / max) * 100));
        return (
          <div key={`${item.label}-${i}`} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{item.label}</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                {item.value}
                {item.subValue ? ` · ${item.subValue}` : ''}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden">
              <div
                style={{ width: `${pct}%` }}
                className="h-full bg-[#4DB7BD] dark:bg-[#4DB7BD] rounded-xs"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
