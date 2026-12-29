"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import { money, signedMoney, signedPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Holdings, TradeList, useDetails, usePortfolios } from "@/components/app/parts";
import Ticket, { useQuote } from "@/components/app/Ticket";
import { Label, PageHead, Problem, Reveal, Rolling, Skeleton } from "@/components/app/ui";

/** Each portfolio keeps its own colour. */
const fill = (id: number) => ({ backgroundColor: `var(--c${(id % 5) + 1})`, color: id % 5 ? "#050505" : "var(--action-ink)" });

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
    document.getElementById("trade")?.scrollIntoView({ block: "nearest" });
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

      {list.length > 1 && (
        <div role="group" aria-label="Choose a portfolio" className="mb-4 flex flex-wrap gap-2">
          {list.map((p) => {
            const on = p.id === selected?.id;
            return <button key={p.id} type="button" aria-pressed={on} onClick={() => pick(p.id)} style={on ? fill(p.id) : undefined} className={cn("btn-quiet max-w-full text-lg", on && "font-semibold")}><span className="truncate">{p.name}</span></button>;
          })}
        </div>
      )}

      {(loading || (selected && !details && !detailError)) && <div className="grid gap-5 lg:grid-cols-[1fr_21rem]"><Skeleton className="h-[34rem]" /><Skeleton className="h-96" /></div>}

      {selected && perf && (
        <motion.div key={selected.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <section aria-label={selected.name} style={fill(selected.id)} className="flex min-h-72 flex-col justify-between gap-12 rounded-2xl p-5 sm:p-8">
            <div>
              <h2 className="as-h2 line-clamp-3 text-5xl font-semibold leading-[0.95] tracking-[-0.045em] [overflow-wrap:anywhere] sm:text-7xl">{selected.name}</h2>
              {selected.description && <p className="mt-4 max-w-[34em] text-xl">{selected.description}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-5 xl:grid-cols-4">
              <Fact name="Worth now"><Rolling value={perf.current_portfolio_value} format={money} /></Fact>
              <Fact name="Since you started">{signedMoney(perf.total_profit_loss)} <span className="text-lg">{signedPercent(perf.total_return_pct)}</span></Fact>
              <Fact name="Started with">{money(selected.initial_balance)}</Fact>
              <Fact name="Cash left"><Rolling value={perf.cash_balance} format={money} /></Fact>
            </dl>
          </section>

          <div className="mt-14 grid items-start gap-x-10 gap-y-14 lg:grid-cols-[1fr_21rem]">
            <section aria-labelledby="holdings" className="min-w-0">
              <h2 id="holdings" className="as-h2 mb-6 text-4xl font-semibold">Best to worst</h2>
              <Holdings positions={perf.diversification} picked={ticker} onPick={tradeThis} />
            </section>
            <section id="trade" aria-label="Trade" className="panel scroll-my-6 lg:sticky lg:top-6">
              <h2 className="as-h2 mb-5 text-3xl font-semibold">Trade</h2>
              <Ticket key={selected.id} portfolio={selected.id} cash={perf.cash_balance} ticker={ticker} onTicker={setTicker} quote={quote} onTraded={() => { reloadDetails(); void reload(); }} />
            </section>
          </div>

          <Reveal className="mt-20">
            <h2 className="as-h2 mb-6 text-4xl font-semibold">Every trade</h2>
            <TradeList trades={details.trades} />
          </Reveal>
          <button type="button" onClick={remove} className="mt-14 min-h-11 rounded text-base font-medium text-down underline-offset-4 hover:underline">Delete this portfolio</button>
        </motion.div>
      )}
    </>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt>{name}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{children}</dd>
    </div>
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
