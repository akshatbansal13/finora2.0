import { useEffect, useState } from "react";
import saved from "./prices.json"; // shown until the live prices arrive, or if they never do
import { api } from "@/lib/api";

export const STOCKS = [
  ["Apple", "AAPL", "USD"], ["Alphabet", "GOOGL", "USD"], ["Microsoft", "MSFT", "USD"], ["Nvidia", "NVDA", "USD"],
  ["Reliance", "RELIANCE.NS", "INR"], ["HDFC Bank", "HDFCBANK.NS", "INR"], ["Adani Power", "ADANIPOWER.NS", "INR"], ["Jio Platforms", "JPL.NS", "INR"],
] as const;
export type Point = { time: number; close: number };

const HOUR = 3_600_000;
const RUPEES = "INR=X"; // rupees to the dollar
const points = (ticker: keyof typeof saved): Point[] => saved[ticker].map(([date, close]) => ({ time: Date.parse(date as string), close: close as number }));
const SAVED = { prices: STOCKS.map(([, ticker]) => points(ticker)), rupees: points(RUPEES) };

export const day = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The last 12 months for every stock and the exchange rate, or null when any of them is missing. */
async function loadYear(): Promise<typeof SAVED | null> {
  const all = await Promise.all([RUPEES, ...STOCKS.map(([, ticker]) => ticker)].map((ticker) => api.market.history(ticker, "1y", "1d", true)));
  if (!all.every((r) => r.success && r.data.length > 1)) return null;
  const [rupees, ...prices] = all.map((r) => r.data.map((p) => ({ time: Date.parse(p.date), close: p.close })));
  return { prices, rupees };
}
let loading: ReturnType<typeof loadYear> | undefined; // sections that ask at the same moment share one request

/** Every visit asks for the 12 months up to now, and a page left open asks again each hour. */
export function useYear() {
  const [year, setYear] = useState(SAVED);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let left = false;
    const refresh = async () => {
      const live = await (loading ??= loadYear().finally(() => { loading = undefined; }));
      if (left) return;
      if (live) setYear(live);
      setOffline(!live);
    };
    refresh();
    const timer = setInterval(refresh, HOUR);
    return () => { left = true; clearInterval(timer); };
  }, []);
  return { ...year, offline };
}
