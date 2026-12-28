"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useMotionValueEvent, useScroll, useTransform } from "framer-motion";

/** Scrolling past TRIGGER releases the charge; it then plays through to END at its own pace. */
const TRIGGER = 0.775;
const IMPACT = 0.86;
const END = 0.995;

const SEEN = "finora.intro";

/** Shows the opening again. It otherwise plays once per visitor. */
export function ReplayIntro({ className }: { className?: string }) {
  const replay = () => {
    try { localStorage.removeItem(SEEN); } catch {}
    document.documentElement.dataset.intro = "replay"; // so the jump to the top does not count as watching it
    scrollTo({ top: 0, behavior: "instant" });
    location.replace("/");
  };
  return <button type="button" onClick={replay} className={`cursor-pointer ${className}`}>Replay the intro</button>;
}

/** Pinned, scroll-driven opening. With reduced motion or no WebGL only the title screen shows. */
export default function HomeIntro() {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleRef = useRef<HTMLParagraphElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });
  const progress = useMotionValue(0);

  useMotionValueEvent(scrollYProgress, "change", (p) => {
    if (p < 0.99 || document.documentElement.dataset.intro) return;
    try { localStorage.setItem(SEEN, "seen"); } catch {}
  });

  // Hidden only on the next visit, because removing it now would make the page jump.
  useEffect(() => () => {
    try { if (localStorage.getItem(SEEN)) document.documentElement.dataset.intro = "seen"; } catch {}
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const title = titleRef.current;
    if (!canvas || !title || document.documentElement.dataset.intro || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cancelled = false;
    let cleanup = () => {};

    (async () => {
      const font = getComputedStyle(canvas).fontFamily;
      const titleStyle = getComputedStyle(title);
      const { createIntroScene, loadNotes } = await import("./scene");
      const [notes] = await Promise.all([
        loadNotes(),
        // the coin is lettered, and the title traced, on a canvas
        document.fonts.load(`800 82px ${font}`),
        document.fonts.load(`${titleStyle.fontWeight} 82px ${titleStyle.fontFamily}`),
      ]);
      if (cancelled) return;

      const scene = createIntroScene(canvas, title, notes, font);
      const compileRest = await scene.warm();
      if (cancelled) return scene.dispose();
      const fit = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
      const resizer = new ResizeObserver(fit);
      resizer.observe(canvas);

      // critically damped follow, so the picture glides however jerky the wheel is
      let at = scrollYProgress.get();
      let speed = 0;
      let last = 0;
      const advance = (dt: number) => {
        const scroll = scene.arrived() ? scrollYProgress.get() : 0; // he walks on before anything else happens
        const goal = scroll > TRIGGER ? END : scroll;
        speed += ((goal - at) * 60 - speed * 15.5) * dt;
        if (at >= TRIGGER - 0.005 && speed > 0) speed = Math.min(speed, at < IMPACT - 0.013 ? 0.055 : at < IMPACT ? 0.024 : 0.034); // the last stride plays in slow motion
        at += speed * dt;
      };

      let frame = 0;
      const loop = (ms: number) => {
        const dt = Math.min((ms - last) / 1000, 0.1);
        last = ms;
        for (let i = 0; i < 4; i++) advance(dt / 4);
        progress.set(at);
        scene.render(at, ms / 1000, scrollYProgress.get() > 0.002);
        frame = requestAnimationFrame(loop);
      };
      const visibility = new IntersectionObserver((entries) => {
        cancelAnimationFrame(frame);
        // a fast jump queues several entries; only the newest is true now
        if (entries[entries.length - 1].isIntersecting) frame = requestAnimationFrame(loop);
      });
      visibility.observe(canvas);
      setReady(true);
      compileRest();

      cleanup = () => {
        cancelAnimationFrame(frame);
        visibility.disconnect();
        resizer.disconnect();
        scene.dispose();
      };
    })().catch((error) => {
      console.error("Intro scene unavailable", error);
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [progress, scrollYProgress]);

  const hint = useTransform(progress, [0, 0.03], [1, 0]);
  const titleOpacity = useTransform(progress, [0.955, 0.968], [0, 1]);
  const taglineOpacity = useTransform(progress, [0.972, 0.99], [0, 1]);
  const taglineY = useTransform(progress, [0.972, 0.99], [14, 0]);
  const skip = useTransform(progress, [0.8, 0.86], [1, 0]);
  const skipVisibility = useTransform(progress, (p) => (p > 0.86 ? "hidden" : "visible"));

  return (
    <section
      ref={sectionRef}
      aria-label="Finora"
      className={`home-intro group relative z-[60] ${failed ? "h-screen" : "h-[400vh] motion-reduce:h-screen"}`}
      data-static={failed || undefined}
    >
      <div className="sticky top-0 h-screen overflow-hidden bg-[#050505] text-[#ece6dc]">
        <canvas
          ref={canvasRef}
          aria-hidden
          className={`absolute inset-0 h-full w-full font-[family-name:var(--font-outfit)] transition-opacity duration-1000 motion-reduce:hidden group-data-static:hidden ${ready ? "opacity-100" : "opacity-0"}`}
        />
        {/* The column lines of the dark home page, so the two meet without a seam. */}
        <motion.div
          aria-hidden
          style={{ opacity: titleOpacity }}
          className="column-lines absolute inset-0 hidden motion-reduce:!opacity-100 group-data-static:!opacity-100 dark:block"
        />

        <div className="pointer-events-none absolute inset-0 flex flex-col justify-center px-4 sm:px-8">
          <motion.p
            ref={titleRef}
            style={{ opacity: titleOpacity }}
            className="-ml-[0.073em] self-start whitespace-nowrap text-[min(33vw,62vh)] font-semibold leading-[0.86] tracking-[-0.045em] motion-reduce:!opacity-100 group-data-static:!opacity-100 dark:font-[750]"
          >
            Finora
          </motion.p>
          <motion.p
            style={{ opacity: taglineOpacity, y: taglineY }}
            className="mt-8 max-w-[25rem] text-lg leading-snug motion-reduce:!transform-none motion-reduce:!opacity-100 group-data-static:!transform-none group-data-static:!opacity-100 sm:mt-12 sm:text-xl"
          >
            Multi-agent AI platform for investment research, portfolio optimization, and paper trading.
          </motion.p>
        </div>

        <motion.p
          style={{ opacity: hint }}
          className="pointer-events-none absolute inset-x-0 bottom-5 text-center text-base font-medium motion-reduce:hidden group-data-static:hidden"
        >
          {ready && "Scroll to toss the coin"}
        </motion.p>
        <motion.a
          href="#hero"
          style={{ opacity: skip, visibility: skipVisibility }}
          className="absolute right-6 top-6 rounded-lg bg-[#2a2723] px-4 py-2 text-base font-medium transition-colors hover:bg-[#35312c] focus-visible:outline-2 focus-visible:outline-white motion-reduce:hidden group-data-static:hidden"
        >
          Skip intro
        </motion.a>
      </div>
      {/* Covers the join with the light page, which otherwise shows as a hairline when it falls between pixels. */}
      <div aria-hidden className="absolute inset-x-0 -bottom-1 h-2 bg-[#050505] dark:hidden" />
    </section>
  );
}
