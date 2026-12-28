"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";

/** Load data for `key`, and again when it changes. A null key loads nothing. */
export function useData<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    load().then(
      (data) => current && setState({ key, data }),
      (error: Error) => current && setState((old) => ({ key, data: old.key === key ? old.data : undefined, error: error.message })),
    );
    return () => { current = false; };
    // `load` is a new function on every render. `key` says when its result would differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
  const fresh = state.key === key;
  return {
    data: fresh ? state.data : undefined,
    error: fresh ? state.error : undefined,
    loading: key !== null && !fresh,
    reload: useCallback(() => setVersion((v) => v + 1), []),
  };
}

const listeners = new Set<() => void>();
const parsed = new Map<string, [string | null, unknown]>();

/** A setting kept in this browser and shared by every component that uses it. */
export function useSaved<T>(name: string, fallback: T): [T, (value: T) => void] {
  const key = `finora.${name}`;
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      window.addEventListener("storage", listener);
      return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
    },
    () => {
      const raw = localStorage.getItem(key);
      if (parsed.get(key)?.[0] !== raw || !parsed.has(key)) parsed.set(key, [raw, raw === null ? fallback : JSON.parse(raw)]);
      return parsed.get(key)![1] as T;
    },
    () => fallback,
  );
  const save = useCallback((next: T) => {
    localStorage.setItem(key, JSON.stringify(next));
    listeners.forEach((listener) => listener());
  }, [key]);
  return [value, save];
}

export type Currency = "USD" | "INR";

/** Formats dollar amounts in the currency chosen in the header. */
export function useMoney() {
  const [currency] = useSaved<Currency>("currency", "USD");
  const { data } = useData(currency === "INR" ? "rupee" : null, api.market.rupee);
  // Until the rate arrives, dollars are shown as dollars rather than as the wrong number of rupees.
  const rate = currency === "INR" && data ? 1 / data.usd : 1;
  const code = rate === 1 ? "USD" : "INR";
  return useCallback((usd: number, digits = 2) => money(usd * rate, code, digits), [rate, code]);
}

export function money(value: number, currency: string | null | undefined, digits = 2) {
  // Yahoo quotes London in pence and calls it GBp, which is not a currency code.
  if (currency === "GBp") return `${number(value, digits)}p`;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency: currency || "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${number(value, digits)} ${currency}`;
  }
}

export const number = (value: number, digits = 2) => value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function compact(value: number, currency?: string | null) {
  const text = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2, ...(currency ? { style: "currency", currency } : {}) }).format(value);
  return text;
}

export const percent = (value: number, digits = 2) => `${value > 0 ? "+" : ""}${number(value, digits)}%`;

/** The server's plain timestamps are UTC, which browsers would otherwise read as local time. */
export function day(value: string, time = false) {
  const date = new Date(/T.*(Z|[+-]\d\d:\d\d)$/.test(value) || !value.includes("T") ? value : value + "Z");
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : value.includes("T") ? {} : { timeZone: "UTC" }) });
}
