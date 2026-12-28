"use client";

import { usePathname } from "next/navigation";
import { MotionConfig } from "framer-motion";
import TopBar from "@/components/TopBar";
import Dock from "@/components/Dock";
import EnvironmentBackground from "@/components/EnvironmentBackground";

/** Full-screen pages with no app chrome. They are always dark, whatever theme the app uses. */
const CINEMA = ["/", "/film"];

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const cinema = CINEMA.includes(usePathname());
  return (
    <MotionConfig reducedMotion="user">
      <div className={cinema ? "dark bg-background text-foreground" : ""}>
        <EnvironmentBackground />
        {!cinema && <TopBar />}
        <main className={cinema ? "" : "relative z-10 mx-auto max-w-[1440px] px-4 pb-36 pt-24 sm:px-6"}>{children}</main>
        {!cinema && <Dock />}
      </div>
    </MotionConfig>
  );
}
