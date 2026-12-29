"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useMotionValue, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import prices from "./prices.json";

/* Kept in step with CUT in film.ts, which is not imported here so that three.js loads only when needed. */
const SCENES: { from: number; to: number; center?: boolean; title: string; text: ReactNode }[] = [
  { from: 0, to: 0.22, center: true, title: "The market, one year deep", text: `Every tower is a real closing price, from Apple to Reliance. Data to ${new Date(prices.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.` },
  { from: 0.42, to: 0.55, title: "All of it in one place", text: "US and Indian stocks, live prices, your portfolio and your research." },
  { from: 0.58, to: 0.665, title: "Research that argues with itself", text: "One side makes the case for a stock and another makes the case against. Every number is checked against its source before you read it." },
  { from: 0.7, to: 0.785, title: "Ask the annual report", text: "Upload a filing and ask in plain words. The answer comes with the page it was read from." },
  { from: 0.82, to: 0.9, title: "Practise with live prices", text: "Trade with paper money, test a strategy on past years and see the risk before it is real." },
];

function Caption({ progress, from, to, center, title, text, first }: (typeof SCENES)[number] & { progress: MotionValue<number>; first: boolean }) {
  const fade = 0.022;
  const opacity = useTransform(progress, first ? [to - fade, to] : [from, from + fade, to - fade, to], first ? [1, 0] : [0, 1, 1, 0]);
  const y = useTransform(progress, [from, from + fade, to - fade, to], first ? [0, 0, 0, -30] : [30, 0, 0, -30]);
  return (
    <motion.div
      style={{ opacity, y }}
      className={`absolute inset-x-6 motion-reduce:static motion-reduce:mx-auto motion-reduce:max-w-xl motion-reduce:!transform-none motion-reduce:py-10 motion-reduce:!opacity-100 sm:inset-x-12 lg:inset-x-20 ${center ? "top-[16vh] text-center" : "top-[9vh] lg:top-1/2 lg:right-auto lg:w-[38vw] lg:max-w-xl lg:-translate-y-1/2"}`}
    >
      <h2 className={`font-display text-balance text-4xl leading-[1.08] text-[#f6f1e6] sm:text-6xl ${center ? "lg:text-8xl" : "lg:text-7xl"}`}>{title}</h2>
      <p className={`mt-4 max-w-md text-base text-pretty text-[#d9d4c8] sm:text-lg lg:mt-6 ${center ? "mx-auto" : ""}`}>{text}</p>
    </motion.div>
  );
}

/** A pinned film that plays as the page scrolls. With reduced motion it is one still picture and plain text. */
export default function ProductFilm() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  const progress = useMotionValue(0);

  useEffect(() => {
    const el = canvas.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let film: ReturnType<typeof import("./film").createFilm> | undefined;
    let frame = 0, last = 0, at = 0, speed = 0, slow = 0, gone = false, starting = false;

    const loop = (ms: number) => {
      const dt = Math.min((ms - last) / 1000, 0.05);
      // About 15 slow frames lower the resolution one step. Gaps over 200 ms are a paused tab, not a slow chip.
      slow = ms - last > 28 && ms - last < 200 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 15) { slow = 0; film!.simplify(); }
      last = ms;
      // A critically damped follow, so a jerky mouse wheel still gives a gliding camera.
      const goal = scrollYProgress.get();
      if (Math.abs(goal - at) > 0.25) { at = goal; speed = 0; }
      speed += ((goal - at) * 70 - speed * 16.7) * dt;
      at += speed * dt;
      progress.set(at);
      film!.render(at, ms / 1000);
      frame = requestAnimationFrame(loop);
    };
    const fit = () => {
      film?.resize(el.clientWidth, el.clientHeight);
      if (still) film?.render(0.62, 0);
    };
    const start = async () => {
      starting = true;
      try {
        const [{ createFilm }] = await Promise.all([import("./film"), document.fonts.ready]);
        if (gone) return;
        film = createFilm(el, getComputedStyle(document.body).fontFamily);
        fit();
        film.render(still ? 0.62 : scrollYProgress.get(), 0);
        setReady(true);
        visible.unobserve(el);
        visible.observe(el);
      } catch (error) {
        console.error("The product film is unavailable", error); // the captions still tell the story
      }
    };
    const resizer = new ResizeObserver(fit);
    resizer.observe(el);
    // Load a couple of screens early, then draw only while the film is on screen.
    const approach = new IntersectionObserver(([e]) => { if (e.isIntersecting && !starting) { approach.disconnect(); void start(); } }, { rootMargin: "200% 0px" });
    approach.observe(el);
    const visible = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);
      if (entries[entries.length - 1].isIntersecting && film && !still) { last = performance.now(); frame = requestAnimationFrame(loop); }
    });
    visible.observe(el);
    // Captions must follow the scroll even where the 3D cannot run.
    const plain = scrollYProgress.on("change", (v) => { if (!film) progress.set(v); });

    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      [resizer, approach, visible].forEach((o) => o.disconnect());
      plain();
      film?.dispose();
    };
  }, [progress, scrollYProgress]);

  const end = useTransform(progress, [0.945, 0.985], [0, 1]);
  const endEvents = useTransform(progress, (p) => (p > 0.95 ? "auto" : "none"));

  return (
    <section ref={section} id="hero" aria-label="What Finora does" className="relative h-[900vh] bg-[#060607] motion-reduce:h-auto">
      <div className="sticky top-0 h-screen overflow-hidden motion-reduce:static motion-reduce:h-auto">
        <canvas ref={canvas} aria-hidden className={`absolute inset-0 h-full w-full transition-opacity duration-700 motion-reduce:relative motion-reduce:h-[80vh] ${ready ? "opacity-100" : "opacity-0"}`} />
        <div aria-hidden className="absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-black/75 via-black/35 to-transparent motion-reduce:hidden" />
        {SCENES.map((scene, i) => <Caption key={scene.title} progress={progress} first={i === 0} {...scene} />)}
        <motion.div
          style={{ opacity: end, pointerEvents: endEvents }}
          className="absolute inset-x-6 bottom-[5vh] flex flex-col items-center gap-5 text-center motion-reduce:static motion-reduce:!pointer-events-auto motion-reduce:py-16 motion-reduce:!opacity-100"
        >
          <Link href="/dashboard" className="group inline-flex items-center gap-3 rounded-full bg-[#f6f1e6] px-8 py-4 text-lg font-medium text-black transition-colors hover:bg-[#d8b46a] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d8b46a]">
            Open Finora <ArrowRight aria-hidden className="size-5 transition-transform group-hover:translate-x-1" />
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
