import math
import re
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import wraps
from typing import Any, Dict, List

import pandas as pd
import yfinance as yf
from curl_cffi.requests import Session
from yfinance.data import YfData
from yfinance.exceptions import YFRateLimitError, YFTickerMissingError

from backend.errors import AppError, NotFound, Unavailable
from backend.services import cache

# yfinance imitates Chrome by default. On some networks a third of those connections hang for seconds, and Safari's do not.
YfData(session=Session(impersonate="safari"))

DAY = 86400
TICKER = re.compile(r"[A-Z0-9.^=&-]{1,20}")
# Yahoo quotes some exchanges in a hundredth of the main currency.
SUBUNITS = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}
INDICES = {
    "us": {"^GSPC": "S&P 500", "^IXIC": "Nasdaq", "^DJI": "Dow Jones"},
    "in": {"^NSEI": "Nifty 50", "^BSESN": "Sensex", "^NSEBANK": "Bank Nifty"},
}


def clean_ticker(ticker: str) -> str:
    ticker = ticker.strip().upper()
    if not TICKER.fullmatch(ticker):
        raise AppError("That is not a valid ticker symbol.")
    return ticker


def _number(value: Any) -> float | None:
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def cached(name: str, ttl: int):
    """Cache a service method by its arguments and turn provider failures into readable errors."""
    def decorate(method):
        @wraps(method)
        def wrapper(self, *args, **kwargs):
            key = ":".join([name, *map(str, args), *(f"{k}={v}" for k, v in sorted(kwargs.items()))])
            value = cache.get(key)
            if value is None:
                try:
                    value = method(self, *args, **kwargs)
                except AppError:
                    raise
                except Exception as e:
                    print(f"{key} failed: {e!r}")
                    raise Unavailable("Yahoo did not respond. Try again shortly.") from e
                cache.put(key, value, ttl)
            return value
        return wrapper
    return decorate


PRICE_SECONDS = 60
_rate_locks: dict[str, threading.Lock] = defaultdict(threading.Lock)
_rate_retry_at: dict[str, float] = {}
_refreshing: set[str] = set()
_background = ThreadPoolExecutor(max_workers=8, thread_name_prefix="prices")


def _history(ticker: yf.Ticker, **options):
    """Prices from Yahoo, tried twice. Empty if it has none, while a request that failed raises."""
    try:
        return ticker.history(timeout=2, raise_errors=True, **options)
    except YFRateLimitError:
        raise
    except Exception:  # also a missing ticker, since Yahoo reports its own faults the same way
        try:
            return ticker.history(timeout=10, raise_errors=True, **options)
        except YFTickerMissingError:
            return pd.DataFrame(columns=["Close"])


def is_old(price: Dict[str, Any]) -> bool:
    return time.time() - datetime.fromisoformat(price["as_of"]).timestamp() > PRICE_SECONDS


class MarketDataService:
    def get_usd_rate(self, currency: str) -> float:
        with _rate_locks[currency]:  # stocks loading together would each fetch the same rate
            if time.monotonic() < _rate_retry_at.get(currency, 0):  # or each wait through the same failure
                raise Unavailable(f"No exchange rate available for {currency}.")
            try:
                return self._usd_rate(currency)
            except AppError:
                _rate_retry_at[currency] = time.monotonic() + 5
                raise

    @cached("fx", 3600)
    def _usd_rate(self, currency: str) -> float:
        """Dollars per one unit of `currency`. Raises rather than guessing, since a wrong rate misprices trades."""
        main = SUBUNITS.get(currency, currency)
        rate = 1.0
        if main != "USD":
            history = _history(yf.Ticker(f"{main}USD=X"), period="5d")["Close"].dropna()
            if history.empty:
                raise Unavailable(f"No exchange rate available for {main}.")
            rate = float(history.iloc[-1])
        return rate / 100 if currency in SUBUNITS else rate

    @cached("profile:v2", DAY)
    def get_company_profile(self, ticker: str) -> Dict[str, Any]:
        info = yf.Ticker(ticker).info
        if not info or not (info.get("shortName") or info.get("longName")):
            raise NotFound(f"No company found for {ticker}.")
        return {
            "company_name": info.get("longName") or info.get("shortName"),
            "ticker": ticker,
            "sector": info.get("sector"),
            "industry": info.get("industry"),
            "website": info.get("website"),
            "description": info.get("longBusinessSummary"),
            "employees": info.get("fullTimeEmployees"),
            "market_cap": info.get("marketCap"),
            "country": info.get("country"),
            "currency": info.get("currency"),
            "exchange": info.get("exchange"),
        }

    @cached("price:v6", PRICE_SECONDS)
    def get_stock_price(self, ticker: str) -> Dict[str, Any]:
        """Latest price in US dollars, with the native price alongside."""
        t = yf.Ticker(ticker)
        history = _history(t, period="5d").dropna(subset=["Close"])
        if history.empty:
            raise NotFound(f"No price data found for {ticker}.")
        meta = t.history_metadata or {}
        currency = meta.get("currency")
        if not currency:
            raise Unavailable(f"No currency reported for {ticker}.")
        rate = self.get_usd_rate(currency)
        session = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
        now = time.time()
        start, end = (x.timestamp() if hasattr(x, "timestamp") else x for x in (session.get("start"), session.get("end")))

        latest = history.iloc[-1]
        close = float(latest["Close"])
        previous = float(history.iloc[-2]["Close"]) if len(history) > 1 else float(latest["Open"])
        price = {
            "current_price": close * rate,
            "open": float(latest["Open"]) * rate,
            "previous_close": previous * rate,
            "session_date": history.index[-1].isoformat(),  # midnight, exchange time, of the day the latest price is from
            "day_high": float(latest["High"]) * rate,
            "day_low": float(latest["Low"]) * rate,
            "day_change_pct": (close / previous - 1) * 100 if previous else 0.0,
            "volume": float(latest["Volume"]),
            "market_state": ("OPEN" if start <= now <= end else "CLOSED") if start and end else None,
            "native_price": close,
            "native_currency": currency,
            "exchange_rate": rate,
            "as_of": datetime.now(timezone.utc).isoformat(),
        }
        cache.put(f"last_price:{ticker}", price, DAY)
        return price

    def _refresh(self, ticker: str) -> None:
        try:
            self.get_stock_price(ticker)
        except AppError:
            pass  # the last known price stays on screen
        finally:
            _refreshing.discard(ticker)

    def get_prices(self, tickers: List[str], wait: bool = True) -> Dict[str, Dict[str, Any]]:
        """Latest price for each ticker, leaving out any that cannot be fetched.

        Without `wait`, a price from the past day is returned at once and refreshed in the background if it `is_old`.
        """
        def fetch(ticker):
            if not wait and (known := cache.get(f"last_price:{ticker}")):
                if is_old(known) and ticker not in _refreshing:
                    _refreshing.add(ticker)
                    _background.submit(self._refresh, ticker)
                return ticker, known
            try:
                return ticker, self.get_stock_price(ticker)
            except AppError:
                return ticker, None

        with ThreadPoolExecutor(max_workers=16) as executor:
            return {ticker: price for ticker, price in executor.map(fetch, set(tickers)) if price}

    @cached("history:v3", 900)
    def get_historical_data(self, ticker: str, period: str = "1mo", interval: str = "1d", native: bool = False) -> List[Dict[str, Any]]:
        t = yf.Ticker(ticker)
        history = _history(t, period=period, interval=interval).dropna(subset=["Close"])
        if history.empty:
            raise NotFound(f"No price history found for {ticker}.")
        # shortcut: past prices use today's exchange rate, fetch the rate's own history if currency moves matter
        rate = 1.0 if native else self.get_usd_rate((t.history_metadata or {}).get("currency") or "USD")
        intraday = not interval.endswith(("d", "wk", "mo"))
        return [
            {
                "date": date.isoformat() if intraday else date.strftime("%Y-%m-%d"),
                **{name.lower(): float(row[name]) * rate for name in ("Open", "High", "Low", "Close")},
                "volume": _number(row["Volume"]) or 0,
            }
            for date, row in history.iterrows()
        ]

    @cached("financials:v2", DAY)
    def get_financial_statements(self, ticker: str) -> Dict[str, Any]:
        """Annual statements keyed by period end, in the company's reporting currency."""
        t = yf.Ticker(ticker)

        def clean(frame):
            return {
                period.strftime("%Y-%m-%d"): {k: v for k, raw in column.items() if (v := _number(raw)) is not None}
                for period, column in frame.to_dict().items()
            }

        statements = {
            "income_statement": clean(t.income_stmt),
            "balance_sheet": clean(t.balance_sheet),
            "cash_flow": clean(t.cashflow),
        }
        if not any(statements.values()):
            raise NotFound(f"No financial statements found for {ticker}.")
        return {**statements, "currency": t.info.get("financialCurrency")}

    @cached("statistics:v2", DAY)
    def get_key_statistics(self, ticker: str) -> Dict[str, Any]:
        info = yf.Ticker(ticker).info
        rate = self.get_usd_rate(info.get("currency") or "USD")

        def usd(field):
            value = _number(info.get(field))
            return value * rate if value is not None else None

        return {
            "pe_ratio": _number(info.get("trailingPE")),
            "forward_pe": _number(info.get("forwardPE")),
            "eps": usd("trailingEps"),
            "dividend_yield": _number(info.get("dividendYield")),
            "beta": _number(info.get("beta")),
            "book_value": usd("bookValue"),
            "price_to_book": _number(info.get("priceToBook")),
            "52_week_high": usd("fiftyTwoWeekHigh"),
            "52_week_low": usd("fiftyTwoWeekLow"),
            "shares_outstanding": _number(info.get("sharesOutstanding")),
        }

    @cached("news:v2", 1800)
    def get_company_news(self, ticker: str) -> List[Dict[str, Any]]:
        return [n for item in (yf.Ticker(ticker).news or [])[:10] if (n := parse_news(item))]

    @cached("events:v2", DAY)
    def get_upcoming_events(self, ticker: str) -> Dict[str, str]:
        calendar = yf.Ticker(ticker).calendar or {}
        return {
            name: ", ".join(map(str, value)) if isinstance(value, (list, tuple)) else str(value)
            for name, value in calendar.items() if value not in (None, [], ())
        }

    def get_complete_analysis_data(self, ticker: str) -> Dict[str, Any]:
        """Everything known about a company. A source that fails is listed in `missing` instead of failing the rest."""
        sources = {
            "price": self.get_stock_price,
            "profile": self.get_company_profile,
            "statistics": self.get_key_statistics,
            "financials": self.get_financial_statements,
            "history": lambda t: self.get_historical_data(t, "1y", "1d", native=True),
            "news": self.get_company_news,
            "upcoming_events": self.get_upcoming_events,
        }
        data: Dict[str, Any] = {"ticker": ticker, "missing": []}
        with ThreadPoolExecutor(max_workers=len(sources)) as executor:
            futures = {name: executor.submit(fetch, ticker) for name, fetch in sources.items()}
        for name, future in futures.items():
            try:
                data[name] = future.result()
            except AppError:
                data[name] = None
                data["missing"].append(name)
        if data["price"] is None and data["financials"] is None:
            raise NotFound(f"No market data found for {ticker}. Check the symbol.")
        return data

    @cached("search", DAY)
    def search(self, query: str) -> List[Dict[str, Any]]:
        quotes = yf.Search(query, max_results=8, news_count=0).quotes
        return [
            {"ticker": q["symbol"], "name": q.get("longname") or q.get("shortname") or q["symbol"], "exchange": q.get("exchDisp")}
            for q in quotes if q.get("symbol") and q.get("quoteType") in ("EQUITY", "ETF", "INDEX")
        ]

    @cached("movers", 300)
    def get_movers(self, region: str) -> Dict[str, Any]:
        """Biggest risers and fallers among larger companies, in the market's own currency."""
        query = yf.EquityQuery("and", [
            yf.EquityQuery("eq", ["region", region]),
            yf.EquityQuery("gte", ["intradaymarketcap", 10_000_000_000 if region == "us" else 500_000_000_000]),
            yf.EquityQuery("gt", ["dayvolume", 100_000]),
            yf.EquityQuery("is-in", ["exchange", "NMS", "NYQ"]) if region == "us" else yf.EquityQuery("eq", ["exchange", "NSI"]),  # skips thinly traded OTC shares
        ])

        def screen(ascending):
            quotes = yf.screen(query, sortField="percentchange", sortAsc=ascending, size=6)["quotes"]
            return [
                {
                    "ticker": q["symbol"],
                    "name": q.get("longName") or q.get("shortName") or q["symbol"],
                    "price": q["regularMarketPrice"],
                    "currency": q.get("currency"),
                    "change_percent": q["regularMarketChangePercent"],
                }
                for q in quotes
            ]

        indices = self.get_prices(list(INDICES[region]))
        return {
            "gainers": screen(False),
            "losers": screen(True),
            "indices": [
                {"ticker": t, "name": name, "price": indices[t]["native_price"], "change_percent": indices[t]["day_change_pct"]}
                for t, name in INDICES[region].items() if t in indices
            ],
        }


def parse_news(item: Dict[str, Any]) -> Dict[str, Any] | None:
    """Yahoo nests each story under `content`; older responses were flat."""
    story = item.get("content") or item
    title = story.get("title")
    if not title:
        return None
    published = story.get("pubDate") or item.get("providerPublishTime")
    if isinstance(published, (int, float)):
        published = datetime.fromtimestamp(published, timezone.utc).isoformat()
    url = (story.get("canonicalUrl") or {}).get("url") or item.get("link") or ""
    return {
        "title": title,
        "description": story.get("summary") or "",
        "source": (story.get("provider") or {}).get("displayName") or item.get("publisher"),
        "published_date": published,
        "url": url if url.startswith("https://") else None,
    }


market_data = MarketDataService()
