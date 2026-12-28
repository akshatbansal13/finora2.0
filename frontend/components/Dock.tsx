"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { Briefcase, FileText, LineChart, Sparkles, Upload, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS: { name: string; href: string; icon: LucideIcon }[] = [
  { name: "Portfolio", href: "/portfolio", icon: Briefcase },
  { name: "Trading", href: "/trading", icon: LineChart },
  { name: "Optimize", href: "/optimization", icon: Sparkles },
  { name: "Reports", href: "/reports", icon: FileText },
  { name: "Documents", href: "/documents", icon: Upload },
];

function DockItem({ name, href, icon: Icon, active, pointer }: (typeof ITEMS)[number] & { active: boolean; pointer: MotionValue<number> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useTransform(pointer, (x) => {
    const box = ref.current?.getBoundingClientRect();
    return box ? x - box.x - box.width / 2 : Infinity;
  });
  // The icon grows upwards as the pointer comes near; the name under it stays still.
  const scale = useSpring(useTransform(near, [-110, 0, 110], [1, 1.45, 1]), { mass: 0.1, stiffness: 170, damping: 13 });

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex w-[4.1rem] flex-col items-center gap-1 rounded-2xl py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand sm:w-20",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {active && <motion.span layoutId="dock-active" className="absolute inset-0 rounded-2xl bg-foreground/10" transition={{ type: "spring", stiffness: 220, damping: 28 }} />}
      <motion.span ref={ref} style={{ scale }} className={cn("relative origin-bottom", active && "text-brand")}>
        <Icon aria-hidden className="size-5" />
      </motion.span>
      <span className="relative">{name}</span>
    </Link>
  );
}

export default function Dock() {
  const pathname = usePathname();
  const pointer = useMotionValue(Infinity);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center">
      <motion.nav
        aria-label="Main"
        initial={{ y: 50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 26, delay: 0.2 }}
        className="material-dock pointer-events-auto flex rounded-3xl p-1.5"
        onMouseMove={(e) => pointer.set(e.clientX)}
        onMouseLeave={() => pointer.set(Infinity)}
      >
        {ITEMS.map((item) => <DockItem key={item.href} {...item} active={pathname === item.href} pointer={pointer} />)}
      </motion.nav>
    </div>
  );
}
