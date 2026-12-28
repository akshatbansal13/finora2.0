"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { money, percent, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Positions, Split, TradeList, useDetails, usePortfolios } from "@/components/app/parts";
import Ticket, { useQuote } from "@/components/app/Ticket";
import { Figure, Label, PageHead, Problem, Reveal, Rolling, Skeleton } from "@/components/app/ui";

const ValueChart = dynamic(() => import("@/components/app/ValueChart"), { ssr: false, loading: () => <Skeleton className="h-64" /> });

export default function PortfolioPage() {
  const { list, loading, error, selected, pick, reload } = usePortfolios();
  const { details, error: detailError, reload: reloadDetails } = useDetails(selected?.id);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState("");
  const [ticker, setTicker] = useState("");
  const quote = useQuote(ticker);

  async function remove() {
    if (!selected || !confirm(`Delete ${selected.name}? Its holdings and trades are deleted too. This cannot be undone.`)) return;
    const res = await api.portfolio.delete(selected.id);
    setProblem(res.success ? "" : res.message);
    await reload();
  }

  const perf = details?.perf;
  const cashShare = perf && perf.current_portfolio_value > 0 ? (perf.cash_balance / perf.current_portfolio_value) * 100 : 0;

  return (
    <>
      <PageHead title="Portfolios">
        <button type="button" aria-expanded={creating} onClick={() => setCreating(!creating)} className={creating ? "btn-quiet" : "btn"}>{creating ? "Cancel" : "New portfolio"}</button>
      </PageHead>

      <AnimatePresence initial={false}>
        {(creating || (!loading && !error && !list.length)) && (
          <motion.div key="create" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <CreateForm onCreated={async (id) => { setCreating(false); await reload(); pick(id); }} />
          </motion.div>
        )}
      </AnimatePresence>

      <Problem>{error || problem || detailError}</Problem>

      {list.length > 0 && (
        <div role="group" aria-label="Choose a portfolio" className="mb-5 flex flex-wrap gap-2">
          {list.map((p) => {
            const on = p.id === selected?.id;
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => pick(p.id)} className={cn("relative min-h-14 rounded-xl px-4 py-2 text-left transition-colors", !on && "text-muted hover:text-foreground")}>
                {on && <motion.span layoutId="portfolio" transition={{ type: "spring", stiffness: 380, damping: 36 }} className="absolute inset-0 rounded-xl bg-surface" />}
                <span className="relative block text-lg font-semibold">{p.name}</span>
                <span className="relative block text-[0.9375rem] text-muted">{money(p.current_balance)} in cash</span>
              </button>
            );
          })}
        </div>
      )}

      {(loading || (selected && !details && !detailError)) && <div className="grid gap-5 lg:grid-cols-[1fr_21rem]"><Skeleton className="h-[34rem]" /><Skeleton className="h-96" /></div>}

      {selected && perf && (
        <motion.div key={selected.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-5">
          <div className="grid items-start gap-5 lg:grid-cols-[1fr_21rem]">
            <section aria-label={`${selected.name} value`} className="panel min-w-0">
              {selected.description && <p className="mb-3 text-muted">{selected.description}</p>}
              <p className="text-5xl font-semibold tracking-tight sm:text-6xl"><Rolling value={perf.current_portfolio_value} format={money} /></p>
              <p className={cn("mt-2 text-lg font-semibold tabular-nums", tone(perf.total_profit_loss))}>{signedMoney(perf.total_profit_loss)} ({signedPercent(perf.total_return_pct)})</p>
              <ValueChart data={details.curve} name="Portfolio value" className="mt-6 h-64" />

              <div className="mt-7">
                <div className="flex h-3 gap-0.5" aria-hidden>
                  <motion.div initial={{ width: 0 }} animate={{ width: `${100 - cashShare}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} className="rounded-l bg-brand" />
                  <div className="flex-1 rounded-r bg-line" />
                </div>
                <div className="mt-2 flex justify-between tabular-nums">
                  <p>Stocks <span className="font-semibold">{percent(100 - cashShare, 1)}</span></p>
                  <p>Cash <span className="font-semibold">{percent(cashShare, 1)}</span></p>
                </div>
              </div>

              <dl className="mt-7 flex flex-wrap gap-x-10 gap-y-4">
                <Figure name="Started with">{money(selected.initial_balance)}</Figure>
                <Figure name="Paid for stocks">{money(perf.total_invested)}</Figure>
                <Figure name="Cash left">{money(perf.cash_balance)}</Figure>
              </dl>
            </section>
            <section aria-labelledby="trade" className="panel">
              <h2 id="trade" className="mb-5 text-2xl font-semibold">Trade</h2>
              <Ticket key={selected.id} portfolio={selected.id} cash={perf.cash_balance} ticker={ticker} onTicker={setTicker} quote={quote} onTraded={() => { reloadDetails(); void reload(); }} />
            </section>
          </div>

          <Reveal className="panel">
            <h2 className="mb-5 text-2xl font-semibold">Holdings</h2>
            <Positions positions={perf.diversification} onPick={setTicker} />
          </Reveal>
          <div className="grid gap-5 lg:grid-cols-2">
            <Reveal className="panel"><h2 className="mb-5 text-2xl font-semibold">How the stocks are split</h2><Split positions={perf.diversification} /></Reveal>
            <Reveal delay={0.08} className="panel"><h2 className="mb-5 text-2xl font-semibold">Latest trades</h2><TradeList trades={details.trades.slice(0, 10)} /></Reveal>
          </div>
          <button type="button" onClick={remove} className="min-h-11 rounded text-base font-medium text-down underline-offset-4 hover:underline">Delete this portfolio</button>
        </motion.div>
      )}
    </>
  );
}

function CreateForm({ onCreated }: { onCreated: (id: number) => Promise<void> }) {
  const [form, setForm] = useState({ name: "", description: "", balance: "100000" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api.portfolio.create(form.name.trim(), form.description.trim(), Number(form.balance));
    setBusy(false);
    setError(res.success ? "" : res.message);
    if (res.success) await onCreated(res.data.id);
  }

  return (
    <form onSubmit={create} className="panel mb-6 grid gap-4 sm:grid-cols-2">
      <Label text="Name"><input required maxLength={255} pattern=".*\S.*" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field" /></Label>
      <Label text="Paper money to start with, in US dollars"><input required type="number" min="1" step="any" value={form.balance} onChange={(e) => setForm({ ...form, balance: e.target.value })} className="field tabular-nums" /></Label>
      <Label text="Description (optional)" className="sm:col-span-2"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="field" /></Label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button disabled={busy || !form.name.trim()} className="btn">{busy ? "Creating" : "Create portfolio"}</button>
        <Problem>{error}</Problem>
      </div>
    </form>
  );
}
