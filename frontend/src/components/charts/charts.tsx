import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * Small hand-made SVG charts (no chart library: the app needs three forms and
 * a library would triple the dashboard's download). They follow one spec:
 * series colours come from the validated --chart-* tokens and follow the
 * entity (Approved is always slot 1), text uses text colours only, marks are
 * thin with a 2px surface gap, gridlines are solid hairlines, every chart has
 * a legend for 2+ series, a hover/focus tooltip, and a table view.
 */

export interface Series {
  key: string;
  label: string;
  /** CSS colour, e.g. var(--chart-1) */
  color: string;
}

const compact = (value: number) =>
  Math.abs(value) >= 10_000 ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value) : value.toLocaleString();

/** Rounded "nice" axis maximum and ticks (0, 5, 10, 15…). */
const niceTicks = (max: number, count = 4) => {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => Math.round(i * step * 100) / 100);
};

export const Legend = ({ series }: { series: Series[] }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
    {series.map((s) => (
      <li key={s.key} className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
        {s.label}
      </li>
    ))}
  </ul>
);

/* ------------------------------- stat tiles ------------------------------- */

/** A headline number: label, value, optional note. The hero variant leads the dashboard (one per view). */
export const StatTile = ({ label, value, note, hero = false, icon }: { label: string; value: ReactNode; note?: ReactNode; hero?: boolean; icon?: ReactNode }) => (
  <div className="rounded-lg border border-border bg-surface p-4 shadow-card">
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {icon}
      {label}
    </p>
    <p className={cn("mt-1 font-semibold tracking-tight", hero ? "text-5xl" : "text-2xl")}>{value}</p>
    {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
  </div>
);

/* ----------------------------- segmented bar ------------------------------ */

/**
 * One whole split into parts (tall segmented bar): each block's share is printed
 * inside it when it fits, a legend names the parts, and every value is in the
 * accessible name and the tooltip.
 */
export const SegmentedBar = ({ parts, total }: { parts: Array<Series & { value: number }>; total: number }) => {
  const [hover, setHover] = useState<string | null>(null);
  const shown = parts.filter((p) => p.value > 0);
  const summary = parts.map((p) => `${p.label} ${p.value} (${total ? Math.round((p.value / total) * 100) : 0}%)`).join(", ");

  if (!total) return <p className="text-sm text-muted-foreground">No claims in this period.</p>;
  return (
    <div className="grid gap-3">
      <div className="flex h-7 w-full gap-0.5" role="img" aria-label={summary}>
        {shown.map((part) => {
          const share = part.value / total;
          const pct = Math.round(share * 100);
          return (
            <div
              key={part.key}
              className="relative flex items-center overflow-visible rounded px-2 text-xs font-medium text-white transition-opacity"
              style={{ width: `${share * 100}%`, background: part.color, opacity: hover && hover !== part.key ? 0.55 : 1 }}
              onPointerEnter={() => setHover(part.key)}
              onPointerLeave={() => setHover(null)}
              title={`${part.label}: ${part.value} (${pct}%)`}
            >
              {/* Printed only where it fits; otherwise the legend, tooltip and accessible name carry it */}
              {share >= 0.12 && <span>{pct}%</span>}
            </div>
          );
        })}
      </div>
      <Legend series={parts} />
    </div>
  );
};

/* ---------------------------- stacked columns ----------------------------- */

export interface ColumnDatum {
  label: string;
  values: Record<string, number>;
}

/**
 * Stacked columns over time (parts of a whole per period). Each column is one
 * hit target: hover or keyboard focus shows every series at that period.
 */
export const StackedColumns = ({ data, series, height = 220 }: { data: ColumnDatum[]; series: Series[]; height?: number }) => {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const totals = data.map((d) => series.reduce((sum, s) => sum + (d.values[s.key] ?? 0), 0));
  const ticks = niceTicks(Math.max(1, ...totals));
  const max = ticks.at(-1)!;

  const width = 640;
  const left = 36;
  const bottom = 24;
  const top = 8;
  const plotH = height - bottom - top;
  const slot = (width - left) / Math.max(1, data.length);
  const barW = Math.min(24, slot * 0.6);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const labelEvery = Math.ceil(data.length / 8);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="group" aria-labelledby={`${id}-title`} onPointerLeave={() => setActive(null)}>
        <title id={`${id}-title`}>Claims per period by status</title>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
              {compact(t)}
            </text>
          </g>
        ))}
        <line x1={left} x2={width} y1={y(0)} y2={y(0)} stroke="var(--chart-axis)" strokeWidth={1} />
        {data.map((d, i) => {
          const x = left + i * slot + (slot - barW) / 2;
          let acc = 0;
          const visible = series.filter((s) => (d.values[s.key] ?? 0) > 0);
          return (
            <g
              key={d.label}
              tabIndex={0}
              role="img"
              aria-label={`${d.label}: ${series.map((s) => `${s.label} ${d.values[s.key] ?? 0}`).join(", ")}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="outline-none"
            >
              {/* Hit target: the whole slot, not just the painted bar */}
              <rect x={left + i * slot} y={top} width={slot} height={plotH} fill={active === i ? "var(--chart-grid)" : "transparent"} opacity={0.5} />
              {visible.map((s, si) => {
                const value = d.values[s.key] ?? 0;
                const h = (value / max) * plotH;
                const yTop = y(acc + value);
                acc += value;
                const isTop = si === visible.length - 1;
                const gap = si > 0 ? 2 : 0; // 2px surface gap between stacked segments
                return isTop ? (
                  <path
                    key={s.key}
                    d={roundedTop(x, yTop, barW, Math.max(0, h - gap), Math.min(4, h - gap))}
                    fill={s.color}
                  />
                ) : (
                  <rect key={s.key} x={x} y={yTop} width={barW} height={Math.max(0, h - gap)} fill={s.color} />
                );
              })}
              {i % labelEvery === 0 && (
                <text x={left + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {active !== null && data[active] && (
        <div
          className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-lg"
          style={{ left: `clamp(0px, ${((left + active * slot + slot / 2) / width) * 100}% - 72px, calc(100% - 9rem))` }}
          role="status"
        >
          <p className="mb-1 text-muted-foreground">{data[active].label}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden />
                {s.label}
              </span>
              <span className="font-semibold tabular-nums">{data[active].values[s.key] ?? 0}</span>
            </p>
          ))}
          <p className="mt-1 flex justify-between border-t border-border pt-1">
            <span className="text-muted-foreground">Total</span>
            <span className="font-semibold tabular-nums">{totals[active]}</span>
          </p>
        </div>
      )}
    </div>
  );
};

/** A bar with a 4px rounded data end and a square base. */
const roundedTop = (x: number, y: number, w: number, h: number, r: number) => {
  const radius = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${y + h}Z`;
};

/** Thin meter for a ratio in a table row: same-hue track, value printed beside it by the caller. */
export const Meter = ({ value, label }: { value: number | null; label: string }) => (
  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-chart-1/20" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}>
    {value !== null && <div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.max(2, value)}%` }} />}
  </div>
);

/** "Show table" switch: every chart's values are reachable without hovering. */
export const ChartOrTable = ({ chart, table }: { chart: ReactNode; table: ReactNode }) => {
  const [asTable, setAsTable] = useState(false);
  return (
    <div className="grid gap-3">
      {asTable ? table : chart}
      <button type="button" onClick={() => setAsTable(!asTable)} className="justify-self-start text-xs text-primary hover:underline" aria-pressed={asTable}>
        {asTable ? "Show chart" : "Show table"}
      </button>
    </div>
  );
};
