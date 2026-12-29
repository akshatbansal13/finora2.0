from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest

from backend.database import SessionLocal
from backend.models import Portfolio, Transaction
from backend.services.market_data import MarketDataService


def buy(client, portfolio, quantity, side="buy", ticker="AAPL"):
    assert client.post(f"/trading/{side}", json={"portfolio_id": portfolio, "ticker": ticker, "quantity": quantity}).status_code == 200


def move_back(portfolio, days):
    """Pretend everything so far happened days ago."""
    with SessionLocal() as db:
        db.get(Portfolio, portfolio).created_at = datetime.now(timezone.utc) - timedelta(days=days, minutes=1)
        for t in db.query(Transaction).filter(Transaction.portfolio_id == portfolio):
            t.transaction_date = datetime.now(timezone.utc) - timedelta(days=days)
        db.commit()


def test_today_counts_only_what_was_owned(client, portfolio):
    today = lambda: client.get(f"/portfolio/{portfolio}/performance").json()["data"]["day_change"]
    buy(client, portfolio, 4)
    assert today() == pytest.approx(0)
    move_back(portfolio, 3)
    assert today() == pytest.approx(4)  # four held overnight, each up from 99 to 100
    buy(client, portfolio, 2)
    assert today() == pytest.approx(4)
    buy(client, portfolio, 6, "sell")
    assert today() == pytest.approx(4)  # selling everything keeps the day's gain


def test_trade_times_carry_their_time_zone(client, portfolio):
    buy(client, portfolio, 1)
    sent = datetime.fromisoformat(client.get(f"/trading/history/{portfolio}").json()["data"][0]["transaction_date"])
    assert abs(sent - datetime.now(timezone.utc)) < timedelta(minutes=1)


def test_history_follows_the_trades(client, portfolio, monkeypatch):
    asked = []

    def history(self, ticker, period="1mo", interval="1d", native=False):
        asked.append(interval)
        step = {"5m": "5min", "15m": "15min", "1h": "1h", "1d": "1D"}[interval]
        times = pd.date_range(end=pd.Timestamp.now("UTC").floor(step), periods=400, freq=step)
        return [{"date": t.strftime("%Y-%m-%d") if interval == "1d" else t.isoformat(), "close": 110.0} for t in times]

    monkeypatch.setattr(MarketDataService, "get_historical_data", history)
    curve = lambda span: client.get(f"/portfolio/{portfolio}/history?span={span}").json()["data"]
    assert [p["value"] for p in curve("all")] == [1000]  # nothing bought yet

    buy(client, portfolio, 5)
    move_back(portfolio, 3)
    week = curve("1w")
    assert week[0]["value"] == 1000 and week[-1]["value"] == 1050  # five bought at 100, now 110
    assert curve("1d")[0]["date"] > week[0]["date"]
    move_back(portfolio, 200)
    year = curve("1y")
    assert year[0]["value"] == 1000 and year[1]["value"] == 1050 and len(year[0]["date"]) == 10
    assert curve("3m")[0]["value"] == 1050 and 85 <= len(curve("3m")) <= 93
    assert asked[0] == "15m" and asked[-1] == "1d"
    assert client.get(f"/portfolio/{portfolio}/history?span=2w").status_code == 422


def test_history_starts_at_market_value_when_one_exchange_opens_later(client, portfolio, monkeypatch):
    def history(self, ticker, period="1mo", interval="1d", native=False):
        times = pd.date_range(end=pd.Timestamp.now("UTC").floor("5min"), periods=250, freq="5min")
        return [{"date": t.isoformat(), "close": 150.0} for t in times[50 if ticker == "AAPL" else 0:]]

    monkeypatch.setattr(MarketDataService, "get_historical_data", history)
    buy(client, portfolio, 2)
    buy(client, portfolio, 1, ticker="INFY.NS")
    move_back(portfolio, 10)
    curve = client.get(f"/portfolio/{portfolio}/history?span=1d").json()["data"]
    assert {p["value"] for p in curve} == {790 + 2 * 150 + 150}
