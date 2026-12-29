"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { api, type Performance, type Point, type Portfolio, type Position, type Trade } from "@/lib/api";
import { day, money, percent, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Rolling } from "./ui";

/** The list of portfolios. The first one is picked until the reader picks another. */
export function usePortfolios() {
  const [state, setState] = useState<{ list: Portfolio[]; loading: boolean; error: string }>({ list: [], loading: true, error: "" });
  const [picked, pick] = useState<number | null>(null);
  const reload = useCallback(async () => {
    const res = await api.portfolio.list();
    setState((old) => ({ list: res.success ? res.data : old.list, loading: false, error: res.success ? "" : res.message }));
  }, []);
  useEffect(() => { void (async () => { await reload(); })(); }, [reload]);
  return { ...state, selected: state.list.find((p) => p.id === picked) ?? state.list[0] ?? null, pick, reload };
}

export interface Details { id: number; perf: Performance; trades: Trade[]; curve: Point[] }

/** Value, trades and history of one portfolio. `reload` keeps the old figures on screen until the new ones arrive. */
export function useDetails(id: number | undefined) {
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    Promise.all([api.portfolio.performance(id), api.trading.history(id), api.portfolio.history(id)]).then(([perf, trades, curve]) => {
      if (!current) return;
      setError(perf.success ? (trades.success ? "" : trades.message) : perf.message);
      if (perf.success) setDetails({ id, perf: perf.data, trades: trades.success ? trades.data : [], curve: curve.success ? curve.data.map((p) => ({ ...p, date: day(p.date) })) : [] });
    });
    return () => { current = false; };
  }, [id, version]);
  return { details: details?.id === id ? details : null, error, reload: () => setVersion((v) => v + 1) };
}

export function PortfolioSelect({ list, value, onPick }: { list: Portfolio[]; value: number | undefined; onPick: (id: number) => void }) {
  return (
    <select aria-label="Portfolio" value={value ?? ""} onChange={(e) => onPick(Number(e.target.value))} className="field w-auto min-w-44 max-w-full">
      {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

export function TradeList({ trades }: { trades: Trade[] }) {
  if (!trades.length) return <p className="text-base text-muted">No trades yet.</p>;
  return (
    <ul className="divide-y divide-line">
      {trades.map((t) => (
        <li key={t.id} className="flex items-baseline justify-between gap-4 py-3 first:pt-0">
          <div className="min-w-0">
            <p className="font-medium">{t.transaction_type === "BUY" ? "Bought" : "Sold"} {t.quantity} {t.ticker}</p>
            <p className="text-[0.9375rem] text-muted">{day(t.transaction_date)} at {money(t.price)}</p>
          </div>
          <p className="tabular-nums">{money(t.total_amount)}</p>
        </li>
      ))}
    </ul>
  );
}

/** The value of a portfolio, as large as the space allows. */
export function BigValue({ value }: { value: number }) {
  return (
    <div className="[container-type:inline-size]">
      <p className="as-h2 whitespace-nowrap font-semibold leading-[0.95] tracking-[-0.045em]" style={{ fontSize: `min(9.5rem, ${165 / money(value).length}cqw)` }}><Rolling value={value} format={money} /></p>
    </div>
  );
}

const WIDE = 5; // holdings that get a block of their own. The rest share one.

/** The past month of prices for each ticker, as growth since its first day. */
function useMonth(tickers: string) {
  const [lines, setLines] = useState<Record<string, number[]>>({});
  useEffect(() => {
    let current = true;
    for (const ticker of tickers.split(",").filter(Boolean)) {
      void api.market.history(ticker, "1mo").then((res) => {
        if (current && res.success && res.data.length > 1) setLines((old) => ({ ...old, [ticker]: res.data.map((p) => p.close / res.data[0].close) }));
      });
    }
    return () => { current = false; };
  }, [tickers]);
  return lines;
}

/** Where the money is: one block of colour for each stock, as wide as its part of the portfolio, and one for cash. */
export function Blocks({ perf }: { perf: Performance }) {
  const sorted = [...perf.diversification].sort((a, b) => b.market_value - a.market_value);
  const shown = sorted.slice(0, WIDE), others = sorted.slice(WIDE);
  const lines = useMonth(shown.map((p) => p.ticker).join(","));
  const drawn = shown.flatMap((p) => lines[p.ticker] ?? []);
  const low = Math.min(...drawn), high = Math.max(...drawn); // one scale, so the lines can be compared
  const share = (value: number) => (perf.current_portfolio_value > 0 ? (value / perf.current_portfolio_value) * 100 : 0);
  const block = "relative min-h-16 min-w-0 basis-0 overflow-hidden xl:min-h-0 xl:min-w-32";
  const top = "absolute inset-y-0 left-4 flex flex-col justify-center whitespace-nowrap font-semibold leading-tight tabular-nums xl:inset-y-4 xl:justify-start xl:text-lg";
  const bottom = "absolute inset-y-0 right-4 flex flex-col justify-center whitespace-nowrap text-right font-semibold leading-tight tabular-nums xl:inset-y-4 xl:left-4 xl:right-auto xl:justify-end xl:text-left";
  const grow = (value: number, i: number) => ({ initial: { flexGrow: 0 }, whileInView: { flexGrow: Math.max(share(value), 0.01) }, viewport: { once: true }, transition: { duration: 0.9, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] as const } });
  const rest = [
    ...(others.length ? [{ name: `${others.length} more`, value: others.reduce((sum, p) => sum + p.market_value, 0) }] : []),
    { name: "Cash", value: perf.cash_balance },
  ];

  return (
    <div className="flex min-h-[26rem] flex-col gap-0.5 overflow-hidden rounded-2xl xl:h-[22rem] xl:min-h-0 xl:flex-row">
      {shown.map((p, i) => {
        const line = lines[p.ticker];
        return (
          <motion.div key={p.ticker} style={{ backgroundColor: `var(--c${i + 1})`, color: i ? "#050505" : "var(--action-ink)" }} className={block} {...grow(p.market_value, i)}>
            {line && (
              <motion.svg aria-hidden initial={{ clipPath: "inset(-20px 100% -20px 0)" }} animate={{ clipPath: "inset(-20px 0% -20px 0)" }} transition={{ duration: 1.1, delay: 0.3 + i * 0.08 }} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-y-3 left-[40%] h-[calc(100%-1.5rem)] w-[24%] overflow-visible xl:inset-x-0 xl:top-[36%] xl:h-[28%] xl:w-full">
                <path d={line.map((v, n) => `${n ? "L" : "M"}${((n / (line.length - 1)) * 100).toFixed(1)} ${(((high - v) / (high - low || 1)) * 100).toFixed(1)}`).join("")} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </motion.svg>
            )}
            <p className={top}><span>{p.ticker.split(".")[0]}</span><span>{money(p.market_value)}</span></p>
            <p className={bottom}><span className="xl:text-3xl xl:tracking-tight">{percent(share(p.market_value), 1)}</span><span>{signedPercent(p.return_pct, 1)} return</span></p>
          </motion.div>
        );
      })}
      {rest.map((r, i) => (
        <motion.div key={r.name} className={cn(block, "bg-raised")} {...grow(r.value, shown.length + i)}>
          <p className={top}><span>{r.name}</span><span>{money(r.value)}</span></p>
          <p className={bottom}><span className="xl:text-3xl xl:tracking-tight">{percent(share(r.value), 1)}</span></p>
        </motion.div>
      ))}
    </div>
  );
}

/** Every holding as a large row, with its gain or loss as a bar to the right or left of a shared zero line. */
export function Holdings({ positions, picked, onPick }: { positions: Position[]; picked: string; onPick: (ticker: string) => void }) {
  if (!positions.length) return <p className="text-xl text-muted">Nothing here yet. Type a ticker in the trade form to buy your first stock.</p>;
  const most = Math.max(...positions.map((p) => Math.abs(p.profit_loss))) || 1;
  return (
    <ul className="border-t border-line">
      {[...positions].sort((a, b) => b.profit_loss - a.profit_loss).map((p, i) => (
        <li key={p.ticker} className="border-b border-line">
          <button type="button" aria-label={`Trade ${p.ticker}`} aria-describedby={`holding-${p.ticker}`} aria-pressed={p.ticker === picked} onClick={() => onPick(p.ticker)} className={cn("block w-full px-3 py-6 text-left transition-colors focus-visible:-outline-offset-2", p.ticker === picked ? "bg-surface" : "hover:bg-surface")}>
            <span id={`holding-${p.ticker}`} className="block">
              <span className="flex items-start justify-between gap-5">
                <span className="min-w-0">
                  <span className="as-h2 block text-4xl font-semibold leading-none tracking-[-0.045em] sm:text-5xl">{p.ticker.split(".")[0]}</span>
                  <span className="mt-2 block truncate text-muted">{p.company}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className="block text-2xl font-semibold leading-none tracking-tight sm:text-3xl">{money(p.market_value)}</span>
                  <span className={cn("mt-2 block font-semibold", tone(p.profit_loss))}>{signedMoney(p.profit_loss)} ({signedPercent(p.return_pct)})</span>
                </span>
              </span>
              <span aria-hidden className="relative mt-5 block h-3">
                <span className="absolute -inset-y-1 left-1/2 w-px bg-muted" />
                <motion.span
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.8, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                  style={{ width: `${(Math.abs(p.profit_loss) / most) * 50}%` }}
                  className={cn("absolute inset-y-0", p.profit_loss < 0 ? "right-1/2 origin-right bg-down" : "left-1/2 origin-left bg-up")}
                />
              </span>
              <span className="mt-3 block text-[0.9375rem] tabular-nums text-muted">{p.quantity.toLocaleString("en-US")} bought at {money(p.average_buy_price)}, now {money(p.current_price)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Positions({ positions, onPick }: { positions: Position[]; onPick?: (ticker: string) => void }) {
  if (!positions.length) return <p className="text-base text-muted">You do not hold any stocks in this portfolio yet.</p>;
  const cell = "py-3 pl-5 text-right tabular-nums";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-base">
        <thead className="text-[0.9375rem] text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="pb-2 text-left font-normal">Stock</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Number</th>
            <th scope="col" className="hidden pb-2 pl-5 text-right font-normal sm:table-cell">Paid</th>
            <th scope="col" className="hidden pb-2 pl-5 text-right font-normal sm:table-cell">Price now</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Value</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Gain</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {positions.map((p) => (
            <tr key={p.ticker} className="transition-colors hover:bg-background">
              <th scope="row" className="py-3 text-left font-medium">
                {onPick ? <button type="button" onClick={() => onPick(p.ticker)} className="rounded underline decoration-line underline-offset-4 hover:decoration-brand">{p.ticker}</button> : p.ticker}
              </th>
              <td className={cell}>{p.quantity.toLocaleString("en-US")}</td>
              <td className={cn(cell, "hidden sm:table-cell")}>{money(p.average_buy_price)}</td>
              <td className={cn(cell, "hidden sm:table-cell")}>{money(p.current_price)}</td>
              <td className={cell}>{money(p.market_value)}</td>
              <td className={cn(cell, tone(p.profit_loss))}>{signedMoney(p.profit_loss)}<span className="block text-[0.9375rem]">{signedPercent(p.return_pct)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
