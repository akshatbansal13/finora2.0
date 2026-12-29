"use client";

import { useEffect, useSyncExternalStore } from "react";
import { API_BASE, type Performance, type Position } from "@/lib/api";

export interface Tick {
  symbol: string;
  price: number;
  price_usd: number;
  change_pct: number;
  currency: string;
  exchange_rate: number;
  live: boolean;
  /** Seconds, by the server's clock. */
  time: number;
}

/* One socket serves the whole app. Components say which symbols they show and the socket follows. */
const wanted = new Map<string, number>();
const listeners = new Set<() => void>();
let ticks: Record<string, Tick> = {};
let socket: WebSocket | null = null;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const notify = () => listeners.forEach((listener) => listener());

function connect() {
  if (socket || !wanted.size) return;
  const current = (socket = new WebSocket(API_BASE.replace(/^http/, "ws") + "/ws/market"));
  current.onopen = () => { failures = 0; sync(); };
  current.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.ticks?.length) ticks = { ...ticks, ...Object.fromEntries(message.ticks.map((tick: Tick) => [tick.symbol, tick])) };
    notify();
  };
  current.onclose = () => {
    if (socket !== current) return;
    socket = null;
    if (wanted.size) setTimeout(connect, Math.min(30_000, 1000 * 2 ** failures++));
  };
}

function sync() {
  // A page change removes and adds symbols together, so wait for both.
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!wanted.size) {
      const old = socket;
      socket = null;
      old?.close();
    } else if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ subscribe: [...wanted.keys()] }));
    } else connect();
  }, 100);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const none = {};

/** Latest prices by symbol. A symbol is missing until its first price arrives. */
export function useLive(symbols: string[]): Record<string, Tick> {
  const key = [...new Set(symbols)].sort().join(" ");
  useEffect(() => {
    const list = key ? key.split(" ") : [];
    for (const symbol of list) wanted.set(symbol, (wanted.get(symbol) ?? 0) + 1);
    sync();
    return () => {
      for (const symbol of list) {
        const count = wanted.get(symbol)! - 1;
        if (count) wanted.set(symbol, count);
        else wanted.delete(symbol);
      }
      sync();
    };
  }, [key]);
  return useSyncExternalStore(subscribe, () => ticks, () => none);
}

/** True once a stock has traded on a later day than the one its figures are from. */
export const isNewDay = (p: Position, tick: Tick | undefined) => !!tick?.live && p.session_end !== null && tick.time >= p.session_end;

/** A portfolio revalued at newer prices. */
export function atLivePrices(perf: Performance, ticks: Record<string, Tick>): Performance {
  let moved = 0, today = 0;
  const positions = perf.diversification.map((p) => {
    const tick = ticks[p.ticker];
    if (!tick || tick.time <= (p.price_time ?? 0)) return p;
    const paid = p.market_value - p.profit_loss;
    const market_value = tick.price_usd * p.quantity;
    moved += market_value - p.market_value;
    // Without a fetched price, or on a new day, the difference is more than today's.
    if (p.price_time !== null && !isNewDay(p, tick)) today += market_value - p.market_value;
    return { ...p, current_price: tick.price_usd, market_value, profit_loss: market_value - paid, return_pct: paid > 0 ? (market_value / paid - 1) * 100 : 0 };
  });
  if (!moved) return perf;
  const total_market_value = perf.total_market_value + moved;
  const current_portfolio_value = perf.current_portfolio_value + moved;
  const total_profit_loss = perf.total_profit_loss + moved;
  const started = perf.current_portfolio_value - perf.total_profit_loss;
  const day_change = perf.day_change + today;
  return {
    ...perf, total_market_value, current_portfolio_value, total_profit_loss, day_change,
    total_return_pct: started > 0 ? (total_profit_loss / started) * 100 : 0,
    day_change_pct: current_portfolio_value !== day_change ? (day_change / (current_portfolio_value - day_change)) * 100 : 0,
    diversification: positions.map((p) => ({ ...p, weight_pct: total_market_value > 0 ? (p.market_value / total_market_value) * 100 : 0 })),
  };
}
