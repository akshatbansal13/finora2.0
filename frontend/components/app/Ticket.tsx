"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { api, type Price } from "@/lib/api";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Label, Problem, Rolling } from "./ui";

export interface Quote { ticker: string; price: Price | null; error: string }

/** The latest price, looked up once typing stops. Null while it is on its way. */
export function useQuote(ticker: string): Quote | null {
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    if (!ticker) return;
    let current = true;
    const wait = setTimeout(async () => {
      const res = await api.market.price(ticker);
      if (current) setQuote({ ticker, price: res.success ? res.data : null, error: res.success ? "" : res.message });
    }, 400);
    return () => { current = false; clearTimeout(wait); };
  }, [ticker]);
  return quote?.ticker === ticker ? quote : null;
}

export default function Ticket({ portfolio, cash, ticker, onTicker, quote, onTraded }: {
  portfolio: number; cash: number; ticker: string; onTicker: (ticker: string) => void; quote: Quote | null; onTraded: () => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ ok: true, text: "" });

  const quantity = Number(amount);
  const price = quote?.price?.current_price ?? 0;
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
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Label text="Ticker"><input value={ticker} onChange={(e) => onTicker(e.target.value.toUpperCase().trim())} autoComplete="off" spellCheck={false} placeholder="AAPL" className="field" /></Label>
        <Label text="Quantity"><input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="field tabular-nums" /></Label>
      </div>
      <dl className="space-y-1.5 text-base">
        <div className="flex justify-between"><dt className="text-muted">Price</dt><dd className="tabular-nums">{price ? money(price) : ticker && !quote ? "Looking up" : "Not available"}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Cash</dt><dd className="tabular-nums">{money(cash)}</dd></div>
        <div className="flex items-baseline justify-between pt-1"><dt className="font-medium">Total</dt><dd className="text-2xl font-semibold"><Rolling value={total} format={money} /></dd></div>
      </dl>
      <button disabled={busy || short || !price || !(quantity > 0)} className="btn w-full">{busy ? "Placing the order" : `${side === "buy" ? "Buy" : "Sell"} ${ticker}`}</button>
      {short && <Problem>This costs {money(total - cash)} more than your cash.</Problem>}
      <Problem>{quote?.error}</Problem>
      {result.text && (result.ok ? <p role="status" className="text-base text-up">{result.text}</p> : <Problem>{result.text}</Problem>)}
    </form>
  );
}
