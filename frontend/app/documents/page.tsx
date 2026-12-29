"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FileText } from "lucide-react";
import { api, type CompanyDocument } from "@/lib/api";
import { day } from "@/lib/format";
import { cn } from "@/lib/utils";
import CompanySearch from "@/components/app/CompanySearch";
import { Label, PageHead, Problem, Skeleton, Working } from "@/components/app/ui";

const TYPES = ["Annual Report", "Quarterly Report", "10-K", "10-Q", "Earnings Transcript"];

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<CompanyDocument[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [company, setCompany] = useState<{ ticker: string; name: string } | null>(null);
  const [type, setType] = useState(TYPES[0]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await api.documents.list();
    setDocuments((old) => (res.success ? res.data : old ?? []));
    if (!res.success) setError(res.message);
  }, []);
  useEffect(() => { void (async () => { await load(); })(); }, [load]);

  function choose(files: FileList | null) {
    const next = files?.[0];
    if (!next) return;
    const pdf = next.type === "application/pdf" || next.name.toLowerCase().endsWith(".pdf");
    setError(pdf ? "" : `${next.name} is not a PDF. Choose a PDF file.`);
    if (pdf) setFile(next);
  }

  /* Reports find a filing by its company, so a mistyped one would never be used. */
  function pick(ticker: string, name?: string) {
    setCompany(name ? { ticker, name } : null);
    setError(name ? "" : `${ticker} was not found. Choose the company from the list.`);
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !company) return;
    setBusy(true);
    setError("");
    const res = await api.documents.upload(file, company.name, company.ticker, type);
    setBusy(false);
    if (!res.success) return setError(res.message);
    setFile(null);
    setCompany(null);
    if (input.current) input.current.value = ""; // so the same file can be chosen again
    await load();
  }

  async function remove(d: CompanyDocument) {
    if (!confirm(`Delete ${d.filename}? Reports will no longer use it. This cannot be undone.`)) return;
    const res = await api.documents.delete(d.id);
    setError(res.success ? "" : res.message);
    await load();
  }

  return (
    <>
      <PageHead title="Upload doc" />
      <form onSubmit={upload} className="panel grid gap-5 lg:grid-cols-[1.3fr_1fr] lg:gap-8">
        <label
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) choose(e.dataTransfer.files); }}
          className={cn("flex min-h-60 cursor-pointer flex-col items-center justify-center rounded-xl px-6 text-center transition-colors duration-300 has-focus-visible:outline-2 has-focus-visible:outline-link", over ? "bg-brand-soft" : "bg-background hover:bg-raised")}
        >
          <input ref={input} type="file" accept=".pdf" disabled={busy} onChange={(e) => choose(e.target.files)} className="sr-only" />
          <motion.span animate={{ y: over ? -6 : 0 }} transition={{ type: "spring", stiffness: 300, damping: 20 }}><FileText aria-hidden strokeWidth={1.4} className="size-12 text-link" /></motion.span>
          <span className="mt-4 max-w-full break-words text-xl font-semibold">{file ? file.name : over ? "Drop it here" : "Choose a PDF, or drop one here"}</span>
          <span className="mt-1 text-muted">{file ? "Choose another file" : "Up to 50 MB"}</span>
        </label>
        <div className="flex flex-col gap-4">
          <CompanySearch ticker={company?.ticker ?? ""} onPick={pick} />
          <Label text="Kind of filing">
            <select value={type} onChange={(e) => setType(e.target.value)} className="field">{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Label>
          <button disabled={busy || !file || !company} className="btn mt-auto">{busy ? "Uploading" : company ? `Upload for ${company.name}` : "Upload filing"}</button>
          {busy && <Working label="Reading the document so reports can search it" />}
        </div>
      </form>
      <div className="mt-4"><Problem>{error}</Problem></div>

      <h2 className="mb-3 mt-12 text-2xl font-semibold">Your filings</h2>
      {!documents ? <Skeleton className="h-32" /> : !documents.length ? <p className="text-muted">Nothing uploaded yet. Reports use a company’s filings once they are here.</p> : (
        <ul className="border-t border-line">
          <AnimatePresence initial={false}>
            {documents.map((d) => (
              <motion.li key={d.id} layout initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.35 }} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[1.4fr_1fr_8rem_auto]">
                <div className="min-w-0">
                  <p className="break-words text-lg font-medium">{d.filename}</p>
                  <p className="text-muted">{d.company}{d.ticker && ` (${d.ticker})`}, {d.report_type}</p>
                </div>
                <p className="row-start-2 sm:row-start-auto">{d.processed ? "Ready to search" : "Still being read"}</p>
                <p className="hidden text-muted sm:block">{day(d.upload_date)}</p>
                <button type="button" onClick={() => remove(d)} aria-label={`Delete ${d.filename}`} className="btn-quiet">Delete</button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </>
  );
}
