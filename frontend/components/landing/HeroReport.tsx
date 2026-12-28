"use client";

import { useRef, useState } from "react";
import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

const YEARS = ["FY2023", "FY2024", "FY2025", "FY2026"];
const billions = (v: number) => `$${v.toFixed(2)}B`;
const percent = (v: number) => `${v.toFixed(1)}%`;

/* Copied from report 1, written by Finora on 28 December 2026. */
const CLAIMS = [
  { side: "for", name: "Revenue", source: 1, text: "Revenue rose 17.8% to $331.84B.", values: [211.91, 245.12, 281.72, 331.84], format: billions },
  { side: "for", name: "Net income", source: 2, text: "Net income rose 31.3% to $133.75B.", values: [72.36, 88.14, 101.83, 133.75], format: billions },
  { side: "for", name: "Net margin", source: 3, text: "Net margin reached 40.3%.", values: [34.1, 36.0, 36.1, 40.3], format: percent },
  { side: "for", name: "Total debt", source: 4, text: "Total debt fell 6.2% to $56.83B.", values: [59.97, 67.13, 60.59, 56.83], format: billions },
  { side: "against", name: "Free cash flow", source: 8, text: "Free cash flow fell 6.5% to $66.99B.", values: [59.48, 74.07, 71.61, 66.99], format: billions },
  { side: "against", name: "Cash", source: 9, text: "Cash fell 18.9% to $76.65B.", values: [111.26, 75.53, 94.56, 76.65], format: billions },
];

/** A real report that swings upright as it scrolls into view. Pick a claim to see the figures behind it. */
export default function HeroReport() {
  const frame = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);
  const { scrollYProgress } = useScroll({ target: frame, offset: ["start end", "start 0.2"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 140, damping: 28 });
  const rotateX = useTransform(smooth, [0.15, 1], [42, 0]);
  const scale = useTransform(smooth, [0.15, 1], [0.9, 1]);
  const claim = CLAIMS[picked];
  const top = Math.max(...claim.values);

  return (
    <div ref={frame} className="[perspective:1400px]">
      <motion.section
        aria-label="Sample report on Microsoft"
        style={{ rotateX, scale }}
        className="grid origin-top overflow-hidden rounded-3xl bg-surface shadow-[0_40px_90px_-30px_rgb(43_27_20/0.55)] motion-reduce:transform-none! lg:grid-cols-[21rem_1fr]"
      >
        <div className="bg-[#2b1b14] p-6 text-on-deep dark:bg-raised sm:p-8">
          <h2 className="text-3xl font-semibold">Microsoft</h2>
          <p className="mt-1 text-lg text-on-deep-muted">Buy, 78% confidence</p>
          <div className="mt-7 grid grid-cols-2 gap-6 lg:grid-cols-1">
            {(["for", "against"] as const).map((side) => (
              <div key={side} role="group" aria-label={`The case ${side}`}>
                <p className="mb-1.5 text-on-deep-muted">The case {side}</p>
                {CLAIMS.map((c, i) => c.side === side && (
                  <button key={c.name} type="button" aria-pressed={i === picked} onClick={() => setPicked(i)} className="relative -mx-3 flex min-h-11 w-[calc(100%+1.5rem)] items-center rounded-lg px-3 text-left text-lg font-medium focus-visible:outline-white">
                    {i === picked && <motion.span layoutId="claim" transition={{ type: "spring", stiffness: 420, damping: 38 }} className="absolute inset-0 rounded-lg bg-brand" />}
                    <span className={cn("relative transition-colors", i === picked && "text-brand-ink")}>{c.name}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div aria-live="polite" className="flex min-w-0 flex-col p-6 sm:p-10">
          <p className="min-h-[2.4em] text-2xl font-semibold leading-tight tracking-tight sm:min-h-0 sm:text-4xl">{claim.text}</p>
          <div className="mt-8 grid h-64 grid-cols-4 gap-2 sm:h-80 sm:gap-6">
            {claim.values.map((v, i) => (
              <div key={YEARS[i]} className="flex h-full flex-col items-center justify-end">
                <p className={cn("mb-2 text-sm tabular-nums sm:text-lg", i === 3 ? "font-semibold" : "text-muted")}>{claim.format(v)}</p>
                <motion.div initial={false} animate={{ height: `${(v / top) * 76}%` }} transition={{ type: "spring", stiffness: 170, damping: 24, delay: i * 0.035 }} className={cn("w-full max-w-20 rounded-t", i === 3 ? "bg-brand" : "bg-rest")} />
                <p className="mt-2 text-sm text-muted sm:text-base">{YEARS[i]}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-muted">Source {claim.source} in the report. Sample from 28 December 2026.</p>
        </div>
      </motion.section>
    </div>
  );
}
