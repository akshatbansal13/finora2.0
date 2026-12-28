"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { number } from "@/lib/hooks";

export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ title, action, className, children }: { title?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-lg border bg-card p-4 sm:p-5", className)}>
      {title && (
        <div className="mb-4 flex min-h-7 flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const styles = {
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  plain: "border border-input hover:bg-accent",
  quiet: "text-muted-foreground hover:bg-accent hover:text-foreground",
  danger: "bg-destructive text-background hover:opacity-90",
};

export function Button({ look = "plain", busy, className, children, ...props }: ComponentProps<"button"> & { look?: keyof typeof styles; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={cn("inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50", styles[look], className)}
    >
      {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

const control = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground";

export function Field({ label, hint, className, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</label>
      <input id={id} {...props} aria-describedby={hint ? `${id}-hint` : undefined} className={control} />
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Select({ label, hideLabel, className, children, ...props }: ComponentProps<"select"> & { label: string; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-xs font-medium text-muted-foreground"}>{label}</label>
      <select id={id} {...props} className={cn(control, "cursor-pointer")}>{children}</select>
    </div>
  );
}

/** A small set of choices where one is always selected. */
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md border p-0.5">
      {options.map(([key, text]) => (
        <button
          key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}
          className={cn("h-7 cursor-pointer rounded px-2.5 text-xs font-medium", key === value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
        >{text}</button>
      ))}
    </div>
  );
}

/** A signed percentage. The arrow and sign carry the direction, so colour is never the only cue. */
export function Change({ value, digits = 2, className }: { value: number | null | undefined; digits?: number; className?: string }) {
  if (value == null) return <span className="text-muted-foreground">n/a</span>;
  const flat = Math.abs(value) < 0.5 * 10 ** -digits;
  const Icon = value > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 tabular-nums", flat ? "text-muted-foreground" : value > 0 ? "text-up" : "text-down", className)}>
      {!flat && <Icon aria-hidden className="size-3" />}
      <span className="sr-only">{flat ? "unchanged" : value > 0 ? "up" : "down"}</span>
      {number(Math.abs(value), digits)}%
    </span>
  );
}

export function Stats({ items, className }: { items: [label: string, value: ReactNode, hint?: string][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3", className)}>
      {items.map(([label, value, hint]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 truncate font-medium tabular-nums">{value}</dd>
          {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Table({ label, head, children }: { label: string; head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-sm whitespace-nowrap tabular-nums [&_td]:border-t [&_td]:py-2.5 [&_td]:pl-4 [&_td]:text-right [&_td:first-child]:pl-0 [&_td:first-child]:text-left [&_th]:pb-2 [&_th]:pl-4 [&_th]:text-right [&_th:first-child]:pl-0 [&_th:first-child]:text-left">
        <thead className="text-xs text-muted-foreground"><tr>{head.map((h, i) => <th key={i} scope="col" className="font-medium">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Note({ kind = "info", children }: { kind?: "info" | "error" | "warn"; children: ReactNode }) {
  return (
    <div role={kind === "error" ? "alert" : undefined} className={cn("rounded-md border px-3.5 py-2.5 text-sm", kind === "error" ? "border-destructive/50 text-destructive" : kind === "warn" ? "border-warn/50 text-warn" : "text-muted-foreground")}>
      {children}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="flex max-w-md flex-col items-center gap-3 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export const Loading = ({ className = "h-24" }: { className?: string }) => (
  <div role="status" aria-label="Loading" className={cn("w-full animate-pulse rounded-md bg-muted", className)} />
);

/** Shows the right thing while data loads, fails or arrives. */
export function Load<T>({ from, className, children }: { from: { data?: T; error?: string; loading: boolean; reload: () => void }; className?: string; children: (data: T) => ReactNode }) {
  if (from.data !== undefined) return <>{children(from.data)}</>;
  if (from.error) return <Note kind="error">{from.error} <button type="button" onClick={from.reload} className="cursor-pointer font-medium underline">Try again</button></Note>;
  return <Loading className={className} />;
}

export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border bg-popover p-0 text-popover-foreground backdrop:bg-black/60">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 id={id} className="font-semibold">{title}</h2>
          <Button look="quiet" aria-label="Close" className="-mr-2 px-2" onClick={onClose}><X aria-hidden className="size-4" /></Button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}

/* Short messages in the corner, readable by screen readers. */
type Toast = { id: number; text: string; kind: "info" | "error" };
let toasts: Toast[] = [];
let next = 1;
const watchers = new Set<() => void>();
const update = (list: Toast[]) => { toasts = list; watchers.forEach((w) => w()); };
const empty: Toast[] = [];

export function toast(text: string, kind: Toast["kind"] = "info") {
  const id = next++;
  update([...toasts, { id, text, kind }]);
  setTimeout(() => update(toasts.filter((t) => t.id !== id)), kind === "error" ? 9000 : 5000);
}

export function Toasts() {
  const list = useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w); }; }, () => toasts, () => empty);
  return (
    <div aria-live="polite" className="fixed right-4 bottom-20 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 lg:bottom-4">
      {list.map((t) => (
        <div key={t.id} className={cn("rounded-md border bg-popover px-4 py-3 text-sm shadow-lg", t.kind === "error" && "border-destructive/60 text-destructive")}>{t.text}</div>
      ))}
    </div>
  );
}
