"use client";

import { usePathname } from "next/navigation";
import { motion, MotionConfig } from "framer-motion";
import Nav from "@/components/app/Nav";

/** Full-screen pages with their own look, outside the app shell. */
const CINEMA = ["/", "/film"];

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <MotionConfig reducedMotion="user">
      {CINEMA.includes(path) ? (
        <main>{children}</main>
      ) : (
        <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
          <Nav path={path} />
          <motion.main
            key={path}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto w-full min-w-0 max-w-[76rem] px-4 pb-20 pt-7 sm:px-8 lg:pt-12"
          >
            {children}
          </motion.main>
        </div>
      )}
    </MotionConfig>
  );
}
