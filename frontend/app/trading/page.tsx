"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { api, type Point } from "@/lib/api";
import { money, moneyIn, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Positions, PortfolioSelect, useDetails, usePortfolios } from "@/components/app/parts";
import CompanySearch from "@/components/app/CompanySearch";
import Ticket, { useQuote } from "@/components/app/Ticket";
import { Figure, PageHead, Problem, Reveal, Rolling, Skeleton } from "@/components/app/ui";

const ValueChart = dynamic(() => import("@/components/app/ValueChart"), { ssr: false, loading: () => <Skeleton className="h-80" /> });
const QUICK = ["AAPL", "NVDA", "TSLA", "RELIANCE.NS", "TCS.NS"];

export default function TradingPage() {
  const { list, loading, error, selected, pick } = usePortfolios();
  const { details, error: detailError, reload } = useDetails(selected?.id);
  const [ticker, setTicker] = useState("AAPL");
  const [bars, setBars] = useState<{ ticker: string; points: Point[]; error: string } | null>(null);
  const quote = useQuote(ticker);

  useEffect(() => {
    if (!ticker) return;
    let current = true;
    const wait = setTimeout(async () => { // wait for typing to stop
      const res = await api.market.history(ticker, "5d", "30m");
      if (current) setBars({
        ticker,
        error: res.success ? "" : res.message,
        points: (res.success ? res.data : []).map((bar) => ({
          date: new Date(bar.date).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
          value: bar.close,
        })),
      });
    }, 400);
    return () => { current = false; clearTimeout(wait); };
  }, [ticker]);

  const price = quote?.price;
  const perf = details?.perf;

  return (
    <>
      <PageHead title="Trade">{list.length > 0 && <PortfolioSelect list={list} value={selected?.id} onPick={pick} />}</PageHead>
      <Problem>{error || detailError}</Problem>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_21rem]">
        <section aria-label="Price" className="panel min-w-0">
          <CompanySearch ticker={ticker} onPick={setTicker} />
          <div role="group" aria-label="Popular stocks" className="mb-6 mt-3 flex flex-wrap gap-2">
            {QUICK.map((t) => <button key={t} type="button" aria-pressed={t === ticker} onClick={() => setTicker(t)} className={cn("btn-quiet px-3.5", t === ticker && "bg-foreground text-background hover:bg-foreground")}>{t}</button>)}
          </div>
          <h2 className="text-lg text-muted">{ticker || "Type a ticker"}</h2>
          {price ? (
            <>
              <p className="text-5xl font-semibold tracking-tight sm:text-6xl"><Rolling value={price.current_price} format={money} /></p>
              <p className="mt-2 text-lg tabular-nums">
                <span className={cn("font-semibold", tone(price.day_change_pct))}>{signedPercent(price.day_change_pct)}</span> <span className="text-muted">on the day</span>
                {quote.live && <span className="ml-4 font-medium">Live</span>}
                {price.native_currency !== "USD" && <span className="ml-4 text-muted">{moneyIn(price.native_price, price.native_currency)}</span>}
              </p>
            </>
          ) : ticker && !quote ? <><Skeleton className="mt-1 h-14 w-60 max-w-full" /><Skeleton className="mt-3 h-6 w-36" /></> : null}
          <div className="mt-6">{bars?.ticker === ticker ? bars.error ? <Problem>{bars.error}</Problem> : <ValueChart data={bars.points} name={`${ticker}, last 5 days`} className="h-80" /> : ticker && <Skeleton className="h-80" />}</div>
          <p className="mt-3 text-[0.9375rem] text-muted">Last 5 trading days, in US dollars</p>
        </section>

        <section aria-label="Order" className="panel lg:sticky lg:top-6">
          {selected && perf ? (
            <Ticket key={selected.id} portfolio={selected.id} cash={perf.cash_balance} ticker={ticker} quote={quote} onTraded={reload} />
          ) : !loading && !selected ? (
            <>
              <p className="mb-5 text-muted">You need a practice portfolio before you can trade.</p>
              <Link href="/portfolio" className="btn">Create a portfolio</Link>
            </>
          ) : <Skeleton className="h-80" />}
        </section>
      </div>

      {perf && (
        <Reveal className="panel mt-5">
          <dl className="mb-7 flex flex-wrap gap-x-12 gap-y-4">
            <Figure name="Cash balance">{money(perf.cash_balance)}</Figure>
            <Figure name="Amount invested">{money(perf.total_invested)}</Figure>
            <Figure name="Holdings value">{money(perf.total_market_value)}</Figure>
            <Figure name="Portfolio return" className={tone(perf.total_return_pct)}>{signedPercent(perf.total_return_pct)}</Figure>
          </dl>
          <Positions positions={perf.diversification} onPick={setTicker} />
        </Reveal>
      )}
    </>
  );
}
