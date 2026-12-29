"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { money, signedMoney, signedPercent, tone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BigValue, Blocks, Positions, TradeList, useDetails, usePortfolios } from "@/components/app/parts";
import Ticket, { useQuote } from "@/components/app/Ticket";
import { Figure, Label, PageHead, Problem, Reveal, Skeleton } from "@/components/app/ui";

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

  function tradeThis(next: string) {
    setTicker(next);
    document.getElementById("trade")?.scrollIntoView({ block: "center" });
  }

  const perf = details?.perf;

  return (
    <>
      <PageHead title="Portfolios">
        {list.length > 0 && <button type="button" aria-expanded={creating} onClick={() => setCreating(!creating)} className={creating ? "btn-quiet" : "btn"}>{creating ? "Cancel" : "New portfolio"}</button>}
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
        <div role="group" aria-label="Choose a portfolio" className="mb-14 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p, n) => {
            const on = p.id === selected?.id, color = n % 5;
            return (
              <button key={p.id} type="button" aria-pressed={on} onClick={() => pick(p.id)} style={on ? { backgroundColor: `var(--c${color + 1})`, color: color ? "#050505" : "var(--action-ink)" } : undefined} className={cn("flex min-h-36 min-w-0 flex-col justify-between rounded-2xl p-5 text-left transition-colors duration-300", !on && "bg-surface hover:bg-raised")}>
                <span className="line-clamp-2 text-3xl font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{p.name}</span>
                <span className="mt-4 text-lg tabular-nums">{money(p.current_balance)} in cash</span>
              </button>
            );
          })}
        </div>
      )}

      {(loading || (selected && !details && !detailError)) && <div className="grid gap-5 lg:grid-cols-[1fr_21rem]"><Skeleton className="h-[34rem]" /><Skeleton className="h-96" /></div>}

      {selected && perf && (
        <motion.div key={selected.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <section aria-label={`${selected.name} value`}>
            {selected.description && <p className="mb-3 text-xl text-muted">{selected.description}</p>}
            <BigValue value={perf.current_portfolio_value} />
            <p className={cn("mt-4 text-3xl font-semibold tabular-nums tracking-tight", tone(perf.total_profit_loss))}>{signedMoney(perf.total_profit_loss)} <span className="ml-1 text-xl font-medium">{signedPercent(perf.total_return_pct)}</span></p>
          </section>

          <div className="mt-12"><Blocks perf={perf} onPick={tradeThis} /></div>
          {!!perf.diversification.length && <p className="mt-3 text-muted">Choose a stock to trade it. Lines show its price over the past month.</p>}

          <div className="mt-16 grid items-start gap-x-10 gap-y-12 lg:grid-cols-[1fr_21rem]">
            <div className="min-w-0">
              <h2 className="as-h2 mb-6 text-4xl font-semibold">Since you started</h2>
              <ValueChart bold data={details.curve} name="Portfolio value" className="h-72" />
              <dl className="mt-7 flex flex-wrap gap-x-10 gap-y-4">
                <Figure name="Started with">{money(selected.initial_balance)}</Figure>
                <Figure name="Paid for stocks">{money(perf.total_invested)}</Figure>
                <Figure name="Cash left">{money(perf.cash_balance)}</Figure>
              </dl>
            </div>
            <section aria-labelledby="trade" className="panel">
              <h2 id="trade" className="as-h2 mb-5 text-3xl font-semibold">Trade</h2>
              <Ticket key={selected.id} portfolio={selected.id} cash={perf.cash_balance} ticker={ticker} onTicker={setTicker} quote={quote} onTraded={() => { reloadDetails(); void reload(); }} />
            </section>
          </div>

          <Reveal className="mt-20">
            <h2 className="as-h2 mb-6 text-4xl font-semibold">Holdings</h2>
            <Positions positions={perf.diversification} onPick={tradeThis} />
          </Reveal>
          <Reveal className="mt-20">
            <h2 className="as-h2 mb-6 text-4xl font-semibold">Latest trades</h2>
            <TradeList trades={details.trades.slice(0, 10)} />
          </Reveal>
          <button type="button" onClick={remove} className="mt-14 min-h-11 rounded text-base font-medium text-down underline-offset-4 hover:underline">Delete this portfolio</button>
        </motion.div>
      )}
    </>
  );
}

const AMOUNTS = [1_000, 25_000, 100_000, 1_000_000];
const dollars = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function CreateForm({ onCreated }: { onCreated: (id: number) => Promise<void> }) {
  const [form, setForm] = useState({ name: "", description: "", balance: 100_000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api.portfolio.create(form.name.trim(), form.description.trim(), form.balance);
    setBusy(false);
    setError(res.success ? "" : res.message);
    if (res.success) await onCreated(res.data.id);
  }

  return (
    <form onSubmit={create} className="mb-14 grid gap-x-12 gap-y-8 rounded-2xl bg-surface p-5 sm:p-9 lg:grid-cols-[1.35fr_1fr]">
      <div className="min-w-0">
        <label className="block [container-type:inline-size]">
          <span className="text-2xl tracking-[-0.02em]">How much paper money do you want?</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            required
            value={form.balance ? dollars(form.balance) : ""}
            placeholder="$0"
            onChange={(e) => setForm({ ...form, balance: Number(e.target.value.replace(/\D/g, "").slice(0, 12)) })}
            style={{ fontSize: `min(7rem, ${150 / Math.max(dollars(form.balance).length, 6)}cqw)` }}
            className="as-h2 mt-2 h-32 w-full rounded-lg border-b-4 border-brand bg-transparent font-semibold tabular-nums tracking-[-0.045em] placeholder:text-muted focus-visible:-outline-offset-2"
          />
        </label>
        <div role="group" aria-label="Example amounts" className="mt-5 flex flex-wrap gap-2">
          {AMOUNTS.map((a) => <button key={a} type="button" aria-pressed={a === form.balance} onClick={() => setForm({ ...form, balance: a })} className={cn("btn-quiet tabular-nums", a === form.balance && "bg-foreground text-background hover:bg-foreground")}>{dollars(a)}</button>)}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <Label text="Name"><input required maxLength={255} pattern=".*\S.*" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field" /></Label>
        <Label text="Description (optional)"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="field" /></Label>
        <button disabled={busy || !form.name.trim() || !form.balance} className="btn mt-auto min-h-14 text-xl">{busy ? "Creating" : "Create portfolio"}</button>
        <Problem>{error}</Problem>
      </div>
    </form>
  );
}
