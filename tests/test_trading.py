import pandas as pd
import pytest
from sqlalchemy.exc import OperationalError

from backend.services import analytics


def trade(client, side, portfolio, ticker, quantity):
    return client.post(f"/trading/{side}", json={"portfolio_id": portfolio, "ticker": ticker, "quantity": quantity})


def test_buy_and_sell_keep_the_books_balanced(client, portfolio):
    assert trade(client, "buy", portfolio, "aapl", 4).json()["data"]["remaining_balance"] == 600
    assert trade(client, "sell", portfolio, "AAPL", 1).json()["data"]["new_balance"] == 700
    performance = client.get(f"/portfolio/{portfolio}/performance").json()["data"]
    assert performance["current_portfolio_value"] == 1000
    assert performance["day_change"] == pytest.approx(0)  # bought today at today's price, so the rise from 99 was not theirs
    trade(client, "sell", portfolio, "AAPL", 3)
    assert client.get(f"/portfolio/{portfolio}/holdings").json()["data"] == []


def test_foreign_shares_are_bought_in_dollars(client, portfolio):
    bought = trade(client, "buy", portfolio, "INFY.NS", 10).json()
    assert bought["data"]["total_cost"] == 100
    assert bought["message"] == "Bought 10 INFY.NS at $10.00 each (1,000.00 INR, $1 = 100.00 INR)."
    assert trade(client, "sell", portfolio, "INFY.NS", 10).json()["message"].startswith("Sold 10 INFY.NS at $10.00 each (1,000.00 INR")
    assert trade(client, "buy", portfolio, "AAPL", 1).json()["message"] == "Bought 1 AAPL at $100.00 each."


@pytest.mark.parametrize("side,ticker,quantity,status,message", [
    ("buy", "AAPL", 11, 400, "Not enough cash"),
    ("buy", "NOPE", 1, 404, "No price data"),
    ("buy", "../x", 1, 400, "valid ticker"),
    ("sell", "AAPL", 1, 400, "cannot sell"),
    ("buy", "AAPL", -1, 422, "quantity"),
])
def test_refused_trades_say_why_and_change_nothing(client, portfolio, side, ticker, quantity, status, message):
    response = trade(client, side, portfolio, ticker, quantity)
    assert response.status_code == status and message in response.json()["detail"]
    assert client.get(f"/portfolio/{portfolio}").json()["data"]["current_balance"] == 1000


def test_infinite_quantity_is_refused(client, portfolio):
    body = f'{{"portfolio_id": {portfolio}, "ticker": "AAPL", "quantity": Infinity}}'
    assert client.post("/trading/buy", content=body).status_code == 422


def test_missing_portfolio_is_a_404_everywhere(client):
    for path in ("/portfolio/999", "/portfolio/999/performance", "/portfolio/999/history", "/trading/history/999"):
        assert client.get(path).status_code == 404, path


def test_backtest_never_sees_the_future(monkeypatch):
    days = pd.bdate_range("2020-01-01", periods=600)
    # B is flat, then soars at the very end. A strategy that peeked would hold it early.
    prices = pd.DataFrame({"A": [100 * 1.0005 ** i for i in range(600)], "B": [100.0] * 590 + [100 * 2 ** i for i in range(10)]}, index=days)
    seen = []
    monkeypatch.setattr(analytics, "choose_weights", lambda s, window: seen.append(window.index[-1]) or pd.Series({"A": 1.0, "B": 0.0}))
    result = analytics.backtest(prices, "momentum", cost_bps=0)
    traded = [result.index[i] for i in range(0, len(result), 21)]
    assert all(last < day for last, day in zip(seen, traded))
    assert result.iloc[-1] == pytest.approx(1.0005 ** len(result))


def test_risk_metrics():
    values = pd.Series([100, 110, 88, 99.0])
    metrics = analytics.risk_metrics(values, values)
    assert metrics["max_drawdown_pct"] == pytest.approx(-20)
    assert metrics["total_return_pct"] == pytest.approx(-1)
    assert metrics["beta"] == pytest.approx(1)


def test_everything_can_be_sold_despite_float_rounding(client, portfolio):
    for quantity in (0.7, 0.1):
        trade(client, "buy", portfolio, "MSFT", quantity)
    assert trade(client, "sell", portfolio, "MSFT", 0.8).status_code == 200
    assert client.get(f"/portfolio/{portfolio}/holdings").json()["data"] == []
    assert trade(client, "buy", portfolio, "INFY.NS", 12.34567).json()["message"].startswith("Bought 12.34567 INFY.NS")


def test_a_database_outage_is_named(client, monkeypatch):
    def down(*_):
        raise OperationalError("SELECT 1", {}, Exception("gone"))
    monkeypatch.setattr("backend.routes.trading.paper_trading_service.get_transaction_history", down)
    response = client.get("/trading/history/1", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 503 and "database" in response.json()["message"]
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
