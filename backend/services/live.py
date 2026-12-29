"""Streams prices to browsers. One upstream connection is shared by every client."""
import asyncio
import json
import time
from datetime import datetime

import websockets
import yfinance as yf
from fastapi import WebSocket

from backend.errors import AppError
from backend.services.market_data import TICKER, market_data

UPSTREAM = "wss://streamer.finance.yahoo.com/?version=2"
MAX_SYMBOLS = 50
SEND_EVERY = 0.5  # seconds; busy stocks tick far faster than anyone can read
POLL_AFTER = 60


class LiveHub:
    def __init__(self):
        self.clients: dict[WebSocket, set[str]] = {}
        self.last: dict[str, dict] = {}
        self.changed: set[str] = set()
        self.upstream_ok = False
        self._tasks: list[asyncio.Task] = []
        self._socket = None
        self._decoder = yf.AsyncWebSocket(verbose=False)

    @property
    def symbols(self) -> set[str]:
        return set().union(*self.clients.values())

    async def join(self, client: WebSocket) -> None:
        self.clients[client] = set()
        if not self._tasks:
            self._tasks = [asyncio.create_task(run()) for run in (self._stream, self._broadcast, self._poll)]

    async def leave(self, client: WebSocket) -> None:
        self.clients.pop(client, None)
        if not self.clients:
            await self.stop()

    async def stop(self) -> None:
        tasks, self._tasks, self._socket, self.upstream_ok = self._tasks, [], None, False
        for task in tasks:
            task.cancel()

    async def subscribe(self, client: WebSocket, symbols: list) -> None:
        wanted = {s for s in symbols if isinstance(s, str) and TICKER.fullmatch(s)}
        self.clients[client] = set(sorted(wanted)[:MAX_SYMBOLS])
        await self._fetch({s for s in self.clients[client] if s not in self.last})
        await client.send_json({
            "type": "snapshot", "live": self.upstream_ok,
            "ticks": [self.last[s] for s in self.clients.get(client, ()) if s in self.last],
        })
        await self._subscribe_upstream()
        # Prices left from an earlier visit were sent above. Newer ones follow with the next broadcast.
        await self._fetch({s for s in self.clients.get(client, ()) if self.last.get(s, {"time": 0})["time"] < time.time() - POLL_AFTER})

    def freshest(self, price: dict, symbol: str) -> dict:
        """`price`, or the streamed one if that is newer, so an order fills at what the reader sees."""
        tick = self.last.get(symbol)
        if not tick or not tick["live"] or tick["time"] <= datetime.fromisoformat(price["as_of"]).timestamp():
            return price
        return {**price, "current_price": tick["price"] * price["exchange_rate"], "native_price": tick["price"]}

    async def _subscribe_upstream(self) -> None:
        if self._socket and self.symbols:
            try:
                await self._socket.send(json.dumps({"subscribe": sorted(self.symbols)}))
            except websockets.ConnectionClosed:
                pass  # _stream is already reconnecting

    async def _fetch(self, symbols: set[str]) -> None:
        """Fill in prices over plain HTTP: first paint, and symbols the stream is quiet on."""
        prices = await asyncio.to_thread(market_data.get_prices, list(symbols)) if symbols else {}
        for symbol, p in prices.items():
            self._update(symbol, p["native_price"], p["day_change_pct"], p["native_currency"], p["exchange_rate"], p["market_state"], False)

    def _update(self, symbol, price, change_pct, currency, rate, market, live) -> None:
        self.last[symbol] = {
            "symbol": symbol, "price": price, "price_usd": price * rate, "change_pct": change_pct,
            "currency": currency, "exchange_rate": rate, "market": market, "live": live, "time": time.time(),
        }
        self.changed.add(symbol)

    async def _stream(self) -> None:
        # Iterating over connect() reconnects with backoff whenever the connection drops.
        async for socket in websockets.connect(UPSTREAM):
            try:
                self._socket, self.upstream_ok = socket, True
                await self._subscribe_upstream()
                async for message in socket:
                    tick = self._decoder._decode_message(json.loads(message).get("message", ""))
                    known = self.last.get(tick.get("id"))
                    # The first price also carries the currency and exchange rate, so wait for it.
                    # Prices outside regular hours are left out, as they are everywhere else in the app.
                    if known and tick.get("price") and str(tick.get("market_hours")) in ("1", "REGULAR_MARKET"):
                        change = tick.get("change_percent", known["change_pct"])
                        self._update(tick["id"], float(tick["price"]), float(change), known["currency"], known["exchange_rate"], "OPEN", True)
            except websockets.ConnectionClosed:
                pass
            finally:
                self._socket, self.upstream_ok = None, False

    async def _broadcast(self) -> None:
        while True:
            await asyncio.sleep(SEND_EVERY)
            changed, self.changed = self.changed, set()
            for client, symbols in list(self.clients.items()):
                ticks = [self.last[s] for s in symbols & changed]
                if ticks:
                    await self._send(client, {"type": "ticks", "ticks": ticks})

    async def _poll(self) -> None:
        while True:
            await asyncio.sleep(20)
            for client in list(self.clients):
                await self._send(client, {"type": "status", "live": self.upstream_ok})
            await self._subscribe_upstream()
            cutoff = time.time() - POLL_AFTER
            await self._fetch({s for s in self.symbols if self.last.get(s, {"time": 0})["time"] < cutoff})
            await self._update_rates()

    async def _update_rates(self) -> None:
        """The stream carries no exchange rates, so a stock that trades all day would keep its first one."""
        for currency in {self.last[s]["currency"] for s in self.symbols if s in self.last}:
            try:
                rate = await asyncio.to_thread(market_data.get_usd_rate, currency)
            except AppError:
                continue
            for symbol in self.symbols & self.last.keys():
                tick = self.last[symbol]
                if tick["currency"] == currency and tick["exchange_rate"] != rate:
                    self.last[symbol] = {**tick, "exchange_rate": rate, "price_usd": tick["price"] * rate}
                    self.changed.add(symbol)

    async def _send(self, client: WebSocket, message: dict) -> None:
        try:
            # A stalled browser must not hold up everyone else.
            await asyncio.wait_for(client.send_json(message), timeout=5)
        except Exception:
            self.clients.pop(client, None)


hub = LiveHub()
