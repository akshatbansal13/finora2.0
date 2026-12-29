"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "@/lib/format";
import type { Point } from "@/lib/api";

const tick = { fontSize: 13, fill: "var(--muted)" };

/** A value over time. Move along it, or focus it and use the arrow keys, to read each point. */
export default function ValueChart({ data, name, className = "h-72", bold = false }: { data: Point[]; name: string; className?: string; bold?: boolean }) {
  if (data.length < 2) return <p className={`flex items-center text-base text-muted ${className}`}>There is not enough history to draw yet.</p>;
  const values = data.map((d) => d.value);
  const low = Math.min(...values), high = Math.max(...values);
  // A flat line sits in the middle of a 2% band, so the scale still has distinct steps.
  const pad = (high - low) * 0.08 || high * 0.01 || 1;
  const step = (high - low + 2 * pad) / 4;
  const axis = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: step < 1 ? 2 : 0 });
  return (
    <div className={className} role="group" aria-label={name}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="date" tick={tick} tickLine={false} axisLine={false} minTickGap={48} tickMargin={10} />
          <YAxis domain={[low - pad, high + pad]} tick={tick} tickLine={false} axisLine={false} width={76} tickFormatter={axis} />
          <Tooltip
            formatter={(v) => [money(Number(v)), name]}
            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, fontSize: 15 }}
            labelStyle={{ color: "var(--muted)" }}
            itemStyle={{ color: "var(--foreground)", fontWeight: 600 }}
          />
          <Area type="linear" dataKey="value" stroke="var(--brand)" strokeWidth={bold ? 5 : 2} strokeLinecap="round" strokeLinejoin="round" fill="var(--brand)" fillOpacity={0.1} animationDuration={900} animationEasing="ease-out" activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
