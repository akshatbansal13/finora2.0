"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform, useVelocity } from "framer-motion";
import prices from "@/components/cinema/prices.json";

const RIBBONS = ([["GOOGL", 3], ["HDFCBANK.NS", 4], ["INFY.NS", 5], ["NVDA", 2], ["AAPL", 1]] as const)
  .map(([ticker, color]) => ({ ticker, color: `var(--c${color})`, d: ribbon(prices.series[ticker]) }));

/** A year of prices as one soft curve across a 1440 by 900 sheet. */
function ribbon(series: number[]) {
  const soft = series.map((_, i) => {
    const near = series.slice(Math.max(0, i - 9), i + 10);
    return near.reduce((sum, v) => sum + v, 0) / near.length;
  });
  const points = Array.from({ length: 13 }, (_, i) => {
    const v = soft[Math.round((i / 12) * (soft.length - 1))];
    return [-90 + (i / 12) * 1620, 470 - (v / soft[0] - 1) * 1150] as const;
  });
  const middles = points.slice(1, -2).map(([x, y], i) => {
    const [nx, ny] = points[i + 2];
    return `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + nx) / 2).toFixed(1)} ${((y + ny) / 2).toFixed(1)}`;
  });
  const [cx, cy] = points[points.length - 2], [ex, ey] = points[points.length - 1];
  return `M${points[0].join(" ")}${middles.join("")}Q${cx} ${cy.toFixed(1)} ${ex} ${ey.toFixed(1)}`;
}

/** A year of five stocks as thick lines that draw themselves. Fills the box it is given. */
export function Ribbons() {
  return (
    <svg aria-hidden viewBox="0 0 1440 900" preserveAspectRatio="none" className="size-full" fill="none" strokeWidth="30">
      {RIBBONS.map((r, i) => (
        <motion.path key={r.ticker} d={r.d} stroke={r.color} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 2.2, delay: 0.15 * i, ease: [0.22, 1, 0.36, 1] }} />
      ))}
    </svg>
  );
}

/** A word that arrives smeared sideways, settles sharp, and smears again while the page is moving fast. */
function Smear({ children }: { children: string }) {
  const blur = useRef<SVGFEGaussianBlurElement>(null);
  const still = useReducedMotion();
  const arrival = useMotionValue(0);
  const speed = useSpring(useVelocity(useScroll().scrollY), { stiffness: 220, damping: 40 });
  const amount = useTransform([arrival, speed], ([a, v]: number[]) => Math.max(a, Math.min(34, Math.abs(v) / 55)));

  useEffect(() => {
    if (still) return;
    const run = animate(arrival, [70, 0], { duration: 1.5, ease: [0.16, 1, 0.3, 1] });
    return () => run.stop();
  }, [arrival, still]);
  useMotionValueEvent(amount, "change", (v) => blur.current?.setAttribute("stdDeviation", still || v < 0.4 ? "0 0" : `${v.toFixed(1)} 0`));

  return (
    <>
      <svg aria-hidden className="absolute size-0"><filter id="smear" x="-40%" width="180%" y="-5%" height="110%"><feGaussianBlur ref={blur} stdDeviation="0 0" /></filter></svg>
      <span className="inline-block [filter:url(#smear)]">{children}</span>
    </>
  );
}

/** The opening of the dark home page. */
export default function Poster() {
  return (
    <div className="relative hidden overflow-hidden px-4 pb-14 text-foreground sm:px-8 lg:min-h-[calc(100svh-4.75rem)] lg:pb-8 dark:block lg:dark:flex lg:dark:flex-col">
      {/* On phones the ribbons stay behind the heading; on wide screens they fill the poster down to the words. */}
      <div className="relative mt-16 lg:static lg:mt-4">
        <div aria-hidden className="absolute -inset-x-4 -inset-y-10 sm:-inset-x-8 lg:inset-x-0 lg:bottom-56 lg:top-0">
          <Ribbons />
        </div>
        <h1 className="relative text-[clamp(3.25rem,14.2vw,13.5rem)] leading-[0.86] lg:text-[clamp(6rem,min(13.4vw,22vh),15rem)]">
          <span className="block">Every claim </span>
          <span className="block lg:pl-[calc(12.5vw-2rem)]">shows its </span>
          <span className="block text-right"><Smear>source</Smear></span>
        </h1>
      </div>
      <div className="relative mt-20 lg:mt-auto lg:pt-10">
        <p className="max-w-[21em] text-[1.625rem] leading-[1.2] tracking-[-0.02em] lg:text-[clamp(1.5rem,1.9vw,2.25rem)]">Finora researches a stock, argues both sides and numbers the source of each claim.</p>
        <Link href="/reports" className="mt-6 inline-flex h-14 items-center bg-foreground px-7 text-2xl tracking-[-0.02em] text-background transition-colors duration-300 hover:bg-brand hover:text-brand-ink">Research a stock</Link>
      </div>
    </div>
  );
}
