"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BriefcaseBusiness, CandlestickChart, FileText, FolderOpen, Moon, Search, Settings, SlidersHorizontal, Sun, Tag } from "lucide-react";
import { Choice, Toasts, toast } from "@/components/app/ui";
import { api, type SearchResult } from "@/lib/api";
import { money, useData, useSaved, type Currency } from "@/lib/hooks";
import { useFeed, useLive } from "@/lib/live";
import { cn } from "@/lib/utils";

const PAGES = [
  { name: "Markets", href: "/markets", icon: CandlestickChart, phone: true },
  { name: "Portfolio", href: "/portfolio", icon: BriefcaseBusiness, phone: true },
  { name: "Trade", href: "/trading", icon: Tag, phone: true },
  { name: "Strategy", href: "/optimization", icon: SlidersHorizontal, phone: false },
  { name: "Reports", href: "/reports", icon: FileText, phone: true },
  { name: "Documents", href: "/documents", icon: FolderOpen, phone: true },
  { name: "Settings", href: "/settings", icon: Settings, phone: false },
];

const FEED = {
  live: ["bg-up", "Prices are live"],
  delayed: ["bg-warn", "Prices update every minute"],
  offline: ["bg-muted-foreground", "Live prices are off"],
} as const;

function FeedStatus() {
  const [color, text] = FEED[useFeed()];
  return <p className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden className={cn("size-2 rounded-full", color)} />{text}</p>;
}

export function useTheme() {
  const [theme, setTheme] = useSaved<"dark" | "light">("theme", "dark");
  useEffect(() => { document.documentElement.classList.toggle("dark", theme === "dark"); }, [theme]);
  return [theme, setTheme] as const;
}

/** Tells the user when a watched share crosses a price they set. Works while the app is open. */
function PriceAlerts() {
  const watchlist = useData("alerts", api.watchlist.list);
  const { reload } = watchlist;
  useEffect(() => {
    window.addEventListener("finora:watchlist", reload);
    return () => window.removeEventListener("finora:watchlist", reload);
  }, [reload]);
  const items = (watchlist.data ?? []).filter((i) => i.alert_above || i.alert_below);
  const ticks = useLive(items.map((i) => i.ticker));
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const { ticker, alert_above, alert_below } of items) {
      const tick = ticks[ticker];
      if (!tick) continue;
      const hit = alert_above && tick.price >= alert_above ? ["above", alert_above] as const : alert_below && tick.price <= alert_below ? ["below", alert_below] as const : null;
      const key = `${ticker} ${hit?.join(" ")}`;
      if (hit && !told.current.has(key)) {
        told.current.add(key);
        toast(`${ticker} is ${hit[0]} ${money(hit[1], tick.currency)}. It is now ${money(tick.price, tick.currency)}.`);
      }
    }
  });
  return null;
}

function SearchBox({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useId();
  const router = useRouter();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ text: string; results: SearchResult[]; error?: string }>({ text: "", results: [] });
  const [active, setActive] = useState(0);
  const query = text.trim();

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useEffect(() => {
    if (!query) return;
    const abort = new AbortController();
    const wait = setTimeout(() => {
      api.market.search(query, abort.signal).then(
        (results) => setFound({ text: query, results }),
        (error: Error) => abort.signal.aborted || setFound({ text: query, results: [], error: error.message }),
      );
    }, 250);
    return () => { clearTimeout(wait); abort.abort(); };
  }, [query]);

  const pages = PAGES.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).map((p) => ({ href: p.href, name: p.name, note: "Page" }));
  const companies = query && found.text === query ? found.results.map((r) => ({ href: `/company/${encodeURIComponent(r.ticker)}`, name: r.name, note: [r.ticker, r.exchange].filter(Boolean).join(", ") })) : [];
  const options = query ? [...companies, ...pages] : pages;
  const go = (href: string) => { onClose(); setText(""); router.push(href); };

  return (
    <dialog ref={dialog} aria-label="Search" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()} className="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-lg border bg-popover p-0 text-popover-foreground backdrop:bg-black/60">
      <div className="flex items-center gap-3 border-b px-4">
        <Search aria-hidden className="size-4 text-muted-foreground" />
        <input
          role="combobox" aria-label="Search companies and pages" aria-expanded aria-controls={list} aria-activedescendant={options.length ? `${list}-${active}` : undefined}
          autoFocus placeholder="Company, ticker or page" value={text} onChange={(e) => { setText(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (by && options.length) { e.preventDefault(); setActive((active + by + options.length) % options.length); }
            if (e.key === "Enter" && options[active]) { e.preventDefault(); go(options[active].href); }
          }}
          className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <ul id={list} role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-2">
        {options.map((o, i) => (
          <li key={o.href} id={`${list}-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setActive(i)} onClick={() => go(o.href)} className={cn("flex cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2.5 text-sm", i === active && "bg-accent")}>
            <span className="truncate">{o.name}</span><span className="shrink-0 text-xs text-muted-foreground">{o.note}</span>
          </li>
        ))}
      </ul>
      <p role="status" className="px-5 pb-4 text-sm text-muted-foreground empty:hidden">
        {query && found.text !== query ? "Searching..." : query && found.error ? found.error : query && !companies.length ? `No companies match "${query}".` : null}
      </p>
    </dialog>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [searching, setSearching] = useState(false);
  const [theme, setTheme] = useTheme();
  const [currency, setCurrency] = useSaved<Currency>("currency", "USD");
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(true); }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  const current = (href: string) => path === href || path.startsWith(href + "/") || (href === "/markets" && path.startsWith("/company"));
  const ThemeIcon = theme === "dark" ? Sun : Moon;

  return (
    <div className="lg:pl-56">
      <a href="#content" className="sr-only z-50 rounded bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>

      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col border-r bg-background-deep px-3 py-4 lg:flex">
        <Link href="/" className="mb-6 flex items-center gap-2.5 px-2">
          <Image src="/logo1.png" alt="" width={28} height={28} className="rounded-md bg-white p-0.5" />
          <span className="font-[family-name:var(--font-outfit)] text-lg font-semibold">Finora</span>
        </Link>
        <nav aria-label="Main" className="flex-1 space-y-0.5">
          {PAGES.map(({ name, href, icon: Icon }) => (
            <Link key={href} href={href} aria-current={current(href) ? "page" : undefined} className={cn("flex h-9 items-center gap-3 rounded-md px-2.5 text-sm", current(href) ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>
              <Icon aria-hidden className={cn("size-4", current(href) && "text-brand")} />{name}
            </Link>
          ))}
        </nav>
        <div className="px-2.5"><FeedStatus /></div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-4 sm:px-6">
        <Link href="/" className="lg:hidden"><Image src="/logo1.png" alt="Finora home" width={28} height={28} className="rounded-md bg-white p-0.5" /></Link>
        <button type="button" onClick={() => setSearching(true)} className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md border px-3 text-sm text-muted-foreground hover:bg-accent sm:max-w-sm">
          <Search aria-hidden className="size-4 shrink-0" /><span className="truncate">Search companies</span>
          <kbd className="ml-auto hidden rounded border px-1.5 font-sans text-xs sm:block">Ctrl K</kbd>
        </button>
        <div className="ml-auto flex items-center gap-1">
          <Choice label="Portfolio currency" value={currency} options={[["USD", "$"], ["INR", "₹"]]} onChange={setCurrency} />
          <button type="button" aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} className="cursor-pointer rounded-md p-2.5 text-muted-foreground hover:bg-accent hover:text-foreground"><ThemeIcon aria-hidden className="size-4" /></button>
          <Link href="/settings" aria-label="Settings" className="rounded-md p-2.5 text-muted-foreground hover:bg-accent lg:hidden"><Settings aria-hidden className="size-4" /></Link>
        </div>
      </header>

      <main id="content" className="mx-auto max-w-7xl px-4 pt-6 pb-28 sm:px-6 lg:pb-12">{children}</main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden">
        {PAGES.filter((p) => p.phone).map(({ name, href, icon: Icon }) => (
          <Link key={href} href={href} aria-current={current(href) ? "page" : undefined} className={cn("flex h-14 flex-col items-center justify-center gap-1 text-[11px]", current(href) ? "font-medium" : "text-muted-foreground")}>
            <Icon aria-hidden className={cn("size-5", current(href) && "text-brand")} />{name}
          </Link>
        ))}
      </nav>

      <SearchBox open={searching} onClose={() => setSearching(false)} />
      <PriceAlerts />
      <Toasts />
    </div>
  );
}
