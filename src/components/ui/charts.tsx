"use client";

import { cn } from "@/lib/utils";

export interface ChartBarDatum {
  label: string;
  value: number;
  tone?: "blue" | "green" | "amber" | "red" | "neutral";
  hint?: string;
}

const TONE_FILL: Record<NonNullable<ChartBarDatum["tone"]>, string> = {
  blue: "bg-blue-500",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  neutral: "bg-neutral-500",
};

/**
 * Lightweight zero-dependency horizontal breakdown bar chart.
 */
export function HorizontalDistributionChart({
  data,
  emptyLabel = "No operational data available yet.",
  className,
}: {
  data: ChartBarDatum[];
  emptyLabel?: string;
  className?: string;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (data.length === 0 || total === 0) {
    return (
      <p className={cn("body-6 text-neutral-400", className)}>{emptyLabel}</p>
    );
  }

  return (
    <div className={cn("space-y-2.5", className)}>
      {data.map((item) => {
        const ratio = Math.max(0.02, item.value / maxVal);
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="caption-4 text-neutral-300">{item.label}</span>
              <span className="caption-4 font-mono tabular-nums text-white">
                {item.value}
                {item.hint ? (
                  <span className="ml-1.5 text-neutral-400">({item.hint})</span>
                ) : null}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#272727]">
              <div
                className={cn(
                  "h-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  TONE_FILL[item.tone ?? "blue"]
                )}
                style={{
                  transform: `scaleX(${item.value === 0 ? 0 : ratio})`,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Lightweight SVG Donut Gauge with tabular completion readout.
 */
export function CompletionRingChart({
  completed,
  total,
  label,
  sublabel,
}: {
  completed: number;
  total: number;
  label: string;
  sublabel: string;
}) {
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="flex items-center gap-4">
      <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
        <svg
          width="96"
          height="96"
          viewBox="0 0 96 96"
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="48"
            cy="48"
            r={radius}
            fill="none"
            stroke="#272727"
            strokeWidth="8"
          />
          <circle
            cx="48"
            cy="48"
            r={radius}
            fill="none"
            stroke="#3B82F6"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition:
                "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="title-3 font-mono tabular-nums text-white">
            {pct}%
          </span>
        </div>
      </div>

      <div className="min-w-0 space-y-1">
        <p className="title-4 text-white">{label}</p>
        <p className="body-6 text-neutral-400 tabular-nums">{sublabel}</p>
      </div>
    </div>
  );
}
