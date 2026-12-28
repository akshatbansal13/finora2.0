"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { motion, type Variants } from "framer-motion";
import { Reveal } from "@/components/app/ui";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;
const group: Variants = { hidden: {}, shown: { transition: { staggerChildren: 0.16, delayChildren: 0.2 } } };
const from = (x: number, y = 0): Variants => ({ hidden: { opacity: 0, x, y }, shown: { opacity: 1, x: 0, y: 0, transition: { duration: 0.7, ease: EASE } } });

function Scene({ children, className }: { children: ReactNode; className: string }) {
  return (
    <motion.div aria-hidden variants={group} initial="hidden" whileInView="shown" viewport={{ once: true, amount: 0.45 }} className={cn("flex min-h-80 flex-col justify-center overflow-hidden p-6 sm:min-h-[27rem] sm:p-12", className)}>
      {children}
    </motion.div>
  );
}

function Row({ title, children, flip, scene }: { title: string; children: ReactNode; flip?: boolean; scene: ReactNode }) {
  return (
    <Reveal className="grid overflow-hidden rounded-3xl bg-surface lg:grid-cols-2">
      <div className={cn("flex flex-col items-start justify-center p-7 sm:p-14", flip && "lg:order-2")}>
        <h3 className="text-3xl font-semibold leading-tight sm:text-4xl">{title}</h3>
        <div className="mt-4 max-w-md text-lg leading-relaxed text-muted">{children}</div>
      </div>
      {scene}
    </Reveal>
  );
}

function Debate() {
  const bubble = "w-fit max-w-[88%] rounded-2xl px-5 py-3.5 text-base font-medium sm:text-lg";
  return (
    <Scene className="gap-3 bg-(image:--scene-debate)">
      <motion.p variants={from(-70)} className={cn(bubble, "bg-[#ece6dc] text-[#050505]")}>Net income is up 31.3%.</motion.p>
      <motion.p variants={from(70)} className={cn(bubble, "self-end bg-[#050505] text-[#ece6dc]")}>Free cash flow is down 6.5%.</motion.p>
      <motion.p variants={from(-70)} className={cn(bubble, "bg-[#ece6dc] text-[#050505]")}>Total debt is down 6.2%.</motion.p>
      <motion.p variants={from(70)} className={cn(bubble, "self-end bg-[#050505] text-[#ece6dc]")}>So is the stock, by 9.4% in three months.</motion.p>
    </Scene>
  );
}

const FIGURES = [["Revenue", "$331.84B"], ["Net income", "$133.75B"], ["Total debt", "$56.83B"], ["Free cash flow", "$66.99B"], ["Cash", "$76.65B"]];

function Checks() {
  return (
    <Scene className="bg-scene-check text-white">
      <ul className="mx-auto w-full max-w-sm text-lg">
        {FIGURES.map(([name, value]) => (
          <motion.li key={name} variants={from(0, 18)} className="flex items-center gap-4 border-b border-white/25 py-3.5 last:border-0">
            <svg viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <motion.path d="M4 12.5 9.5 18 20 6.5" stroke="var(--scene-tick)" strokeWidth="2.6" variants={{ hidden: { pathLength: 0, opacity: 0 }, shown: { pathLength: 1, opacity: 1, transition: { duration: 0.5, delay: 0.35 } } }} />
            </svg>
            <span className="flex-1">{name}</span>
            <span className="tabular-nums">{value}</span>
          </motion.li>
        ))}
      </ul>
    </Scene>
  );
}

const LINES = [92, 100, 86, 96, 100, 90, 60];

function Page() {
  return (
    <Scene className="items-center bg-scene-page">
      <motion.div variants={from(0, 90)} className="relative w-full max-w-72 rounded-md bg-paper p-8 pb-14 shadow-[0_24px_50px_-24px_rgb(43_27_20/0.6)]">
        <div className="mb-7 h-4 w-3/5 rounded-sm bg-[#2b1b14]" />
        <div className="space-y-3">
          {LINES.map((w, i) => (
            <div key={i} className="relative h-2.5" style={{ width: `${w}%` }}>
              <div className="h-full rounded-sm bg-[#d3c4ad]" />
              {(i === 3 || i === 4) && <motion.div variants={{ hidden: { scaleX: 0 }, shown: { scaleX: 1, transition: { duration: 0.6, delay: 0.7 + (i - 3) * 0.45, ease: EASE } } }} className="absolute -inset-y-1 inset-x-0 origin-left rounded-sm bg-brand" />}
            </div>
          ))}
        </div>
      </motion.div>
    </Scene>
  );
}

/** How a report is made, one moving picture per step. */
export default function Method() {
  return (
    <section id="method" className="mx-auto max-w-[76rem] scroll-mt-8 px-4 py-24 sm:px-8 sm:py-36">
      <Reveal><h2 className="mx-auto mb-12 max-w-2xl text-center text-4xl font-semibold leading-[1.05] sm:mb-16 sm:text-6xl">How a report is written</h2></Reveal>
      <div className="space-y-5">
        <Row title="Two writers disagree" scene={<Debate />}><p>One makes the strongest case for the stock. The other makes the strongest case against it. The report gives you both.</p></Row>
        <Row flip title="Then the claims are checked" scene={<Checks />}><p>Every claim is compared with the source it names. If they do not match, it is rewritten once. If it still fails, it is removed.</p></Row>
        <Row title="Your filings can be read too" scene={<Page />}>
          <p>Upload an annual report or an earnings call as a PDF. The next report on that company can quote it, with the page number.</p>
          <Link href="/documents" className="mt-6 inline-block font-semibold text-link underline decoration-brand decoration-2 underline-offset-4 hover:decoration-link">Upload a filing</Link>
        </Row>
      </div>
    </section>
  );
}
