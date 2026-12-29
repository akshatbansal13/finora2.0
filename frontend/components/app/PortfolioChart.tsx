"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Point, type Span } from "@/lib/api";
import { day, money, signedMoney, signedPercent, time, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Problem, Skeleton } from "./ui";

const SPANS: [Span, string, string, number][] = [["1d", "1D", "in the last day", 1], ["1w", "1W", "in the last week", 7], ["1m", "1M", "in the last month", 30], ["3m", "3M", "in the last 3 months", 91], ["1y", "1Y", "in the last year", 365], ["all", "All", "", Infinity]];
const AXIS = 84; // width of the price scale
const tick = { fontSize: 13, fill: "var(--muted)" };

/** The price on the scale at the right, as a filled tag. */
function Tag({ viewBox, text, color }: { viewBox?: { x: number; y: number; width: number }; text: string; color: string }) {
  if (!viewBox) return null;
  const x = viewBox.x + viewBox.width;
  return (
    <g>
      <rect x={x} y={viewBox.y - 12} width={AXIS} height={24} rx={3} fill={color} />
      <text x={x + 7} y={viewBox.y + 4.5} fontSize={13} fontWeight={650} fill="var(--background)">{text}</text>
    </g>
  );
}

/** Portfolio value the way a trading platform draws it: a range to pick, a scale on the right, and a crosshair. */
export default function PortfolioChart({ id, value }: { id: number; value: number | undefined }) {
  const [span, setSpan] = useState<Span>("1m");
  const [loaded, setLoaded] = useState<{ span: Span; points: Point[]; error: string; now: string } | null>(null);
  const [opened, setOpened] = useState(value);
  if (opened === undefined && value !== undefined) setOpened(value); // the line animates in at this value, not at every live one
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    let current = true;
    void api.portfolio.history(id, span).then((res) => {
      if (current) setLoaded({ span, points: res.success ? res.data : [], error: res.success ? "" : res.message, now: new Date().toISOString() });
    });
    return () => { current = false; };
  }, [id, span]);

  // The place in the list is the x value, so nights and weekends leave no gaps.
  // The line ends at the live value, so it always agrees with the figure above it.
  const points = (loaded?.points.length && value !== undefined ? [...loaded.points, { date: loaded.now, value }] : []).map((p, i) => ({ ...p, i }));
  const first = points[0], last = points[points.length - 1];
  const shown = (at !== null && points[at]) || last;
  const change = shown ? shown.value - first.value : 0;
  const color = last && last.value < first.value ? "var(--down)" : "var(--up)";
  const values = points.map((p) => p.value);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = (high - low) * 0.12 || high * 0.005 || 1;
  const steps = Array.from({ length: 5 }, (_, i) => low - pad + ((high - low + 2 * pad) * i) / 4);
  const digits = high - low + 2 * pad < 20 ? 2 : 0;
  const scale = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
  const [, , during, days] = SPANS.find(([s]) => s === loaded?.span) ?? SPANS[0];
  const age = first ? (Date.parse(last.date) - Date.parse(first.date)) / 86_400_000 : 0;
  const period = age < days * 0.9 ? "since you started" : during; // a new portfolio is younger than the range
  const oneDay = first && age < 1.5;
  const below = (i: number) => {
    const p = points[i];
    if (!p) return "";
    return oneDay ? time(p.date) : new Date(p.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(span === "all" || span === "1y" ? { year: "2-digit" } : {}) });
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-h-14 tabular-nums">
          {shown && (
            <>
              <p className="text-2xl font-semibold tracking-tight">{money(shown.value)} <span className={cn("ml-2 text-lg", tone(change))}>{signedMoney(change)} ({signedPercent(first.value ? (change / first.value) * 100 : 0)})</span></p>
              <p className="text-muted">{at === null ? period : `${day(shown.date)}${shown.date.length > 10 ? `, ${time(shown.date)}` : ", at the close"}`}</p>
            </>
          )}
        </div>
        <div role="group" aria-label="Time range" className="flex rounded-lg bg-surface p-1">
          {SPANS.map(([s, name]) => <button key={s} type="button" aria-pressed={s === span} onClick={() => { setSpan(s); setAt(null); }} className={cn("min-h-10 min-w-11 rounded-md px-2.5 font-medium transition-colors", s === span ? "bg-foreground text-background" : "text-muted hover:text-foreground")}>{name}</button>)}
        </div>
      </div>
      <Problem>{loaded?.error}</Problem>
      {!loaded || value === undefined ? <Skeleton className="h-80 sm:h-[26rem]" /> : points.length > 1 && (
        <div role="group" aria-label="Portfolio value" className={cn("h-80 transition-opacity sm:h-[26rem]", loaded.span !== span && "opacity-40")}>
          <ResponsiveContainer key={loaded.span} width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 12, right: 0, left: 0, bottom: 0 }} onMouseMove={(e) => setAt(e.isTooltipActive ? Number(e.activeTooltipIndex) : null)} onMouseLeave={() => setAt(null)}>
              <defs>
                <linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={0.28} /><stop offset="1" stopColor={color} stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid stroke="var(--line)" strokeOpacity={0.6} />
              <XAxis dataKey="i" type="number" domain={[0, points.length - 1]} tickCount={7} allowDecimals={false} tick={tick} tickLine={false} axisLine={{ stroke: "var(--line)" }} tickFormatter={below} minTickGap={40} tickMargin={10} />
              <YAxis orientation="right" domain={[steps[0], steps[4]]} ticks={steps} tick={tick} tickLine={false} axisLine={{ stroke: "var(--line)" }} width={AXIS} tickFormatter={scale} />
              <Tooltip content={() => null} cursor={{ stroke: "var(--muted)", strokeDasharray: "4 4" }} isAnimationActive={false} />
              <ReferenceLine y={first.value} stroke="var(--muted)" strokeDasharray="2 5" />
              <Area type="linear" dataKey="value" stroke={color} strokeWidth={2} strokeLinejoin="round" fill="url(#under)" isAnimationActive={value === opened} animationDuration={600} activeDot={{ r: 5, fill: color, stroke: "var(--background)", strokeWidth: 2 }} />
              <ReferenceLine y={last.value} stroke={color} strokeDasharray="4 4" label={<Tag text={scale(last.value)} color={color} />} />
              {at !== null && <ReferenceLine y={shown.value} stroke="var(--muted)" strokeDasharray="4 4" label={<Tag text={scale(shown.value)} color="var(--foreground)" />} />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
