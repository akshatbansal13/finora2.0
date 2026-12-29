"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { api, API_BASE, type Health } from "@/lib/api";
import { time } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PortfolioSelect, usePortfolios } from "@/components/app/parts";
import { PageHead, Problem } from "@/components/app/ui";
import { ReplayIntro } from "@/components/intro/HomeIntro";

const STACK = "Next.js, React, TypeScript, Tailwind CSS, Framer Motion, three.js, FastAPI, SQLAlchemy, PostgreSQL with pgvector, Redis, LangGraph, OpenRouter, Hugging Face and PyPortfolioOpt";
const THEMES = [["light", "Light"], ["dark", "Dark"], ["system", "Match device"]] as const;
const LOOK = { light: ["#d8c6ae", "#ece6dc", "#050505", "#ff5a1f"], dark: ["#050505", "#2a2723", "#ece6dc", "#2f6bff"] };

/* layout.tsx sets data-theme before the first paint, and follows the device when it is "system". */
const root = () => document.documentElement;
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(root(), { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

function setTheme(next: (typeof THEMES)[number][0]) {
  root().dataset.theme = next;
  root().classList.toggle("dark", next === "dark" || (next === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
  try { localStorage.setItem("finora.theme", next); } catch {} // storage blocked: lasts until the page is reloaded
}

const never = () => () => {};
let reason: string | undefined;
/** Why the intro would only show its still title here, or nothing when it can play. Checked once per visit. */
function introBlocked() {
  if (reason === undefined) {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at a time
    reason = matchMedia("(prefers-reduced-motion: reduce)").matches ? "Your device is set to reduce motion, so the animation is off."
      : gl ? "" : "This browser has 3D graphics turned off, so the animation cannot play here. Try restarting the browser, or use another one.";
  }
  return reason;
}

export default function SettingsPage() {
  const theme = useSyncExternalStore(watch, () => root().dataset.theme, () => "light");
  const blocked = useSyncExternalStore(never, introBlocked, () => "");
  return (
    <>
      <PageHead title="Settings" />
      <Section title="Appearance" text="How Finora looks on this device.">
        <fieldset className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <legend className="mb-3 font-medium">Theme</legend>
          {THEMES.map(([key, name]) => (
            <label key={key} className="group cursor-pointer">
              <input type="radio" name="theme" checked={theme === key} onChange={() => setTheme(key)} className="peer sr-only" />
              <span aria-hidden className="relative block aspect-[16/10] overflow-hidden rounded-lg border border-line outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-200 group-hover:outline-line peer-checked:outline-brand peer-focus-visible:outline-link">
                <Preview look={key === "light" ? LOOK.light : LOOK.dark} />
                {key === "system" && <span className="absolute inset-0 [clip-path:polygon(0_0,50%_0,50%_100%,0_100%)]"><Preview look={LOOK.light} /></span>}
              </span>
              <span className="mt-2.5 block text-muted transition-colors peer-checked:font-semibold peer-checked:text-foreground">{name}</span>
            </label>
          ))}
        </fieldset>
        <Row title="Opening animation" text={blocked || "Watch the 3D introduction on the home page again."}>{!blocked && <ReplayIntro className="btn-quiet" />}</Row>
      </Section>
      <Section title="Your data" text="Take a copy of your records."><Export /></Section>
      <Status />
      <Section title="About" text="Version 2.0.0, created by Akshat Bansal.">
        <p className="max-w-[62ch] leading-relaxed">Finora researches stocks with a group of AI agents that must cite a source for what they say. Trades use paper money only.</p>
        <p className="mt-3 max-w-[62ch] leading-relaxed text-muted">Built with {STACK}.</p>
      </Section>
    </>
  );
}

/** A name and a short explanation, with its controls beside them on a wide screen. */
function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-12 gap-y-6 border-t border-line py-10 lg:grid-cols-[16rem_1fr]">
      <div>
        <h2 className="text-2xl font-semibold">{title}</h2>
        <p className="mt-1.5 text-muted">{text}</p>
      </div>
      <div className="min-w-0 max-w-3xl">{children}</div>
    </section>
  );
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-line pt-6">
      <div className="min-w-0 flex-[1_1_16rem]"><p className="font-medium">{title}</p><p className="text-muted">{text}</p></div>
      {children}
    </div>
  );
}

/** A small drawing of the app in one theme. */
function Preview({ look: [page, panel, ink, brand] }: { look: string[] }) {
  return (
    <svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" className="size-full">
      <rect width="160" height="100" fill={page} />
      <rect width="40" height="100" fill={panel} />
      <rect x="7" y="22" width="26" height="8" rx="2" fill={brand} />
      <g fill={ink}><rect x="7" y="9" width="18" height="6" rx="1" /><rect x="52" y="12" width="52" height="11" rx="1" /><g opacity="0.4"><rect x="9" y="37" width="18" height="3" /><rect x="9" y="47" width="21" height="3" /><rect x="9" y="57" width="16" height="3" /></g></g>
      <path d="M52 78L72 66L88 71L108 50L126 56L148 38" fill="none" stroke={brand} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

function Export() {
  const { list, loading, error: listError, selected, pick } = usePortfolios();
  const [note, setNote] = useState({ text: "", bad: false });

  async function download() {
    if (!selected) return;
    const res = await api.trading.history(selected.id);
    if (!res.success) return setNote({ text: res.message, bad: true });
    if (!res.data.length) return setNote({ text: `${selected.name} has no trades yet.`, bad: false });
    const rows = res.data.map((t) => [t.transaction_date.slice(0, 19).replace("T", " "), t.transaction_type, t.ticker, t.quantity, t.price, t.total_amount].join(","));
    const url = URL.createObjectURL(new Blob([["Date (UTC),Type,Ticker,Quantity,Price (USD),Total (USD)", ...rows].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `finora-trades-${selected.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNote({ text: `Downloaded ${rows.length} ${rows.length === 1 ? "trade" : "trades"}.`, bad: false });
  }

  return (
    <>
      <p className="font-medium">Download trades</p>
      <p className="text-muted">Every trade in a portfolio, as a file that opens in Excel or Google Sheets.</p>
      {selected ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <PortfolioSelect list={list} value={selected.id} onPick={(id) => { pick(id); setNote({ text: "", bad: false }); }} />
          <button type="button" onClick={download} className="btn">Download</button>
        </div>
      ) : listError ? <div className="mt-4"><Problem>{listError}</Problem></div> : !loading && <p className="mt-4">Create a portfolio first.</p>}
      <div role="status" className="mt-3">{note.bad ? <Problem>{note.text}</Problem> : note.text && <p className="text-muted">{note.text}</p>}</div>
    </>
  );
}

function Status() {
  const [check, setCheck] = useState<{ data: Health | null; at: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const run = useCallback(async () => {
    setBusy(true);
    const res = await api.health();
    setCheck({ data: res.success ? res.data : null, at: new Date().toISOString() });
    setBusy(false);
  }, []);
  useEffect(() => { void (async () => { await run(); })(); }, [run]);

  const h = check?.data;
  const parts: [string, string, boolean | null, string][] = h ? [ // null: neither working nor broken
    ["Finora server", "Runs everything behind the pages", true, "Connected"],
    ["Saved data", "Portfolios, trades and reports", h.database, h.database ? "Connected" : "Not reachable"],
    ["Live prices", "Updates while a page with prices is open", h.live_prices || null, h.live_prices ? "Streaming" : "Standing by"],
    ["AI research", "Writes the reports", h.ai_key, h.ai_key ? "Key added" : "Key missing"],
  ] : [["Finora server", "Runs everything behind the pages", check ? false : null, check ? "Not reachable" : "Checking"]];
  const broken = parts.filter(([, , ok]) => ok === false).map(([name]) => name);

  return (
    <Section title="System status" text="Whether each part of Finora can be reached.">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="status">
          <p className="text-xl font-semibold">{!check ? "Checking" : broken.length ? `Needs attention: ${broken.join(", ")}` : "No problems found"}</p>
          {check && <p className="text-muted">Checked at {time(check.at)}</p>}
        </div>
        <button type="button" onClick={run} disabled={busy} className="btn-quiet">{busy ? "Checking" : "Check again"}</button>
      </div>
      <dl className="mt-6 divide-y divide-line border-y border-line">
        {parts.map(([name, text, ok, state]) => (
          <div key={name} className="flex items-center justify-between gap-6 py-4">
            <dt><span className="font-medium">{name}</span><span className="block text-muted">{text}</span></dt>
            <dd className="flex shrink-0 items-center gap-2.5 font-medium"><span aria-hidden className={cn("size-2.5 rounded-full", ok ? "bg-up" : ok === false ? "bg-down" : "bg-muted")} />{state}</dd>
          </div>
        ))}
      </dl>
      <details className="group mt-5">
        <summary className="w-fit rounded py-2 font-medium underline decoration-line decoration-2 underline-offset-4 hover:decoration-brand">Technical details</summary>
        <dl className="mt-2 grid gap-x-8 gap-y-2 sm:grid-cols-[12rem_1fr] [&_dt]:text-muted [&_dd]:break-words [&_dd]:max-sm:mb-2">
          <dt>Server address</dt><dd>{API_BASE}</dd>
          {h && <><dt>Database</dt><dd>{h.database_kind}</dd><dt>Main AI model</dt><dd>{h.ai_key ? h.ai_model : "Add OPENROUTER_API_KEY to .env"}</dd><dt>SEC filing import</dt><dd>{h.sec_import ? "Ready" : "Off. Add SEC_USER_AGENT to .env to use it."}</dd></>}
        </dl>
        <a href={`${API_BASE}/docs`} target="_blank" rel="noopener noreferrer" className="btn-quiet mt-4">Open the API guide</a>
      </details>
    </Section>
  );
}
