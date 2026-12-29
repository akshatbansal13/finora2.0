"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { api, type Metrics, type Optimization, type Performance } from "@/lib/api";
import { money, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PortfolioPicker, useDetails, usePortfolios } from "@/components/app/parts";
import { PageHead, Problem, Reveal, Rolling, Skeleton } from "@/components/app/ui";

const STRATEGIES = [
  ["max_sharpe", "Max Sharpe", "The most return for each unit of risk."],
  ["min_volatility", "Min volatility", "The smallest price swings."],
  ["efficient_return", "Efficient return", "A slightly higher return, with as little risk as possible."],
  ["efficient_risk", "Efficient risk", "Less risk than now, with as much return as possible."],
  ["equal_weight", "Equal weight", "The same amount in every stock."],
] as const;

const part = (v: number) => percent(v * 100, 1);
const MEASURES: [string, keyof Metrics, (v: number) => string, 1 | -1][] = [
  ["Expected yearly return", "expected_annual_return", part, 1],
  ["Yearly volatility", "annual_volatility", part, -1],
  ["Sharpe ratio", "sharpe_ratio", (v) => v.toFixed(2), 1],
];

export default function OptimizationPage() {
  const { list, loading, error: listError, selected, pick } = usePortfolios();
  const { details, error: detailError } = useDetails(selected?.id);
  const [strategy, setStrategy] = useState<string>("max_sharpe");
  const [answer, setAnswer] = useState<{ id: number; strategy: string; result: Optimization | null; error: string } | null>(null);
  const id = selected?.id;

  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    void api.portfolio.optimize(id, strategy).then((res) => {
      if (current) setAnswer({ id, strategy, result: res.success ? res.data : null, error: res.success ? "" : res.message || "The new split could not be worked out." });
    });
    return () => { current = false; };
  }, [id, strategy]);

  if (!loading && !selected) {
    return (
      <>
        <PageHead title="Rebalance" />
        {listError ? <Problem>{listError}</Problem> : <Link href="/dashboard" className="btn">Create a portfolio first</Link>}
      </>
    );
  }

  const shown = answer?.id === id ? answer : null; // the last goal stays on screen until the next one is ready
  const waiting = shown?.strategy !== strategy;
  return (
    <>
      <PageHead title="Rebalance" />
      {selected ? <PortfolioPicker list={list} selected={selected} onPick={pick} /> : <Skeleton className="h-11 w-48" />}

      <div role="group" aria-label="Goal" className="mt-8 flex flex-wrap gap-2">
        {STRATEGIES.map(([key, name]) => (
          <button key={key} type="button" aria-pressed={key === strategy} onClick={() => setStrategy(key)} className={cn("min-h-11 rounded-lg px-4 text-lg font-medium transition-colors", key === strategy ? "bg-brand text-brand-ink" : "bg-surface hover:bg-raised")}>{name}</button>
        ))}
      </div>
      <p className="mt-4 text-xl">{STRATEGIES.find(([key]) => key === strategy)?.[2]}</p>

      <div aria-live="polite" aria-busy={waiting} className={cn("mt-10 transition-opacity duration-300", shown && waiting && "opacity-50")}>
        {!shown ? <Skeleton className="h-[26rem] sm:h-[30rem]" /> : shown.result ? (
          <>
            <Flow result={shown.result} />
            {shown.result.excluded.length > 0 && <p className="mt-6 text-lg">{shown.result.excluded.join(", ")} {shown.result.excluded.length > 1 ? "have" : "has"} less than about six months of prices, which is too little to judge. The split keeps {shown.result.excluded.length > 1 ? "them" : "it"} as now, and the goal and figures below cover your other stocks.</p>}
            <dl className="mt-14 grid gap-x-10 gap-y-8 sm:grid-cols-3">
              {MEASURES.map(([name, key, format, better]) => {
                const now = shown.result!.current_portfolio.metrics[key], next = shown.result!.optimized_portfolio.metrics[key];
                const same = format(now) === format(next);
                return (
                  <div key={key}>
                    <dt className="text-lg text-muted">{name}</dt>
                    <dd className="as-h2 text-5xl font-semibold tracking-tight xl:text-6xl"><Rolling value={next} format={format} /></dd>
                    <dd className={cn("mt-1 text-lg", same ? "text-muted" : (next - now) * better > 0 ? "text-up" : "text-down")}>{same ? "Same as now" : `${next > now ? "Up" : "Down"} from ${format(now)} now`}</dd>
                  </div>
                );
              })}
            </dl>
            <p className="mt-6 text-muted">Based on up to a year of past prices, which do not predict future returns.</p>
            <Reveal className="mt-20">{details ? <Trades result={shown.result} perf={details.perf} /> : detailError ? <Problem>{detailError}</Problem> : <Skeleton className="h-48" />}</Reveal>
          </>
        ) : <><Problem>{shown.error}</Problem><Link href="/trading" className="btn mt-5">Go to Trade</Link></>}
      </div>
    </>
  );
}

/** Top and bottom of each stock in a column, in percent of its height. */
function stack(weights: number[]) {
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  let y = 0;
  return weights.map((w) => [y, (y += (w / total) * 100)] as const);
}

const pen = (i: number) => (i < 5 ? `var(--c${i + 1})` : "var(--muted)"); // the five largest holdings have a colour each

/** Every holding as a band, from its part of the portfolio now to its part in the new split. */
function Flow({ result }: { result: Optimization }) {
  const still = useReducedMotion();
  const now = result.current_portfolio.weights, next = result.optimized_portfolio.weights;
  const tickers = Object.keys(now).sort((a, b) => now[b] - now[a]); // by today's size, so a colour stays with its stock whatever the goal
  const left = stack(tickers.map((t) => now[t])), right = stack(tickers.map((t) => next[t] ?? 0));
  const band = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]) => `M0 ${a}L14 ${a}C48 ${a} 52 ${c} 86 ${c}L100 ${c}L100 ${d}L86 ${d}C52 ${d} 48 ${b} 14 ${b}L0 ${b}Z`;
  const move = { duration: still ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] as const };
  const label = "absolute flex -translate-y-1/2 gap-2 whitespace-nowrap rounded-[3px] bg-[var(--pen)] px-2 font-semibold leading-6 tabular-nums sm:text-lg sm:leading-7";

  return (
    <section aria-label="Your split now and after">
      <div className="mb-3 flex justify-between text-2xl font-semibold tracking-tight"><h2>Now</h2><h2>{STRATEGIES.find(([key]) => key === result.strategy)?.[1]}</h2></div>
      <div aria-hidden className="relative h-[26rem] overflow-hidden rounded-2xl sm:h-[30rem]">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
          {tickers.map((t, i) => (
            <motion.path key={t} initial={{ d: band(left[i], left[i]) }} animate={{ d: band(left[i], right[i]) }} transition={move} fill={`color-mix(in oklab, ${pen(i)} 20%, var(--background))`} stroke="var(--background)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {tickers.map((t, i) => {
          const color = i === 0 ? "var(--action-ink)" : i < 5 ? "#050505" : "var(--background)";
          const middle = ([a, b]: readonly [number, number]) => `${(a + b) / 2}%`;
          const fits = ([a, b]: readonly [number, number]) => (b - a >= 6 ? 1 : 0); // a thinner band has no room for words
          return (
            <div key={t} style={{ color, "--pen": pen(i) } as React.CSSProperties}>
              <p className={cn(label, "left-4")} style={{ top: middle(left[i]), opacity: fits(left[i]) }}><span>{t.split(".")[0]}</span><span>{part(now[t])}</span></p>
              <motion.p className={cn(label, "right-4")} initial={{ top: middle(left[i]), opacity: 0 }} animate={{ top: middle(right[i]), opacity: fits(right[i]) }} transition={move}><span>{t.split(".")[0]}</span><span>{part(next[t] ?? 0)}</span></motion.p>
            </div>
          );
        })}
      </div>
      <ul className="sr-only">{tickers.map((t) => <li key={t}>{t}: {part(now[t])} now, {part(next[t] ?? 0)} after</li>)}</ul>
    </section>
  );
}

/** The whole stocks to sell and buy to reach the new split, at current prices. Cash is left as it is. */
function Trades({ result, perf }: { result: Optimization; perf: Performance }) {
  const trades = result.recommendations.flatMap((r) => {
    const held = perf.diversification.find((p) => p.ticker === r.ticker);
    if (!held?.current_price) return [];
    const quantity = Math.round((r.optimized_weight * perf.total_market_value) / held.current_price) - held.quantity;
    return quantity ? [{ ...r, quantity, amount: Math.abs(quantity) * held.current_price }] : [];
  }).sort((a, b) => b.amount - a.amount);
  if (!trades.length) return <p className="text-xl">Your split is already close to this one, so there is nothing to trade.</p>;

  return (
    <>
      <h2 className="as-h2 mb-8 text-4xl font-semibold sm:text-5xl">Trades to get there</h2>
      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-2">
        {([["Sell", -1], ["Buy", 1]] as const).map(([name, sign]) => {
          const rows = trades.filter((t) => t.quantity * sign > 0);
          return (
            <section key={name}>
              <h3 className="flex items-baseline justify-between gap-4 border-b border-line pb-3 text-2xl font-semibold tracking-tight"><span>{name}</span><span className="tabular-nums">{money(rows.reduce((sum, t) => sum + t.amount, 0))}</span></h3>
              {!rows.length && <p className="py-4 text-muted">Nothing to {name.toLowerCase()}.</p>}
              <ul className="divide-y divide-line">
                {rows.map((t) => (
                  <li key={t.ticker} className="flex items-baseline justify-between gap-4 py-4">
                    <span className="min-w-0"><span className="block text-xl font-semibold">{Math.abs(t.quantity).toLocaleString("en-US")} {t.ticker}</span><span className="text-muted tabular-nums">{part(t.current_weight)} to {part(t.optimized_weight)}</span></span>
                    <span className="text-xl tabular-nums">{money(t.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="mt-6 text-muted">Rounded to whole stocks at current prices, leaving out changes of 1% or less. Finora does not place these trades for you.</p>
      <Link href="/trading" className="btn mt-6">Go to Trade</Link>
    </>
  );
}
