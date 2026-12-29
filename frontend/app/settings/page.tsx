"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { api, API_BASE, type Health } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PageHead } from "@/components/app/ui";

const STACK = "Next.js, React, TypeScript, Tailwind CSS, Framer Motion, three.js, FastAPI, SQLAlchemy, PostgreSQL with pgvector, Redis, LangGraph, OpenRouter, Hugging Face and PyPortfolioOpt";

const root = () => document.documentElement;
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(root(), { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};

export default function SettingsPage() {
  const [health, setHealth] = useState<{ loaded: boolean; data: Health | null }>({ loaded: false, data: null });
  const dark = useSyncExternalStore(watch, () => root().classList.contains("dark"), () => false);

  useEffect(() => { void api.health().then((res) => setHealth({ loaded: true, data: res.success ? res.data : null })); }, []);

  function setTheme(next: "light" | "dark") {
    root().classList.toggle("dark", next === "dark");
    try { localStorage.setItem("finora.theme", next); } catch {} // storage blocked: lasts until the page is reloaded
  }

  const h = health.data;
  const rows: [string, boolean, string][] = [
    ["Server", !!h, h ? "Connected" : health.loaded ? "Not reachable" : "Checking"],
    ...(h ? [
      ["Database", h.database, h.database ? h.database_kind : "Not reachable"],
      ["AI model", h.ai_key, h.ai_key ? h.ai_model : "Add OPENROUTER_API_KEY to .env"],
      ["SEC filing import", h.sec_import, h.sec_import ? "Ready" : "Add SEC_USER_AGENT to .env"],
    ] satisfies [string, boolean, string][] : []),
  ];

  return (
    <>
      <PageHead title="Settings" />
      <div className="max-w-3xl space-y-5">
        <section className="panel flex flex-wrap items-center justify-between gap-5">
          <h2 className="text-2xl font-semibold">Theme</h2>
          <div role="group" aria-label="Theme" className="grid grid-cols-2 rounded-lg bg-raised p-1">
            {(["light", "dark"] as const).map((t) => {
              const on = (t === "dark") === dark;
              return (
                <button key={t} type="button" aria-pressed={on} onClick={() => setTheme(t)} className={cn("relative min-h-10 min-w-24 rounded-md font-medium", !on && "text-muted")}>
                  {on && <motion.span layoutId="theme" transition={{ type: "spring", stiffness: 420, damping: 38 }} className="absolute inset-0 rounded-md bg-surface" />}
                  <span className="relative">{t === "light" ? "Light" : "Dark"}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <h2 className="mb-3 text-2xl font-semibold">Connection</h2>
          <dl className="divide-y divide-line">
            {rows.map(([name, ok, detail]) => (
              <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-6 py-3">
                <dt>{name}</dt>
                <dd className={cn("font-medium", ok ? "" : name === "Server" && health.loaded ? "text-down" : name === "Server" ? "text-muted" : "text-warn")}>{detail}</dd>
              </div>
            ))}
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 py-3"><dt>Address</dt><dd className="break-all font-medium">{API_BASE}</dd></div>
          </dl>
          <a href={`${API_BASE}/docs`} target="_blank" rel="noopener noreferrer" className="btn-quiet mt-4">Open the API guide</a>
        </section>

        <section className="panel">
          <h2 className="text-2xl font-semibold">About Finora</h2>
          <p className="mt-3 leading-relaxed">Version 2.0.0, created by Akshat Bansal. Finora researches stocks with a group of AI agents that must cite a source for what they say.</p>
          <p className="mt-3 leading-relaxed text-muted">Built with {STACK}.</p>
        </section>
      </div>
    </>
  );
}
