"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { animate, motion, useMotionValue, useScroll, useSpring, useTransform, type MotionStyle, type MotionValue } from "framer-motion";
import { Reveal, Rolling } from "@/components/app/ui";
import { cn } from "@/lib/utils";
import { signed } from "./Prices";
import { day, STOCKS, useYear } from "./year";

/* An example mix, as a percentage of the starting cash. The stocks keep the proportions of the first split below. */
const HOLDINGS = [
  { name: "Apple", part: 28.2, color: "var(--c1)" },
  { name: "Microsoft", part: 19, color: "var(--c2)" },
  { name: "Nvidia", part: 17.3, color: "var(--c3)" },
  { name: "Reliance", part: 13.5, color: "var(--c4)" },
];
const CASH = 100 - HOLDINGS.reduce((sum, h) => sum + h.part, 0);
const AMOUNTS = [1_000, 25_000, 100_000, 1_000_000];
const dollars = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
/* On a phone each block is a row: what was bought, its line, what it became. On a wide screen it is a column. */
const BLOCK = "relative min-h-0 min-w-0 basis-0 overflow-hidden motion-reduce:[flex-grow:var(--share)]!";
const LABEL = "absolute inset-y-0 flex flex-col justify-center whitespace-nowrap text-[0.9375rem] font-semibold leading-[1.15] tabular-nums lg:inset-y-4 lg:text-xl lg:leading-snug";
const BOUGHT = cn(LABEL, "left-4 lg:justify-start"), BECAME = cn(LABEL, "right-4 text-right lg:left-4 lg:right-auto lg:justify-end lg:text-left");

function Bought({ holding, index, progress, amount, growth, line }: { holding: (typeof HOLDINGS)[number]; index: number; progress: MotionValue<number>; amount: MotionValue<number>; growth: number; line: string }) {
  const from = 0.12 + index * 0.17;
  const flexGrow = useTransform(progress, [from, from + 0.17], [0, holding.part]);
  const opacity = useTransform(progress, [from + 0.1, from + 0.17], [0, 1]);
  const clipPath = useTransform(progress, [from + 0.05, from + 0.2], ["inset(-20px 100% -400px 0)", "inset(-20px 0% -400px 0)"]);
  const value = useTransform(amount, (a) => dollars((a * holding.part) / 100));
  const now = useTransform(amount, (a) => `${dollars((a * holding.part * growth) / 100)} now`);
  return (
    <motion.div style={{ flexGrow, backgroundColor: holding.color, color: index ? "#050505" : "var(--action-ink)", "--share": holding.part } as MotionStyle} className={BLOCK}>
      <motion.svg aria-hidden style={{ clipPath }} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-y-2 left-[34%] h-[calc(100%-1rem)] w-[30%] overflow-visible motion-reduce:[clip-path:none]! lg:inset-x-0 lg:top-[36%] lg:h-[30%] lg:w-full">
        <path d={`${line}V400H0Z`} fill="#050505" opacity="0.12" className="hidden lg:inline" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </motion.svg>
      <motion.div style={{ opacity }} className="motion-reduce:opacity-100!">
        <p className={BOUGHT}>{holding.name} <motion.span>{value}</motion.span></p>
        <p className={BECAME}><span className="lg:text-3xl lg:tracking-tight">{signed((growth - 1) * 100)}</span> <motion.span className="lg:text-base xl:text-xl">{now}</motion.span></p>
      </motion.div>
    </motion.div>
  );
}

const DETAILS = [
  ["Your own starting cash", "You set the amount when you create a portfolio. Create several to try different ideas."],
  ["Any quantity", "Buy 10 of a stock, or 0.5 of one. Sell some or all of it later."],
  ["US and Indian stocks", "Each trade uses the latest market price. Indian prices are converted to US dollars."],
  ["Every trade is kept", "See your gain or loss for each stock, and how the whole portfolio has changed."],
];

/** Paper money that turns into stocks as the page scrolls. Visitors choose how much they start with. */
export function PaperMoney() {
  const section = useRef<HTMLElement>(null);
  const [start, setStart] = useState(25_000);
  const amount = useMotionValue(start);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  const progress = useSpring(scrollYProgress, { stiffness: 110, damping: 26 });
  const cash = useTransform(progress, (p) => 100 - HOLDINGS.reduce((sum, h, i) => sum + h.part * Math.min(1, Math.max(0, (p - 0.12 - i * 0.17) / 0.17)), 0));
  const cashText = useTransform([cash, amount], ([c, a]: number[]) => dollars((a * c) / 100));

  const { prices, rupees, offline } = useYear();
  const years = HOLDINGS.map((h) => {
    const n = STOCKS.findIndex(([name]) => name === h.name);
    if (STOCKS[n][2] === "USD") return prices[n];
    // In dollars, at the latest exchange rate known on each day.
    return prices[n].map((p) => ({ ...p, close: p.close / (rupees.findLast((r) => r.time <= p.time) ?? rupees[0]).close }));
  });
  const changes = years.map((year) => year.map((p) => p.close / year[0].close));
  const low = Math.min(...changes.flat()), high = Math.max(...changes.flat()); // one scale, so the lines can be compared
  const growth = changes.map((c) => c[c.length - 1]);
  const total = (start * (CASH + HOLDINGS.reduce((sum, h, i) => sum + h.part * growth[i], 0))) / 100;
  const asOf = Math.max(...years.map((year) => year[year.length - 1].time));
  const ending = useTransform(progress, [0.82, 0.92], [0, 1]);

  const choose = (value: number) => {
    setStart(value);
    animate(amount, value, { duration: 0.6, ease: [0.22, 1, 0.36, 1] });
  };

  return (
    <div className="bg-deep text-on-deep">
      <section ref={section} id="practice" className="relative h-[260vh] motion-reduce:h-auto">
        <div className="sticky top-0 mx-auto flex h-screen max-w-[76rem] flex-col justify-center gap-4 px-4 motion-reduce:static motion-reduce:h-auto motion-reduce:py-24 sm:px-8 lg:gap-8">
          <div className="grid items-end gap-x-12 gap-y-4 lg:grid-cols-[1.5fr_1fr]">
            <div>
              <h2 className="text-4xl font-semibold leading-[1.02] sm:text-6xl">Practise with as much money as you like</h2>
              <p className="mt-3 text-on-deep-muted">It’s all paper money. No real money is used.</p>
            </div>
            <div>
              <label className="block">
                <span className="text-lg text-on-deep-muted">Try an amount</span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  value={start ? dollars(start) : ""}
                  placeholder="$0"
                  onChange={(e) => choose(Number(e.target.value.replace(/\D/g, "").slice(0, 8)))}
                  className="mt-1 h-14 w-full rounded-lg bg-deep-raised px-4 text-3xl font-semibold tabular-nums tracking-tight placeholder:text-on-deep-muted focus-visible:outline-white"
                />
              </label>
              <div role="group" aria-label="Example amounts" className="mt-2 grid grid-cols-[1fr_1.1fr_1.2fr_1.45fr] gap-1.5">
                {AMOUNTS.map((a) => (
                  <button key={a} type="button" aria-pressed={a === start} onClick={() => choose(a)} className={cn("min-h-11 rounded-lg text-sm font-medium tabular-nums transition focus-visible:outline-white xl:text-base", a === start ? "bg-on-deep text-[#050505]" : "bg-deep-raised hover:brightness-125")}>{dollars(a)}</button>
                ))}
              </div>
            </div>
          </div>
          <div role="group" aria-label="An example of how you could spend it" className="flex h-[40vh] flex-col gap-0.5 overflow-hidden rounded-2xl lg:h-[40vh] lg:flex-row">
            {HOLDINGS.map((h, i) => <Bought key={h.name} holding={h} index={i} progress={progress} amount={amount} growth={growth[i]} line={changes[i].map((c, n) => `${n ? "L" : "M"}${((n / (changes[i].length - 1)) * 100).toFixed(1)} ${(((high - c) / (high - low)) * 100).toFixed(1)}`).join("")} />)}
            <motion.div style={{ flexGrow: cash, "--share": CASH } as MotionStyle} className={cn(BLOCK, "bg-deep-raised")}>
              <p className={BOUGHT}>Cash left <motion.span>{cashText}</motion.span></p>
            </motion.div>
          </div>
          <motion.p style={{ opacity: ending }} className="text-lg leading-snug motion-reduce:opacity-100! lg:text-2xl">
            {offline ? `Bought a year earlier, this would have been worth about ${dollars(total)} on ${day(asOf)}.` : `If you had bought a year ago, your ${dollars(start)} would now be about ${dollars(total)}.`}
          </motion.p>
        </div>
      </section>
      <dl className="mx-auto grid max-w-[76rem] gap-x-10 gap-y-9 px-4 pb-20 pt-6 sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
        {DETAILS.map(([title, text], i) => (
          <Reveal key={title} delay={i * 0.06}>
            <dt className="text-xl font-semibold">{title}</dt>
            <dd className="mt-2 text-lg leading-relaxed text-on-deep-muted">{text}</dd>
          </Reveal>
        ))}
      </dl>
    </div>
  );
}

/* Results of Finora's optimizer on the same four stocks. Weights follow HOLDINGS. */
const MIXES = [
  { name: "As it is now", weights: [36.1, 24.4, 22.2, 17.2], swing: 20.1, text: "This is the split you saw above." },
  { name: "Equal weight", weights: [25, 25, 25, 25], swing: 20.1, text: "The same amount in every stock. The swings stay about the same." },
  { name: "Min volatility", weights: [32.8, 19.1, 9.2, 38.8], swing: 17.8, text: "More Reliance and less Nvidia. The price swings get smaller." },
  { name: "Max Sharpe", weights: [100, 0, 0, 0], swing: 28.7, text: "Everything goes into Apple. The swings get much bigger." },
];
const oneDecimal = (v: number) => `${v.toFixed(1)}%`;

/** The same stocks, split another way. */
export function Rebalance() {
  const [picked, setPicked] = useState(0);
  const mix = MIXES[picked];
  return (
    <section className="bg-deep pb-28 pt-16 text-on-deep sm:pb-40">
      <Reveal className="mx-auto max-w-[76rem] px-4 sm:px-8">
        <h2 className="max-w-2xl text-4xl font-semibold leading-[1.05] sm:text-6xl">Then try a different split</h2>
        <div role="group" aria-label="Split" className="mt-10 flex flex-wrap gap-2">
          {MIXES.map((m, i) => (
            <button key={m.name} type="button" aria-pressed={i === picked} onClick={() => setPicked(i)} className={cn("min-h-11 rounded-lg px-4 font-medium transition focus-visible:outline-white", i === picked ? "bg-on-deep text-[#050505]" : "bg-deep-raised hover:brightness-125")}>{m.name}</button>
          ))}
        </div>
        <div aria-hidden className="mt-8 flex h-36 overflow-hidden rounded-2xl sm:h-52">
          {HOLDINGS.map((h, i) => <motion.div key={h.name} initial={false} animate={{ width: `${mix.weights[i]}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} style={{ backgroundColor: h.color }} className="h-full" />)}
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {HOLDINGS.map((h, i) => (
            <li key={h.name}>
              <p className="flex items-center gap-2 text-on-deep-muted"><span className="size-3 rounded-sm" style={{ backgroundColor: h.color }} />{h.name}</p>
              <p className="text-2xl font-semibold"><Rolling value={mix.weights[i]} format={oneDecimal} /></p>
            </li>
          ))}
        </ul>
        <div aria-live="polite" className="mt-10 grid items-end gap-6 sm:grid-cols-[auto_1fr] sm:gap-14">
          <div><p className="text-on-deep-muted">Yearly volatility</p><p className="text-6xl font-semibold tracking-tight"><Rolling value={mix.swing} format={oneDecimal} /></p></div>
          <p className="max-w-md text-lg leading-relaxed">{mix.text}</p>
        </div>
        <Link href="/trading" className="mt-10 inline-flex min-h-12 items-center rounded-lg bg-action px-6 text-lg font-semibold text-action-ink transition-colors hover:bg-action-strong focus-visible:outline-white">Place a paper trade</Link>
      </Reveal>
    </section>
  );
}
