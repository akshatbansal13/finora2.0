"use client";

import { useMemo, useRef, useState } from "react";
import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import { day, STOCKS, useYear, type Point } from "./year";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;

export const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;

/** Everything the chart needs to place a set of prices. */
function layOut(prices: Point[][]) {
  const start = Math.min(...prices.map((s) => s[0].time)), end = Math.max(...prices.map((s) => s[s.length - 1].time));
  const lines = prices.map((s) => s.map((p) => ({ ...p, x: ((p.time - start) / (end - start)) * 100, change: (p.close / s[0].close - 1) * 100 })));
  const changes = lines.flatMap((l) => l.map((p) => p.change));
  const min = Math.min(...changes), max = Math.max(...changes);
  const step = [20, 50, 100, 200].find((s) => (max - min) / s <= 7) ?? 500;
  const low = Math.floor(min / step) * step, high = Math.ceil(max / step) * step;

  const months: { x: number; name: string }[] = [];
  const first = new Date(start);
  for (let m = 1; ; m++) {
    const time = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + m, 1);
    if (time > end) break;
    months.push({ x: ((time - start) / (end - start)) * 100, name: new Date(time).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) });
  }
  return { start, end, lines, months, ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => high - i * step), yOf: (v: number) => ((high - v) / (high - low)) * 100 };
}

/** A year of eight stocks from the same starting line, up to today. The lines are drawn as the page scrolls. */
export default function Prices() {
  const plot = useRef<HTMLDivElement>(null);
  const { prices, offline } = useYear();
  const [picked, setPicked] = useState(0);
  const [pointer, setPointer] = useState<number | null>(null);
  const { scrollYProgress } = useScroll({ target: plot, offset: ["start 0.9", "start 0.6"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 90, damping: 26 });
  const clipPath = useTransform(smooth, (p) => `inset(-10px ${(1 - p) * 100}% -10px 0)`);

  const { start, end, lines, months, ticks, yOf } = useMemo(() => layOut(prices), [prices]);
  const path = (line: (typeof lines)[number]) => line.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${yOf(p.change).toFixed(2)}`).join("");

  const [name, , currency] = STOCKS[picked];
  const line = lines[picked];
  const last = line[line.length - 1];
  const at = pointer === null ? last : line.reduce((best, p) => (Math.abs(p.x - pointer) < Math.abs(best.x - pointer) ? p : best));
  const listed = line[0].time - start > 14 * DAY ? line[0].time : null; // joined the market part-way through the year

  return (
    <section className="bg-surface py-24 sm:py-36">
      <div className="mx-auto max-w-[76rem] px-4 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <h2 className="max-w-xl text-4xl font-semibold leading-[1.05] sm:text-6xl">Market at a glance</h2>
          <div aria-live="polite" className="tabular-nums sm:text-right">
            <p className="text-lg text-muted">{name}, {at.close.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency })}</p>
            <p className="text-5xl font-semibold tracking-tight sm:text-6xl">{signed(at.change)}</p>
            <p className="mt-1 text-muted">{pointer !== null ? day(at.time) : listed ? `Since it listed on ${day(listed)}` : "Over 12 months"}</p>
          </div>
        </div>
        <div role="group" aria-label="Stock" className="mt-10 flex flex-wrap gap-2">
          {STOCKS.map(([label], n) => (
            <button key={label} type="button" aria-pressed={n === picked} onClick={() => setPicked(n)} className={cn("btn-quiet", n === picked && "bg-brand text-brand-ink hover:bg-brand")}>{label}</button>
          ))}
        </div>
        <div className="mt-10 grid grid-cols-[3.25rem_1fr]">
          <div aria-hidden className="relative text-sm tabular-nums text-muted">
            {ticks.map((t) => <span key={t} className="absolute -translate-y-1/2" style={{ top: `${yOf(t)}%` }}>{t > 0 && "+"}{t}%</span>)}
          </div>
          <div
            ref={plot}
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPointer(((e.clientX - r.left) / r.width) * 100); }}
            onPointerLeave={() => setPointer(null)}
            className="relative h-80 sm:h-[30rem]"
          >
            {ticks.map((t) => <div key={t} aria-hidden className={cn("absolute inset-x-0 h-px", t === 0 ? "bg-muted" : "bg-line")} style={{ top: `${yOf(t)}%` }} />)}
            <motion.svg role="img" aria-label={`${name} changed ${signed(last.change)} between ${day(line[0].time)} and ${day(last.time)}`} style={{ clipPath }} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible motion-reduce:[clip-path:none]!">
              {lines.map((l, n) => n !== picked && <path key={n} d={path(l)} fill="none" stroke="var(--rest)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
              <path d={path(line)} fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </motion.svg>
            {pointer !== null && (
              <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-muted" style={{ left: `${at.x}%` }}>
                <div className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-2 ring-surface" style={{ top: `${yOf(at.change)}%` }} />
              </div>
            )}
          </div>
          <div aria-hidden className="relative col-start-2 mt-3 h-5 text-sm text-muted">
            {months.map((m, i) => m.x < 98 && <span key={m.x} className={cn("absolute", i % 3 && "hidden sm:inline")} style={{ left: `${m.x}%` }}>{m.name}</span>)}
          </div>
        </div>
        <p className="mt-6 text-muted">{offline ? `Change in price over the 12 months to ${day(end)}. Live prices are not available right now.` : "Change in price over the 12 months."}</p>
      </div>
    </section>
  );
}
