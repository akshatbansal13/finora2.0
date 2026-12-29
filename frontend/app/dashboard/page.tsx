"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { api, type ReportSummary } from "@/lib/api";
import { day, money, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BigValue, Blocks, PortfolioSelect, TradeList, useDetails, usePortfolios } from "@/components/app/parts";
import { PageHead, Problem, Reveal, Skeleton } from "@/components/app/ui";
import { Ribbons } from "@/components/landing/Poster";

const ValueChart = dynamic(() => import("@/components/app/ValueChart"), { ssr: false, loading: () => <Skeleton className="h-80" /> });

export default function OverviewPage() {
  const { list, loading, error, selected, pick } = usePortfolios();
  const { details, error: detailError } = useDetails(selected?.id);
  const [reports, setReports] = useState<ReportSummary[] | null>(null);

  useEffect(() => { void api.analysis.recentReports().then((res) => setReports(res.success ? res.data : [])); }, []);

  if (!loading && !selected) {
    if (error) return <><PageHead title="Overview" /><Problem>{error}</Problem></>;
    return (
      <div className="relative flex min-h-[calc(100svh-10rem)] flex-col justify-between gap-16">
        <h1 className="sr-only">Overview</h1>
        <div className="relative">
          <div className="absolute -inset-x-4 -inset-y-10 sm:-inset-x-8 lg:-bottom-32 lg:top-0"><Ribbons /></div>
          <p className="as-h2 relative text-[clamp(3.25rem,14vw,6rem)] font-semibold leading-[0.88] tracking-[-0.045em] lg:text-[clamp(5rem,10.2vw,11rem)]">
            <span className="block">Start with </span>
            <span className="block text-right">paper </span>
            <span className="block lg:pl-[12.5vw]">money</span>
          </p>
        </div>
        <div className="relative">
          <p className="max-w-[22em] text-2xl leading-[1.25] tracking-[-0.02em]">Choose an amount and buy real stocks at real prices. Your value, holdings and trades will show here.</p>
          <Link href="/portfolio" className="mt-6 inline-flex h-14 items-center bg-foreground px-7 text-2xl tracking-[-0.02em] text-background transition-colors duration-300 hover:bg-brand hover:text-brand-ink">Create a portfolio</Link>
        </div>
      </div>
    );
  }

  const perf = details?.perf;
  return (
    <>
      <PageHead title="Overview">{list.length > 1 && <PortfolioSelect list={list} value={selected?.id} onPick={pick} />}</PageHead>
      <Problem>{detailError}</Problem>

      <section aria-label="Value">
        {perf ? (
          <>
            <p className="mb-2 text-xl text-muted">{selected?.name}</p>
            <BigValue value={perf.current_portfolio_value} />
            <dl className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-3">
              <Stat name="Today" note={signedPercent(perf.day_change_pct)} className={tone(perf.day_change)}>{signedMoney(perf.day_change)}</Stat>
              <Stat name="Since you started" note={signedPercent(perf.total_return_pct)} className={tone(perf.total_profit_loss)}>{signedMoney(perf.total_profit_loss)}</Stat>
              <Stat name="In cash">{money(perf.cash_balance)}</Stat>
            </dl>
          </>
        ) : <><Skeleton className="h-7 w-40" /><Skeleton className="mt-3 h-28 w-full max-w-3xl" /><Skeleton className="mt-8 h-16 w-full" /></>}
        <div className="mt-10">{details ? <ValueChart bold data={details.curve} name="Portfolio value" className="h-80 sm:h-[26rem]" /> : <Skeleton className="h-80 sm:h-[26rem]" />}</div>
      </section>

      <Reveal className="mt-20">
        <h2 className="as-h2 mb-7 text-4xl font-semibold sm:text-5xl">Where your money is</h2>
        {perf ? <Blocks perf={perf} /> : <Skeleton className="h-[22rem]" />}
        {!!perf?.diversification.length && <p className="mt-3 text-muted">Lines show each stock’s price over the past month.</p>}
      </Reveal>

      <div className="mt-20 grid gap-x-14 gap-y-16 lg:grid-cols-2">
        <Reveal>
          <h2 className="as-h2 mb-6 text-4xl font-semibold">Latest trades</h2>
          {details ? <TradeList trades={details.trades.slice(0, 5)} /> : <Skeleton className="h-48" />}
        </Reveal>
        <Reveal delay={0.08}>
          <h2 className="as-h2 mb-6 text-4xl font-semibold">Latest research</h2>
          {!reports ? <Skeleton className="h-48" /> : reports.length ? <ReportRows reports={reports.slice(0, 5)} /> : <p className="text-muted">Reports you create will be listed here.</p>}
          <Link href="/reports" className="btn-quiet mt-6">Research a stock</Link>
        </Reveal>
      </div>
    </>
  );
}

function Stat({ name, note, className, children }: { name: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-lg text-muted">{name}</dt>
      <dd className={cn("text-3xl font-semibold tabular-nums tracking-tight", className)}>{children}{note && <span className="ml-3 text-xl font-medium">{note}</span>}</dd>
    </div>
  );
}

function ReportRows({ reports }: { reports: ReportSummary[] }) {
  return (
    <ul className="divide-y divide-line">
      {reports.map((r) => (
        <li key={r.id}>
          <Link href={`/reports?id=${r.id}`} className="group flex items-baseline justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="block font-medium underline-offset-4 group-hover:underline">{r.company_name ?? r.company}</span>
              <span className="block text-[0.9375rem] text-muted">{day(r.date)}</span>
            </span>
            <span className="text-right">{r.recommendation}{r.confidence !== null && <span className="block text-[0.9375rem] text-muted">{r.confidence}% confidence</span>}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
