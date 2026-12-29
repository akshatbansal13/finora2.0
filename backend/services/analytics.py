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


def _prices(tickers: list[str], period: str, interval: str) -> pd.DataFrame:
    """Prices in dollars by UTC time, one column per ticker. Tickers without data are left out."""
    def fetch(ticker):
        try:
            rows = market_data.get_historical_data(ticker, period, interval)
            return ticker, pd.Series({r["date"]: r["close"] for r in rows}, dtype=float)
        except AppError:
            return ticker, None

    with ThreadPoolExecutor(max_workers=8) as executor:
        series = {ticker: s for ticker, s in executor.map(fetch, dict.fromkeys(tickers)) if s is not None}
    if not series:
        raise AppError("No price history is available for these holdings.")
    # Exchanges close on different days, so carry the last price over the gaps.
    frame = pd.DataFrame(series)
    frame.index = pd.to_datetime(frame.index, utc=True)
    return frame.sort_index().ffill()


def price_frame(tickers: list[str], period: str) -> pd.DataFrame:
    """Daily closing prices, from the first day every ticker has one."""
    frame = _prices(tickers, period, "1d").dropna()
    frame.index = frame.index.tz_localize(None)
    return frame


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


RANGES = {"1d": 1, "1w": 7, "1m": 30, "3m": 91, "1y": 365, "all": None}  # days
# The finest prices Yahoo offers for each length of time, so a new portfolio still has a detailed line.
DETAIL = ((1, "5d", "5m"), (7, "5d", "15m"), (30, "1mo", "1h"), (91, "3mo", "1d"), (365, "1y", "1d"), (1825, "5y", "1d"), (float("inf"), "max", "1d"))


def _utc(moment) -> pd.Timestamp:
    stamp = pd.Timestamp(moment)
    return stamp.tz_convert("UTC") if stamp.tzinfo else stamp.tz_localize("UTC")


def equity_curve(db: Session, portfolio, span: str = "all") -> list[dict]:
    """Portfolio value over time, rebuilt by replaying its trades over real prices. Intraday for up to a month, then daily."""
    trades = db.query(Transaction).filter(Transaction.portfolio_id == portfolio.id).order_by(Transaction.transaction_date).all()
    now = pd.Timestamp.now("UTC")
    opened = min([_utc(portfolio.created_at), *(_utc(t.transaction_date) for t in trades[:1])])
    length = RANGES[span]
    days = min(length or float("inf"), (now - opened) / pd.Timedelta(days=1))
    _, period, interval = next(d for d in DETAIL if days <= d[0])
    daily = interval == "1d"
    label = lambda stamp: stamp.strftime("%Y-%m-%d") if daily else stamp.isoformat()
    if not trades:
        return [{"date": label(opened), "value": portfolio.initial_balance}]

    prices = _prices([t.ticker for t in trades], period, interval).bfill()  # exchanges open at different hours, so some start later
    if daily:
        prices.index += pd.Timedelta(days=1, seconds=-1)  # a daily price is the close, so it comes after that day's trades
    start = max(opened, min(now, prices.index[-1]) - pd.Timedelta(days=length)) if length else opened

    cash = portfolio.initial_balance
    shares: dict[str, float] = {}
    paid: dict[str, float] = {}
    pending = list(trades)
    curve = [{"date": label(opened), "value": cash}] if start == opened else []
    for stamp, row in prices.iterrows():
        while pending and _utc(pending[0].transaction_date) <= stamp:
            trade = pending.pop(0)
            sign = 1 if trade.transaction_type == "BUY" else -1
            cash -= sign * trade.total_amount
            shares[trade.ticker] = shares.get(trade.ticker, 0) + sign * trade.quantity
            paid[trade.ticker] = trade.price
        if stamp >= start:
            # A stock with no market price at that moment is worth what was last paid for it.
            worth = sum(q * (row[t] if t in row and pd.notna(row[t]) else paid[t]) for t, q in shares.items())
            curve.append({"date": label(stamp), "value": float(cash + worth)})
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
