"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import Logo from "@/components/Logo";
import { cn } from "@/lib/utils";

const PAGES = [
  ["/dashboard", "Overview"],
  ["/trading", "Trade"],
  ["/optimization", "Rebalance"],
  ["/reports", "Research"],
  ["/documents", "Upload doc"],
  ["/settings", "Settings"],
] as const;

/** A solid column at the edge of the page. On a phone it is a bar whose menu opens in the page and pushes it down. */
export default function Nav({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="border-b border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between px-4 py-3 lg:px-5 lg:py-7">
        <Logo />
        <button
          type="button"
          aria-expanded={open}
          aria-controls="pages"
          onClick={() => setOpen(!open)}
          className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-base font-medium lg:hidden"
        >
          {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />} Menu
        </button>
      </div>
      <nav
        id="pages"
        aria-label="Main"
        className={cn("grid transition-[grid-template-rows,visibility] duration-300 ease-out lg:visible lg:block lg:flex-1", open ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr]")}
      >
        <ul className="space-y-1 overflow-hidden px-2 lg:flex lg:h-full lg:flex-col lg:px-3">
          {PAGES.map(([href, name]) => {
            const here = path === href;
            return (
              <li key={href} className="last:pb-3 lg:last:mt-auto">
                <Link
                  href={href}
                  aria-current={here ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn("group relative flex min-h-[2.875rem] items-center rounded-lg px-3.5 text-lg tracking-[-0.02em] transition-colors duration-300 focus-visible:-outline-offset-4 focus-visible:outline-current", here ? "font-bold text-brand-ink" : "font-medium text-muted hover:text-foreground")}
                >
                  {here && <motion.span layoutId="here" transition={{ type: "spring", stiffness: 320, damping: 32 }} className="absolute inset-0 rounded-lg bg-brand" />}
                  <span className={cn("relative transition-transform duration-300 ease-out", !here && "group-hover:translate-x-1.5")}>{name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
