"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

interface Point { open: number; high: number; low: number; close: number }
interface Props {
  /** What the chart shows, for people who cannot see it. */
  label: string;
  labels: string[];
  series: { name: string; values: number[] }[];
  /** Draws candles instead of the first line. */
  candles?: Point[];
  format: (value: number) => string;
  height?: number;
}

const COLORS = ["var(--chart-1)", "var(--chart-2)"];
const TOP = 8, BOTTOM = 24;

function steps(low: number, high: number) {
  const raw = (high - low) / 4 || 1;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => s >= raw)!;
  const list = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) list.push(v);
  return list;
}

/** Line or candle chart with a crosshair. Reads out values on hover, touch and arrow keys. */
export default function Chart({ label, labels, series, candles, format, height = 280 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const count = labels.length;
  const axis = 72, right = width - axis;
  const { low, high } = useMemo(() => {
    const all = candles ? candles.flatMap((c) => [c.low, c.high]) : series.flatMap((s) => s.values);
    const min = Math.min(...all), max = Math.max(...all), pad = (max - min) * 0.06 || Math.abs(max) * 0.01 || 1;
    return { low: min - pad, high: max + pad };
  }, [candles, series]);

  if (count < 2) return <div className="flex items-center justify-center text-sm text-muted-foreground" style={{ height }}>Not enough data for a chart yet.</div>;

  const slot = right / count;
  const x = (i: number) => (i + 0.5) * slot;
  const y = (v: number) => TOP + ((high - v) / (high - low)) * (height - TOP - BOTTOM);
  const at = Math.min(picked ?? count - 1, count - 1);
  const move = (e: PointerEvent) => setPicked(Math.max(0, Math.min(count - 1, Math.floor((e.clientX - box.current!.getBoundingClientRect().left) / slot))));
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) { e.preventDefault(); setPicked(Math.max(0, Math.min(count - 1, at + by))); }
  };
  const marks = Math.max(2, Math.min(6, Math.floor(right / 110)));

  return (
    <figure>
      <div className="mb-2 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums" aria-live={picked === null ? undefined : "polite"}>
        <span className="text-muted-foreground">{labels[at]}</span>
        {candles ? (["open", "high", "low", "close"] as const).map((k) => <span key={k}><span className="text-muted-foreground capitalize">{k}</span> {format(candles[at][k])}</span>)
          : series.map((s, i) => (
            <span key={s.name} className="flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: COLORS[i] }} />
              {series.length > 1 && <span className="text-muted-foreground">{s.name}</span>} {format(s.values[at])}
            </span>
          ))}
      </div>
      <div ref={box} style={{ height }}>
        {width > 0 && (
          <svg
            width={width} height={height} role="img" aria-label={`${label}. From ${format(series[0].values[0])} on ${labels[0]} to ${format(series[0].values[count - 1])} on ${labels[count - 1]}.`}
            tabIndex={0} onKeyDown={keys} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setPicked(null)} className="block touch-pan-y select-none"
          >
            {steps(low, high).map((v) => (
              <g key={v}>
                <line x1={0} x2={right} y1={y(v)} y2={y(v)} stroke="var(--border)" />
                <text x={right + 8} y={y(v) + 4} className="fill-muted-foreground text-[11px] tabular-nums">{format(v)}</text>
              </g>
            ))}
            {Array.from({ length: marks }, (_, i) => Math.round(((i + 0.5) / marks) * (count - 1))).filter((v, i, all) => all.indexOf(v) === i).map((i) => (
              <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[11px]">{labels[i]}</text>
            ))}
            {candles ? candles.map((c, i) => {
              const up = c.close >= c.open, color = up ? "var(--up)" : "var(--down)", w = Math.max(1, Math.min(12, slot * 0.65));
              const top = y(Math.max(c.open, c.close));
              return (
                <g key={i} stroke={color}>
                  <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} />
                  {/* Rising candles are hollow, so direction does not depend on telling red from green. */}
                  <rect x={x(i) - w / 2} width={w} y={top} height={Math.max(1, y(Math.min(c.open, c.close)) - top)} fill={up ? "var(--card)" : color} />
                </g>
              );
            }) : [...series].map((s, i) => (
              <polyline key={s.name} points={s.values.map((v, j) => `${x(j).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" />
            ))}
            {picked !== null && (
              <g pointerEvents="none">
                <line x1={x(at)} x2={x(at)} y1={TOP} y2={height - BOTTOM} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
                {!candles && series.map((s, i) => <circle key={s.name} cx={x(at)} cy={y(s.values[at])} r={4} fill={COLORS[i]} stroke="var(--card)" strokeWidth={2} />)}
              </g>
            )}
          </svg>
        )}
      </div>
    </figure>
  );
}

/** Shares of a whole, as one labelled bar per item. */
export function Shares({ items, className }: { items: { name: string; share: number; before?: number }[]; className?: string }) {
  const most = Math.max(...items.flatMap((i) => [i.share, i.before ?? 0]), 0.01);
  return (
    <ul className={cn("space-y-3", className)}>
      {items.map((item) => (
        <li key={item.name} className="text-sm">
          <div className="mb-1 flex justify-between gap-3">
            <span className="truncate font-medium">{item.name}</span>
            <span className="tabular-nums">{item.before !== undefined && <span className="text-muted-foreground">{(item.before * 100).toFixed(1)}% to </span>}{(item.share * 100).toFixed(1)}%</span>
          </div>
          {item.before !== undefined && <div className="mb-0.5 h-1.5 rounded-r bg-muted-foreground/50" style={{ width: `${(item.before / most) * 100}%` }} />}
          <div className="h-1.5 rounded-r bg-chart-1" style={{ width: `${(item.share / most) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}
