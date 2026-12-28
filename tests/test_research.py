import json

import httpx
import pytest

from backend.agents import evidence as ev
from backend.agents import llm
from backend.config import settings
from backend.errors import NotFound, Unavailable
from backend.rag import retrieval
from backend.services.market_data import MarketDataService, parse_news
from backend.workflows import langgraph_workflow as flow
from tests.test_documents import filing, upload

DATA = {
    "ticker": "AAPL", "missing": ["news"], "news": None, "upcoming_events": {"Earnings Date": "2027-01-29"},
    "profile": {"company_name": "Apple Inc.", "currency": "USD", "market_cap": 5e12, "sector": "Technology", "industry": "Devices"},
    "price": {"native_price": 345.67, "day_change_pct": 0.9, "native_currency": "USD"}, "statistics": {"pe_ratio": 38.5, "beta": 1.07},
    "history": [{"close": 100 + i % 7 + i * 0.1} for i in range(250)],
    "financials": {"currency": "USD", "balance_sheet": {}, "cash_flow": {}, "income_statement": {
        "2026-09-30": {"Total Revenue": 478.83e9, "Net Income": 132.18e9}, "2025-09-30": {"Total Revenue": 416.16e9, "Net Income": 112.01e9}}},
}


@pytest.mark.parametrize("claim,source,ok", [
    ("Revenue reached $478.8 billion", "Revenue: FY2026 $478.83B", True),
    ("Revenue reached $488 billion", "Revenue: FY2026 $478.83B", False),
    ("Revenue was $416 billion", "(in millions) 2025 416,161", True),
    ("Margin fell by 3.2%", "Change -3.2%", True),
    ("Sales grew 25%", "Sales grew 15.1%", False),
    ("Profit was ₹1,234 crore", "Net profit 1,234 (₹ in crore)", True),
])
def test_number_check(claim, source, ok):
    assert (not ev.unsupported_numbers(claim, source)) is ok


def test_growth_is_worked_out_in_code():
    assert ev.fundamentals(DATA)["fundamentals.revenue"].endswith("Change FY2025 to FY2026: +15.1%")


def test_news_reads_both_yahoo_formats_and_drops_unsafe_links():
    new = parse_news({"content": {"title": "T", "summary": "S", "pubDate": "2026-12-01", "provider": {"displayName": "P"}, "canonicalUrl": {"url": "https://x.com"}}})
    assert (new["title"], new["source"], new["url"]) == ("T", "P", "https://x.com")
    assert parse_news({"title": "Old", "publisher": "P", "link": "javascript:alert(1)"})["url"] is None
    assert parse_news({"content": {}}) is None


def test_one_failed_source_does_not_stop_the_rest(monkeypatch):
    def down(self, *a, **k):
        raise Unavailable("down")
    for name in ("get_company_news", "get_key_statistics", "get_historical_data", "get_upcoming_events", "get_financial_statements"):
        monkeypatch.setattr(MarketDataService, name, down)
    data = MarketDataService().get_complete_analysis_data("AAPL")
    assert data["price"] and "news" in data["missing"] and "financials" in data["missing"]
    with pytest.raises(NotFound):
        MarketDataService().get_complete_analysis_data("NOPE")


def test_the_case_against_does_not_repeat_the_case_for():
    def claim(by, text, *sources):
        return {"by": by, "text": text, "sources": list(sources)}
    kept = [
        claim("bull", "Total debt fell from $98.66B to $80.11B, an 18.8% drop, so the company is carrying less debt than before.", "f.debt"),
        claim("bull", "The latest close is above its 200-day average of $312.38.", "m.average_200"),
        claim("bear", "The latest close is below its 50-day average of $345.62.", "m.average_50"),
        claim("bear", "Total debt of $80.11B is still large.", "f.debt"),
    ]
    echo = claim("bear", "Total debt fell from $98.66B to $80.11B, a drop of 18.8%, so the company is carrying less debt than before.", "f.debt")
    assert ev.drop_echoes(kept + [echo]) == kept


def fake_ask(system, user, schema, usage=None):
    good = {"text": "Revenue grew 15.1% to $478.83B.", "sources": ["[fundamentals.revenue]"], "signal": "positive"}
    bad = {"text": "Revenue will reach $900B.", "sources": ["fundamentals.revenue"], "signal": "positive"}
    if schema.__name__ == "Decision":
        return schema(recommendation="Buy", confidence=95, summary="Revenue grew 15.1%. It will hit $900B.", watch=["Slower growth"], position="Sell half.")
    if schema.__name__ == "Fixes":
        return schema(claims=[bad | {"number": 1}])
    if "fundamentals and valuation analyst" in system:
        return schema(claims=[good, bad])
    if "case for" in system or "case against" in system:
        return schema(claims=[good])
    return schema(claims=[])


def test_made_up_numbers_never_reach_the_report(monkeypatch):
    monkeypatch.setattr(flow, "ask", fake_ask)
    steps = dict(flow.run_steps("AAPL", "", DATA, []))
    report = steps["write"]["report"]
    assert "repair" in steps
    assert "$478.83B. [1]" in report["markdown_report"] and "900" not in report["markdown_report"]
    assert "Sell half" not in report["markdown_report"]  # no portfolio was given
    assert report["overall_confidence"] == 55  # three of four kinds of evidence produced nothing
    assert report["checks"] == {"kept": 2, "dropped": 2}  # the made-up number, and the bear repeating the bull
    assert "no clear argument against" in report["markdown_report"]
    assert any("news" in w for w in report["warnings"])


def test_report_run_streams_saves_and_reopens(client, monkeypatch):
    monkeypatch.setattr(flow, "ask", fake_ask)
    monkeypatch.setattr(MarketDataService, "get_complete_analysis_data", lambda self, t: DATA | {"missing": []})
    run = client.post("/analysis/runs", json={"ticker": "aapl"}).json()["data"]["run_id"]
    events = [json.loads(line) for line in client.get(f"/analysis/runs/{run}").text.splitlines()]
    assert events[0] == {"type": "step", "step": "data"} and events[-1]["type"] == "done"
    assert client.get(f"/analysis/runs/{run}").text.splitlines()[-1] == json.dumps(events[-1])  # a reconnect replays it
    saved = client.get(f"/analysis/reports/{events[-1]['report']['id']}").json()["data"]
    assert saved["confidence"] == 55 and saved["citations"][0]["id"] == "fundamentals.revenue"
    assert client.get("/analysis/runs/unknown").status_code == 404


def test_a_broad_question_still_reads_the_uploaded_filing(client, monkeypatch):
    seen = []
    monkeypatch.setattr(retrieval, "rerank", lambda question, texts: [-11.0] * len(texts))  # what a real model gives "Is the debt a problem?"
    monkeypatch.setattr("backend.services.research.run_steps", lambda ticker, question, data, passages, position: seen.extend(passages) or iter([("write", {"report": {
        "final_recommendation": "Hold", "overall_confidence": 50, "markdown_report": "", "warnings": [], "citations": [], "checks": {}}})]))
    monkeypatch.setattr(MarketDataService, "get_complete_analysis_data", lambda self, t: DATA)
    document = upload(client, filing()).json()["data"]["id"]
    assert client.post("/analysis/company", json={"ticker": "AAPL", "query": "Is the debt a problem?"}).status_code == 200
    assert {p["document_id"] for p in seen} == {document}
    client.delete(f"/documents/{document}")


def test_report_without_a_key_says_what_to_do(client, monkeypatch):
    monkeypatch.setattr(MarketDataService, "get_complete_analysis_data", lambda self, t: DATA)
    response = client.post("/analysis/report", json={"ticker": "MSFT"})
    assert response.status_code == 503 and "OPENROUTER_API_KEY" in response.json()["detail"]


def test_llm_falls_back_when_credit_runs_out_and_repairs_bad_json(monkeypatch):
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "test")
    monkeypatch.setattr(llm, "_blocked_until", {})
    calls = []

    def reply(request):
        body = json.loads(request.content)
        calls.append(body["model"])
        if body["model"] == settings.LLM_MODEL:
            return httpx.Response(402, json={"error": {"message": "no credit"}})
        text = "Sorry" if len(calls) == 2 else 'Here you go:\n```json\n{"claims": []}\n```'
        return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})

    monkeypatch.setattr(llm, "_http", httpx.Client(base_url=llm.API, transport=httpx.MockTransport(reply)))
    assert llm.ask("s", "u", flow.Claims).claims == []
    llm.ask("s", "u", flow.Claims)
    assert calls == [settings.LLM_MODEL] + [settings.LLM_FALLBACK_MODEL] * 3  # the empty account is not tried again
