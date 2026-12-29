"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { api, type Price } from "@/lib/api";
import { money, moneyIn } from "@/lib/format";
import { useLive } from "@/lib/live";
import { cn } from "@/lib/utils";
import CompanySearch from "./CompanySearch";
import { Label, Problem, Rolling } from "./ui";

export interface Quote { ticker: string; price: Price | null; error: string; live?: boolean }

/** The latest price, live while the market is open and refreshed every minute otherwise. Null while the first one is on its way. */
export function useQuote(ticker: string): Quote | null {
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    if (!ticker) return;
    let current = true;
    const load = async () => {
      const res = await api.market.price(ticker);
      // One failed refresh keeps the price on screen, with the error under it. The order itself is priced by the server.
      if (current) setQuote((old) => ({ ticker, price: res.success ? res.data : old?.ticker === ticker ? old.price : null, error: res.success ? "" : res.message }));
    };
    void load();
    const refresh = setInterval(load, 60_000);
    return () => { current = false; clearInterval(refresh); };
  }, [ticker]);
  const tick = useLive(ticker ? [ticker] : [])[ticker];
  if (quote?.ticker !== ticker) return null;
  if (!quote.price || !tick?.live || tick.time <= Date.parse(quote.price.as_of) / 1000) return quote;
  return { ...quote, live: true, price: { ...quote.price, current_price: tick.price_usd, native_price: tick.price, exchange_rate: tick.exchange_rate, day_change_pct: tick.change_pct } };
}

export default function Ticket({ portfolio, cash, ticker, onTicker, quote, onTraded }: {
  portfolio: number; cash: number; ticker: string; onTicker?: (ticker: string) => void; quote: Quote | null; onTraded: () => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ ok: true, text: "" });

  const quantity = Number(amount);
  const price = quote?.price?.current_price ?? 0;
  const foreign = quote?.price && quote.price.native_currency !== "USD" ? quote.price : null;
  const total = price * (quantity > 0 ? quantity : 0);
  const short = side === "buy" && total > cash;

  async function trade(e: React.FormEvent) {
    e.preventDefault();
    if (busy || short || !price || !(quantity > 0)) return;
    setBusy(true);
    setResult({ ok: true, text: "" });
    const res = await api.trading[side](portfolio, ticker, quantity);
    setBusy(false);
    setResult({ ok: res.success, text: res.message });
    if (res.success) onTraded();
  }

  return (
    <form onSubmit={trade} className="space-y-5">
      <fieldset className="grid grid-cols-2 rounded-lg bg-raised p-1">
        <legend className="sr-only">Order</legend>
        {(["buy", "sell"] as const).map((s) => (
          <label key={s} className="relative flex min-h-10 cursor-pointer items-center justify-center rounded-md font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-link">
            <input type="radio" name="side" checked={side === s} onChange={() => { setSide(s); setResult({ ok: true, text: "" }); }} className="sr-only" />
            {side === s && <motion.span layoutId="side" transition={{ type: "spring", stiffness: 420, damping: 38 }} className="absolute inset-0 rounded-md bg-surface" />}
            <span className={cn("relative", side !== s && "text-muted")}>{s === "buy" ? "Buy" : "Sell"}</span>
          </label>
        ))}
      </fieldset>
      {onTicker && <CompanySearch ticker={ticker} onPick={onTicker} />}
      <Label text="Quantity"><input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="field tabular-nums" /></Label>
      <dl className="space-y-1.5 text-base">
        {foreign && (
          <>
            <div className="flex justify-between gap-4"><dt className="text-muted">Price in {foreign.native_currency}</dt><dd className="tabular-nums">{moneyIn(foreign.native_price, foreign.native_currency)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Exchange rate</dt><dd className="tabular-nums">$1 = {moneyIn(1 / foreign.exchange_rate, foreign.native_currency)}</dd></div>
          </>
        )}
        <div className="flex justify-between"><dt className="text-muted">{foreign ? "Price in dollars" : "Price"}</dt><dd className="tabular-nums">{price ? money(price) : ticker && !quote ? "Looking up" : "Not available"}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Cash</dt><dd className="tabular-nums">{money(cash)}</dd></div>
        <div className="flex items-baseline justify-between pt-1"><dt className="font-medium">Total</dt><dd className="text-2xl font-semibold"><Rolling value={total} format={money} /></dd></div>
        {foreign && quantity > 0 && <div className="text-right text-muted tabular-nums">{moneyIn(foreign.native_price * quantity, foreign.native_currency)}</div>}
      </dl>
      <button disabled={busy || short || !price || !(quantity > 0)} className="btn w-full">{busy ? "Placing the order" : `${side === "buy" ? "Buy" : "Sell"} ${ticker}`}</button>
      {short && <Problem>This costs {money(total - cash)} more than your cash.</Problem>}
      <Problem>{quote?.error}</Problem>
      {result.text && (result.ok ? <p role="status" className="text-base text-up">{result.text}</p> : <Problem>{result.text}</Problem>)}
    </form>
  );
}
