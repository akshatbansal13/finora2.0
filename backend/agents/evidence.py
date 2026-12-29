"""Builds the numbered evidence that agents may cite, and checks their claims against it.

Every ratio, growth rate and indicator is calculated here, so models only have to read numbers, never work them out.
"""
import re
from difflib import SequenceMatcher

import pandas as pd

from backend.agents.llm import decide
from backend.services.analytics import risk_metrics, technicals
from backend.services.market_data import SUBUNITS

Evidence = dict[str, str]  # {"fundamentals.revenue": "Revenue: FY2025 $416.2B, FY2024 ..."}

SYMBOLS = {"USD": "$", "INR": "₹", "EUR": "€", "GBP": "£", "JPY": "¥"}
SCALES = {"t": 1e12, "trillion": 1e12, "b": 1e9, "bn": 1e9, "billion": 1e9, "m": 1e6, "mn": 1e6, "million": 1e6,
          "k": 1e3, "thousand": 1e3, "crore": 1e7, "cr": 1e7, "lakh": 1e5}
NUMBER = re.compile(rf"(?<![\w.])[-+]?\d[\d,]*(?:\.\d+)?(?:\s?(?:{'|'.join(sorted(SCALES, key=len, reverse=True))})\b)?", re.I)


def money(value: float, currency: str | None) -> str:
    symbol = SYMBOLS.get(currency or "", f"{currency or ''} ")
    sign = "-" if value < 0 else ""
    for size, suffix in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if abs(value) >= size:
            return f"{sign}{symbol}{abs(value) / size:,.2f}{suffix}"
    return f"{sign}{symbol}{abs(value):,.2f}"


def fundamentals(data: dict) -> Evidence:
    evidence: Evidence = {}
    statements = data.get("financials") or {}
    currency = statements.get("currency")
    income, balance, cash = (statements.get(k) or {} for k in ("income_statement", "balance_sheet", "cash_flow"))

    def series(statement, *names):
        """{year: value}, newest first, using the first line item the company reports."""
        for name in names:
            if found := {p[:4]: v[name] for p, v in sorted(statement.items(), reverse=True)[:4] if name in v}:
                return found
        return {}

    def add(key, label, values, unit=lambda v: money(v, currency), growth=True):
        if not values:
            return
        text = f"{label}: " + ", ".join(f"FY{y} {unit(v)}" for y, v in values.items())
        years = list(values)
        if growth and len(years) > 1 and values[years[1]] > 0:
            text += f". Change FY{years[1]} to FY{years[0]}: {values[years[0]] / values[years[1]] - 1:+.1%}"
        evidence[f"fundamentals.{key}"] = text

    def ratio(top, bottom):
        return {y: top[y] / bottom[y] for y in top if bottom.get(y, 0) > 0}  # a loss over negative equity would look like a gain

    percent = lambda v: f"{v:.1%}"
    revenue = series(income, "Total Revenue", "Operating Revenue")
    profit = series(income, "Net Income", "Net Income Common Stockholders")
    free_cash = series(cash, "Free Cash Flow")
    debt, equity = series(balance, "Total Debt"), series(balance, "Stockholders Equity", "Common Stock Equity")
    add("revenue", "Revenue", revenue)
    add("gross_margin", "Gross margin", ratio(series(income, "Gross Profit"), revenue), percent, False)
    add("operating_margin", "Operating margin", ratio(series(income, "Operating Income"), revenue), percent, False)
    add("net_income", "Net income", profit)
    add("net_margin", "Net margin", ratio(profit, revenue), percent, False)
    add("free_cash_flow", "Free cash flow", free_cash)
    add("cash", "Cash and short-term investments", series(balance, "Cash Cash Equivalents And Short Term Investments", "Cash And Cash Equivalents"))
    add("debt", "Total debt", debt)
    add("debt_to_equity", "Debt to equity", ratio(debt, equity), lambda v: f"{v:.2f}x", False)
    add("return_on_equity", "Return on equity", ratio(profit, equity), percent, False)

    stats, profile = data.get("statistics") or {}, data.get("profile") or {}
    for key, label in (("pe_ratio", "Trailing P/E"), ("forward_pe", "Forward P/E"), ("price_to_book", "Price to book")):
        if stats.get(key) is not None:
            evidence[f"fundamentals.{key}"] = f"{label}: {stats[key]:.1f}"
    if stats.get("dividend_yield") is not None:
        evidence["fundamentals.dividend_yield"] = f"Dividend yield: {stats['dividend_yield']:.2f}%"
    if profile.get("market_cap"):
        currency = profile.get("currency")  # London prices are in pence, but company values are in pounds
        evidence["fundamentals.market_cap"] = f"Market value: {money(profile['market_cap'], SUBUNITS.get(currency, currency))}"
    if profile.get("sector"):
        evidence["fundamentals.business"] = f"Sector: {profile['sector']}. Industry: {profile.get('industry')}"
    return evidence


def technical(data: dict) -> Evidence:
    evidence: Evidence = {}
    price, history, stats = data.get("price") or {}, data.get("history") or [], data.get("statistics") or {}
    currency = price.get("native_currency") or (data.get("profile") or {}).get("currency")
    cash = lambda v: money(v, currency)
    if price:
        evidence["technical.price"] = f"Latest price: {cash(price['native_price'])}, {price['day_change_pct']:+.1f}% on the day"
    if len(history) >= 20:
        t = technicals(history)
        closes = [r["close"] for r in history]
        evidence["technical.range"] = f"Price range over the past year: low {cash(t['low'])}, high {cash(t['high'])}. The latest close is {1 - t['last_close'] / t['high']:.1%} below the high"
        for days in (50, 200):
            if average := t.get(f"sma_{days}"):
                side = "above" if t["last_close"] > average else "below"
                evidence[f"technical.average_{days}"] = f"The latest close of {cash(t['last_close'])} is {side} its {days}-day average of {cash(average)}"
        for key, label in (("return_1m_pct", "1-month return"), ("return_3m_pct", "3-month return")):
            if key in t:
                evidence[f"technical.{key[:-4]}"] = f"{label}: {t[key]:+.1f}%"
        if "rsi_14" in t:
            state = "overbought, above 70" if t["rsi_14"] > 70 else "oversold, below 30" if t["rsi_14"] < 30 else "neutral, between 30 and 70"
            evidence["technical.rsi"] = f"14-day RSI: {t['rsi_14']:.1f} ({state})"
        if "macd" in t:
            evidence["technical.macd"] = f"MACD is {'above' if t['macd'] > t['macd_signal'] else 'below'} its signal line, a {'rising' if t['macd'] > t['macd_signal'] else 'falling'} momentum sign"
        if len(closes) > 60:
            risk = risk_metrics(pd.Series(closes))
            evidence["technical.volatility"] = f"Annualised volatility over the past year: {risk['volatility_pct']:.1f}%"
            evidence["technical.drawdown"] = f"Largest fall from a peak over the past year: {abs(risk['max_drawdown_pct']):.1f}%"
            evidence["technical.value_at_risk"] = f"On the worst 5% of days in the past year the stock price fell by {risk['var_95_pct']:.1f}% or more"
    if stats.get("beta") is not None:
        evidence["technical.beta"] = f"Beta: {stats['beta']:.2f}, where 1.00 moves in line with the market"
    return evidence


def news(data: dict) -> Evidence:
    evidence = {
        f"news.{i}": f"{n['title']}. {(n['description'] or '')[:400]} ({n['source'] or 'unknown source'}, {(n['published_date'] or 'undated')[:10]})"
        for i, n in enumerate((data.get("news") or [])[:8], 1)
    }
    events = data.get("upcoming_events") or {}
    if dates := {k: v for k, v in events.items() if "Date" in k}:
        evidence["news.calendar"] = "Company calendar: " + ", ".join(f"{k} {v}" for k, v in dates.items())
    return evidence


def filings(passages: list[dict]) -> tuple[Evidence, dict[str, dict]]:
    """Evidence from uploaded documents, with where each passage came from."""
    evidence = {f"filings.{i}": f"From {p['filename']}:\n{p['text']}" for i, p in enumerate(passages, 1)}
    origins = {f"filings.{i}": {k: p[k] for k in ("document_id", "filename", "page")} for i, p in enumerate(passages, 1)}
    return evidence, origins


def _numbers(text: str) -> list[tuple[float, float, str]]:
    """(value, rounding tolerance, unit) for each number in a text. The unit is a scale word, "%" for a percentage or a year, or empty."""
    found = []
    text = re.sub(r"\bFY\s?(?:20)?(\d\d)\b", r"FY 20\1", text)  # FY26, FY2026 and fiscal 2026 are the same year
    for match in NUMBER.finditer(text):
        digits, unit = re.fullmatch(r"([-+]?[\d,.]+)\s?([a-z]*)", match[0].rstrip(",."), re.I).groups()
        if text[match.end():].lstrip().startswith("%") or re.fullmatch(r"(?:19|20)\d\d", digits):
            unit = unit or "%"
        digits = digits.replace(",", "").rstrip(".")
        scale = SCALES.get(unit.lower(), 1)
        decimals = len(digits.partition(".")[2])
        found.append((abs(float(digits)) * scale, 0.51 * 10 ** -decimals * scale, unit.lower()))
    return found


def split_sentences(text: str) -> list[str]:
    return re.split(r"(?<=[.!?])\s+(?=[A-Z])", text.strip())


def unsupported_numbers(text: str, sources: str) -> list[float]:
    """Numbers in `text` that do not appear in `sources`, allowing for rounding and for tables stated in thousands or millions."""
    known = _numbers(sources)
    return [
        value for value, tolerance, unit in _numbers(text)
        if not any(
            abs(value - k * factor) <= tolerance
            for k, _, k_unit in known
            for factor in ((1, 1e3, 1e6, 1e7, 1e9) if unit in SCALES and not k_unit else (1,))
        )
    ]


def drop_echoes(claims: list[dict]) -> list[dict]:
    """Leave out points against the stock that only repeat a point for it from the same source."""
    bull = [c for c in claims if c["by"] == "bull"]
    return [c for c in claims if c["by"] != "bear" or not any(
        set(c["sources"]) & set(b["sources"]) and SequenceMatcher(None, c["text"].lower().split(), b["text"].lower().split()).ratio() > 0.75
        for b in bull
    )]


def check_claims(claims: list[dict], evidence: Evidence) -> list[str | None]:
    """The reason each claim fails, or None if it stands. Numbers are checked in code, meaning by the decision model."""
    problems: list[str | None] = []
    for claim in claims:
        cited = [evidence[s] for s in claim["sources"] if s in evidence]
        if not cited:
            problems.append("cites no real source")
        elif wrong := unsupported_numbers(claim["text"], "\n".join(cited)):
            problem = f"contains numbers missing from its sources: {', '.join(f'{n:g}' for n in wrong)}"
            kinds = {s.split(".")[0] for s in claim["sources"]}
            # Only a hint for the repair: the same number can be about something else, so it is never added as a source here.
            if held := [k for k, text in evidence.items() if k.split(".")[0] in kinds and not set(wrong) & set(unsupported_numbers(claim["text"], text))]:
                problem += f". Found in {', '.join(held[:3])}: cite it too, but only if it says this about the same thing"
            problems.append(problem)
        else:
            problems.append(None)

    left = [i for i, p in enumerate(problems) if p is None]
    if left:
        state = {f"claim_{i}": {"claim": claims[i]["text"], "sources": [evidence[s][:3000] for s in claims[i]["sources"] if s in evidence]} for i in left}
        answers = decide(state, {
            f"claim_{i}": {"type": "noul", "instructions": f"Do the sources listed under claim_{i} support the claim under claim_{i}? A reasonable reading of the sources counts as support. A claim that contradicts them does not."}
            for i in left
        })
        for i in left:
            if (answer := answers.get(f"claim_{i}")) and answer.get("noul", 1) < 0.35:
                problems[i] = "is not supported by its sources"
    return problems
