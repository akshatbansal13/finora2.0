"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { api, type ReportSummary } from "@/lib/api";
import { day, money, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PortfolioSelect, Split, TradeList, useDetails, usePortfolios } from "@/components/app/parts";
import { PageHead, Problem, Reveal, Rolling, Skeleton } from "@/components/app/ui";

const ValueChart = dynamic(() => import("@/components/app/ValueChart"), { ssr: false, loading: () => <Skeleton className="h-80" /> });

export default function OverviewPage() {
  const { list, loading, error, selected, pick } = usePortfolios();
  const { details, error: detailError } = useDetails(selected?.id);
  const [reports, setReports] = useState<ReportSummary[] | null>(null);

  useEffect(() => { void api.analysis.recentReports().then((res) => setReports(res.success ? res.data : [])); }, []);

  if (!loading && !selected) {
    return (
      <>
        <PageHead title="Overview" />
        {error ? <Problem>{error}</Problem> : (
          <div className="panel max-w-xl">
            <h2 className="text-2xl font-semibold">Start with paper money</h2>
            <p className="mb-6 mt-2 text-muted">Create a practice portfolio and its value, holdings and trades will show here.</p>
            <Link href="/portfolio" className="btn">Create a portfolio</Link>
          </div>
        )}
      </>
    );
  }

  const perf = details?.perf;
  return (
    <>
      <PageHead title="Overview">{list.length > 1 && <PortfolioSelect list={list} value={selected?.id} onPick={pick} />}</PageHead>
      <Problem>{detailError}</Problem>

      <section aria-label="Value" className="panel">
        {perf ? (
          <>
            <p className="text-muted">{selected?.name}, stocks and cash</p>
            <p className="mt-1 text-5xl font-semibold tracking-tight sm:text-7xl"><Rolling value={perf.current_portfolio_value} format={money} /></p>
            <div className="mt-4 flex flex-wrap gap-x-8 gap-y-1 text-lg tabular-nums">
              <p><span className={cn("font-semibold", tone(perf.day_change))}>{signedMoney(perf.day_change)} ({signedPercent(perf.day_change_pct)})</span> <span className="text-muted">today</span></p>
              <p><span className={cn("font-semibold", tone(perf.total_return_pct))}>{signedPercent(perf.total_return_pct)}</span> <span className="text-muted">since you started</span></p>
              <p><span className="font-semibold">{money(perf.cash_balance)}</span> <span className="text-muted">in cash</span></p>
            </div>
          </>
        ) : <><Skeleton className="h-5 w-40" /><Skeleton className="mt-3 h-16 w-80 max-w-full" /><Skeleton className="mt-4 h-6 w-64 max-w-full" /></>}
        <div className="mt-8">{details ? <ValueChart data={details.curve} name="Portfolio value" className="h-80" /> : <Skeleton className="h-80" />}</div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Reveal className="panel">
          <h2 className="mb-5 text-2xl font-semibold">What you hold</h2>
          {perf ? <Split positions={perf.diversification} /> : <Skeleton className="h-48" />}
        </Reveal>
        <Reveal delay={0.08} className="panel">
          <h2 className="mb-5 text-2xl font-semibold">Latest trades</h2>
          {details ? <TradeList trades={details.trades.slice(0, 5)} /> : <Skeleton className="h-48" />}
        </Reveal>
      </div>

      <Reveal className="mt-14">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-2xl font-semibold">Latest research</h2>
          <Link href="/reports" className="font-medium text-link underline decoration-brand decoration-2 underline-offset-4 hover:decoration-link">Research a stock</Link>
        </div>
        {!reports ? <Skeleton className="h-24" /> : reports.length ? <ReportRows reports={reports} /> : <p className="text-muted">Reports you create will be listed here.</p>}
      </Reveal>
    </>
  );
}

function ReportRows({ reports }: { reports: ReportSummary[] }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {reports.map((r) => (
        <li key={r.id}>
          <Link href={`/reports?id=${r.id}`} className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 py-4 transition-[padding] duration-300 hover:pl-2 sm:grid-cols-[1fr_12rem_8rem]">
            <span className="text-lg font-medium">{r.company_name ?? r.company}</span>
            <span className="text-right sm:text-left">{r.recommendation}{r.confidence !== null && `, ${r.confidence}% confidence`}</span>
            <span className="text-muted sm:text-right">{day(r.date)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
