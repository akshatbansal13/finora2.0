import numpy as np
import pandas as pd
import pytest

from backend.services import optimization
from backend.services.market_data import MarketDataService
from backend.services.optimization import PortfolioOptimizationService


def test_max_sharpe_has_the_best_ratio():
    noise = np.random.default_rng(3).normal([0.0015, 0.0006, 0.0002], [0.02, 0.01, 0.006], (250, 3))
    prices = pd.DataFrame(100 * np.exp(noise.cumsum(axis=0)), columns=["A", "B", "C"])
    service = PortfolioOptimizationService()
    mu, S = service.calculate_expected_returns(prices), service.calculate_covariance_matrix(prices)
    _, best = service.optimize_max_sharpe(mu, S)
    assert best["sharpe_ratio"] == pytest.approx(best["expected_annual_return"] / best["annual_volatility"])
    for risk in (0.12, 0.15, 0.2, 0.25):
        assert best["sharpe_ratio"] >= service.optimize_efficient_risk(mu, S, risk)[1]["sharpe_ratio"] - 1e-4


@pytest.mark.parametrize("strategy", ["max_sharpe", "min_volatility", "efficient_return", "efficient_risk", "equal_weight"])
def test_a_newly_listed_stock_keeps_its_weight(client, portfolio, monkeypatch, strategy):
    days = pd.bdate_range(end="2026-06-30", periods=250).strftime("%Y-%m-%d")
    noise = np.random.default_rng(3).normal([0.0015, 0.0006, 0.0002], [0.02, 0.01, 0.006], (250, 3))
    closes = dict(zip(["AAPL", "MSFT", "INFY.NS"], (100 * np.exp(noise.cumsum(axis=0))).T))
    length = {"INFY.NS": 40}

    def history(self, ticker, *_, **__):
        return [{"date": d, "close": c} for d, c in zip(days, closes[ticker])][-length.get(ticker, 250):]

    monkeypatch.setattr(MarketDataService, "get_historical_data", history)
    for ticker, quantity in (("AAPL", 3), ("MSFT", 1), ("INFY.NS", 10)):
        assert client.post("/trading/buy", json={"portfolio_id": portfolio, "ticker": ticker, "quantity": quantity}).status_code == 200
    url = f"/portfolio/{portfolio}/optimize?strategy={strategy}"
    result = client.get(url).json()["data"]
    now, after = result["current_portfolio"], result["optimized_portfolio"]
    assert result["excluded"] == ["INFY.NS"]
    assert after["weights"]["INFY.NS"] == now["weights"]["INFY.NS"] == pytest.approx(1 / 6)
    assert sum(after["weights"].values()) == pytest.approx(1, abs=1e-3)
    assert "INFY.NS" not in {r["ticker"] for r in result["recommendations"]}
    # The figures are those of the other two, held 60:40.
    mu = PortfolioOptimizationService().calculate_expected_returns(optimization.price_frame(["AAPL", "MSFT"], "1y"))
    assert now["metrics"]["expected_annual_return"] == pytest.approx(0.6 * mu["AAPL"] + 0.4 * mu["MSFT"])

    length |= {"MSFT": 40}
    assert "At least two holdings" in client.get(url).json()["message"]


def test_weights_use_todays_prices(client, portfolio, monkeypatch):
    days = pd.bdate_range(end="2026-06-30", periods=250).strftime("%Y-%m-%d")
    monkeypatch.setattr(MarketDataService, "get_historical_data", lambda self, t, *_, **__: [{"date": d, "close": 100 + i % 7 + len(t) * i / 50} for i, d in enumerate(days)])
    for ticker, quantity in (("AAPL", 4), ("MSFT", 2)):  # 400 each
        client.post("/trading/buy", json={"portfolio_id": portfolio, "ticker": ticker, "quantity": quantity})
    monkeypatch.setattr(MarketDataService, "get_prices", lambda self, tickers, wait=True: {"AAPL": {"current_price": 300.0}})  # MSFT did not respond
    weights = client.get(f"/portfolio/{portfolio}/optimize?strategy=equal_weight").json()["data"]["current_portfolio"]["weights"]
    assert weights == pytest.approx({"AAPL": 0.75, "MSFT": 0.25})
