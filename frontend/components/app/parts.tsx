"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, type MotionStyle } from "framer-motion";
import { api, type Performance, type Point, type Portfolio, type Position, type Trade } from "@/lib/api";
import { day, money, percent, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";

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

/** Each holding as a part of the money invested. */
export function Split({ positions }: { positions: Position[] }) {
  if (!positions.length) return <p className="text-base text-muted">This portfolio holds only cash.</p>;
  const top = Math.max(...positions.map((p) => p.weight_pct));
  return (
    <ul className="space-y-4">
      {positions.map((p, n) => ({ ...p, color: `var(--c${n < 5 ? n + 1 : 5})` })).sort((a, b) => b.weight_pct - a.weight_pct).map((p, i) => (
        <li key={p.ticker}>
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 truncate font-medium">{p.company}</span>
            <span className="tabular-nums">{percent(p.weight_pct, 1)}</span>
          </div>
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.8, delay: 0.1 + i * 0.07, ease: [0.22, 1, 0.36, 1] }}
            style={{ width: `${(p.weight_pct / top) * 100}%`, "--share": p.color } as MotionStyle}
            className="mt-1.5 h-2.5 origin-left rounded-r bg-brand dark:bg-(--share)"
          />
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
