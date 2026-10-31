import { useEffect, useRef } from "react";

type MusicLevels = { charts?: readonly { levelConstant?: unknown }[] };
type Bounds = { min: number; max: number };
const chartLevel = (value: unknown) => {
  const level = Number.parseFloat(String(value));
  return Number.isFinite(level) ? Number(level.toFixed(2)) : NaN;
};

export function difficultyBounds(items: readonly MusicLevels[]): Bounds {
  let min = Infinity, max = -Infinity;
  for (const item of items) for (const chart of item.charts ?? []) {
    const level = chartLevel(chart.levelConstant);
    if (Number.isFinite(level)) { min = Math.min(min, level); max = Math.max(max, level); }
  }
  if (!Number.isFinite(min)) return { min: 0, max: 20 };
  const lower = Math.floor(min * 10), upper = Math.max(Math.ceil(max * 10), lower + 1);
  return { min: lower / 10, max: upper / 10 };
}

export function matchesDifficultyRange(item: MusicLevels, min: number | null, max: number | null): boolean {
  if (min === null || max === null) return true;
  return (item.charts ?? []).some(chart => {
    const level = chartLevel(chart.levelConstant);
    return Number.isFinite(level) && level >= min && level <= max;
  });
}

// Restored from the pre-score music page; shares the existing filter/slider styles.
export function DifficultyRangeFilter({ open, onOpenChange, bounds, minValue, maxValue, onChange, onClear }: {
  open: boolean;
  onOpenChange(id: string | null): void;
  bounds: Bounds;
  minValue: number | null;
  maxValue: number | null;
  onChange(min: number, max: number): void;
  onClear(): void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const lower = minValue ?? bounds.min, upper = maxValue ?? bounds.max;
  const span = Math.max(bounds.max - bounds.min, .1);
  const left = (lower - bounds.min) / span * 100, right = 100 - (upper - bounds.min) / span * 100;
  const active = minValue !== null || maxValue !== null;
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!host.current?.contains(event.target as Node)) onOpenChange(null); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onOpenChange(null); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); };
  }, [onOpenChange]);
  return <div className="filter-control difficulty-filter" ref={host}>
    <button type="button" className={open ? "filter-trigger open" : "filter-trigger"} aria-haspopup="dialog" aria-expanded={open}
      onMouseDown={event => { event.preventDefault(); event.stopPropagation(); onOpenChange(open ? null : "difficulty"); }}
      onClick={event => { if (event.detail === 0) onOpenChange(open ? null : "difficulty"); }}>
      <span>{active ? `${lower.toFixed(1)}–${upper.toFixed(1)}` : "全部难度"}</span><span className="filter-caret" aria-hidden="true"/>
    </button>
    {open && <div className="filter-popover difficulty-popover" role="dialog" aria-label="难度区间筛选" onMouseDown={event => event.stopPropagation()}>
      <div className="filter-popover-head"><span>谱面定数区间</span><button type="button" onClick={onClear} disabled={!active}>清除</button></div>
      <div className="difficulty-range"><div className="difficulty-range-track">
        <i style={{ left: `${left}%`, right: `${right}%` }}/>
        <input aria-label="最低定数" type="range" min={bounds.min} max={bounds.max} step="0.1" value={lower} onChange={event => onChange(Math.min(Number(event.target.value), upper), upper)}/>
        <input aria-label="最高定数" type="range" min={bounds.min} max={bounds.max} step="0.1" value={upper} onChange={event => onChange(lower, Math.max(Number(event.target.value), lower))}/>
      </div><div className="difficulty-range-values"><output>{lower.toFixed(1)}</output><span>至</span><output>{upper.toFixed(1)}</output></div></div>
    </div>}
  </div>;
}
