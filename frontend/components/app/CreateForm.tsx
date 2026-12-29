"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Label, Problem } from "./ui";

const AMOUNTS = [1_000, 25_000, 100_000, 1_000_000];
const dollars = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Asks how much paper money to start with, then a name. */
export default function CreateForm({ onCreated }: { onCreated: (id: number) => Promise<void> }) {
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
