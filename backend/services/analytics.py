"""Price-based maths: indicators, portfolio history, risk and backtests. No LLM is involved in any number here."""
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pandas as pd
from pypfopt import expected_returns, risk_models
from pypfopt.efficient_frontier import EfficientFrontier
from sqlalchemy.orm import Session

from backend.errors import AppError
from backend.models import Transaction
from backend.services.market_data import market_data

TRADING_DAYS = 252
BENCHMARK = "SPY"


def price_frame(tickers: list[str], period: str) -> pd.DataFrame:
    """Daily closing prices in dollars, one column per ticker. Tickers without data are left out."""
    def fetch(ticker):
        try:
            rows = market_data.get_historical_data(ticker, period, "1d")
            return ticker, pd.Series({r["date"]: r["close"] for r in rows}, dtype=float)
        except AppError:
            return ticker, None

    with ThreadPoolExecutor(max_workers=8) as executor:
        series = {ticker: s for ticker, s in executor.map(fetch, dict.fromkeys(tickers)) if s is not None}
    if not series:
        raise AppError("No price history is available for these holdings.")
    # Exchanges close on different days, so carry the last price over the gaps.
    frame = pd.DataFrame(series)
    frame.index = pd.to_datetime(frame.index)
    return frame.sort_index().ffill().dropna()


def risk_metrics(values: pd.Series, benchmark: pd.Series | None = None) -> dict:
    """Annualised return and risk of a daily value series."""
    returns = values.pct_change().dropna()
    years = len(returns) / TRADING_DAYS
    volatility = returns.std() * np.sqrt(TRADING_DAYS)
    metrics = {
        "total_return_pct": (values.iloc[-1] / values.iloc[0] - 1) * 100,
        "annual_return_pct": ((values.iloc[-1] / values.iloc[0]) ** (1 / years) - 1) * 100,
        "volatility_pct": volatility * 100,
        "sharpe": returns.mean() * TRADING_DAYS / volatility if volatility else None,
        "max_drawdown_pct": (values / values.cummax() - 1).min() * 100,
        "var_95_pct": max(0.0, -returns.quantile(0.05) * 100),
        "beta": None,
    }
    if benchmark is not None:
        both = pd.concat([returns, benchmark.pct_change()], axis=1).dropna()
        variance = both.iloc[:, 1].var()
        metrics["beta"] = both.cov().iloc[0, 1] / variance if variance else None
    return {k: float(v) if v is not None else None for k, v in metrics.items()}


def technicals(history: list[dict]) -> dict:
    """Trend and momentum indicators from daily closes. Indicators needing more history than given are omitted."""
    close = pd.Series([r["close"] for r in history], dtype=float)
    change = close.diff()
    gain = change.clip(lower=0).ewm(alpha=1 / 14, min_periods=14).mean()
    loss = (-change.clip(upper=0)).ewm(alpha=1 / 14, min_periods=14).mean()
    macd = close.ewm(span=12).mean() - close.ewm(span=26).mean()
    result = {
        "last_close": close.iloc[-1],
        "return_1m_pct": (close.iloc[-1] / close.iloc[-22] - 1) * 100 if len(close) > 22 else None,
        "return_3m_pct": (close.iloc[-1] / close.iloc[-64] - 1) * 100 if len(close) > 64 else None,
        "rsi_14": 100 - 100 / (1 + gain.iloc[-1] / loss.iloc[-1]) if len(close) > 14 and loss.iloc[-1] else None,
        "macd": macd.iloc[-1] if len(close) > 35 else None,
        "macd_signal": macd.ewm(span=9).mean().iloc[-1] if len(close) > 35 else None,
        "high": close.max(),
        "low": close.min(),
    }
    for days in (20, 50, 200):
        result[f"sma_{days}"] = close.rolling(days).mean().iloc[-1] if len(close) >= days else None
    return {k: float(v) for k, v in result.items() if v is not None and np.isfinite(v)}


def equity_curve(db: Session, portfolio) -> list[dict]:
    """Daily portfolio value, rebuilt by replaying its trades over real closing prices."""
    trades = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).order_by(Transaction.transaction_date).all()
    if not trades:
        return []
    age = (pd.Timestamp.now() - pd.Timestamp(trades[0].transaction_date)).days
    period = next((p for days, p in ((25, "1mo"), (85, "3mo"), (360, "1y"), (1800, "5y")) if age < days), "max")
    prices = price_frame([t.ticker for t in trades], period)
    start = pd.Timestamp(trades[0].transaction_date).normalize()

    cash = portfolio.initial_balance
    shares: dict[str, float] = {}
    pending = list(trades)
    curve = [{"date": (start - pd.Timedelta(days=1)).strftime("%Y-%m-%d"), "value": cash}]
    for day, row in prices[prices.index >= start].iterrows():
        while pending and pd.Timestamp(pending[0].transaction_date).normalize() <= day:
            trade = pending.pop(0)
            sign = 1 if trade.transaction_type == "BUY" else -1
            cash -= sign * trade.total_amount
            shares[trade.ticker] = shares.get(trade.ticker, 0) + sign * trade.quantity
        value = cash + sum(quantity * row.get(ticker, 0) for ticker, quantity in shares.items())
        curve.append({"date": day.strftime("%Y-%m-%d"), "value": float(value)})
    return curve


def holdings_risk(weights: dict[str, float]) -> dict:
    """Risk of today's holdings, measured as if they had been held for the past year."""
    prices = price_frame([*weights, BENCHMARK], "1y")
    held = [t for t in weights if t in prices]
    if not held or len(prices) < 30:
        raise AppError("Not enough price history to measure risk.")
    share = pd.Series({t: weights[t] for t in held})
    values = (prices[held] / prices[held].iloc[0]) @ (share / share.sum())
    metrics = risk_metrics(values, prices.get(BENCHMARK))
    metrics["excluded"] = sorted(set(weights) - set(held))
    return metrics


def choose_weights(strategy: str, window: pd.DataFrame) -> pd.Series:
    equal = pd.Series(1 / window.shape[1], index=window.columns)
    if strategy == "equal_weight" or window.shape[1] < 2:
        return equal
    if strategy == "momentum":
        growth = window.iloc[-1] / window.iloc[0] - 1
        best = growth.nlargest(max(1, len(growth) // 2)).index
        return pd.Series(1 / len(best), index=best).reindex(window.columns, fill_value=0)
    frontier = EfficientFrontier(expected_returns.mean_historical_return(window), risk_models.CovarianceShrinkage(window).ledoit_wolf())
    try:
        frontier.min_volatility() if strategy == "min_volatility" else frontier.max_sharpe()
        return pd.Series(frontier.clean_weights())
    except Exception:  # no solution, for example when every return is negative
        return equal


def backtest(prices: pd.DataFrame, strategy: str, cost_bps: float = 10) -> pd.Series:
    """Rebalance every 21 trading days using only the year of prices before each date, then trade the next day."""
    lookback, step = TRADING_DAYS, 21
    returns = prices.pct_change().fillna(0)
    value, weights = 1.0, pd.Series(0.0, index=prices.columns)
    values = {}
    for i in range(lookback, len(prices)):
        if (i - lookback) % step == 0:
            target = choose_weights(strategy, prices.iloc[i - lookback:i])
            value *= 1 - (target - weights).abs().sum() * cost_bps / 10_000
            weights = target
        growth = weights * (1 + returns.iloc[i])
        value *= growth.sum()
        weights = growth / growth.sum()
        values[prices.index[i]] = value
    return pd.Series(values)


def run_backtest(tickers: list[str], strategy: str, years: int) -> dict:
    prices = price_frame([*tickers, BENCHMARK], "5y" if years > 1 else "2y").iloc[-(years + 1) * TRADING_DAYS:]
    held = [t for t in dict.fromkeys(tickers) if t in prices]
    if not held or BENCHMARK not in prices or len(prices) < TRADING_DAYS + 60:
        raise AppError("Not enough shared price history for a backtest. At least 15 months is needed.")
    result = backtest(prices[held], strategy)
    benchmark = prices[BENCHMARK].reindex(result.index)
    benchmark = benchmark / benchmark.iloc[0]
    return {
        "strategy": strategy,
        "excluded": sorted(set(tickers) - set(held)),
        "metrics": risk_metrics(result, benchmark),
        "benchmark_metrics": risk_metrics(benchmark),
        "curve": [
            {"date": day.strftime("%Y-%m-%d"), "strategy": float(v), "benchmark": float(b)}
            for day, v, b in zip(result.index, result, benchmark)
        ],
    }
