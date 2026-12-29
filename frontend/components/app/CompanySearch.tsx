"use client";

import { useEffect, useId, useState } from "react";
import { api, type Company } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Label } from "./ui";

/** Finds any listed company by name or ticker. A ticker the search does not list is picked without a name. */
export default function CompanySearch({ ticker, onPick }: { ticker: string; onPick: (ticker: string, name?: string) => void }) {
  const [text, setText] = useState<string | null>(null); // null while nothing is being typed
  const [found, setFound] = useState<{ query: string; companies: Company[]; error: string } | null>(null);
  const [active, setActive] = useState(0);
  const id = useId();

  const query = text?.trim() ?? "";
  const done = found?.query === query ? found : null;
  const companies = done?.companies ?? [];

  useEffect(() => {
    if (!query) return;
    let current = true;
    const wait = setTimeout(async () => { // wait for typing to stop
      const res = await api.market.search(query);
      if (!current) return;
      setActive(0);
      // An index such as ^NSEI has a price but cannot be bought.
      setFound({ query, companies: res.success ? res.data.filter((c) => !c.ticker.startsWith("^")) : [], error: res.success ? "" : res.message });
    }, 250);
    return () => { current = false; clearTimeout(wait); };
  }, [query]);

  function choose(choice: string, name?: string) {
    onPick(choice, name);
    setText(null);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!query) return;
    if (e.key === "Escape") setText(null);
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && companies.length) {
      e.preventDefault();
      setActive((active + (e.key === "ArrowDown" ? 1 : companies.length - 1)) % companies.length);
    } else if (e.key === "Enter" || (e.key === "Tab" && companies.length)) {
      if (e.key === "Enter") e.preventDefault(); // choosing a company must never place the order
      if (companies.length) choose(companies[active].ticker, companies[active].name);
      else if (done && !query.includes(" ")) choose(query.toUpperCase()); // a ticker the search does not list
    }
  }

  return (
    <div className="relative">
      <Label text="Company or ticker">
        <input
          role="combobox" aria-expanded={!!query} aria-controls={id} aria-autocomplete="list"
          aria-activedescendant={companies.length ? `${id}-${active}` : undefined}
          value={text ?? ticker} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => setText(null)} onKeyDown={onKeyDown}
          autoComplete="off" spellCheck={false} maxLength={60} placeholder="Search Tata Motors, Apple, INFY.NS" className="field"
        />
      </Label>
      {query && (
        <div className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-lg">
          <ul id={id} role="listbox" aria-label="Companies">
            {companies.map((c, i) => (
              <li
                key={c.ticker} id={`${id}-${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()} onClick={() => choose(c.ticker, c.name)} onMouseEnter={() => setActive(i)}
                className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2", i === active && "bg-raised")}
              >
                <span className="min-w-0">{c.name}</span>
                <span className="shrink-0 text-right text-[0.9375rem] text-muted">{c.ticker}{c.exchange && `, ${c.exchange}`}</span>
              </li>
            ))}
          </ul>
          {!companies.length && (
            <p role="status" className="px-3 py-2.5 text-[0.9375rem] text-muted">
              {!done ? "Searching" : done.error || "No match. Try the full company name or its exact ticker."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
