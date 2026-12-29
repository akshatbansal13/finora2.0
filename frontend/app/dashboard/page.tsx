"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { api, type ReportSummary } from "@/lib/api";
import { day, money, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BigValue, Blocks, PortfolioPicker, TradeList, forget, useDetails, usePortfolios } from "@/components/app/parts";
import CreateForm from "@/components/app/CreateForm";
import { PageHead, Problem, Reveal, Skeleton } from "@/components/app/ui";
import { Ribbons } from "@/components/landing/Poster";

const PortfolioChart = dynamic(() => import("@/components/app/PortfolioChart"), { ssr: false, loading: () => <Skeleton className="h-96 sm:h-[30rem]" /> });

export default function OverviewPage() {
  const { list, loading, error, selected, pick, reload } = usePortfolios();
  const { details, error: detailError } = useDetails(selected?.id);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState("");
  const [reports, setReports] = useState<ReportSummary[] | null>(null);

  useEffect(() => { void api.analysis.recentReports().then((res) => setReports(res.success ? res.data : [])); }, []);

  async function remove() {
    if (!selected || !confirm(`Delete ${selected.name}? Its holdings and trades are deleted too. This cannot be undone.`)) return;
    const res = await api.portfolio.delete(selected.id);
    setProblem(res.success ? "" : res.message);
    if (res.success) forget(selected.id);
    await reload();
  }

  const form = <CreateForm onCreated={async (id) => { await reload(); pick(id); setCreating(false); }} />;
  const cancel = <button type="button" onClick={() => setCreating(false)} className="btn-quiet">Cancel</button>;

  if (!loading && !selected) {
    if (creating) return <><PageHead title="Overview">{cancel}</PageHead>{form}</>;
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
          <button type="button" onClick={() => setCreating(true)} className="mt-6 inline-flex h-14 items-center bg-foreground px-7 text-2xl tracking-[-0.02em] text-background transition-colors duration-300 hover:bg-brand hover:text-brand-ink">Create a portfolio</button>
        </div>
      </div>
    );
  }

  const perf = details?.perf;
  return (
    <>
      <PageHead title="Overview">
        {creating ? cancel : <button type="button" onClick={() => setCreating(true)} className="btn">New portfolio</button>}
      </PageHead>
      <AnimatePresence initial={false}>
        {creating && <motion.div key="create" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">{form}</motion.div>}
      </AnimatePresence>
      <Problem>{problem || detailError}</Problem>

      {selected && <PortfolioPicker list={list} selected={selected} onPick={pick} />}
      <section aria-label="Value">
        {perf ? (
          <>
            {selected?.description && <p className="mt-2 text-lg text-muted">{selected.description}</p>}
            <p className="mb-2 mt-6 text-lg text-muted">Current portfolio value</p>
            <BigValue value={perf.current_portfolio_value} />
            <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
              <Stat name="Net gain" note={signedPercent(perf.total_return_pct)} className={tone(perf.total_profit_loss)}>{signedMoney(perf.total_profit_loss)}</Stat>
              <Stat name="Today" note={signedPercent(perf.day_change_pct)} className={tone(perf.day_change)}>{signedMoney(perf.day_change)}</Stat>
              <Stat name="Cash balance">{money(perf.cash_balance)}</Stat>
              <Stat name="Initial investment">{money(selected?.initial_balance ?? 0)}</Stat>
            </dl>
          </>
        ) : <><Skeleton className="mt-6 h-28 w-full max-w-3xl" /><Skeleton className="mt-8 h-16 w-full" /></>}
        <div className="mt-12">{selected ? <PortfolioChart key={selected.id} id={selected.id} value={perf?.current_portfolio_value} /> : <Skeleton className="h-96 sm:h-[30rem]" />}</div>
      </section>

      <Reveal className="mt-20">
        <h2 className="as-h2 mb-7 text-4xl font-semibold sm:text-5xl">Your holdings</h2>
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
      {selected && <button type="button" onClick={remove} className="mt-14 min-h-11 rounded text-base font-medium text-down underline-offset-4 hover:underline">Delete this portfolio</button>}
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
