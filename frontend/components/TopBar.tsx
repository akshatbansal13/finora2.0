import Link from "next/link";
import { Settings } from "lucide-react";
import ThemeSwitch from "@/components/ThemeSwitch";

export default function TopBar() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 flex items-center justify-between bg-gradient-to-b from-background via-background/80 to-transparent px-6 pb-6 pt-4">
      <Link href="/" className="flex items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-brand">
        <span className="flex size-10 items-center justify-center rounded-xl border border-foreground/15 bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a 28 px logo gains nothing from the optimiser */}
          <img src="/logo1.png" alt="" className="size-7 object-contain" />
        </span>
        <span className="font-display text-2xl text-foreground">Finora</span>
      </Link>
      <div className="flex items-center gap-2">
        <ThemeSwitch />
        <Link href="/settings" aria-label="Settings" className="flex size-10 items-center justify-center rounded-full material-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand">
          <Settings aria-hidden className="size-4" />
        </Link>
      </div>
    </header>
  );
}
