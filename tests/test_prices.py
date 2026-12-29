import threading
import time
from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest
from yfinance.exceptions import YFPricesMissingError

from backend.errors import Unavailable
from backend.services import cache, live, market_data
from backend.services.market_data import MarketDataService


def known(price, seconds_ago):
    return {"current_price": price, "as_of": (datetime.now(timezone.utc) - timedelta(seconds=seconds_ago)).isoformat()}


def test_pages_get_the_last_price_at_once_and_a_new_one_next(monkeypatch):
    release, fetched = threading.Event(), threading.Event()

    def slow(self, ticker):
        release.wait(5)
        cache.put(f"last_price:{ticker}", known(2, 0), 60)
        fetched.set()
        return known(2, 0)

    monkeypatch.setattr(MarketDataService, "get_stock_price", slow)
    cache.put("last_price:SLOW", known(1, 300), 60)
    service = MarketDataService()
    assert service.get_prices(["SLOW"], wait=False)["SLOW"]["current_price"] == 1  # returned while the fetch is still blocked
    release.set()
    assert fetched.wait(5)
    assert service.get_prices(["SLOW"], wait=False)["SLOW"]["current_price"] == 2
    cache.put("last_price:SLOW", known(1, 300), 60)
    assert service.get_prices(["SLOW"])["SLOW"]["current_price"] == 2  # callers that need a fresh price still wait


def test_orders_fill_at_the_streamed_price_only_when_it_is_newer(client, portfolio, monkeypatch):
    monkeypatch.setattr(live.hub, "last", {})
    buy = lambda: client.post("/trading/buy", json={"portfolio_id": portfolio, "ticker": "INFY.NS", "quantity": 1}).json()["data"]["current_price"]
    live.hub._update("INFY.NS", 1200, 2.0, "INR", 0.01, "OPEN", True)
    assert buy() == 10  # fetched after that tick
    live.hub.last["INFY.NS"]["time"] += 60
    live.hub.last["INFY.NS"]["exchange_rate"] = 0.02  # the rate a stream started with may be hours old
    assert buy() == 12
    live.hub.last["INFY.NS"]["live"] = False
    assert buy() == 10


def test_a_missing_price_makes_the_page_ask_again(client, portfolio, monkeypatch):
    client.post("/trading/buy", json={"portfolio_id": portfolio, "ticker": "AAPL", "quantity": 1})
    performance = lambda: client.get(f"/portfolio/{portfolio}/performance").json()["data"]
    assert performance()["refreshing"] is False
    monkeypatch.setattr(MarketDataService, "get_prices", lambda self, tickers, wait=True: {})
    assert performance()["refreshing"] is True


def test_a_failed_rate_is_not_waited_for_by_every_stock(monkeypatch):
    calls = []

    def fail(self, currency):
        calls.append(currency)
        raise Unavailable("no rate")

    monkeypatch.setattr(MarketDataService, "_usd_rate", fail)
    monkeypatch.setattr(market_data, "_rate_retry_at", {})
    for _ in range(3):
        with pytest.raises(Unavailable):
            MarketDataService().get_usd_rate("INR")
    assert len(calls) == 1
    market_data._rate_retry_at["INR"] = time.monotonic() - 1
    with pytest.raises(Unavailable):
        MarketDataService().get_usd_rate("INR")
    assert len(calls) == 2


def test_an_old_price_of_a_sold_stock_also_makes_the_page_ask_again(client, portfolio, monkeypatch):
    for side in ("buy", "sell"):
        client.post(f"/trading/{side}", json={"portfolio_id": portfolio, "ticker": "AAPL", "quantity": 1})
    fresh = MarketDataService.get_stock_price
    monkeypatch.setattr(MarketDataService, "get_prices", lambda self, tickers, wait=True: {t: {**fresh(self, t), **known(100, 300)} for t in tickers})
    performance = client.get(f"/portfolio/{portfolio}/performance").json()["data"]
    assert performance["diversification"] == [] and performance["refreshing"] is True


def test_a_stuck_request_is_retried_and_never_looks_like_a_missing_stock(client, monkeypatch):
    bars = pd.DataFrame({"Open": 1.0, "High": 1.0, "Low": 1.0, "Close": 1.0, "Volume": 1}, index=pd.to_datetime(["2026-01-02"]))

    def ask(ticker, *answers):
        left = list(answers)

        class Ticker:
            history_metadata = {"currency": "USD"}

            def __init__(self, _):
                pass

            def history(self, **_):
                answer = left.pop(0)
                if isinstance(answer, Exception):
                    raise answer
                return answer

        monkeypatch.setattr(market_data.yf, "Ticker", Ticker)
        return client.get(f"/market/{ticker}/history").status_code

    missing = YFPricesMissingError("X", "")
    assert ask("STUCK1", TimeoutError(), bars) == 200
    assert ask("STUCK2", TimeoutError(), TimeoutError()) == 503  # the page tries a 503 again, but not a 404
    assert ask("STUCK3", missing, bars) == 200
    assert ask("STUCK4", missing, missing) == 404


def test_pages_open_the_oldest_portfolio(client):
    made = [client.post("/portfolio/", json={"name": name, "initial_balance": 1000}).json()["data"]["id"] for name in ("Old", "New")]
    listed = [p["id"] for p in client.get("/portfolio/").json()["data"]]
    assert listed == sorted(listed) and set(made) <= set(listed)
