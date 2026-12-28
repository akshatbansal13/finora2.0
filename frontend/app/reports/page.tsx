"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { motion } from "framer-motion";
import { Check, Copy, Download } from "lucide-react";
import { api, type Report, type ReportSummary } from "@/lib/api";
import { day } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Label, PageHead, Problem, Reveal, Skeleton, Working } from "@/components/app/ui";

export default function ReportsPage() {
  return <Suspense fallback={<PageHead title="Research" />}><Research /></Suspense>;
}

function Research() {
  const asked = Number(useSearchParams().get("id")) || null;
  const [ticker, setTicker] = useState("");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"" | "writing" | "opening">("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<ReportSummary[] | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const latest = useRef(0); // only the newest request may change the page

  async function loadRecent() {
    const res = await api.analysis.recentReports();
    setRecent(res.success ? res.data : []);
  }

  async function show(kind: "writing" | "opening", request: () => ReturnType<typeof api.analysis.get>) {
    const mine = ++latest.current;
    setBusy(kind);
    setError("");
    setReport(null);
    const res = await request();
    if (mine !== latest.current) return;
    setBusy("");
    if (res.success) setReport(res.data);
    else setError(res.message || "The report could not be loaded.");
  }

  useEffect(() => { void (async () => { await loadRecent(); })(); }, []);
  useEffect(() => {
    if (asked) void (async () => { await show("opening", () => api.analysis.get(asked)); })();
  }, [asked]);

  async function write(e: React.FormEvent) {
    e.preventDefault();
    if (!ticker.trim() || busy === "writing") return;
    await show("writing", () => api.analysis.report(ticker.trim(), question.trim()));
    await loadRecent();
  }

  return (
    <>
      <PageHead title="Research" />
      <form onSubmit={write} className="panel grid items-end gap-4 md:grid-cols-[11rem_1fr_auto]">
        <Label text="Ticker"><input required maxLength={20} value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="AAPL" autoComplete="off" spellCheck={false} className="field" /></Label>
        <Label text="Your question (optional)"><input maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Is the debt a problem?" className="field" /></Label>
        <button disabled={busy === "writing" || !ticker.trim()} className="btn">{busy === "writing" ? "Writing" : "Write the report"}</button>
      </form>

      <div ref={top} className="scroll-mt-6 pt-5">
        {busy === "writing" && <div className="panel"><Working label="Reading the figures, arguing both sides and checking the sources. This can take a minute." /></div>}
        {busy === "opening" && <Skeleton className="h-96" />}
        <Problem>{error}</Problem>
        {report && <ReportView key={report.id} report={report} />}
      </div>

      <Reveal className="mt-14">
        <h2 className="mb-3 text-2xl font-semibold">Latest reports</h2>
        {!recent ? <Skeleton className="h-24" /> : recent.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {recent.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={report?.id === r.id || undefined}
                  onClick={() => { void show("opening", () => api.analysis.get(r.id)); top.current?.scrollIntoView(); }}
                  className={cn("grid w-full grid-cols-[1fr_auto] items-baseline gap-x-6 py-4 text-left transition-[padding] duration-300 hover:pl-2 sm:grid-cols-[1fr_12rem_8rem]", report?.id === r.id && "font-semibold")}
                >
                  <span className="text-lg">{r.company_name ?? r.company}</span>
                  <span className="text-right sm:text-left">{r.recommendation}{r.confidence !== null && `, ${r.confidence}% confidence`}</span>
                  <span className="font-normal text-muted sm:text-right">{day(r.date)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted">Reports you create will be listed here.</p>}
      </Reveal>
    </>
  );
}

function ReportView({ report }: { report: Report }) {
  const [copied, setCopied] = useState(false);
  const [source, setSource] = useState<number | null>(null);
  const known = new Set(report.citations?.map((c) => c.number));
  // "[3]" in the text becomes a link to source 3. Other brackets are left alone.
  const text = report.report.replace(/\[(\d+)\](?!\()/g, (all, n) => (known.has(Number(n)) ? `[${n}](#source-${n})` : all));

  async function copy() {
    try {
      await navigator.clipboard.writeText(report.report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {} // the browser refused; the button keeps saying Copy
  }

  function download() {
    const url = URL.createObjectURL(new Blob([report.report], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `finora-report-${report.company.toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
      <article className="panel min-w-0 lg:p-10">
        <div className="mb-6 flex gap-2">
          <button type="button" onClick={copy} className="btn-quiet">{copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}{copied ? "Copied" : "Copy"}</button>
          <button type="button" onClick={download} className="btn-quiet"><Download aria-hidden className="size-4" />Download</button>
        </div>
        <div className="report max-w-[68ch]">
          <ReactMarkdown
            components={{
              a: ({ href, children }) => {
                const n = Number(href?.match(/^#source-(\d+)$/)?.[1]);
                return n
                  ? <a href={href} onClick={() => setSource(n)} aria-label={`Source ${n}`} className={cn("mx-0.5 inline-flex min-w-6 justify-center rounded px-1.5 text-[0.8125rem] font-semibold tabular-nums transition-colors", source === n ? "bg-brand text-brand-ink" : "bg-brand-soft text-foreground hover:bg-brand hover:text-brand-ink")}>{children}</a>
                  : <a href={href} target="_blank" rel="noopener noreferrer" className="text-link underline decoration-brand decoration-2 underline-offset-4">{children}</a>;
              },
            }}
          >
            {text}
          </ReactMarkdown>
        </div>
      </article>
      {report.citations?.length > 0 && (
        <section aria-labelledby="sources" className="panel min-w-0 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <h2 id="sources" className="mb-4 text-xl font-semibold">Sources</h2>
          <ol className="-mx-2.5 space-y-1">
            {report.citations.map((c) => (
              <li key={c.number} id={`source-${c.number}`} className={cn("flex scroll-mt-6 gap-3 rounded-lg px-2.5 py-2 text-[0.9375rem] leading-snug transition-colors duration-500", source === c.number && "bg-brand-soft")}>
                <span className="w-5 shrink-0 text-right font-semibold tabular-nums">{c.number}</span>
                <span className="min-w-0 break-words">{c.text}{c.filename && ` (${c.filename}, page ${c.page})`}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </motion.div>
  );
}
