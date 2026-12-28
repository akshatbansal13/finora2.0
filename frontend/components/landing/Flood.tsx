"use client";

import { useRef } from "react";
import Link from "next/link";
import { motion, useScroll, useSpring, useTransform } from "framer-motion";

const LINE = "absolute inset-0 flex flex-col items-center justify-center px-4 pb-[12vh] text-center text-[clamp(3rem,11vw,10rem)] font-semibold leading-[0.98] tracking-[-0.045em]";

/** Colour rises over the last words, which turn white where it passes. */
export default function Flood() {
  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  const progress = useSpring(scrollYProgress, { stiffness: 110, damping: 28 });
  const clipPath = useTransform(progress, (p) => `circle(${Math.min(1, p / 0.75) * 150}% at 50% 125%)`);
  const button = useTransform(progress, [0.62, 0.8], [0, 1]);
  const y = useTransform(progress, [0.62, 0.8], [40, 0]);

  return (
    <section ref={section} className="relative h-[230vh] motion-reduce:h-screen">
      <div className="sticky top-0 h-screen overflow-hidden">
        <h2 className={LINE}>Pick a stock. <span>Read both sides.</span></h2>
        <motion.div aria-hidden style={{ clipPath }} className="absolute inset-0 bg-flood text-white motion-reduce:[clip-path:none]!">
          <p className={`as-h2 ${LINE}`}>Pick a stock. <span>Read both sides.</span></p>
        </motion.div>
        <motion.div style={{ opacity: button, y }} className="absolute inset-x-0 bottom-[16vh] flex justify-center motion-reduce:transform-none! motion-reduce:opacity-100!">
          <Link href="/reports" className="inline-flex min-h-14 items-center rounded-lg bg-flood-action px-8 text-xl font-semibold text-flood-action-ink transition-colors hover:bg-[#2b2724] focus-visible:outline-white">Research a stock</Link>
        </motion.div>
      </div>
    </section>
  );
}
