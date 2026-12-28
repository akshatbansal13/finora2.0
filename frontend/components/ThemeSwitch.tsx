"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const root = () => document.documentElement;
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(root(), { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};

export default function ThemeSwitch() {
  const dark = useSyncExternalStore(watch, () => root().classList.contains("dark"), () => true);
  const toggle = () => {
    root().classList.toggle("dark", !dark);
    try {
      localStorage.setItem("finora.theme", dark ? "light" : "dark"); // read by the script in app/layout.tsx
    } catch {} // storage blocked: the choice lasts until the page is reloaded
  };
  return (
    <button type="button" onClick={toggle} aria-label={dark ? "Use light theme" : "Use dark theme"} className="flex size-10 cursor-pointer items-center justify-center rounded-full material-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand">
      {dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
    </button>
  );
}
