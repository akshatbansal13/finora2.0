"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { api, type Metrics, type Optimization } from "@/lib/api";
import { percent, signedPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PortfolioSelect, usePortfolios } from "@/components/app/parts";
import { PageHead, Problem, Reveal, Working } from "@/components/app/ui";

const STRATEGIES = [
  ["max_sharpe", "Max Sharpe", "The most return for each unit of risk"],
  ["min_volatility", "Min volatility", "The smallest price swings"],
  ["efficient_return", "Efficient return", "A slightly higher return, with as little risk as possible"],
  ["efficient_risk", "Efficient risk", "Less risk than now, with as much return as possible"],
  ["equal_weight", "Equal weight", "The same amount in every stock"],
] as const;

const EASE = [0.22, 1, 0.36, 1] as const;

export default function OptimizationPage() {
  const { list, loading, error: listError, selected, pick } = usePortfolios();
  const [strategy, setStrategy] = useState<string>("max_sharpe");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Optimization | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError("");
    setResult(null);
    const res = await api.portfolio.optimize(selected.id, strategy);
    setBusy(false);
    if (res.success) setResult(res.data);
    else setError(res.message || "The new split could not be worked out.");
  }

  if (!loading && !selected) {
    return (
      <>
        <PageHead title="Rebalance" />
        {listError ? <Problem>{listError}</Problem> : <Link href="/portfolio" className="btn">Create a portfolio first</Link>}
      </>
    );
  }

  return (
    <>
      <PageHead title="Rebalance"><PortfolioSelect list={list} value={selected?.id} onPick={(id) => { pick(id); setResult(null); }} /></PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[22rem_1fr]">
        <form onSubmit={run} className="panel">
          <fieldset disabled={busy}>
            <legend className="mb-4 text-2xl font-semibold">Pick a goal</legend>
            {STRATEGIES.map(([key, name, text]) => (
              <label key={key} className="relative -mx-3 block cursor-pointer rounded-xl px-3 py-3 has-focus-visible:outline-2 has-focus-visible:outline-link">
                <input type="radio" name="strategy" checked={strategy === key} onChange={() => setStrategy(key)} className="sr-only" />
                {strategy === key && <motion.span layoutId="strategy" transition={{ type: "spring", stiffness: 420, damping: 38 }} className="absolute inset-0 rounded-xl bg-brand-soft" />}
                <span className="relative block text-lg font-semibold">{name}</span>
                <span className="relative block text-[0.9375rem] text-muted">{text}</span>
              </label>
            ))}
          </fieldset>
          <button disabled={busy || !selected} className="btn mt-5 w-full">{busy ? "Working" : "Work out the split"}</button>
        </form>

        <div aria-live="polite" className="min-w-0">
          {busy && <div className="panel"><Working label="Comparing past prices" /></div>}
          <Problem>{error}</Problem>
          {!busy && !error && !result && <p className="max-w-md pt-2 text-xl leading-relaxed text-muted lg:p-7">Finora uses past prices to suggest a new split of the stocks you already hold. Nothing is bought or sold.</p>}
          {result && <Result result={result} />}
        </div>
      </div>
    </>
  );
}

function Result({ result }: { result: Optimization }) {
  const now = result.current_portfolio, next = result.optimized_portfolio;
  const tickers = [...new Set([...Object.keys(now.weights), ...Object.keys(next.weights)])];
  const top = Math.max(...tickers.flatMap((t) => [now.weights[t] ?? 0, next.weights[t] ?? 0]));
  const name = STRATEGIES.find(([key]) => key === result.strategy)?.[1];
  const rows: [string, keyof Metrics, (v: number) => string, 1 | -1][] = [
    ["Expected yearly return", "expected_annual_return", (v) => percent(v * 100), 1],
    ["Yearly volatility", "annual_volatility", (v) => percent(v * 100), -1],
    ["Sharpe ratio", "sharpe_ratio", (v) => v.toFixed(3), 1],
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="space-y-5">
      <section className="panel">
        <h2 className="text-2xl font-semibold">{name}, compared with now</h2>
        <div className="mt-3 flex gap-6 text-[0.9375rem]">
          <span className="flex items-center gap-2"><span className="size-3 rounded-sm bg-muted" />Now</span>
          <span className="flex items-center gap-2"><span className="size-3 rounded-sm bg-brand" />{name}</span>
        </div>
        <ul className="mt-6 space-y-6">
          {tickers.map((t, i) => (
            <li key={t}>
              <p className="mb-1.5 font-medium">{t}</p>
              {([[now.weights[t] ?? 0, "bg-muted", "Now"], [next.weights[t] ?? 0, "bg-brand", name]] as const).map(([w, color, label]) => (
                <div key={color} className="mt-0.5 flex h-5 items-center gap-2.5">
                  <span className="sr-only">{label}</span>
                  <div className="h-3 flex-1">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${top ? (w / top) * 100 : 0}%` }} transition={{ duration: 0.8, delay: i * 0.06, ease: EASE }} className={cn("h-3 rounded-r", color)} />
                  </div>
                  <span className="w-14 text-right text-[0.9375rem] tabular-nums">{percent(w * 100, 1)}</span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel overflow-x-auto">
        <table className="w-full text-base">
          <caption className="mb-4 text-left text-2xl font-semibold">What changes</caption>
          <thead className="text-[0.9375rem] text-muted">
            <tr className="border-b border-line">
              <th scope="col" className="pb-2 text-left font-normal">Measure</th>
              <th scope="col" className="pb-2 pl-4 text-right font-normal">Now</th>
              <th scope="col" className="pb-2 pl-4 text-right font-normal">New</th>
              <th scope="col" className="pb-2 pl-4 text-right font-normal">Change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {rows.map(([label, key, format, better]) => {
              const change = next.metrics[key] - now.metrics[key];
              const text = format(change);
              return (
                <tr key={key}>
                  <th scope="row" className="py-3 text-left font-medium">{label}</th>
                  <td className="py-3 pl-4 text-right">{format(now.metrics[key])}</td>
                  <td className="py-3 pl-4 text-right font-semibold">{format(next.metrics[key])}</td>
                  <td className={cn("py-3 pl-4 text-right", change * better > 0 ? "text-up" : change ? "text-down" : "text-muted")}>{change > 0 ? `+${text}` : text}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-4 text-[0.9375rem] text-muted">Based on past prices, which do not predict future returns.</p>
      </section>

      {result.recommendations?.length > 0 && (
        <Reveal className="panel">
          <h2 className="mb-3 text-2xl font-semibold">Trades that would get you there</h2>
          <ul className="divide-y divide-line">
            {result.recommendations.map((r) => (
              <li key={r.ticker} className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-medium">{r.recommendation}</span>
                <span className="text-muted tabular-nums">{signedPercent((r.optimized_weight - r.current_weight) * 100, 1).replace("%", " points")}</span>
              </li>
            ))}
          </ul>
        </Reveal>
      )}
    </motion.div>
  );
}
