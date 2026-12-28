"use client";

import { useEffect, useSyncExternalStore } from "react";
import { API_BASE } from "@/lib/api";

export interface Tick {
  symbol: string; price: number; price_usd: number; change_pct: number; currency: string; market: "OPEN" | "CLOSED" | null; live: boolean; time: number;
}
export type Feed = "live" | "delayed" | "offline";

/* One socket serves the whole app. Components say which symbols they show and the socket follows. */
const wanted = new Map<string, number>();
const listeners = new Set<() => void>();
let ticks: Record<string, Tick> = {};
let feed: Feed = "offline";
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
    if ("live" in message) feed = message.live ? "live" : "delayed";
    if (message.ticks?.length) ticks = { ...ticks, ...Object.fromEntries(message.ticks.map((tick: Tick) => [tick.symbol, tick])) };
    notify();
  };
  current.onclose = () => {
    if (socket !== current) return;
    socket = null;
    feed = "offline";
    notify();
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

export const useFeed = () => useSyncExternalStore<Feed>(subscribe, () => feed, () => "offline");
