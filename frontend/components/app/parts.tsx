"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { api, type Performance, type Portfolio, type Position, type Trade } from "@/lib/api";
import { day, money, percent, signedMoney, signedPercent, time, tone } from "@/lib/format";
import { atLivePrices, isNewDay, useLive } from "@/lib/live";
import { cn } from "@/lib/utils";
import { Rolling } from "./ui";

/* The last answers, so a page opens with figures on it while newer ones load. A full page load starts empty. */
let lastList: Portfolio[] | null = null;
const lastDetails = new Map<number, Details>();

/** After a trade or a deletion the last figures are wrong, not just old. */
export const forget = (id: number) => { lastDetails.delete(id); };

/** The list of portfolios. The first one is picked until the reader picks another. */
export function usePortfolios() {
  const [state, setState] = useState<{ list: Portfolio[]; loading: boolean; error: string }>(() => ({ list: lastList ?? [], loading: !lastList, error: "" }));
  const [picked, pick] = useState<number | null>(null);
  const reload = useCallback(async () => {
    const res = await api.portfolio.list();
    if (res.success) lastList = res.data;
    setState((old) => ({ list: res.success ? res.data : old.list, loading: false, error: res.success ? "" : res.message }));
  }, []);
  useEffect(() => { void (async () => { await reload(); })(); }, [reload]);
  return { ...state, selected: state.list.find((p) => p.id === picked) ?? state.list[0] ?? null, pick, reload };
}

export interface Details { id: number; perf: Performance; trades: Trade[] }

/** Value and trades of one portfolio, kept at live prices. `reload` keeps the old figures on screen until the new ones arrive. */
export function useDetails(id: number | undefined) {
  const [loaded, setLoaded] = useState<Details | null>(null);
  const known = id !== undefined && loaded?.id !== id && lastDetails.get(id);
  if (known) setLoaded(known);
  const details = loaded?.id === id ? loaded : null;
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [asked, setAsked] = useState({ id, retries: 0 }); // a new object for every answer, so the next request is always planned
  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    Promise.all([api.portfolio.performance(id), api.trading.history(id)]).then(([perf, trades]) => {
      if (!current) return;
      setError(perf.success ? (trades.success ? "" : trades.message) : perf.message);
      if (perf.success) {
        setLoaded((old) => ({ id, perf: perf.data, trades: trades.success ? trades.data : old?.id === id ? old.trades : [] }));
        if (trades.success) lastDetails.set(id, { id, perf: perf.data, trades: trades.data });
      }
      const again = !perf.success || !trades.success || perf.data.refreshing;
      setAsked((old) => ({ id, retries: again ? (old.id === id ? old.retries : 0) + 1 : 0 }));
    });
    return () => { current = false; };
  }, [id, version]);
  // Last known prices come first, so ask again once newer ones are in. The slow repeat catches a new trading day.
  useEffect(() => {
    const again = setTimeout(() => setVersion((v) => v + 1), asked.retries ? Math.min(300_000, 2_000 * 2 ** asked.retries) : 300_000);
    return () => clearTimeout(again);
  }, [asked]);
  const ticks = useLive(details?.perf.diversification.map((p) => p.ticker) ?? []);
  const newDay = !!details?.perf.diversification.some((p) => isNewDay(p, ticks[p.ticker]));
  useEffect(() => {
    if (!newDay) return;
    const now = setTimeout(() => setVersion((v) => v + 1));
    return () => clearTimeout(now);
  }, [newDay]);
  const live = useMemo(() => details && { ...details, perf: atLivePrices(details.perf, ticks) }, [details, ticks]);
  const reload = () => {
    if (id !== undefined) forget(id);
    setVersion((v) => v + 1);
  };
  return { details: live, error, reload };
}

export function PortfolioSelect({ list, value, onPick }: { list: Portfolio[]; value: number | undefined; onPick: (id: number) => void }) {
  return (
    <select aria-label="Portfolio" value={value ?? ""} onChange={(e) => onPick(Number(e.target.value))} className="field w-auto min-w-44 max-w-full">
      {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

/** The portfolio's name as a heading that opens the list of portfolios. The list pushes the page down instead of covering it. */
export function PortfolioPicker({ list, selected, onPick }: { list: Portfolio[]; selected: Portfolio; onPick: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <div onKeyDown={(e) => { if (open && e.key === "Escape") close(); }}>
      <h2>
        <button ref={button} type="button" aria-expanded={open} aria-controls="portfolios" onClick={() => setOpen(!open)} className="group flex min-h-11 max-w-full items-center gap-3 rounded text-left">
          <span className="sr-only">Portfolio: </span>
          <span className="as-h2 min-w-0 truncate pb-1 text-3xl font-semibold tracking-tight sm:text-4xl">{selected.name}</span>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-raised transition-colors group-hover:bg-brand group-hover:text-brand-ink">
            <ChevronDown aria-hidden className={cn("size-5 transition-transform duration-300", open && "rotate-180")} />
          </span>
        </button>
      </h2>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id="portfolios" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <ul className="mt-4 max-w-2xl divide-y divide-line overflow-hidden rounded-2xl bg-surface">
              {list.map((p) => {
                const on = p.id === selected.id;
                return (
                  <li key={p.id}>
                    <button type="button" aria-pressed={on} onClick={() => { onPick(p.id); close(); }} className={cn("flex min-h-16 w-full items-center justify-between gap-6 px-5 py-3 text-left transition-colors focus-visible:-outline-offset-4 focus-visible:outline-current", on ? "bg-brand text-brand-ink" : "hover:bg-raised")}>
                      <span className="min-w-0 truncate text-xl font-semibold tracking-tight">{p.name}</span>
                      <span className={cn("shrink-0 tabular-nums", !on && "text-muted")}>{money(p.current_balance)} cash</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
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
            <p className="text-[0.9375rem] text-muted">{day(t.transaction_date)}, {time(t.transaction_date)}, at {money(t.price)}</p>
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

export function Positions({ positions, onPick }: { positions: Position[]; onPick?: (ticker: string) => void }) {
  if (!positions.length) return <p className="text-base text-muted">You do not hold any stocks in this portfolio yet.</p>;
  const cell = "py-3 pl-5 text-right tabular-nums";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-base">
        <thead className="text-[0.9375rem] text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="pb-2 text-left font-normal">Stock</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Quantity</th>
            <th scope="col" className="hidden pb-2 pl-5 text-right font-normal sm:table-cell">Average price</th>
            <th scope="col" className="hidden pb-2 pl-5 text-right font-normal sm:table-cell">Current price</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Current value</th>
            <th scope="col" className="pb-2 pl-5 text-right font-normal">Net gain</th>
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
