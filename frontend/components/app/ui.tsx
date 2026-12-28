"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** Rises into place the first time it is seen. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** A number that rolls from its last value to the next. */
export function Rolling({ value, format, className }: { value: number; format: (value: number) => string; className?: string }) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const still = useReducedMotion();
  useEffect(() => {
    const run = animate(shown.current, value, {
      duration: still ? 0 : 0.6,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        shown.current = v;
        if (node.current) node.current.textContent = format(v);
      },
    });
    return () => run.stop();
  }, [value, format, still]);
  return <span ref={node} className={cn("tabular-nums", className)}>{format(value)}</span>;
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <h1 className="text-4xl font-semibold leading-none sm:text-5xl">{title}</h1>
      {children}
    </div>
  );
}

export function Label({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[0.9375rem] font-medium">{text}</span>
      {children}
    </label>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-base text-down">{children}</p> : null;
}

export function Working({ label }: { label: string }) {
  return (
    <div role="status">
      <p className="text-base text-muted">{label}</p>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-raised"><div className="working h-full w-1/3 rounded-full bg-brand" /></div>
    </div>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

/** One number with its name. */
export function Figure({ name, children, className }: { name: string; children: ReactNode; className?: string }) {
  return (
    <div>
      <dt className="text-[0.9375rem] text-muted">{name}</dt>
      <dd className={cn("mt-0.5 text-xl font-semibold tabular-nums sm:text-2xl", className)}>{children}</dd>
    </div>
  );
}
