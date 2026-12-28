"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

const FOR: [string, number[]][] = [
  ["Profitability improved, with net income up 31.3% to $133.75B and net margin reaching 40.3%.", [2, 3]],
  ["Debt is low and falling, with total debt down 6.2% to $56.83B and debt-to-equity at 0.13x.", [4, 5]],
  ["The valuation is not demanding, with a trailing P/E of 24.4 and forward P/E of 19.2.", [6, 7]],
];
const AGAINST: [string, number[]][] = [
  ["Free cash flow fell 6.5% to $66.99B, meaning the company generated less cash than the year before despite higher profits.", [8]],
  ["Cash balances dropped 18.9% to $76.65B, reducing the financial cushion.", [9]],
  ["The stock has fallen 5.9% over one month and 9.4% over three months, and sits 15.9% below its one-year high.", [10, 11, 12]],
];

function Marks({ sources, lit }: { sources: number[]; lit: boolean }) {
  return <span className="whitespace-nowrap">{sources.map((n) => (
    <span key={n} style={{ transitionDelay: lit ? `${n * 70}ms` : "0ms" }} className={cn("ml-[0.3em] inline-block min-w-[1.5em] rounded-[0.25em] px-[0.3em] text-center text-[0.78em] font-semibold transition-colors duration-500 motion-reduce:bg-brand motion-reduce:text-brand-ink", lit ? "bg-brand text-brand-ink" : "bg-raised")}>{n}</span>
  ))}</span>;
}

/** Starts inside one figure and pulls back until the whole report is in view. */
export default function ZoomOut() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const figure = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ x: 0, y: 0, dx: 0, dy: 0, zoom: 6 });
  const [lit, setLit] = useState(false);

  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 110, damping: 26 });
  useMotionValueEvent(smooth, "change", (p) => setLit(p > 0.62));

  // Offsets ignore transforms, so measuring is safe at any point of the zoom.
  useEffect(() => {
    const measure = () => {
      const s = stage.current, paper = sheet.current, f = figure.current;
      if (!s || !paper || !f) return; // a last call can arrive while the page is being left
      setBox({
        x: f.offsetLeft + f.offsetWidth / 2 - paper.offsetWidth / 2,
        y: f.offsetTop + f.offsetHeight / 2 - paper.offsetHeight / 2,
        dx: s.clientWidth / 2 - (paper.offsetLeft + paper.offsetWidth / 2),
        dy: s.clientHeight / 2 - (paper.offsetTop + paper.offsetHeight / 2),
        zoom: (s.clientWidth * 0.62) / f.offsetWidth,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage.current!);
    observer.observe(sheet.current!);
    return () => observer.disconnect();
  }, []);

  // Equal scrolling gives an equal ratio of zoom, which the eye reads as a steady pull back.
  const scale = useTransform(smooth, (p) => box.zoom ** (1 - Math.min(p / 0.65, 1)));
  const near = useTransform(scale, (s) => (box.zoom > 1 ? (s - 1) / (box.zoom - 1) : 0));
  const x = useTransform(near, (k) => k * (box.dx - box.x * box.zoom));
  const y = useTransform(near, (k) => k * (box.dy - box.y * box.zoom));
  const words = useTransform(smooth, [0.5, 0.68], [0, 1]);
  const rise = useTransform(smooth, [0.5, 0.68], [30, 0]);

  return (
    <section ref={section} aria-labelledby="sourced" className="relative h-[320vh] motion-reduce:h-auto">
      <div ref={stage} className="sticky top-0 flex h-screen flex-col items-center justify-center gap-7 overflow-hidden px-5 motion-reduce:static motion-reduce:h-auto motion-reduce:py-24 lg:flex-row lg:gap-16 lg:px-12">
        <motion.div style={{ opacity: words, y: rise }} className="w-full max-w-xl motion-reduce:transform-none! motion-reduce:opacity-100! lg:w-[23rem] lg:shrink-0">
          <h2 id="sourced" className="text-3xl font-semibold leading-[1.05] sm:text-5xl">Each figure has a numbered source</h2>
          <p className="mt-4 text-lg leading-relaxed text-muted lg:mt-6">Because “trust me” is not a source. Each claim points to the figure or filing behind it.</p>
        </motion.div>
        <motion.div
          ref={sheet}
          style={{ x, y, scale }}
          className="relative w-full max-w-[44em] rounded-[0.6em] bg-surface px-[1.6em] py-[1.8em] text-[clamp(0.72rem,1.85vh,1.1rem)] leading-normal motion-reduce:transform-none! sm:px-[2.6em] sm:py-[2.4em]"
        >
          <p className="text-[1.9em] font-semibold leading-tight tracking-tight">Microsoft Corporation (MSFT)</p>
          <p className="mt-[0.4em]"><b className="font-semibold">Buy</b> with 78% confidence</p>
          <p className="mb-[0.5em] mt-[1.4em] text-[1.3em] font-semibold">The case for</p>
          <ul className="space-y-[0.5em]">
            <li>Revenue grew strongly, rising 17.8% from FY2025 to FY2026 to reach <span ref={figure} className="whitespace-nowrap font-semibold">$331.84B.</span><Marks sources={[1]} lit={lit} /></li>
            {FOR.map(([text, sources], i) => <li key={text} className={i ? "max-sm:hidden" : ""}>{text}<Marks sources={sources} lit={lit} /></li>)}
          </ul>
          <p className="mb-[0.5em] mt-[1.4em] text-[1.3em] font-semibold">The case against</p>
          <ul className="space-y-[0.5em]">
            {AGAINST.map(([text, sources], i) => <li key={text} className={i > 1 ? "max-sm:hidden" : ""}>{text}<Marks sources={sources} lit={lit} /></li>)}
          </ul>
        </motion.div>
      </div>
    </section>
  );
}
